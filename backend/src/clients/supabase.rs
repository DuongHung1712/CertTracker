use std::collections::HashMap;
use std::time::Duration;

use async_trait::async_trait;
use chrono::Utc;
use reqwest::header::{HeaderMap, HeaderValue, AUTHORIZATION, CONTENT_TYPE};
use reqwest::StatusCode;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use url::Url;

use crate::config::Config;
use crate::domain::import::{
    ExistingLearningItem, ExistingRecord, ImportLookups, LookupCertificate, LookupMember,
    LookupNamed, LookupStudyCourse, PlannedAction, RawImportRow,
};
use crate::domain::models::{
    ApprovalState, CatalogueStatus, CertificateKind, CertificateRow, CourseRow, Currency,
    CurrentUser, LearningRow, MemberCareer, RecordRow, RecordStatus, RefundStatus, UserRole,
};
use crate::domain::notifications::{
    NotificationClaim, Snapshot, SnapshotMember, SnapshotRecord, SnapshotTeam, StaffUser,
};
use crate::error::AppError;

pub const EVIDENCE_BUCKET: &str = "certificates";
const PAGE_SIZE: usize = 500;
const MAX_ROWS: usize = 20_000;
const MAX_ERROR_LENGTH: usize = 500;
const TIMEOUT_SHORT: Duration = Duration::from_secs(10);
const TIMEOUT_MEDIUM: Duration = Duration::from_secs(15);
const TIMEOUT_WRITE: Duration = Duration::from_secs(20);
const TIMEOUT_QUERY: Duration = Duration::from_secs(30);
const DEFAULT_LEARNING_TITLE: &str = "Self-study";

#[derive(Debug, Clone, Deserialize)]
pub struct EvidenceRef {
    pub member_id: String,
    pub evidence_path: Option<String>,
}

