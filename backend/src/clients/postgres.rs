//! `DataGateway` over PostgreSQL. Every query runs inside `Db::begin_as`, so the user's RLS policies
//! (not Rust code) decide what each role can read.
use std::collections::HashMap;

use async_trait::async_trait;
use serde::de::DeserializeOwned;
use sqlx::{Postgres, QueryBuilder, Transaction};
use uuid::Uuid;

use crate::auth::jwt::JwksVerifier;
use crate::clients::data::{
    AiClaimRefusal, AiClaimResult, AiUsageFinish, DataGateway, EvidenceRef, NewImportBatch,
    NewImportRow,
};
use crate::clients::rows::{
    build_snapshot, map_ai_claim, map_careers, map_certificates, map_courses, map_import_lookups,
    map_learning, map_notification_claim, map_records, RawCertificate, RawClaimAiRow,
    RawClaimNotification, RawCourse, RawLearningView, RawMemberProfileView, RawNamed,
    RawNotificationStaff, RawRecordView, RawSnapshotLearning, RawSnapshotMember, RawSnapshotRecord,
};
use crate::db::{db_err, Db, DbRole};
use crate::domain::import::ImportLookups;
use crate::domain::models::{
    CertificateRow, CourseRow, CurrentUser, LearningRow, MemberCareer, RecordRow, UserRole,
};
use crate::domain::notifications::{NotificationClaim, Snapshot};
use crate::error::AppError;

/// Same cap as the PostgREST gateway (`MAX_ROWS`): exceeding it is an error, never a silent cut.
const MAX_ROWS: usize = 20_000;
/// Rows per INSERT: 6 binds each, far below PostgreSQL's 65,535-parameter limit.
const IMPORT_ROW_CHUNK: usize = 500;
/// Same cap as the PostgREST gateway on a stored notification error.
const MAX_ERROR_LENGTH: usize = 500;

pub struct PgGateway {
    db: Db,
    jwt: JwksVerifier,
}

type Tx = Transaction<'static, Postgres>;

impl PgGateway {
    pub fn new(db: Db, jwt: JwksVerifier) -> PgGateway {
        PgGateway { db, jwt }
    }

    async fn begin(&self, user: &CurrentUser) -> Result<Tx, AppError> {
        self.db
            .begin_as(DbRole::Authenticated, Some(&user.claims))
            .await
    }

    /// Guarded by `status = 'pending' and attempts = $2`, so a stale worker cannot overwrite a newer claim.
    async fn update_notification_log(
        &self,
        id: &str,
        attempt: i32,
        set_clause: &'static str, // closed set from the two callers above
        value: Option<&str>,
        error_code: &'static str,
    ) -> Result<bool, AppError> {
        let fail = |detail: Option<String>| {
            AppError::internal(error_code, "Notification update failed.", detail)
        };
        let id = Uuid::parse_str(id).map_err(|_| fail(Some("invalid log id".into())))?;
        let mut tx = self.db.begin_as(DbRole::ServiceRole, None).await?;
        let updated = sqlx::query(&format!(
            "update public.notification_log set {set_clause} where id = $1 and status = 'pending' and attempts = $2 returning id"
        ))
        .bind(id)
        .bind(attempt)
        .bind(value)
        .fetch_all(&mut *tx)
        .await
        .map_err(|e| fail(sqlstate_detail(&e)))?;
        tx.commit().await.map_err(|e| fail(sqlstate_detail(&e)))?;
        Ok(updated.len() == 1)
    }

    async fn evidence_ref(
        &self,
        user: &CurrentUser,
        table: &'static str, // closed set from the two callers below, never user input
        id: &str,
    ) -> Result<Option<EvidenceRef>, AppError> {
        let Ok(id) = Uuid::parse_str(id) else {
            return Ok(None);
        };
        let mut tx = self.begin(user).await?;
        let row: Option<(String, Option<String>)> = sqlx::query_as(&format!(
            "select member_id::text, evidence_path from public.{table} where id = $1 limit 1"
        ))
        .bind(id)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| db_err("evidence_lookup_failed", &e))?;
        Ok(row.map(|(member_id, evidence_path)| EvidenceRef {
            member_id,
            evidence_path,
        }))
    }
}

