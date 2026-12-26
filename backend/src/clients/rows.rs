use std::collections::HashMap;

use serde::Deserialize;

use crate::clients::data::{AiClaimRefusal, AiClaimResult};
use crate::domain::import::{
    ExistingLearningItem, ExistingRecord, ImportLookups, LookupCertificate, LookupMember,
    LookupNamed, LookupStudyCourse,
};
use crate::domain::models::{
    ApprovalState, CatalogueStatus, CertificateKind, CertificateRow, CourseRow, Currency,
    LearningRow, MemberCareer, RecordRow, RecordStatus, RefundStatus, UserRole,
};
use crate::domain::notifications::{
    NotificationClaim, Snapshot, SnapshotMember, SnapshotRecord, SnapshotTeam, StaffUser,
};
use crate::error::AppError;

const DEFAULT_LEARNING_TITLE: &str = "Self-study";

#[derive(Deserialize)]
pub(crate) struct RawRecordView {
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
pub(crate) struct RawMemberProfileView {
    member_id: Option<String>,
    career_role_id: Option<String>,
    career_role_name: Option<String>,
    career_start: Option<String>,
    yoe_years: Option<f64>,
}

#[derive(Deserialize)]
pub(crate) struct RawLearningView {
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
pub(crate) struct RawCertificate {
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
pub(crate) struct RawCourse {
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
pub(crate) struct RawMemberLookup {
    id: String,
    email: String,
    full_name: String,
    team_id: Option<String>,
    is_active: bool,
}

#[derive(Deserialize)]
pub(crate) struct RawNamed {
    id: String,
    name: String,
}

#[derive(Deserialize)]
pub(crate) struct RawCertLookup {
    id: String,
    name: String,
    provider_id: Option<String>,
    cert_type_id: Option<String>,
    validity_months: Option<i32>,
    course_id: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct RawCourseLookup {
    id: String,
    name: String,
    prepares_for_id: Option<String>,
    cost: Option<f64>,
    cost_currency: Option<String>,
    est_hours: Option<i32>,
}

#[derive(Deserialize)]
pub(crate) struct RawTrainingRecordLookup {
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
pub(crate) struct RawLearningLookup {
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
pub(crate) struct RawClaimAiRow {
    usage_id: Option<String>,
    refusal: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct RawNotificationStaff {
    user_id: String,
    email: String,
    role: UserRole,
    member_id: Option<String>,
    team_ids: Vec<String>,
}

#[derive(Deserialize)]
pub(crate) struct RawSnapshotMember {
    id: String,
    code: String,
    full_name: String,
    email: String,
    team_id: Option<String>,
    is_active: bool,
}

#[derive(Deserialize)]
pub(crate) struct RawSnapshotRecord {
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
pub(crate) struct RawSnapshotLearning {
    id: Option<String>,
    member_id: Option<String>,
    status: Option<RecordStatus>,
    target_certificate_name: Option<String>,
    course_name: Option<String>,
}

#[derive(Deserialize)]
pub(crate) struct RawClaimNotification {
    claimed: bool,
    log_id: Option<String>,
    log_attempts: Option<i32>,
    log_status: Option<String>,
}

pub(crate) fn map_records(rows: Vec<RawRecordView>) -> Result<Vec<RecordRow>, AppError> {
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

pub(crate) fn map_careers(
    rows: Vec<RawMemberProfileView>,
) -> Result<HashMap<String, MemberCareer>, AppError> {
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

pub(crate) fn map_learning(rows: Vec<RawLearningView>) -> Result<Vec<LearningRow>, AppError> {
    let mut out = Vec::with_capacity(rows.len());
    for row in rows {
        let (Some(id), Some(member_id), Some(status)) = (row.id, row.member_id, row.status) else {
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

pub(crate) fn map_certificates(rows: Vec<RawCertificate>) -> Result<Vec<CertificateRow>, AppError> {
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

pub(crate) fn map_courses(rows: Vec<RawCourse>) -> Result<Vec<CourseRow>, AppError> {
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

#[allow(clippy::too_many_arguments)]
pub(crate) fn map_import_lookups(
    members_r: Vec<RawMemberLookup>,
    teams_r: Vec<RawNamed>,
    providers_r: Vec<RawNamed>,
    cert_types_r: Vec<RawNamed>,
    certs_r: Vec<RawCertLookup>,
    courses_r: Vec<RawCourseLookup>,
    records_r: Vec<RawTrainingRecordLookup>,
    learning_r: Vec<RawLearningLookup>,
) -> Result<ImportLookups, AppError> {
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
                cost_currency: course.and_then(|co| Currency::from_db(co.cost_currency.as_deref())),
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

/// First row decides; an empty or malformed answer fails closed as `Disabled`.
pub(crate) fn map_ai_claim(rows: Vec<RawClaimAiRow>) -> AiClaimResult {
    let Some(row) = rows.into_iter().next() else {
        return AiClaimResult::Refused {
            reason: AiClaimRefusal::Disabled,
        };
    };

    if row.refusal.as_deref() == Some("daily_limit") {
        return AiClaimResult::Refused {
            reason: AiClaimRefusal::DailyLimit,
        };
    }
    if row.refusal.is_some() {
        return AiClaimResult::Refused {
            reason: AiClaimRefusal::Disabled,
        };
    }
    match row.usage_id {
        Some(usage_id) => AiClaimResult::Claimed { usage_id },
        None => AiClaimResult::Refused {
            reason: AiClaimRefusal::Disabled,
        },
    }
}

pub(crate) fn build_snapshot(
    members_r: Vec<RawSnapshotMember>,
    teams_r: Vec<RawNamed>,
    staff_r: Vec<RawNotificationStaff>,
    records_r: Vec<RawSnapshotRecord>,
    learning_r: Vec<RawSnapshotLearning>,
) -> Snapshot {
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

    Snapshot {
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
    }
}

pub(crate) fn map_notification_claim(
    rows: Vec<RawClaimNotification>,
) -> Result<NotificationClaim, AppError> {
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