#[derive(Debug, Clone, Serialize)]
pub struct NewImportBatch {
    pub file_name: String,
    pub sheet_name: String,
    pub notes: Vec<String>,
    pub expected_rows: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct NewImportRow {
    pub batch_id: String,
    pub row_no: usize,
    pub raw: RawImportRow,
    pub normalized: Option<Value>,
    pub action: PlannedAction,
    pub errors: Vec<String>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum AiClaimResult {
    Claimed { usage_id: String },
    Refused { reason: AiClaimRefusal },
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AiClaimRefusal {
    Disabled,
    DailyLimit,
}

#[derive(Debug, Clone)]
pub struct AiUsageFinish {
    pub input_tokens: u64,
    pub output_tokens: u64,
    pub cost_micro_usd: u64,
    pub outcome: String,
}

#[async_trait]
pub trait SupabaseGateway: Send + Sync {
    async fn authenticate_user(&self, jwt: &str) -> Result<Option<CurrentUser>, AppError>;
    async fn list_records(&self, jwt: &str) -> Result<Vec<RecordRow>, AppError>;
    async fn list_member_careers(
        &self,
        jwt: &str,
    ) -> Result<HashMap<String, MemberCareer>, AppError>;
    async fn list_learning_items(&self, jwt: &str) -> Result<Vec<LearningRow>, AppError>;
    async fn list_certificates(&self, jwt: &str) -> Result<Vec<CertificateRow>, AppError>;
    async fn list_courses(&self, jwt: &str) -> Result<Vec<CourseRow>, AppError>;
    async fn load_import_lookups(&self, jwt: &str) -> Result<ImportLookups, AppError>;
    async fn create_import_batch(
        &self,
        jwt: &str,
        payload: NewImportBatch,
    ) -> Result<String, AppError>;
    async fn insert_import_rows(&self, jwt: &str, rows: &[NewImportRow]) -> Result<(), AppError>;
    async fn cleanup_import_batch(&self, jwt: &str, batch_id: &str) -> Result<(), AppError>;
    async fn get_member_code(&self, jwt: &str, member_id: &str)
        -> Result<Option<String>, AppError>;
    /// `training_records` row (member_id, evidence_path) as the user's RLS lets them see it.
    async fn get_record_evidence_path(
        &self,
        jwt: &str,
        record_id: &str,
    ) -> Result<Option<EvidenceRef>, AppError>;
    /// `member_skills` row (member_id, evidence_path) as the user's RLS lets them see it.
    async fn get_skill_evidence(
        &self,
        jwt: &str,
        member_skill_id: &str,
    ) -> Result<Option<EvidenceRef>, AppError>;
    async fn create_signed_storage_url(
        &self,
        jwt: &str,
        bucket: &str,
        path: &str,
        expires_in_sec: u64,
    ) -> Result<String, AppError>;

    // Service-role operations
    async fn claim_ai_call(
        &self,
        feature: &str,
        member_code: &str,
    ) -> Result<AiClaimResult, AppError>;
    async fn finish_ai_call(&self, usage_id: &str, finish: AiUsageFinish) -> Result<(), AppError>;
    async fn load_notification_snapshot(&self) -> Result<Snapshot, AppError>;
    async fn claim_notification(
        &self,
        kind: &str,
        period: &str,
        email: &str,
    ) -> Result<NotificationClaim, AppError>;
    async fn mark_notification_sent(
        &self,
        id: &str,
        attempt: i32,
        provider_id: Option<&str>,
    ) -> Result<bool, AppError>;
    async fn mark_notification_failed(
        &self,
        id: &str,
        attempt: i32,
        error: &str,
    ) -> Result<bool, AppError>;
}

pub struct HttpSupabaseGateway {
    http: reqwest::Client,
    supabase_url: String,
    anon_key: String,
    service_role_key: Option<String>,
}

impl HttpSupabaseGateway {
    pub fn new(http: reqwest::Client, config: &Config) -> Self {
        Self {
            http,
            supabase_url: config.supabase_url.trim_end_matches('/').to_string(),
            anon_key: config.supabase_anon_key.clone(),
            service_role_key: config.supabase_service_role_key.clone(),
        }
    }

    async fn get_evidence_ref(
        &self,
        jwt: &str,
        table: &str,
        id: &str,
    ) -> Result<Option<EvidenceRef>, AppError> {
        let id_filter = format!("eq.{id}");
        let rows: Vec<EvidenceRef> = self
            .get_rows(
                &self.anon_key,
                jwt,
                table,
                &[
                    ("select", "member_id,evidence_path"),
                    ("id", id_filter.as_str()),
                    ("limit", "1"),
                ],
                "evidence_lookup_failed",
                "Could not load evidence.",
            )
            .await?;
        Ok(rows.into_iter().next())
    }

    fn require_service_role_key(&self) -> Result<&str, AppError> {
        self.service_role_key.as_deref().ok_or_else(|| {
            AppError::internal(
                "service_role_not_configured",
                "Server configuration is incomplete.",
                Some("SUPABASE_SERVICE_ROLE_KEY is not configured".to_string()),
            )
        })
    }

    fn rest_headers(&self, api_key: &str, bearer: &str) -> Result<HeaderMap, AppError> {
        let mut headers = HeaderMap::new();
        headers.insert(
            "apikey",
            HeaderValue::from_str(api_key).map_err(|e| {
                AppError::internal("invalid_header", "Internal error.", Some(e.to_string()))
            })?,
        );
        headers.insert(
            AUTHORIZATION,
            HeaderValue::from_str(&format!("Bearer {bearer}")).map_err(|e| {
                AppError::internal("invalid_header", "Internal error.", Some(e.to_string()))
            })?,
        );
        Ok(headers)
    }

    async fn get_rows<T>(
        &self,
        api_key: &str,
        bearer: &str,
        table: &str,
        query: &[(&str, &str)],
        error_code: &'static str,
        error_message: &'static str,
    ) -> Result<Vec<T>, AppError>
    where
        T: for<'de> Deserialize<'de>,
    {
        let url = format!("{}/rest/v1/{table}", self.supabase_url);
        let headers = self.rest_headers(api_key, bearer)?;
        let resp = self
            .http
            .get(&url)
            .headers(headers)
            .query(query)
            .timeout(TIMEOUT_SHORT)
            .send()
            .await
            .map_err(|e| {
                AppError::internal(
                    error_code,
                    error_message,
                    Some(format!("GET {table}: {}", net_err(&e))),
                )
            })?;

        if !resp.status().is_success() {
            let status = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(AppError::internal(
                error_code,
                error_message,
                Some(format!(
                    "GET {table} -> {}",
                    postgrest_failure(status, &body)
                )),
            ));
        }

        resp.json::<Vec<T>>().await.map_err(|e| {
            AppError::internal(
                error_code,
                error_message,
                Some(format!("decode {table}: {}", net_err(&e))),
            )
        })
    }

    async fn patch_notification_log(
        &self,
        id: &str,
        attempt: i32,
        body: &Value,
        error_code: &'static str,
    ) -> Result<bool, AppError> {
        let srk = self.require_service_role_key()?;
        let url = format!("{}/rest/v1/notification_log", self.supabase_url);
        let mut headers = self.rest_headers(srk, srk)?;
        headers.insert("Prefer", HeaderValue::from_static("return=representation"));

        let id_filter = format!("eq.{id}");
        let attempt_filter = format!("eq.{attempt}");
        let resp = self
            .http
            .patch(&url)
            .headers(headers)
            .query(&[
                ("id", id_filter.as_str()),
                ("status", "eq.pending"),
                ("attempts", attempt_filter.as_str()),
                ("select", "id"),
            ])
            .timeout(TIMEOUT_MEDIUM)
            .json(body)
            .send()
            .await
            .map_err(|e| {
                AppError::internal(
                    error_code,
                    "Notification update failed.",
                    Some(net_err(&e).to_string()),
                )
            })?;

        if !resp.status().is_success() {
            let status = resp.status();
            return Err(AppError::internal(
                error_code,
                "Notification update failed.",
                Some(format!("PATCH notification_log -> HTTP {status}")),
            ));
        }

        let rows: Vec<Value> = resp.json().await.map_err(|e| {
            AppError::internal(
                error_code,
                "Notification update failed.",
                Some(format!("decode notification_log: {}", net_err(&e))),
            )
        })?;
        Ok(rows.len() == 1)
    }

    /// Paginates PostgREST using `Range: from-to` (`page_size = 500`, `max_rows = 20_000`).
    /// Fails closed if row `20_000` exists so an export/plan never silently truncates.
    async fn fetch_all_rows<T>(
        &self,
        api_key: &str,
        bearer: &str,
        table: &str,
        query: &[(&str, &str)],
    ) -> Result<Vec<T>, AppError>
    where
        T: for<'de> Deserialize<'de>,
    {
        let mut all = Vec::new();
        let mut from = 0usize;
        let url = format!("{}/rest/v1/{table}", self.supabase_url);

        loop {
            let to = from + PAGE_SIZE - 1;
            let mut headers = self.rest_headers(api_key, bearer)?;
            headers.insert("Range-Unit", HeaderValue::from_static("items"));
            headers.insert(
                "Range",
                HeaderValue::from_str(&format!("{from}-{to}")).map_err(|e| {
                    AppError::internal("invalid_header", "Internal error.", Some(e.to_string()))
                })?,
            );

            let resp = self
                .http
                .get(&url)
                .headers(headers)
                .query(query)
                .timeout(TIMEOUT_QUERY)
                .send()
                .await
                .map_err(|e| {
                    AppError::internal(
                        "supabase_request_failed",
                        "Could not load data from database.",
                        Some(format!("GET {table}: {}", net_err(&e))),
                    )
                })?;

            // PostgREST returns 416 when a subsequent page starts at exact total row count.
            if resp.status() == StatusCode::RANGE_NOT_SATISFIABLE && from > 0 {
                break;
            }

            if !resp.status().is_success() {
                let status = resp.status();
                let body = resp.text().await.unwrap_or_default();
                return Err(AppError::internal(
                    "supabase_query_failed",
                    "Could not load data from database.",
                    Some(format!(
                        "GET {table} -> {}",
                        postgrest_failure(status, &body)
                    )),
                ));
            }

            let batch: Vec<T> = resp.json().await.map_err(|e| {
                AppError::internal(
                    "supabase_decode_failed",
                    "Could not load data from database.",
                    Some(format!("decode {table}: {}", net_err(&e))),
                )
            })?;

            let count = batch.len();
            all.extend(batch);

            if all.len() >= MAX_ROWS && count == PAGE_SIZE {
                self.verify_not_truncated(api_key, bearer, table, &url, query)
                    .await?;
                break;
            }

            if count < PAGE_SIZE {
                break;
            }
            from += PAGE_SIZE;
        }

        Ok(all)
    }

    async fn verify_not_truncated(
        &self,
        api_key: &str,
        bearer: &str,
        table: &str,
        url: &str,
        query: &[(&str, &str)],
    ) -> Result<(), AppError> {
        let mut probe_headers = self.rest_headers(api_key, bearer)?;
        probe_headers.insert("Range-Unit", HeaderValue::from_static("items"));
        probe_headers.insert(
            "Range",
            HeaderValue::from_str(&format!("{MAX_ROWS}-{MAX_ROWS}")).map_err(|e| {
                AppError::internal("invalid_header", "Internal error.", Some(e.to_string()))
            })?,
        );
        let probe = self
            .http
            .get(url)
            .headers(probe_headers)
            .query(query)
            .timeout(TIMEOUT_MEDIUM)
            .send()
            .await
            .map_err(|e| {
                AppError::internal(
                    "supabase_request_failed",
                    "Could not load data from database.",
                    Some(net_err(&e).to_string()),
                )
            })?;

        if probe.status() == StatusCode::RANGE_NOT_SATISFIABLE {
            return Ok(());
        }
        if !probe.status().is_success() {
            let status = probe.status();
            let body = probe.text().await.unwrap_or_default();
            return Err(AppError::internal(
                "supabase_query_failed",
                "Could not load data from database.",
                Some(format!(
                    "probe {table} -> {}",
                    postgrest_failure(status, &body)
                )),
            ));
        }

        let extra: Vec<Value> = probe.json().await.map_err(|e| {
            AppError::internal(
                "supabase_decode_failed",
                "Could not load data from database.",
                Some(format!("probe decode {table}: {}", net_err(&e))),
            )
        })?;
        if !extra.is_empty() {
            return Err(AppError::internal(
                "row_limit_exceeded",
                "Data set exceeds the maximum supported row limit.",
                Some(format!("{table} exceeded {MAX_ROWS} rows")),
            ));
        }
        Ok(())
    }

    async fn rpc_post<T>(
        &self,
        api_key: &str,
        bearer: &str,
        fn_name: &str,
        body: &Value,
    ) -> Result<T, AppError>
    where
        T: for<'de> Deserialize<'de>,
    {
        let url = format!("{}/rest/v1/rpc/{fn_name}", self.supabase_url);
        let headers = self.rest_headers(api_key, bearer)?;
        let resp = self
            .http
            .post(&url)
            .headers(headers)
            .timeout(TIMEOUT_WRITE)
            .json(body)
            .send()
            .await
            .map_err(|e| {
                AppError::internal(
                    "supabase_rpc_failed",
                    "Database operation failed.",
                    Some(format!("RPC {fn_name}: {}", net_err(&e))),
                )
            })?;

        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(AppError::internal(
                "supabase_rpc_failed",
                "Database operation failed.",
                Some(format!(
                    "RPC {fn_name} -> {}",
                    postgrest_failure(status, &text)
                )),
            ));
        }

        resp.json::<T>().await.map_err(|e| {
            AppError::internal(
                "supabase_decode_failed",
                "Database operation failed.",
                Some(format!("RPC {fn_name} decode: {}", net_err(&e))),
            )
        })
    }
}

/// Error text that is safe to log: transport failures keep their kind only (reqwest messages embed the URL,
/// decode errors can embed field values).
fn net_err(e: &reqwest::Error) -> &'static str {
    if e.is_timeout() {
        "timeout"
    } else if e.is_connect() {
        "connect"
    } else if e.is_decode() {
        "decode"
    } else if e.is_body() {
        "body"
    } else {
        "request"
    }
}

/// Logs a PostgREST failure as status + SQLSTATE-style `code` only. `message`/`details`/`hint` are dropped:
/// Postgres "Failing row contains (...)" text can carry names and e-mail addresses (R-29).
fn postgrest_failure(status: StatusCode, body: &str) -> String {
    let code = serde_json::from_str::<Value>(body)
        .ok()
        .and_then(|v| v.get("code").and_then(Value::as_str).map(str::to_string))
        .filter(|c| c.len() <= 10 && c.chars().all(|ch| ch.is_ascii_alphanumeric()))
        .unwrap_or_else(|| "-".to_string());
    format!("HTTP {status} code={code}")
}

/// Builds a properly percent-encoded Supabase Storage sign URL.
/// Rejects empty, `.` and `..` segments instead of letting the url crate normalise them.
pub fn build_storage_sign_url(
    supabase_url: &str,
    bucket: &str,
    path: &str,
) -> Result<String, AppError> {
    if path
        .split('/')
        .any(|s| s.is_empty() || s == "." || s == ".." || s.contains('\\'))
    {
        return Err(AppError::not_found(
            "evidence_not_found",
            "Evidence not found.",
        ));
    }
    let mut url = Url::parse(supabase_url).map_err(|e| {
        AppError::internal(
            "storage_sign_failed",
            "Could not sign evidence URL.",
            Some(format!("invalid supabase_url: {e}")),
        )
    })?;
    {
        let mut segments = url.path_segments_mut().map_err(|_| {
            AppError::internal(
                "storage_sign_failed",
                "Could not sign evidence URL.",
                Some("supabase_url cannot be a base URL".to_string()),
            )
        })?;
        segments.pop_if_empty();
        segments.push("storage");
        segments.push("v1");
        segments.push("object");
        segments.push("sign");
        segments.push(bucket);
        for segment in path.split('/') {
            segments.push(segment);
        }
    }
    Ok(url.into())
}

#[derive(Deserialize)]
struct AuthUserResponse {
    id: String,
    email: Option<String>,
}

#[derive(Deserialize)]
struct ProfileRow {
    role: UserRole,
    member_id: Option<String>,
}

#[derive(Deserialize)]
struct RawRecordView {
    id: Option<String>,
    member_id: Option<String>,
    member_code: Option<String>,
    member_name: Option<String>,
    member_email: Option<String>,
    team_id: Option<String>,
    team_name: Option<String>,
    certificate_id: Option<String>,
    certificate_name: Option<String>,
    certificate_kind: Option<CertificateKind>,
    course_id: Option<String>,
    course_name: Option<String>,
    cert_type_name: Option<String>,
    provider_name: Option<String>,
    validity_months: Option<i32>,
    cost: Option<f64>,
    cost_currency: Option<String>,
    est_hours: Option<i32>,
    status: Option<RecordStatus>,
    progress: Option<i32>,
    planned_exam_date: Option<String>,
    issued_date: Option<String>,
    certificate_url: Option<String>,
    evidence_path: Option<String>,
    via_company: Option<bool>,
    refund_status: Option<RefundStatus>,
    notes: Option<String>,
    expiry_date: Option<String>,
    days_to_expiry: Option<i32>,
    expiry_status: Option<String>,
    approval: Option<ApprovalState>,
    approval_note: Option<String>,
    certificate_catalogue_status: Option<CatalogueStatus>,
    renewed: Option<bool>,
}

#[derive(Deserialize)]
struct RawMemberProfileView {
    member_id: Option<String>,
    career_role_id: Option<String>,
    career_role_name: Option<String>,
    career_start: Option<String>,
    yoe_years: Option<f64>,
}

#[derive(Deserialize)]
struct RawLearningView {
    id: Option<String>,
    member_id: Option<String>,
    member_code: Option<String>,
    member_name: Option<String>,
    member_email: Option<String>,
    team_id: Option<String>,
    team_name: Option<String>,
    course_id: Option<String>,
    course_name: Option<String>,
    provider_name: Option<String>,
    course_catalogue_status: Option<CatalogueStatus>,
    target_certificate_id: Option<String>,
    target_certificate_name: Option<String>,
    status: Option<RecordStatus>,
    progress: Option<i32>,
    planned_date: Option<String>,
    finished_date: Option<String>,
    notes: Option<String>,
    is_self_study: Option<bool>,
}

#[derive(Deserialize)]
struct NestedName {
    name: String,
}

#[derive(Deserialize)]
struct RawCertificate {
    id: String,
    name: String,
    kind: CertificateKind,
    cert_type_id: Option<String>,
    provider_id: Option<String>,
    proposed_provider: Option<String>,
    proposal_reason: Option<String>,
    catalogue_status: Option<CatalogueStatus>,
    level: Option<String>,
    validity_months: Option<i32>,
    url: Option<String>,
    course_id: Option<String>,
    cert_types: Option<NestedName>,
    providers: Option<NestedName>,
    granting: Option<NestedName>,
}

#[derive(Deserialize)]
struct RawCourse {
    id: String,
    name: String,
    provider_id: Option<String>,
    refundable: bool,
    cost: Option<f64>,
    cost_currency: Option<String>,
    est_hours: Option<i32>,
    url: Option<String>,
    refund_conditions: Option<String>,
    prepares_for_id: Option<String>,
    catalogue_status: CatalogueStatus,
    proposed_provider: Option<String>,
    providers: Option<NestedName>,
    prepares_for: Option<NestedName>,
    grants: Option<NestedName>,
}

#[derive(Deserialize)]
struct RawMemberLookup {
    id: String,
    email: String,
    full_name: String,
    team_id: Option<String>,
    is_active: bool,
}

#[derive(Deserialize)]
struct RawNamed {
    id: String,
    name: String,
}

#[derive(Deserialize)]
struct RawCertLookup {
    id: String,
    name: String,
    provider_id: Option<String>,
    cert_type_id: Option<String>,
    validity_months: Option<i32>,
    course_id: Option<String>,
}

#[derive(Deserialize)]
struct RawCourseLookup {
    id: String,
    name: String,
    prepares_for_id: Option<String>,
    cost: Option<f64>,
    cost_currency: Option<String>,
    est_hours: Option<i32>,
}

#[derive(Deserialize)]
struct RawTrainingRecordLookup {
    id: String,
    member_id: String,
    certificate_id: String,
    course_id: Option<String>,
    status: RecordStatus,
    progress: i32,
    planned_exam_date: Option<String>,
    issued_date: Option<String>,
    certificate_url: Option<String>,
    via_company: bool,
    refund_status: RefundStatus,
    notes: Option<String>,
}

#[derive(Deserialize)]
struct RawLearningLookup {
    id: String,
    member_id: String,
    course_id: Option<String>,
    target_certificate_id: Option<String>,
    status: RecordStatus,
    progress: i32,
    planned_date: Option<String>,
    finished_date: Option<String>,
    notes: Option<String>,
}

#[derive(Deserialize)]
struct RawClaimAiRow {
    usage_id: Option<String>,
    refusal: Option<String>,
}

#[derive(Deserialize)]
struct RawNotificationStaff {
    user_id: String,
    email: String,
    role: UserRole,
    member_id: Option<String>,
    team_ids: Vec<String>,
}

#[derive(Deserialize)]
struct RawSnapshotMember {
    id: String,
    code: String,
    full_name: String,
    email: String,
    team_id: Option<String>,
    is_active: bool,
}

#[derive(Deserialize)]
struct RawSnapshotRecord {
    id: Option<String>,
    member_id: Option<String>,
    status: Option<RecordStatus>,
    approval: Option<ApprovalState>,
    renewed: Option<bool>,
    certificate_name: Option<String>,
    issued_date: Option<String>,
    expiry_date: Option<String>,
    days_to_expiry: Option<i32>,
    expiry_status: Option<String>,
}

#[derive(Deserialize)]
struct RawSnapshotLearning {
    id: Option<String>,
    member_id: Option<String>,
    status: Option<RecordStatus>,
    target_certificate_name: Option<String>,
    course_name: Option<String>,
}

#[derive(Deserialize)]
struct RawClaimNotification {
    claimed: bool,
    log_id: Option<String>,
    log_attempts: Option<i32>,
    log_status: Option<String>,
}

#[async_trait]
impl SupabaseGateway for HttpSupabaseGateway {
    async fn authenticate_user(&self, jwt: &str) -> Result<Option<CurrentUser>, AppError> {
        let auth_url = format!("{}/auth/v1/user", self.supabase_url);
        let headers = self.rest_headers(&self.anon_key, jwt)?;
        let resp = self
            .http
            .get(&auth_url)
            .headers(headers)
            .timeout(TIMEOUT_SHORT)
            .send()
            .await
            .map_err(|e| {
                AppError::internal(
                    "auth_service_error",
                    "Could not verify session.",
                    Some(format!("GET /auth/v1/user: {}", net_err(&e))),
                )
            })?;

        if resp.status() == StatusCode::UNAUTHORIZED || resp.status() == StatusCode::FORBIDDEN {
            return Ok(None);
        }
        if !resp.status().is_success() {
            let status = resp.status();
            return Err(AppError::internal(
                "auth_service_error",
                "Could not verify session.",
                Some(format!("GET /auth/v1/user -> HTTP {status}")),
            ));
        }

        let auth_user: AuthUserResponse = resp.json().await.map_err(|e| {
            AppError::internal(
                "auth_decode_error",
                "Could not verify session.",
                Some(net_err(&e).to_string()),
            )
        })?;

        let user_id_filter = format!("eq.{}", auth_user.id);
        let profiles: Vec<ProfileRow> = self
            .get_rows(
                &self.anon_key,
                jwt,
                "profiles",
                &[
                    ("select", "role,member_id"),
                    ("user_id", user_id_filter.as_str()),
                    ("limit", "1"),
                ],
                "profile_lookup_failed",
                "Could not load user profile.",
            )
            .await?;

        let profile = profiles.into_iter().next();

        Ok(Some(CurrentUser {
            id: auth_user.id,
            email: auth_user.email.unwrap_or_default(),
            role: profile.as_ref().map(|p| p.role).unwrap_or(UserRole::Member),
            member_id: profile.and_then(|p| p.member_id),
            access_token: jwt.to_string(),
        }))
    }