/// SQLSTATE only: sqlx messages can echo SQL or row values (R-29).
fn sqlstate_detail(e: &sqlx::Error) -> Option<String> {
    match e {
        sqlx::Error::Database(d) => d.code().map(|c| format!("sqlstate {c}")),
        _ => None,
    }
}

/// Runs `inner` (a static select) as JSON rows ordered by `order`, decoding into the same `Raw*`
/// types the PostgREST gateway uses so both gateways share one row mapping.
async fn rows<T: DeserializeOwned>(
    tx: &mut Tx,
    inner: &'static str,
    order: &'static str,
) -> Result<Vec<T>, AppError> {
    let sql = format!(
        "select coalesce(jsonb_agg(to_jsonb(t) order by {order}), '[]'::jsonb) from ({inner} limit {}) t",
        MAX_ROWS + 1
    );
    let json: serde_json::Value = sqlx::query_scalar(&sql)
        .fetch_one(&mut **tx)
        .await
        .map_err(|e| db_err("db_query_failed", &e))?;
    let out: Vec<T> = serde_json::from_value(json)
        .map_err(|_| AppError::internal("db_decode_failed", "Could not load data.", None))?;
    if out.len() > MAX_ROWS {
        return Err(AppError::internal(
            "row_limit_exceeded",
            "Data set exceeds the maximum supported row limit.",
            Some(format!("query exceeded {MAX_ROWS} rows")),
        ));
    }
    Ok(out)
}

#[async_trait]
impl DataGateway for PgGateway {
    async fn authenticate_user(&self, jwt: &str) -> Result<Option<CurrentUser>, AppError> {
        let Some(verified) = self.jwt.verify(jwt).await else {
            return Ok(None);
        };
        let mut tx = self
            .db
            .begin_as(DbRole::Authenticated, Some(&verified.raw))
            .await?;
        let profile: Option<(String, Option<String>)> = sqlx::query_as(
            "select role::text, member_id::text from public.profiles where user_id = $1 limit 1",
        )
        .bind(verified.sub)
        .fetch_optional(&mut *tx)
        .await
        .map_err(|e| db_err("profile_lookup_failed", &e))?;
        let (role, member_id) = match profile {
            Some((role, member_id)) => (
                serde_json::from_value(serde_json::Value::String(role)).map_err(|_| {
                    AppError::internal(
                        "profile_lookup_failed",
                        "Could not load user profile.",
                        None,
                    )
                })?,
                member_id,
            ),
            None => (UserRole::Member, None),
        };
        let email = verified
            .raw
            .get("email")
            .and_then(|v| v.as_str())
            .unwrap_or_default()
            .to_string();
        Ok(Some(CurrentUser {
            id: verified.sub.to_string(),
            email,
            role,
            member_id,
            access_token: jwt.to_string(),
            claims: verified.raw,
        }))
    }

    async fn list_records(&self, user: &CurrentUser) -> Result<Vec<RecordRow>, AppError> {
        let mut tx = self.begin(user).await?;
        let raw: Vec<RawRecordView> = rows(
            &mut tx,
            "select id,member_id,member_code,member_name,member_email,team_id,team_name,certificate_id,certificate_name,certificate_kind,course_id,course_name,cert_type_name,provider_name,validity_months,cost,cost_currency,est_hours,status,progress,planned_exam_date,issued_date,certificate_url,evidence_path,via_company,refund_status,notes,expiry_date,days_to_expiry,expiry_status,approval,approval_note,certificate_catalogue_status,renewed from public.v_training_records",
            "t.member_name, t.certificate_name, t.id",
        )
        .await?;
        map_records(raw)
    }

