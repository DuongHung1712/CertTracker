use std::collections::HashMap;

use async_trait::async_trait;
use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::domain::import::{ImportLookups, PlannedAction, RawImportRow};
use crate::domain::models::{
    CertificateRow, CourseRow, CurrentUser, LearningRow, MemberCareer, RecordRow,
};
use crate::domain::notifications::{NotificationClaim, Snapshot};
use crate::error::AppError;

pub const EVIDENCE_BUCKET: &str = "certificates";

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
pub trait DataGateway: Send + Sync {
    async fn authenticate_user(&self, jwt: &str) -> Result<Option<CurrentUser>, AppError>;
    async fn list_records(&self, user: &CurrentUser) -> Result<Vec<RecordRow>, AppError>;
    async fn list_member_careers(
        &self,
        user: &CurrentUser,
    ) -> Result<HashMap<String, MemberCareer>, AppError>;
    async fn list_learning_items(&self, user: &CurrentUser) -> Result<Vec<LearningRow>, AppError>;
    async fn list_certificates(&self, user: &CurrentUser) -> Result<Vec<CertificateRow>, AppError>;
    async fn list_courses(&self, user: &CurrentUser) -> Result<Vec<CourseRow>, AppError>;
    async fn load_import_lookups(&self, user: &CurrentUser) -> Result<ImportLookups, AppError>;
    async fn create_import_batch(
        &self,
        user: &CurrentUser,
        payload: NewImportBatch,
    ) -> Result<String, AppError>;
    async fn insert_import_rows(
        &self,
        user: &CurrentUser,
        rows: &[NewImportRow],
    ) -> Result<(), AppError>;
    async fn cleanup_import_batch(
        &self,
        user: &CurrentUser,
        batch_id: &str,
    ) -> Result<(), AppError>;
    async fn get_member_code(
        &self,
        user: &CurrentUser,
        member_id: &str,
    ) -> Result<Option<String>, AppError>;
    /// `training_records` row (member_id, evidence_path) as the user's RLS lets them see it.
    async fn get_record_evidence_path(
        &self,
        user: &CurrentUser,
        record_id: &str,
    ) -> Result<Option<EvidenceRef>, AppError>;
    /// `member_skills` row (member_id, evidence_path) as the user's RLS lets them see it.
    async fn get_skill_evidence(
        &self,
        user: &CurrentUser,
        member_skill_id: &str,
    ) -> Result<Option<EvidenceRef>, AppError>;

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