    async fn list_records(&self, jwt: &str) -> Result<Vec<RecordRow>, AppError> {
        const SELECT: &str = "id,member_id,member_code,member_name,member_email,team_id,team_name,certificate_id,certificate_name,certificate_kind,course_id,course_name,cert_type_name,provider_name,validity_months,cost,cost_currency,est_hours,status,progress,planned_exam_date,issued_date,certificate_url,evidence_path,via_company,refund_status,notes,expiry_date,days_to_expiry,expiry_status,approval,approval_note,certificate_catalogue_status,renewed";
        let rows: Vec<RawRecordView> = self
            .fetch_all_rows(
                &self.anon_key,
                jwt,
                "v_training_records",
                &[
                    ("select", SELECT),
                    ("order", "member_name.asc,certificate_name.asc,id.asc"),
                ],
            )
            .await?;

        let mut out = Vec::with_capacity(rows.len());
        for r in rows {
            let (Some(id), Some(member_id), Some(certificate_id), Some(status)) =
                (r.id, r.member_id, r.certificate_id, r.status)
            else {
                continue;
            };
            let certificate_kind = r.certificate_kind.ok_or_else(|| {
                AppError::internal(
                    "broken_view_join",
                    "Could not export the data. Try again.",
                    Some("certificate_kind missing in v_training_records".to_string()),
                )
            })?;
            out.push(RecordRow {
                id,
                member_id,
                member_code: r.member_code.unwrap_or_default(),
                member_name: r.member_name.unwrap_or_default(),
                member_email: r.member_email.unwrap_or_default(),
                team_id: r.team_id,
                team_name: r.team_name,
                certificate_id,
                certificate_name: r.certificate_name.unwrap_or_default(),
                certificate_kind,
                course_id: r.course_id,
                course_name: r.course_name,
                cert_type_name: r.cert_type_name,
                provider_name: r.provider_name,
                validity_months: r.validity_months,
                cost: r.cost,
                cost_currency: Currency::from_db(r.cost_currency.as_deref()),
                est_hours: r.est_hours,
                status,
                progress: r.progress.unwrap_or(0),
                planned_exam_date: r.planned_exam_date,
                issued_date: r.issued_date,
                certificate_url: r.certificate_url,
                has_evidence: r.evidence_path.is_some(),
                via_company: r.via_company.unwrap_or(false),
                refund_status: r.refund_status.unwrap_or(RefundStatus::NA),
                notes: r.notes,
                expiry_date: r.expiry_date,
                days_to_expiry: r.days_to_expiry,
                expiry_status: r.expiry_status,
                approval: r.approval,
                approval_note: r.approval_note,
                certificate_catalogue_status: r.certificate_catalogue_status,
                renewed: r.renewed.unwrap_or(false),
            });
        }
        Ok(out)
    }