    async fn list_member_careers(
        &self,
        user: &CurrentUser,
    ) -> Result<HashMap<String, MemberCareer>, AppError> {
        let mut tx = self.begin(user).await?;
        let raw: Vec<RawMemberProfileView> = rows(
            &mut tx,
            "select member_id,career_role_id,career_role_name,career_start,yoe_years from public.v_member_profiles",
            "t.member_id",
        )
        .await?;
        map_careers(raw)
    }

    async fn list_learning_items(&self, user: &CurrentUser) -> Result<Vec<LearningRow>, AppError> {
        let mut tx = self.begin(user).await?;
        let raw: Vec<RawLearningView> = rows(
            &mut tx,
            "select id,member_id,member_code,member_name,member_email,team_id,team_name,course_id,course_name,provider_name,course_catalogue_status,target_certificate_id,target_certificate_name,status,progress,planned_date,finished_date,notes,is_self_study,created_at from public.v_learning_items",
            "t.created_at desc, t.id",
        )
        .await?;
        map_learning(raw)
    }

    async fn list_certificates(&self, user: &CurrentUser) -> Result<Vec<CertificateRow>, AppError> {
        let mut tx = self.begin(user).await?;
        // Embedded names are correlated subselects, i.e. PostgREST's `cert_types(name)` etc. under RLS.
        let raw: Vec<RawCertificate> = rows(
            &mut tx,
            "select c.id,c.name,c.kind,c.cert_type_id,c.provider_id,c.proposed_provider,c.proposal_reason,c.catalogue_status,c.level,c.validity_months,c.url,c.course_id,
               (select jsonb_build_object('name', x.name) from public.cert_types x where x.id = c.cert_type_id) as cert_types,
               (select jsonb_build_object('name', x.name) from public.providers x where x.id = c.provider_id) as providers,
               (select jsonb_build_object('name', x.name) from public.courses x where x.id = c.course_id) as granting
             from public.certificates c",
            "t.name, t.id",
        )
        .await?;
        map_certificates(raw)
    }

    async fn list_courses(&self, user: &CurrentUser) -> Result<Vec<CourseRow>, AppError> {
        let mut tx = self.begin(user).await?;
        let raw: Vec<RawCourse> = rows(
            &mut tx,
            "select c.id,c.name,c.provider_id,c.refundable,c.cost,c.cost_currency,c.est_hours,c.url,c.refund_conditions,c.prepares_for_id,c.catalogue_status,c.proposed_provider,
               (select jsonb_build_object('name', x.name) from public.providers x where x.id = c.provider_id) as providers,
               (select jsonb_build_object('name', x.name) from public.certificates x where x.id = c.prepares_for_id) as prepares_for,
               (select jsonb_build_object('name', x.name) from public.certificates x where x.course_id = c.id order by x.name, x.id limit 1) as grants
             from public.courses c",
            "t.name, t.id",
        )
        .await?;
        map_courses(raw)
    }

    async fn load_import_lookups(&self, user: &CurrentUser) -> Result<ImportLookups, AppError> {
        let mut tx = self.begin(user).await?;
        let tx = &mut tx;
        let members = rows(
            tx,
            "select id,email,full_name,team_id,is_active from public.members",
            "t.email, t.id",
        )
        .await?;
        let teams = rows(tx, "select id,name from public.teams", "t.name, t.id").await?;
        let providers = rows(tx, "select id,name from public.providers", "t.name, t.id").await?;
        let cert_types = rows(tx, "select id,name from public.cert_types", "t.name, t.id").await?;
        let certs = rows(tx, "select id,name,provider_id,cert_type_id,validity_months,course_id from public.certificates", "t.name, t.id").await?;
        let courses = rows(
            tx,
            "select id,name,prepares_for_id,cost,cost_currency,est_hours from public.courses",
            "t.id",
        )
        .await?;
        let records = rows(tx, "select id,member_id,certificate_id,course_id,status,progress,planned_exam_date,issued_date,certificate_url,via_company,refund_status,notes from public.training_records", "t.member_id, t.certificate_id, t.id").await?;
        let learning = rows(tx, "select id,member_id,course_id,target_certificate_id,status,progress,planned_date,finished_date,notes from public.learning_items where status <> 'done'", "t.id").await?;
        map_import_lookups(
            members, teams, providers, cert_types, certs, courses, records, learning,
        )
    }

