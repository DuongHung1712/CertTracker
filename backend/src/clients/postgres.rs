//! `DataGateway` over PostgreSQL. Every query runs inside `Db::begin_as`, so the user's RLS policies
//! (not Rust code) decide what each role can read.
use std::collections::HashMap;

use async_trait::async_trait;
use serde::de::DeserializeOwned;
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

use crate::auth::jwt::JwksVerifier;
use crate::clients::supabase::{
    map_careers, map_certificates, map_courses, map_import_lookups, map_learning, map_records,
    AiClaimResult, AiUsageFinish, DataGateway, EvidenceRef, NewImportBatch, NewImportRow,
    RawCertificate, RawCourse, RawLearningView, RawMemberProfileView, RawRecordView,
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

fn not_implemented() -> AppError {
    AppError::internal(
        "not_implemented",
        "Not implemented for the PostgreSQL gateway yet.",
        None,
    )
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

    // shortcut: Task 8 implements this
    async fn create_import_batch(
        &self,
        _user: &CurrentUser,
        _payload: NewImportBatch,
    ) -> Result<String, AppError> {
        Err(not_implemented())
    }

    // shortcut: Task 8 implements this
    async fn insert_import_rows(
        &self,
        _user: &CurrentUser,
        _rows: &[NewImportRow],
    ) -> Result<(), AppError> {
        Err(not_implemented())
    }

    // shortcut: Task 8 implements this
    async fn cleanup_import_batch(
        &self,
        _user: &CurrentUser,
        _batch_id: &str,
    ) -> Result<(), AppError> {
        Err(not_implemented())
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

    // shortcut: Task 8 implements this
    async fn claim_ai_call(
        &self,
        _feature: &str,
        _member_code: &str,
    ) -> Result<AiClaimResult, AppError> {
        Err(not_implemented())
    }

    // shortcut: Task 8 implements this
    async fn finish_ai_call(
        &self,
        _usage_id: &str,
        _finish: AiUsageFinish,
    ) -> Result<(), AppError> {
        Err(not_implemented())
    }

    // shortcut: Task 8 implements this
    async fn load_notification_snapshot(&self) -> Result<Snapshot, AppError> {
        Err(not_implemented())
    }

    // shortcut: Task 8 implements this
    async fn claim_notification(
        &self,
        _kind: &str,
        _period: &str,
        _email: &str,
    ) -> Result<NotificationClaim, AppError> {
        Err(not_implemented())
    }

    // shortcut: Task 8 implements this
    async fn mark_notification_sent(
        &self,
        _id: &str,
        _attempt: i32,
        _provider_id: Option<&str>,
    ) -> Result<bool, AppError> {
        Err(not_implemented())
    }

    // shortcut: Task 8 implements this
    async fn mark_notification_failed(
        &self,
        _id: &str,
        _attempt: i32,
        _error: &str,
    ) -> Result<bool, AppError> {
        Err(not_implemented())
    }
}