    async fn list_member_careers(
        &self,
        jwt: &str,
    ) -> Result<HashMap<String, MemberCareer>, AppError> {
        let rows: Vec<RawMemberProfileView> = self
            .fetch_all_rows(
                &self.anon_key,
                jwt,
                "v_member_profiles",
                &[
                    (
                        "select",
                        "member_id,career_role_id,career_role_name,career_start,yoe_years",
                    ),
                    ("order", "member_id.asc"),
                ],
            )
            .await?;

        let mut map = HashMap::with_capacity(rows.len());
        for row in rows {
            if let Some(member_id) = row.member_id {
                map.insert(
                    member_id,
                    MemberCareer {
                        career_role_id: row.career_role_id,
                        career_role_name: row.career_role_name,
                        career_start: row.career_start,
                        yoe_years: row.yoe_years,
                    },
                );
            }
        }
        Ok(map)
    }

    async fn list_learning_items(&self, jwt: &str) -> Result<Vec<LearningRow>, AppError> {
        const SELECT: &str = "id,member_id,member_code,member_name,member_email,team_id,team_name,course_id,course_name,provider_name,course_catalogue_status,target_certificate_id,target_certificate_name,status,progress,planned_date,finished_date,notes,is_self_study";
        let rows: Vec<RawLearningView> = self
            .fetch_all_rows(
                &self.anon_key,
                jwt,
                "v_learning_items",
                &[("select", SELECT), ("order", "created_at.desc,id.asc")],
            )
            .await?;

        let mut out = Vec::with_capacity(rows.len());
        for row in rows {
            let (Some(id), Some(member_id), Some(status)) = (row.id, row.member_id, row.status)
            else {
                continue;
            };
            let is_self_study = row.is_self_study.unwrap_or(row.course_id.is_none());
            out.push(LearningRow {
                id,
                member_id,
                member_code: row.member_code.unwrap_or_default(),
                member_name: row.member_name.unwrap_or_default(),
                member_email: row.member_email.unwrap_or_default(),
                team_id: row.team_id,
                team_name: row.team_name,
                course_id: row.course_id,
                course_name: row.course_name,
                provider_name: row.provider_name,
                course_catalogue_status: row.course_catalogue_status,
                target_certificate_id: row.target_certificate_id,
                target_certificate_name: row.target_certificate_name,
                status,
                progress: row.progress.unwrap_or(0),
                planned_date: row.planned_date,
                finished_date: row.finished_date,
                notes: row.notes,
                is_self_study,
            });
        }
        Ok(out)
    }