    async fn create_import_batch(
        &self,
        user: &CurrentUser,
        payload: NewImportBatch,
    ) -> Result<String, AppError> {
        let fail = |detail: Option<String>| {
            AppError::internal(
                "import_batch_create_failed",
                "Could not create the import batch. Try again.",
                detail,
            )
        };
        let expected = i32::try_from(payload.expected_rows)
            .map_err(|_| fail(Some("expected_rows out of range".into())))?;
        let notes = serde_json::to_value(&payload.notes).map_err(|_| fail(None))?;
        let mut tx = self.begin(user).await?;
        let id: String = sqlx::query_scalar(
            "insert into public.import_batches (file_name, sheet_name, notes, expected_rows) \
             values ($1, $2, $3, $4) returning id::text",
        )
        .bind(&payload.file_name)
        .bind(&payload.sheet_name)
        .bind(notes)
        .bind(expected)
        .fetch_one(&mut *tx)
        .await
        .map_err(|e| fail(sqlstate_detail(&e)))?;
        tx.commit().await.map_err(|e| fail(sqlstate_detail(&e)))?;
        Ok(id)
    }

    async fn insert_import_rows(
        &self,
        user: &CurrentUser,
        rows: &[NewImportRow],
    ) -> Result<(), AppError> {
        if rows.is_empty() {
            return Ok(());
        }
        let fail = |detail: Option<String>| {
            AppError::internal(
                "import_rows_insert_failed",
                "Could not save the checked rows. Try again.",
                detail,
            )
        };
        // Bind values are built first so a bad row fails before anything is written.
        let mut prepared = Vec::with_capacity(rows.len());
        for r in rows {
            let batch_id =
                Uuid::parse_str(&r.batch_id).map_err(|_| fail(Some("invalid batch id".into())))?;
            let row_no =
                i32::try_from(r.row_no).map_err(|_| fail(Some("row_no out of range".into())))?;
            let raw = serde_json::to_value(&r.raw).map_err(|_| fail(None))?;
            let action = serde_json::to_value(r.action)
                .ok()
                .and_then(|v| v.as_str().map(str::to_string))
                .ok_or_else(|| fail(None))?;
            let errors = serde_json::to_value(&r.errors).map_err(|_| fail(None))?;
            let warnings = serde_json::to_value(&r.warnings).map_err(|_| fail(None))?;
            prepared.push((
                batch_id,
                row_no,
                raw,
                r.normalized.clone(),
                action,
                errors,
                warnings,
            ));
        }
        let mut tx = self.begin(user).await?;
        for chunk in prepared.chunks(IMPORT_ROW_CHUNK) {
            let mut qb: QueryBuilder<Postgres> = QueryBuilder::new(
                "insert into public.import_rows (batch_id, row_no, raw, normalized, action, errors, warnings) ",
            );
            qb.push_values(
                chunk,
                |mut b, (batch_id, row_no, raw, normalized, action, errors, warnings)| {
                    b.push_bind(*batch_id)
                        .push_bind(*row_no)
                        .push_bind(raw)
                        .push_bind(normalized)
                        .push_bind(action)
                        .push_unseparated("::public.import_action")
                        .push_bind(errors)
                        .push_bind(warnings);
                },
            );
            qb.build()
                .execute(&mut *tx)
                .await
                .map_err(|e| fail(sqlstate_detail(&e)))?;
        }
        tx.commit().await.map_err(|e| fail(sqlstate_detail(&e)))?;
        Ok(())
    }

