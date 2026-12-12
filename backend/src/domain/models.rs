use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum UserRole {
    Admin,
    Manager,
    Member,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RecordStatus {
    NotStarted,
    InProgress,
    Done,
}

impl RecordStatus {
    pub fn label(self) -> &'static str {
        match self {
            Self::Done => "Completed",
            Self::InProgress => "In progress",
            Self::NotStarted => "Not started",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ApprovalState {
    Waiting,
    Approved,
    Returned,
}

impl ApprovalState {
    pub fn label(self) -> &'static str {
        match self {
            Self::Waiting => "Waiting for approval",
            Self::Approved => "Approved",
            Self::Returned => "Returned",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum RefundStatus {
    #[serde(rename = "n_a")]
    NA,
    Pending,
    Approved,
    Rejected,
    Paid,
}

impl RefundStatus {
    pub fn label(self) -> &'static str {
        match self {
            Self::NA => "Not applicable",
            Self::Pending => "Pending",
            Self::Approved => "Approved",
            Self::Rejected => "Rejected",
            Self::Paid => "Refunded",
        }
    }

    pub fn as_db_str(self) -> &'static str {
        match self {
            Self::NA => "n_a",
            Self::Pending => "pending",
            Self::Approved => "approved",
            Self::Rejected => "rejected",
            Self::Paid => "paid",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CertificateKind {
    Exam,
    Completion,
}

impl CertificateKind {
    pub fn label(self) -> &'static str {
        match self {
            Self::Exam => "Exam certificate",
            Self::Completion => "Course certificate",
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum CatalogueStatus {
    Approved,
    Pending,
    Rejected,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum Currency {
    #[serde(rename = "VND")]
    Vnd,
    #[serde(rename = "USD")]
    Usd,
}

impl Currency {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Vnd => "VND",
            Self::Usd => "USD",
        }
    }

    pub fn from_db(value: Option<&str>) -> Option<Self> {
        match value {
            Some("VND") => Some(Self::Vnd),
            Some("USD") => Some(Self::Usd),
            _ => None,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VerificationStatus {
    Certified,
    SelfAssessed,
    PendingReview,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CurrentUser {
    pub id: String,
    pub email: String,
    pub role: UserRole,
    pub member_id: Option<String>,
    pub access_token: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecordRow {
    pub id: String,
    pub member_id: String,
    pub member_code: String,
    pub member_name: String,
    pub member_email: String,
    pub team_id: Option<String>,
    pub team_name: Option<String>,
    pub certificate_id: String,
    pub certificate_name: String,
    pub certificate_kind: CertificateKind,
    pub course_id: Option<String>,
    pub course_name: Option<String>,
    pub cert_type_name: Option<String>,
    pub provider_name: Option<String>,
    pub validity_months: Option<i32>,
    pub cost: Option<f64>,
    pub cost_currency: Option<Currency>,
    pub est_hours: Option<i32>,
    pub status: RecordStatus,
    pub progress: i32,
    pub planned_exam_date: Option<String>,
    pub issued_date: Option<String>,
    pub certificate_url: Option<String>,
    pub has_evidence: bool,
    pub via_company: bool,
    pub refund_status: RefundStatus,
    pub notes: Option<String>,
    pub expiry_date: Option<String>,
    pub days_to_expiry: Option<i32>,
    pub expiry_status: Option<String>,
    pub approval: Option<ApprovalState>,
    pub approval_note: Option<String>,
    pub certificate_catalogue_status: Option<CatalogueStatus>,
    pub renewed: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemberCareer {
    pub career_role_id: Option<String>,
    pub career_role_name: Option<String>,
    pub career_start: Option<String>,
    pub yoe_years: Option<f64>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LearningRow {
    pub id: String,
    pub member_id: String,
    pub member_code: String,
    pub member_name: String,
    pub member_email: String,
    pub team_id: Option<String>,
    pub team_name: Option<String>,
    pub course_id: Option<String>,
    pub course_name: Option<String>,
    pub provider_name: Option<String>,
    pub course_catalogue_status: Option<CatalogueStatus>,
    pub target_certificate_id: Option<String>,
    pub target_certificate_name: Option<String>,
    pub status: RecordStatus,
    pub progress: i32,
    pub planned_date: Option<String>,
    pub finished_date: Option<String>,
    pub notes: Option<String>,
    pub is_self_study: bool,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CertificateRow {
    pub id: String,
    pub name: String,
    pub kind: CertificateKind,
    pub cert_type_id: Option<String>,
    pub cert_type_name: String,
    pub provider_id: Option<String>,
    pub provider_name: String,
    pub level: Option<String>,
    pub validity_months: Option<i32>,
    pub url: Option<String>,
    pub course_id: Option<String>,
    pub course_name: Option<String>,
    pub catalogue_status: CatalogueStatus,
    pub proposed_provider: Option<String>,
    pub proposal_reason: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CourseRow {
    pub id: String,
    pub name: String,
    pub provider_id: Option<String>,
    pub provider_name: String,
    pub prepares_for_id: Option<String>,
    pub prepares_for_name: Option<String>,
    pub grants_certificate_name: Option<String>,
    pub refundable: bool,
    pub cost: Option<f64>,
    pub cost_currency: Option<Currency>,
    pub est_hours: Option<i32>,
    pub url: Option<String>,
    pub refund_conditions: Option<String>,
    pub catalogue_status: CatalogueStatus,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct MemberSkillEvidence {
    pub member_skill_id: String,
    pub member_id: String,
    pub skill_id: String,
    pub current_level: i32,
    pub verification_status: VerificationStatus,
    pub evidence_note: Option<String>,
    pub linked_certificate_id: Option<String>,
    pub linked_record_id: Option<String>,
    pub evidence_url: Option<String>,
}

/// Raw lookup result returned by `SupabaseGateway::get_skill_evidence` before signing `evidence_path`.
#[derive(Debug, Clone, PartialEq)]
pub struct SkillEvidenceLookup {
    pub member_skill_id: String,
    pub member_id: String,
    pub skill_id: String,
    pub current_level: i32,
    pub verification_status: VerificationStatus,
    pub evidence_note: Option<String>,
    pub linked_certificate_id: Option<String>,
    pub linked_record_id: Option<String>,
    pub evidence_path: Option<String>,
}

/// Returns the human-facing label for `v_training_records.expiry_status`.
pub fn expiry_status_label(raw: Option<&str>) -> &'static str {
    match raw {
        Some("Active") => "Valid",
        Some("Expiring in 60d") => "Expires in 31–60 days",
        Some("Expiring Soon") => "Expires within 30 days",
        Some("Expired") => "Expired",
        Some("No Expiry") => "No expiry",
        _ => "Not earned yet",
    }
}