    async fn list_certificates(&self, jwt: &str) -> Result<Vec<CertificateRow>, AppError> {
        const SELECT: &str = "id,name,kind,cert_type_id,provider_id,proposed_provider,proposal_reason,catalogue_status,level,validity_months,url,course_id,cert_types(name),providers(name),granting:courses!certificates_course_id_fkey(name)";
        let rows: Vec<RawCertificate> = self
            .fetch_all_rows(
                &self.anon_key,
                jwt,
                "certificates",
                &[("select", SELECT), ("order", "name.asc,id.asc")],
            )
            .await?;

        Ok(rows
            .into_iter()
            .map(|r| CertificateRow {
                id: r.id,
                name: r.name,
                kind: r.kind,
                cert_type_id: r.cert_type_id,
                cert_type_name: r
                    .cert_types
                    .map(|c| c.name)
                    .unwrap_or_else(|| "—".to_string()),
                provider_id: r.provider_id,
                provider_name: r
                    .providers
                    .map(|p| p.name)
                    .or_else(|| r.proposed_provider.clone())
                    .unwrap_or_else(|| "—".to_string()),
                level: r.level,
                validity_months: r.validity_months,
                url: r.url,
                course_id: r.course_id,
                course_name: r.granting.map(|g| g.name),
                catalogue_status: r.catalogue_status.unwrap_or(CatalogueStatus::Approved),
                proposed_provider: r.proposed_provider,
                proposal_reason: r.proposal_reason,
            })
            .collect())
    }

    async fn list_courses(&self, jwt: &str) -> Result<Vec<CourseRow>, AppError> {
        const SELECT: &str = "id,name,provider_id,refundable,cost,cost_currency,est_hours,url,refund_conditions,prepares_for_id,catalogue_status,proposed_provider,providers(name),prepares_for:certificates!courses_prepares_for_id_fkey(name),grants:certificates!certificates_course_id_fkey(name)";
        let rows: Vec<RawCourse> = self
            .fetch_all_rows(
                &self.anon_key,
                jwt,
                "courses",
                &[("select", SELECT), ("order", "name.asc,id.asc")],
            )
            .await?;

        Ok(rows
            .into_iter()
            .map(|r| CourseRow {
                id: r.id,
                name: r.name,
                provider_id: r.provider_id,
                provider_name: r
                    .providers
                    .map(|p| p.name)
                    .or(r.proposed_provider)
                    .unwrap_or_else(|| "—".to_string()),
                prepares_for_id: r.prepares_for_id,
                prepares_for_name: r.prepares_for.map(|p| p.name),
                grants_certificate_name: r.grants.map(|g| g.name),
                refundable: r.refundable,
                cost: r.cost,
                cost_currency: Currency::from_db(r.cost_currency.as_deref()),
                est_hours: r.est_hours,
                url: r.url,
                refund_conditions: r.refund_conditions,
                catalogue_status: r.catalogue_status,
            })
            .collect())
    }

    async fn load_import_lookups(&self, jwt: &str) -> Result<ImportLookups, AppError> {
        let (members_r, teams_r, providers_r, cert_types_r, certs_r, courses_r, records_r, learning_r) = tokio::try_join!(
            self.fetch_all_rows::<RawMemberLookup>(
                &self.anon_key,
                jwt,
                "members",
                &[
                    ("select", "id,email,full_name,team_id,is_active"),
                    ("order", "email.asc,id.asc")
                ]
            ),
            self.fetch_all_rows::<RawNamed>(
                &self.anon_key,
                jwt,
                "teams",
                &[("select", "id,name"), ("order", "name.asc,id.asc")]
            ),
            self.fetch_all_rows::<RawNamed>(
                &self.anon_key,
                jwt,
                "providers",
                &[("select", "id,name"), ("order", "name.asc,id.asc")]
            ),
            self.fetch_all_rows::<RawNamed>(
                &self.anon_key,
                jwt,
                "cert_types",
                &[("select", "id,name"), ("order", "name.asc,id.asc")]
            ),
            self.fetch_all_rows::<RawCertLookup>(
                &self.anon_key,
                jwt,
                "certificates",
                &[
                    ("select", "id,name,provider_id,cert_type_id,validity_months,course_id"),
                    ("order", "name.asc,id.asc")
                ]
            ),
            self.fetch_all_rows::<RawCourseLookup>(
                &self.anon_key,
                jwt,
                "courses",
                &[
                    ("select", "id,name,prepares_for_id,cost,cost_currency,est_hours"),
                    ("order", "id.asc")
                ]
            ),
            self.fetch_all_rows::<RawTrainingRecordLookup>(
                &self.anon_key,
                jwt,
                "training_records",
                &[
                    (
                        "select",
                        "id,member_id,certificate_id,course_id,status,progress,planned_exam_date,issued_date,certificate_url,via_company,refund_status,notes"
                    ),
                    ("order", "member_id.asc,certificate_id.asc,id.asc")
                ]
            ),
            self.fetch_all_rows::<RawLearningLookup>(
                &self.anon_key,
                jwt,
                "learning_items",
                &[
                    (
                        "select",
                        "id,member_id,course_id,target_certificate_id,status,progress,planned_date,finished_date,notes"
                    ),
                    ("status", "neq.done"),
                    ("order", "id.asc")
                ]
            )
        )?;

        let chosen_course = choose_preparing_courses(&courses_r, &certs_r);

        let granted_by_course: HashMap<&str, &str> = certs_r
            .iter()
            .filter_map(|c| c.course_id.as_deref().map(|cid| (cid, c.id.as_str())))
            .collect();

        let certificates = certs_r
            .iter()
            .map(|c| {
                let course = chosen_course.get(c.id.as_str()).copied();
                LookupCertificate {
                    id: c.id.clone(),
                    name: c.name.clone(),
                    provider_id: c.provider_id.clone(),
                    cert_type_id: c.cert_type_id.clone(),
                    validity_months: c.validity_months,
                    cost: course.and_then(|co| co.cost),
                    cost_currency: course
                        .and_then(|co| Currency::from_db(co.cost_currency.as_deref())),
                    est_hours: course.and_then(|co| co.est_hours),
                    grants_course_id: c.course_id.clone(),
                }
            })
            .collect();

        let study_courses = courses_r
            .iter()
            .map(|c| LookupStudyCourse {
                id: c.id.clone(),
                name: c.name.clone(),
                prepares_for_id: c.prepares_for_id.clone(),
                grants_id: granted_by_course
                    .get(c.id.as_str())
                    .map(|s| (*s).to_string()),
                cost: c.cost,
                cost_currency: Currency::from_db(c.cost_currency.as_deref()),
                est_hours: c.est_hours,
            })
            .collect();

        Ok(ImportLookups {
            members: members_r
                .into_iter()
                .map(|m| LookupMember {
                    id: m.id,
                    email: m.email.to_lowercase(),
                    full_name: m.full_name,
                    team_id: m.team_id,
                    is_active: m.is_active,
                })
                .collect(),
            teams: teams_r
                .into_iter()
                .map(|t| LookupNamed {
                    id: t.id,
                    name: t.name,
                })
                .collect(),
            providers: providers_r
                .into_iter()
                .map(|p| LookupNamed {
                    id: p.id,
                    name: p.name,
                })
                .collect(),
            cert_types: cert_types_r
                .into_iter()
                .map(|ct| LookupNamed {
                    id: ct.id,
                    name: ct.name,
                })
                .collect(),
            certificates,
            study_courses,
            records: records_r
                .into_iter()
                .map(|r| ExistingRecord {
                    id: r.id,
                    member_id: r.member_id,
                    certificate_id: r.certificate_id,
                    course_id: r.course_id,
                    status: r.status,
                    progress: r.progress,
                    planned_exam_date: r.planned_exam_date,
                    issued_date: r.issued_date,
                    certificate_url: r.certificate_url,
                    via_company: r.via_company,
                    refund_status: r.refund_status,
                    notes: r.notes,
                })
                .collect(),
            learning_items: learning_r
                .into_iter()
                .map(|li| ExistingLearningItem {
                    id: li.id,
                    member_id: li.member_id,
                    course_id: li.course_id,
                    target_certificate_id: li.target_certificate_id,
                    status: li.status,
                    progress: li.progress,
                    planned_date: li.planned_date,
                    finished_date: li.finished_date,
                    notes: li.notes,
                })
                .collect(),
        })
    }