    /// Best effort, like the PostgREST gateway: delete the partial batch, else mark it discarded so
    /// `commit_import` can never accept it. Never fails the caller.
    async fn cleanup_import_batch(
        &self,
        user: &CurrentUser,
        batch_id: &str,
    ) -> Result<(), AppError> {
        let Ok(id) = Uuid::parse_str(batch_id) else {
            return Ok(());
        };
        if let Ok(mut tx) = self.begin(user).await {
            let deleted =
                sqlx::query("delete from public.import_batches where id = $1 returning id")
                    .bind(id)
                    .fetch_all(&mut *tx)
                    .await;
            if let Ok(deleted) = deleted {
                if !deleted.is_empty() && tx.commit().await.is_ok() {
                    return Ok(());
                }
            }
        }
        if let Ok(mut tx) = self.begin(user).await {
            let updated = sqlx::query(
                "update public.import_batches set status = 'discarded' where id = $1 and status = 'parsed'",
            )
            .bind(id)
            .execute(&mut *tx)
            .await;
            if updated.is_ok() {
                let _ = tx.commit().await;
            }
        }
        Ok(())
    }

    async fn get_member_code(
        &self,
        user: &CurrentUser,
        member_id: &str,
    ) -> Result<Option<String>, AppError> {
        let Ok(id) = Uuid::parse_str(member_id) else {
            return Ok(None);
        };
        let mut tx = self.begin(user).await?;
        let code: Option<Option<String>> =
            sqlx::query_scalar("select code from public.members where id = $1 limit 1")
                .bind(id)
                .fetch_optional(&mut *tx)
                .await
                .map_err(|e| db_err("member_lookup_failed", &e))?;
        Ok(code.flatten())
    }

    async fn get_record_evidence_path(
        &self,
        user: &CurrentUser,
        record_id: &str,
    ) -> Result<Option<EvidenceRef>, AppError> {
        self.evidence_ref(user, "training_records", record_id).await
    }

    async fn get_skill_evidence(
        &self,
        user: &CurrentUser,
        member_skill_id: &str,
    ) -> Result<Option<EvidenceRef>, AppError> {
        self.evidence_ref(user, "member_skills", member_skill_id)
            .await
    }

    /// Every failure fails closed as `Disabled`, like the PostgREST gateway.
    async fn claim_ai_call(
        &self,
        feature: &str,
        member_code: &str,
    ) -> Result<AiClaimResult, AppError> {
        let disabled = AiClaimResult::Refused {
            reason: AiClaimRefusal::Disabled,
        };
        let Ok(mut tx) = self.db.begin_as(DbRole::ServiceRole, None).await else {
            return Ok(disabled);
        };
        let json: Result<serde_json::Value, _> = sqlx::query_scalar(
            "select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.claim_ai_call($1, $2) t",
        )
        .bind(feature)
        .bind(member_code)
        .fetch_one(&mut *tx)
        .await;
        let Ok(json) = json else {
            return Ok(disabled);
        };
        let Ok(rows) = serde_json::from_value::<Vec<RawClaimAiRow>>(json) else {
            return Ok(disabled);
        };
        // The usage row is the claim: if the commit fails it does not exist.
        if tx.commit().await.is_err() {
            return Ok(disabled);
        }
        Ok(map_ai_claim(rows))
    }