    async fn create_import_batch(
        &self,
        jwt: &str,
        payload: NewImportBatch,
    ) -> Result<String, AppError> {
        let url = format!("{}/rest/v1/import_batches", self.supabase_url);
        let mut headers = self.rest_headers(&self.anon_key, jwt)?;
        headers.insert("Prefer", HeaderValue::from_static("return=representation"));

        let resp = self
            .http
            .post(&url)
            .headers(headers)
            .query(&[("select", "id")])
            .timeout(TIMEOUT_WRITE)
            .json(&payload)
            .send()
            .await
            .map_err(|e| {
                AppError::internal(
                    "import_batch_create_failed",
                    "Could not create the import batch. Try again.",
                    Some(net_err(&e).to_string()),
                )
            })?;

        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(AppError::internal(
                "import_batch_create_failed",
                "Could not create the import batch. Try again.",
                Some(format!(
                    "POST import_batches -> {}",
                    postgrest_failure(status, &text)
                )),
            ));
        }

        #[derive(Deserialize)]
        struct IdRow {
            id: String,
        }
        let rows: Vec<IdRow> = resp.json().await.map_err(|e| {
            AppError::internal(
                "import_batch_create_failed",
                "Could not create the import batch. Try again.",
                Some(net_err(&e).to_string()),
            )
        })?;
        rows.into_iter().next().map(|r| r.id).ok_or_else(|| {
            AppError::internal(
                "import_batch_create_failed",
                "Could not create the import batch. Try again.",
                Some("insert import_batches returned empty array".to_string()),
            )
        })
    }

    async fn insert_import_rows(&self, jwt: &str, rows: &[NewImportRow]) -> Result<(), AppError> {
        if rows.is_empty() {
            return Ok(());
        }
        let url = format!("{}/rest/v1/import_rows", self.supabase_url);
        let headers = self.rest_headers(&self.anon_key, jwt)?;
        let resp = self
            .http
            .post(&url)
            .headers(headers)
            .timeout(TIMEOUT_QUERY)
            .json(rows)
            .send()
            .await
            .map_err(|e| {
                AppError::internal(
                    "import_rows_insert_failed",
                    "Could not save the checked rows. Try again.",
                    Some(net_err(&e).to_string()),
                )
            })?;
        if !resp.status().is_success() {
            let status = resp.status();
            let text = resp.text().await.unwrap_or_default();
            return Err(AppError::internal(
                "import_rows_insert_failed",
                "Could not save the checked rows. Try again.",
                Some(format!(
                    "POST import_rows -> {}",
                    postgrest_failure(status, &text)
                )),
            ));
        }
        Ok(())
    }

    async fn cleanup_import_batch(&self, jwt: &str, batch_id: &str) -> Result<(), AppError> {
        let url = format!("{}/rest/v1/import_batches", self.supabase_url);
        let id_filter = format!("eq.{batch_id}");
        if let Ok(mut headers) = self.rest_headers(&self.anon_key, jwt) {
            headers.insert("Prefer", HeaderValue::from_static("return=representation"));
            if let Ok(resp) = self
                .http
                .delete(&url)
                .headers(headers)
                .query(&[("id", id_filter.as_str()), ("select", "id")])
                .timeout(TIMEOUT_SHORT)
                .send()
                .await
            {
                if resp.status().is_success() {
                    let deleted: Vec<Value> = resp.json().await.unwrap_or_default();
                    if !deleted.is_empty() {
                        return Ok(());
                    }
                }
            }
        }

        // Fallback: mark the partial batch as discarded so commit_import can never accept it.
        if let Ok(headers) = self.rest_headers(&self.anon_key, jwt) {
            let _ = self
                .http
                .patch(&url)
                .headers(headers)
                .query(&[("id", id_filter.as_str()), ("status", "eq.parsed")])
                .timeout(TIMEOUT_SHORT)
                .json(&json!({ "status": "discarded" }))
                .send()
                .await;
        }
        Ok(())
    }

    async fn get_member_code(
        &self,
        jwt: &str,
        member_id: &str,
    ) -> Result<Option<String>, AppError> {
        #[derive(Deserialize)]
        struct CodeRow {
            code: Option<String>,
        }
        let id_filter = format!("eq.{member_id}");
        let rows: Vec<CodeRow> = self
            .get_rows(
                &self.anon_key,
                jwt,
                "members",
                &[
                    ("select", "code"),
                    ("id", id_filter.as_str()),
                    ("limit", "1"),
                ],
                "member_lookup_failed",
                "Could not load member.",
            )
            .await?;
        Ok(rows.into_iter().next().and_then(|r| r.code))
    }

    async fn get_record_evidence_path(
        &self,
        jwt: &str,
        record_id: &str,
    ) -> Result<Option<EvidenceRef>, AppError> {
        self.get_evidence_ref(jwt, "training_records", record_id)
            .await
    }

    async fn get_skill_evidence(
        &self,
        jwt: &str,
        member_skill_id: &str,
    ) -> Result<Option<EvidenceRef>, AppError> {
        self.get_evidence_ref(jwt, "member_skills", member_skill_id)
            .await
    }

    async fn create_signed_storage_url(
        &self,
        jwt: &str,
        bucket: &str,
        path: &str,
        expires_in_sec: u64,
    ) -> Result<String, AppError> {
        let url = build_storage_sign_url(&self.supabase_url, bucket, path)?;
        let mut headers = self.rest_headers(&self.anon_key, jwt)?;
        headers.insert(CONTENT_TYPE, HeaderValue::from_static("application/json"));

        let resp = self
            .http
            .post(&url)
            .headers(headers)
            .timeout(TIMEOUT_MEDIUM)
            .json(&json!({ "expiresIn": expires_in_sec }))
            .send()
            .await
            .map_err(|e| {
                AppError::internal(
                    "storage_sign_failed",
                    "Could not sign evidence URL.",
                    Some(net_err(&e).to_string()),
                )
            })?;

        if !resp.status().is_success() {
            return Err(AppError::not_found(
                "evidence_not_found",
                "Evidence not found.",
            ));
        }

        #[derive(Deserialize)]
        struct SignedResp {
            #[serde(rename = "signedURL")]
            signed_url_upper: Option<String>,
            #[serde(rename = "signedUrl")]
            signed_url_camel: Option<String>,
        }
        let body: SignedResp = resp.json().await.map_err(|e| {
            AppError::internal(
                "storage_sign_failed",
                "Could not sign evidence URL.",
                Some(net_err(&e).to_string()),
            )
        })?;

        let raw_url = body
            .signed_url_upper
            .or(body.signed_url_camel)
            .ok_or_else(|| {
                AppError::internal(
                    "storage_sign_failed",
                    "Could not sign evidence URL.",
                    Some("signedURL missing in storage response".to_string()),
                )
            })?;

        if raw_url.starts_with("http://") || raw_url.starts_with("https://") {
            Ok(raw_url)
        } else if raw_url.starts_with("/storage/v1") {
            Ok(format!("{}{raw_url}", self.supabase_url))
        } else {
            let sep = if raw_url.starts_with('/') { "" } else { "/" };
            Ok(format!("{}/storage/v1{sep}{raw_url}", self.supabase_url))
        }
    }

    async fn claim_ai_call(
        &self,
        feature: &str,
        member_code: &str,
    ) -> Result<AiClaimResult, AppError> {
        let Ok(srk) = self.require_service_role_key() else {
            return Ok(AiClaimResult::Refused {
                reason: AiClaimRefusal::Disabled,
            });
        };
        let rows: Result<Vec<RawClaimAiRow>, AppError> = self
            .rpc_post(
                srk,
                srk,
                "claim_ai_call",
                &json!({ "p_feature": feature, "p_member_code": member_code }),
            )
            .await;

        let Ok(rows) = rows else {
            return Ok(AiClaimResult::Refused {
                reason: AiClaimRefusal::Disabled,
            });
        };

        let Some(row) = rows.into_iter().next() else {
            return Ok(AiClaimResult::Refused {
                reason: AiClaimRefusal::Disabled,
            });
        };

        if row.refusal.as_deref() == Some("daily_limit") {
            return Ok(AiClaimResult::Refused {
                reason: AiClaimRefusal::DailyLimit,
            });
        }
        if row.refusal.is_some() {
            return Ok(AiClaimResult::Refused {
                reason: AiClaimRefusal::Disabled,
            });
        }
        match row.usage_id {
            Some(usage_id) => Ok(AiClaimResult::Claimed { usage_id }),
            None => Ok(AiClaimResult::Refused {
                reason: AiClaimRefusal::Disabled,
            }),
        }
    }