    /// Best effort: a failed usage update is logged by code and never fails the AI call.
    async fn finish_ai_call(&self, usage_id: &str, finish: AiUsageFinish) -> Result<(), AppError> {
        let Ok(id) = Uuid::parse_str(usage_id) else {
            tracing::error!(code = "finish_ai_call_failed", "invalid usage id");
            return Ok(());
        };
        let clamp = |v: u64| i32::try_from(v).unwrap_or(i32::MAX);
        let result = async {
            let mut tx = self.db.begin_as(DbRole::ServiceRole, None).await?;
            sqlx::query("select public.finish_ai_call($1, $2, $3, $4, $5)")
                .bind(id)
                .bind(clamp(finish.input_tokens))
                .bind(clamp(finish.output_tokens))
                .bind(i64::try_from(finish.cost_micro_usd).unwrap_or(i64::MAX))
                .bind(&finish.outcome)
                .execute(&mut *tx)
                .await
                .map_err(|e| db_err("finish_ai_call_failed", &e))?;
            tx.commit()
                .await
                .map_err(|e| db_err("finish_ai_call_failed", &e))
        }
        .await;
        if let Err(e) = result {
            tracing::error!(code = e.code(), "finish_ai_call failed");
        }
        Ok(())
    }

    async fn load_notification_snapshot(&self) -> Result<Snapshot, AppError> {
        let mut tx = self.db.begin_as(DbRole::ServiceRole, None).await?;
        let tx = &mut tx;
        let members: Vec<RawSnapshotMember> = rows(
            tx,
            "select id,code,full_name,email,team_id,is_active from public.members",
            "t.id",
        )
        .await?;
        let teams: Vec<RawNamed> = rows(tx, "select id,name from public.teams", "t.id").await?;
        let staff: Vec<RawNotificationStaff> = rows(
            tx,
            "select user_id,email,role,member_id,team_ids from public.notification_staff()",
            "t.user_id",
        )
        .await?;
        let records: Vec<RawSnapshotRecord> = rows(
            tx,
            "select id,member_id,status,approval,renewed,certificate_name,issued_date,expiry_date,days_to_expiry,expiry_status from public.v_training_records",
            "t.id",
        )
        .await?;
        let learning: Vec<RawSnapshotLearning> = rows(
            tx,
            "select id,member_id,status,target_certificate_name,course_name from public.v_learning_items where status <> 'done'",
            "t.id",
        )
        .await?;
        Ok(build_snapshot(members, teams, staff, records, learning))
    }

    async fn claim_notification(
        &self,
        kind: &str,
        period: &str,
        email: &str,
    ) -> Result<NotificationClaim, AppError> {
        let fail = |e: &sqlx::Error| {
            AppError::internal(
                "supabase_rpc_failed",
                "Database operation failed.",
                sqlstate_detail(e),
            )
        };
        let mut tx = self.db.begin_as(DbRole::ServiceRole, None).await?;
        let json: serde_json::Value = sqlx::query_scalar(
            "select coalesce(jsonb_agg(to_jsonb(t)), '[]'::jsonb) from public.claim_notification($1, $2, $3) t",
        )
        .bind(kind)
        .bind(period)
        .bind(email)
        .fetch_one(&mut *tx)
        .await
        .map_err(|e| fail(&e))?;
        let rows: Vec<RawClaimNotification> = serde_json::from_value(json).map_err(|_| {
            AppError::internal("supabase_decode_failed", "Database operation failed.", None)
        })?;
        tx.commit().await.map_err(|e| fail(&e))?;
        map_notification_claim(rows)
    }

    async fn mark_notification_sent(
        &self,
        id: &str,
        attempt: i32,
        provider_id: Option<&str>,
    ) -> Result<bool, AppError> {
        self.update_notification_log(
            id,
            attempt,
            "status = 'sent', sent_at = now(), provider_message_id = $3, error = null",
            provider_id,
            "mark_sent_failed",
        )
        .await
    }

    async fn mark_notification_failed(
        &self,
        id: &str,
        attempt: i32,
        error: &str,
    ) -> Result<bool, AppError> {
        let truncated: String = error.chars().take(MAX_ERROR_LENGTH).collect();
        self.update_notification_log(
            id,
            attempt,
            "status = 'failed', error = $3",
            Some(&truncated),
            "mark_failed_error",
        )
        .await
    }
}