    async fn finish_ai_call(&self, usage_id: &str, finish: AiUsageFinish) -> Result<(), AppError> {
        let Ok(srk) = self.require_service_role_key() else {
            return Ok(());
        };
        let url = format!("{}/rest/v1/rpc/finish_ai_call", self.supabase_url);
        if let Ok(headers) = self.rest_headers(srk, srk) {
            match self
                .http
                .post(&url)
                .headers(headers)
                .timeout(TIMEOUT_SHORT)
                .json(&json!({
                    "p_id": usage_id,
                    "p_input": finish.input_tokens,
                    "p_output": finish.output_tokens,
                    "p_cost": finish.cost_micro_usd,
                    "p_outcome": finish.outcome,
                }))
                .send()
                .await
            {
                Ok(resp) if !resp.status().is_success() => {
                    tracing::error!(
                        status = resp.status().as_u16(),
                        "finish_ai_call returned non-success status"
                    );
                }
                Ok(_) => {}
                Err(err) => {
                    tracing::error!(error = %err, "finish_ai_call request failed");
                }
            }
        }
        Ok(())
    }

    async fn load_notification_snapshot(&self) -> Result<Snapshot, AppError> {
        let srk = self.require_service_role_key()?;
        let empty_body = json!({});
        let (members_r, teams_r, staff_r, records_r, learning_r) = tokio::try_join!(
            self.fetch_all_rows::<RawSnapshotMember>(
                srk,
                srk,
                "members",
                &[
                    ("select", "id,code,full_name,email,team_id,is_active"),
                    ("order", "id.asc")
                ]
            ),
            self.fetch_all_rows::<RawNamed>(
                srk,
                srk,
                "teams",
                &[("select", "id,name"), ("order", "id.asc")]
            ),
            self.rpc_post::<Vec<RawNotificationStaff>>(srk, srk, "notification_staff", &empty_body),
            self.fetch_all_rows::<RawSnapshotRecord>(
                srk,
                srk,
                "v_training_records",
                &[
                    (
                        "select",
                        "id,member_id,status,approval,renewed,certificate_name,issued_date,expiry_date,days_to_expiry,expiry_status"
                    ),
                    ("order", "id.asc")
                ]
            ),
            self.fetch_all_rows::<RawSnapshotLearning>(
                srk,
                srk,
                "v_learning_items",
                &[
                    ("select", "id,member_id,status,target_certificate_name,course_name"),
                    ("status", "neq.done"),
                    ("order", "id.asc")
                ]
            )
        )?;

        let mut records: Vec<SnapshotRecord> = records_r
            .into_iter()
            .filter_map(|r| {
                Some(SnapshotRecord {
                    id: r.id?,
                    member_id: r.member_id?,
                    status: r.status?,
                    approval: r.approval,
                    renewed: r.renewed.unwrap_or(false),
                    certificate_name: r.certificate_name.unwrap_or_default(),
                    issued_date: r.issued_date,
                    expiry_date: r.expiry_date,
                    days_to_expiry: r.days_to_expiry,
                    expiry_status: r.expiry_status.unwrap_or_else(|| "N/A".to_string()),
                })
            })
            .collect();

        for l in learning_r {
            let (Some(id), Some(member_id), Some(status)) = (l.id, l.member_id, l.status) else {
                continue;
            };
            if status == RecordStatus::Done {
                continue;
            }
            let title = l
                .target_certificate_name
                .or(l.course_name)
                .unwrap_or_else(|| DEFAULT_LEARNING_TITLE.to_string());
            records.push(SnapshotRecord {
                id,
                member_id,
                status,
                approval: None,
                renewed: false,
                certificate_name: title,
                issued_date: None,
                expiry_date: None,
                days_to_expiry: None,
                expiry_status: "N/A".to_string(),
            });
        }

        Ok(Snapshot {
            members: members_r
                .into_iter()
                .map(|m| SnapshotMember {
                    id: m.id,
                    code: m.code,
                    full_name: m.full_name,
                    email: m.email,
                    team_id: m.team_id,
                    is_active: m.is_active,
                })
                .collect(),
            teams: teams_r
                .into_iter()
                .map(|t| SnapshotTeam {
                    id: t.id,
                    name: t.name,
                })
                .collect(),
            staff: staff_r
                .into_iter()
                .map(|s| StaffUser {
                    user_id: s.user_id,
                    email: s.email,
                    role: s.role,
                    member_id: s.member_id,
                    team_ids: s.team_ids,
                })
                .collect(),
            records,
        })
    }

    async fn claim_notification(
        &self,
        kind: &str,
        period: &str,
        email: &str,
    ) -> Result<NotificationClaim, AppError> {
        let srk = self.require_service_role_key()?;
        let rows: Vec<RawClaimNotification> = self
            .rpc_post(
                srk,
                srk,
                "claim_notification",
                &json!({ "p_kind": kind, "p_period": period, "p_email": email }),
            )
            .await?;

        let row = rows.into_iter().next().ok_or_else(|| {
            AppError::internal(
                "claim_notification_empty",
                "Notification claim failed.",
                Some("claim_notification returned no row".to_string()),
            )
        })?;

        if row.claimed {
            let id = row.log_id.ok_or_else(|| {
                AppError::internal(
                    "claim_notification_invalid",
                    "Notification claim failed.",
                    Some("claimed=true without log_id".to_string()),
                )
            })?;
            Ok(NotificationClaim::Claimed {
                id,
                attempt: row.log_attempts.unwrap_or(1),
            })
        } else if row.log_status.as_deref() == Some("sent") {
            Ok(NotificationClaim::AlreadySent)
        } else {
            Ok(NotificationClaim::InFlight)
        }
    }

    async fn mark_notification_sent(
        &self,
        id: &str,
        attempt: i32,
        provider_id: Option<&str>,
    ) -> Result<bool, AppError> {
        let body = json!({
            "status": "sent",
            "sent_at": Utc::now().to_rfc3339(),
            "provider_message_id": provider_id,
            "error": Value::Null,
        });
        self.patch_notification_log(id, attempt, &body, "mark_sent_failed")
            .await
    }

    async fn mark_notification_failed(
        &self,
        id: &str,
        attempt: i32,
        error: &str,
    ) -> Result<bool, AppError> {
        let truncated: String = error.chars().take(MAX_ERROR_LENGTH).collect();
        let body = json!({
            "status": "failed",
            "error": truncated,
        });
        self.patch_notification_log(id, attempt, &body, "mark_failed_error")
            .await
    }
}

/// Picks the preferred preparing course per certificate: exact name match > has cost > first by id.
fn choose_preparing_courses<'a>(
    courses: &'a [RawCourseLookup],
    certificates: &[RawCertLookup],
) -> HashMap<&'a str, &'a RawCourseLookup> {
    let cert_names: HashMap<&str, &str> = certificates
        .iter()
        .map(|c| (c.id.as_str(), c.name.as_str()))
        .collect();

    let mut chosen: HashMap<&'a str, &'a RawCourseLookup> = HashMap::new();
    for course in courses {
        let Some(ref cert_id) = course.prepares_for_id else {
            continue;
        };
        let rank = |candidate: &RawCourseLookup| -> u8 {
            if cert_names.get(cert_id.as_str()) == Some(&candidate.name.as_str()) {
                2
            } else if candidate.cost.is_some() {
                1
            } else {
                0
            }
        };
        let should_replace = match chosen.get(cert_id.as_str()) {
            None => true,
            Some(current) => rank(course) > rank(current),
        };
        if should_replace {
            chosen.insert(cert_id.as_str(), course);
        }
    }
    chosen
}

#[cfg(test)]
mod tests {
    use super::*;
    use axum::extract::RawQuery;
    use axum::http::HeaderMap as AxumHeaderMap;
    use axum::routing::get;
    use axum::{Json, Router};
    use std::collections::HashMap;
    use tokio::net::TcpListener;

    #[test]
    fn build_storage_sign_url_percent_encodes_segments() {
        let url = build_storage_sign_url(
            "https://example.supabase.co",
            "certificates",
            "member 1/cert #2?v=1&x=100%.pdf",
        )
        .unwrap();
        assert_eq!(
            url,
            "https://example.supabase.co/storage/v1/object/sign/certificates/member%201/cert%20%232%3Fv=1&x=100%25.pdf"
        );
    }

    async fn start_stub_supabase(router: Router) -> (String, tokio::task::JoinHandle<()>) {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let handle = tokio::spawn(async move {
            let _ = axum::serve(listener, router).await;
        });
        (format!("http://{addr}"), handle)
    }

    fn gateway_for(base_url: String) -> HttpSupabaseGateway {
        let env = HashMap::from([
            ("APP_ENV".to_string(), "development".to_string()),
            ("NEXT_PUBLIC_SUPABASE_URL".to_string(), base_url),
            (
                "NEXT_PUBLIC_SUPABASE_ANON_KEY".to_string(),
                "anon-key".to_string(),
            ),
            (
                "SUPABASE_SERVICE_ROLE_KEY".to_string(),
                "service-role-key".to_string(),
            ),
        ]);
        let cfg = Config::from_map(&env).unwrap();
        HttpSupabaseGateway::new(reqwest::Client::new(), &cfg)
    }

    #[tokio::test]
    async fn authenticate_user_queries_profiles_by_user_id_and_defaults_missing_profile() {
        let router = Router::new()
            .route(
                "/auth/v1/user",
                get(|headers: AxumHeaderMap| async move {
                    let auth = headers
                        .get(AUTHORIZATION)
                        .and_then(|v| v.to_str().ok())
                        .unwrap_or("");
                    if auth == "Bearer admin-jwt" {
                        (
                            axum::http::StatusCode::OK,
                            Json(json!({ "id": "u-admin", "email": "admin@example.com" })),
                        )
                    } else {
                        (
                            axum::http::StatusCode::OK,
                            Json(json!({ "id": "u-new", "email": "new@example.com" })),
                        )
                    }
                }),
            )
            .route(
                "/rest/v1/profiles",
                get(|RawQuery(q): RawQuery| async move {
                    let query = q.unwrap_or_default();
                    assert!(
                        query.contains("user_id=eq."),
                        "expected user_id filter, got: {query}"
                    );
                    assert!(
                        !query.contains("&id=eq.") && !query.starts_with("id=eq."),
                        "must not filter profiles by non-existent id column: {query}"
                    );
                    if query.contains("user_id=eq.u-admin") {
                        Json(json!([{ "role": "admin", "member_id": "m-admin" }]))
                    } else {
                        Json(json!([]))
                    }
                }),
            );

        let (base_url, handle) = start_stub_supabase(router).await;
        let gw = gateway_for(base_url);

        let admin = gw.authenticate_user("admin-jwt").await.unwrap().unwrap();
        assert_eq!(admin.role, UserRole::Admin);
        assert_eq!(admin.member_id.as_deref(), Some("m-admin"));

        let new_user = gw.authenticate_user("new-jwt").await.unwrap().unwrap();
        assert_eq!(new_user.role, UserRole::Member);
        assert_eq!(new_user.member_id, None);

        handle.abort();
    }

    #[tokio::test]
    async fn fetch_all_rows_handles_postgrest_416_at_exact_page_boundary() {
        let router = Router::new().route(
            "/rest/v1/v_member_profiles",
            get(|headers: AxumHeaderMap| async move {
                let range = headers
                    .get("range")
                    .and_then(|v| v.to_str().ok())
                    .unwrap_or("");
                if range == "0-499" {
                    let rows: Vec<Value> = (0..PAGE_SIZE)
                        .map(|i| {
                            json!({
                                "member_id": format!("m-{i}"),
                                "career_role_id": null,
                                "career_role_name": "Engineer",
                                "career_start": null,
                                "yoe_years": 3.0
                            })
                        })
                        .collect();
                    (axum::http::StatusCode::OK, Json(Value::Array(rows)))
                } else {
                    (
                        axum::http::StatusCode::RANGE_NOT_SATISFIABLE,
                        Json(json!({ "message": "Requested range not satisfiable" })),
                    )
                }
            }),
        );

        let (base_url, handle) = start_stub_supabase(router).await;
        let gw = gateway_for(base_url);
        let careers = gw.list_member_careers("jwt").await.unwrap();
        assert_eq!(careers.len(), PAGE_SIZE);
        handle.abort();
    }

    #[tokio::test]
    async fn paginated_get_failure_detail_has_no_response_body() {
        let router = Router::new().route(
            "/rest/v1/v_member_profiles",
            get(|| async {
                (
                    axum::http::StatusCode::BAD_REQUEST,
                    Json(json!({
                        "code": "22P02",
                        "message": "Failing row contains (alice@example.com)"
                    })),
                )
            }),
        );
        let (base_url, handle) = start_stub_supabase(router).await;
        let gw = gateway_for(base_url);
        let err = gw.list_member_careers("jwt").await.unwrap_err();
        let detail = format!("{err:?}");
        assert!(detail.contains("code=22P02"), "{detail}");
        assert!(!detail.contains("alice"), "{detail}");
        handle.abort();
    }

    #[tokio::test]
    async fn evidence_lookups_select_member_and_path_and_propagate_500() {
        let router = Router::new()
            .route(
                "/rest/v1/training_records",
                get(|| async {
                    (
                        axum::http::StatusCode::INTERNAL_SERVER_ERROR,
                        Json(json!({
                            "code": "XX000",
                            "message": "Failing row contains (alice@example.com)"
                        })),
                    )
                }),
            )
            .route(
                "/rest/v1/member_skills",
                get(|RawQuery(q): RawQuery| async move {
                    let query = q.unwrap_or_default();
                    assert!(
                        query.contains("select=member_id%2Cevidence_path")
                            || query.contains("select=member_id,evidence_path"),
                        "got: {query}"
                    );
                    Json(json!([{ "member_id": "m-1", "evidence_path": "m-1/skills/ms-1/a.png" }]))
                }),
            );

        let (base_url, handle) = start_stub_supabase(router).await;
        let gw = gateway_for(base_url);

        assert!(gw.get_record_evidence_path("jwt", "rec-1").await.is_err());
        let skill = gw.get_skill_evidence("jwt", "ms-1").await.unwrap().unwrap();
        assert_eq!(skill.member_id, "m-1");
        assert_eq!(
            skill.evidence_path.as_deref(),
            Some("m-1/skills/ms-1/a.png")
        );

        handle.abort();
    }

    #[test]
    fn storage_sign_url_rejects_traversal_and_empty_segments() {
        let ok = build_storage_sign_url("https://x.supabase.co", "certificates", "m 1/r/a b.png")
            .unwrap();
        assert_eq!(
            ok,
            "https://x.supabase.co/storage/v1/object/sign/certificates/m%201/r/a%20b.png"
        );
        for bad in [
            "m-1/../m-2/a.png",
            "m-1/./a.png",
            "m-1//a.png",
            "/m-1/a.png",
            "m-1/a.png/",
            "m-1\\..\\a.png",
            "m-1/..",
        ] {
            assert!(
                build_storage_sign_url("https://x.supabase.co", "certificates", bad).is_err(),
                "{bad} must be refused"
            );
        }
    }

    #[test]
    fn postgrest_failure_logs_status_and_code_only() {
        let body = r#"{"code":"23505","message":"Failing row contains (alice@example.com)","details":"Key (email)=(alice@example.com)"}"#;
        let logged = postgrest_failure(StatusCode::CONFLICT, body);
        assert_eq!(logged, "HTTP 409 Conflict code=23505");
        assert!(!logged.contains("alice"));
        assert_eq!(
            postgrest_failure(StatusCode::BAD_GATEWAY, "<html>alice@example.com</html>"),
            "HTTP 502 Bad Gateway code=-"
        );
        assert_eq!(
            postgrest_failure(StatusCode::BAD_REQUEST, r#"{"code":"x y@z"}"#),
            "HTTP 400 Bad Request code=-"
        );
    }
}
