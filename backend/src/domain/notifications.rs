use std::collections::{BTreeMap, BTreeSet, HashMap, HashSet};

use async_trait::async_trait;
use serde::{Deserialize, Serialize};

use crate::domain::dates::{fold_text, format_date_vn, month_label, month_range, week_label};
use crate::domain::import::is_valid_email_shape;
use crate::domain::models::{ApprovalState, RecordStatus, UserRole};

pub const RECENTLY_EXPIRED_DAYS: i32 = 30;
pub const MAX_LINES: usize = 25;
pub const NO_TEAM_LABEL: &str = "No team";
pub const CRON_BUDGET_MS: i64 = 50_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum NotificationKind {
    #[serde(rename = "expiry-alert")]
    ExpiryAlert,
    #[serde(rename = "monthly-report")]
    MonthlyReport,
}

impl NotificationKind {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::ExpiryAlert => "expiry-alert",
            Self::MonthlyReport => "monthly-report",
        }
    }
}

#[derive(Debug, Clone)]
pub struct SnapshotMember {
    pub id: String,
    pub code: String,
    pub full_name: String,
    pub email: String,
    pub team_id: Option<String>,
    pub is_active: bool,
}

#[derive(Debug, Clone)]
pub struct SnapshotTeam {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone)]
pub struct StaffUser {
    pub user_id: String,
    pub email: String,
    pub role: UserRole,
    pub member_id: Option<String>,
    pub team_ids: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct SnapshotRecord {
    pub id: String,
    pub member_id: String,
    pub status: RecordStatus,
    pub approval: Option<ApprovalState>,
    pub renewed: bool,
    pub certificate_name: String,
    pub issued_date: Option<String>,
    pub expiry_date: Option<String>,
    pub days_to_expiry: Option<i32>,
    pub expiry_status: String,
}

#[derive(Debug, Clone, Default)]
pub struct Snapshot {
    pub members: Vec<SnapshotMember>,
    pub teams: Vec<SnapshotTeam>,
    pub staff: Vec<StaffUser>,
    pub records: Vec<SnapshotRecord>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ExpiryBucket {
    Expired,
    Soon,
    In60,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExpiryItem {
    pub record_id: String,
    pub member_id: String,
    pub member_name: String,
    pub member_code: String,
    pub certificate_name: String,
    pub expiry_date: String,
    pub days_to_expiry: i32,
    pub bucket: ExpiryBucket,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TeamSection {
    pub team_id: String,
    pub team_name: String,
    pub items: Vec<ExpiryItem>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExpiryAlert {
    pub email: String,
    pub name: Option<String>,
    pub own: Vec<ExpiryItem>,
    pub teams: Vec<TeamSection>,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Kpi {
    pub members: usize,
    pub records: usize,
    pub done: usize,
    pub in_progress: usize,
    pub not_started: usize,
    pub valid: usize,
    pub expiring: usize,
    pub expired: usize,
    pub issued_in_month: usize,
    pub expired_in_month: usize,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct TeamKpi {
    pub team_id: Option<String>,
    pub team_name: String,
    pub kpi: Kpi,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ReportScope {
    Org,
    Teams,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct MonthlyReport {
    pub email: String,
    pub name: Option<String>,
    pub scope: ReportScope,
    pub month: String,
    pub overall: Kpi,
    pub teams: Vec<TeamKpi>,
    pub upcoming: Vec<ExpiryItem>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct RenderedEmail {
    pub subject: String,
    pub html: String,
    pub text: String,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum NotificationClaim {
    Claimed { id: String, attempt: i32 },
    AlreadySent,
    InFlight,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum EmailSendOutcome {
    Sent { provider_id: Option<String> },
    Failed { error: String },
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct DeliveryFailure {
    pub email: String,
    pub error: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct RecipientDetail {
    pub email: String,
    pub detail: BTreeMap<String, usize>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeliverResult {
    pub planned: usize,
    pub sent: usize,
    pub skipped: usize,
    pub in_flight: usize,
    pub failed: usize,
    pub truncated: bool,
    pub failures: Vec<DeliveryFailure>,
    pub warnings: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recipients: Option<Vec<RecipientDetail>>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RunSummary {
    pub job: NotificationKind,
    pub period: String,
    pub transport: String,
    pub dry_run: bool,
    pub undeliverable: Vec<String>,
    pub planned: usize,
    pub sent: usize,
    pub skipped: usize,
    pub in_flight: usize,
    pub failed: usize,
    pub truncated: bool,
    pub failures: Vec<DeliveryFailure>,
    pub warnings: Vec<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub recipients: Option<Vec<RecipientDetail>>,
}

impl RunSummary {
    pub fn from_delivery(
        job: NotificationKind,
        period: String,
        transport: String,
        dry_run: bool,
        undeliverable: Vec<String>,
        delivery: DeliverResult,
    ) -> Self {
        Self {
            job,
            period,
            transport,
            dry_run,
            undeliverable,
            planned: delivery.planned,
            sent: delivery.sent,
            skipped: delivery.skipped,
            in_flight: delivery.in_flight,
            failed: delivery.failed,
            truncated: delivery.truncated,
            failures: delivery.failures,
            warnings: delivery.warnings,
            recipients: delivery.recipients,
        }
    }
}

pub fn is_approved_done(record: &SnapshotRecord) -> bool {
    record.status == RecordStatus::Done
        && record.approval == Some(ApprovalState::Approved)
        && !record.renewed
}

pub fn is_counted(record: &SnapshotRecord) -> bool {
    record.status != RecordStatus::Done || is_approved_done(record)
}

pub fn expiry_bucket(record: &SnapshotRecord) -> Option<ExpiryBucket> {
    if !is_approved_done(record) {
        return None;
    }
    let days = record.days_to_expiry?;
    match record.expiry_status.as_str() {
        "Expiring Soon" => Some(ExpiryBucket::Soon),
        "Expiring in 60d" => Some(ExpiryBucket::In60),
        "Expired" if days >= -RECENTLY_EXPIRED_DAYS => Some(ExpiryBucket::Expired),
        _ => None,
    }
}

fn is_deliverable(email: &str) -> bool {
    is_valid_email_shape(email.trim())
}

fn normalize_email(email: &str) -> String {
    email.trim().to_lowercase()
}

fn cmp_urgency(a: &ExpiryItem, b: &ExpiryItem) -> std::cmp::Ordering {
    a.days_to_expiry
        .cmp(&b.days_to_expiry)
        .then_with(|| fold_text(&a.member_name).cmp(&fold_text(&b.member_name)))
        .then_with(|| fold_text(&a.certificate_name).cmp(&fold_text(&b.certificate_name)))
        .then_with(|| a.member_code.cmp(&b.member_code))
}

pub fn build_expiry_items(
    records: &[SnapshotRecord],
    members_by_id: &HashMap<&str, &SnapshotMember>,
) -> Vec<ExpiryItem> {
    let mut items = Vec::new();
    for r in records {
        let Some(m) = members_by_id.get(r.member_id.as_str()) else {
            continue;
        };
        if !m.is_active {
            continue;
        }
        let Some(bucket) = expiry_bucket(r) else {
            continue;
        };
        let (Some(days), Some(expiry_date)) = (r.days_to_expiry, r.expiry_date.as_ref()) else {
            continue;
        };
        items.push(ExpiryItem {
            record_id: r.id.clone(),
            member_id: m.id.clone(),
            member_name: m.full_name.clone(),
            member_code: m.code.clone(),
            certificate_name: r.certificate_name.clone(),
            expiry_date: expiry_date.clone(),
            days_to_expiry: days,
            bucket,
        });
    }
    items
}

pub fn plan_expiry_alerts(snapshot: &Snapshot) -> (Vec<ExpiryAlert>, Vec<String>) {
    let members_by_id: HashMap<&str, &SnapshotMember> = snapshot
        .members
        .iter()
        .map(|m| (m.id.as_str(), m))
        .collect();
    let team_names: HashMap<&str, &str> = snapshot
        .teams
        .iter()
        .map(|t| (t.id.as_str(), t.name.as_str()))
        .collect();

    let items = build_expiry_items(&snapshot.records, &members_by_id);
    let mut items_by_member: HashMap<&str, Vec<ExpiryItem>> = HashMap::new();
    for item in &items {
        items_by_member
            .entry(item.member_id.as_str())
            .or_default()
            .push(item.clone());
    }

    let staff_by_member: HashMap<&str, &StaffUser> = snapshot
        .staff
        .iter()
        .filter_map(|u| u.member_id.as_deref().map(|mid| (mid, u)))
        .collect();

    let mut drafts: HashMap<String, ExpiryAlert> = HashMap::new();
    let mut undeliverable = BTreeSet::new();

    for m in &snapshot.members {
        if !m.is_active {
            continue;
        }
        let Some(own) = items_by_member.get(m.id.as_str()) else {
            continue;
        };
        if own.is_empty() {
            continue;
        }
        let target_email = staff_by_member
            .get(m.id.as_str())
            .map(|u| u.email.as_str())
            .unwrap_or(m.email.as_str());

        if !is_deliverable(target_email) {
            undeliverable.insert(target_email.to_string());
            continue;
        }
        let key = normalize_email(target_email);
        let entry = drafts.entry(key.clone()).or_insert_with(|| ExpiryAlert {
            email: key,
            name: Some(m.full_name.clone()),
            own: Vec::new(),
            teams: Vec::new(),
        });
        if entry.name.is_none() {
            entry.name = Some(m.full_name.clone());
        }
        entry.own.extend(own.iter().cloned());
        entry.own.sort_by(cmp_urgency);
    }

    for u in &snapshot.staff {
        if u.role != UserRole::Manager {
            continue;
        }
        let self_member = u
            .member_id
            .as_deref()
            .and_then(|mid| members_by_id.get(mid).copied());
        if self_member.is_some_and(|m| !m.is_active) {
            continue;
        }
        let mut sections: Vec<TeamSection> = Vec::new();
        for team_id in &u.team_ids {
            let Some(&team_name) = team_names.get(team_id.as_str()) else {
                continue;
            };
            let mut team_items: Vec<ExpiryItem> = items
                .iter()
                .filter(|item| {
                    Some(item.member_id.as_str()) != u.member_id.as_deref()
                        && members_by_id
                            .get(item.member_id.as_str())
                            .and_then(|m| m.team_id.as_deref())
                            == Some(team_id.as_str())
                })
                .cloned()
                .collect();
            if !team_items.is_empty() {
                team_items.sort_by(cmp_urgency);
                sections.push(TeamSection {
                    team_id: team_id.clone(),
                    team_name: team_name.to_string(),
                    items: team_items,
                });
            }
        }
        if sections.is_empty() {
            continue;
        }
        sections.sort_by_key(|a| fold_text(&a.team_name));

        if !is_deliverable(&u.email) {
            undeliverable.insert(u.email.clone());
            continue;
        }
        let key = normalize_email(&u.email);
        let entry = drafts.entry(key.clone()).or_insert_with(|| ExpiryAlert {
            email: key,
            name: self_member.map(|m| m.full_name.clone()),
            own: Vec::new(),
            teams: Vec::new(),
        });
        if entry.name.is_none() {
            entry.name = self_member.map(|m| m.full_name.clone());
        }
        entry.teams = sections;
    }

    let mut alerts: Vec<ExpiryAlert> = drafts
        .into_values()
        .filter(|d| !d.own.is_empty() || !d.teams.is_empty())
        .collect();
    alerts.sort_by(|a, b| a.email.cmp(&b.email));

    (alerts, undeliverable.into_iter().collect())
}

fn within(date: Option<&str>, start: &str, end: &str) -> bool {
    date.is_some_and(|d| d >= start && d <= end)
}

fn kpi_for(members: &[&SnapshotMember], records: &[SnapshotRecord], start: &str, end: &str) -> Kpi {
    let ids: HashSet<&str> = members.iter().map(|m| m.id.as_str()).collect();
    let mine: Vec<&SnapshotRecord> = records
        .iter()
        .filter(|r| ids.contains(r.member_id.as_str()) && is_counted(r))
        .collect();
    let done: Vec<&&SnapshotRecord> = mine
        .iter()
        .filter(|r| r.status == RecordStatus::Done)
        .collect();

    Kpi {
        members: members.len(),
        records: mine.len(),
        done: done.len(),
        in_progress: mine
            .iter()
            .filter(|r| r.status == RecordStatus::InProgress)
            .count(),
        not_started: mine
            .iter()
            .filter(|r| r.status == RecordStatus::NotStarted)
            .count(),
        valid: done.iter().filter(|r| r.expiry_status != "Expired").count(),
        expiring: done
            .iter()
            .filter(|r| r.expiry_status == "Expiring Soon" || r.expiry_status == "Expiring in 60d")
            .count(),
        expired: done.iter().filter(|r| r.expiry_status == "Expired").count(),
        issued_in_month: done
            .iter()
            .filter(|r| within(r.issued_date.as_deref(), start, end))
            .count(),
        expired_in_month: done
            .iter()
            .filter(|r| {
                r.expiry_status == "Expired" && within(r.expiry_date.as_deref(), start, end)
            })
            .count(),
    }
}

struct ScopedReportData {
    scope: ReportScope,
    overall: Kpi,
    teams: Vec<TeamKpi>,
    upcoming: Vec<ExpiryItem>,
}

fn build_admin_monthly_scope(
    snapshot: &Snapshot,
    active: &[&SnapshotMember],
    known_team_ids: &HashSet<&str>,
    upcoming_all: &[ExpiryItem],
    start: &str,
    end: &str,
) -> Option<ScopedReportData> {
    let mut team_rows: Vec<(&SnapshotTeam, Vec<&SnapshotMember>)> = snapshot
        .teams
        .iter()
        .map(|t| {
            let members: Vec<&SnapshotMember> = active
                .iter()
                .copied()
                .filter(|m| m.team_id.as_deref() == Some(t.id.as_str()))
                .collect();
            (t, members)
        })
        .filter(|(_, members)| !members.is_empty())
        .collect();
    team_rows.sort_by_key(|a| fold_text(&a.0.name));

    let mut teams: Vec<TeamKpi> = team_rows
        .into_iter()
        .map(|(t, members)| TeamKpi {
            team_id: Some(t.id.clone()),
            team_name: t.name.clone(),
            kpi: kpi_for(&members, &snapshot.records, start, end),
        })
        .collect();

    let teamless: Vec<&SnapshotMember> = active
        .iter()
        .copied()
        .filter(|m| {
            m.team_id
                .as_deref()
                .is_none_or(|tid| !known_team_ids.contains(tid))
        })
        .collect();
    if !teamless.is_empty() {
        teams.push(TeamKpi {
            team_id: None,
            team_name: NO_TEAM_LABEL.to_string(),
            kpi: kpi_for(&teamless, &snapshot.records, start, end),
        });
    }

    let overall = kpi_for(active, &snapshot.records, start, end);
    if overall.members == 0 {
        None
    } else {
        Some(ScopedReportData {
            scope: ReportScope::Org,
            overall,
            teams,
            upcoming: upcoming_all.to_vec(),
        })
    }
}

fn build_manager_monthly_scope(
    snapshot: &Snapshot,
    active: &[&SnapshotMember],
    team_ids: &[String],
    upcoming_all: &[ExpiryItem],
    start: &str,
    end: &str,
) -> Option<ScopedReportData> {
    let wanted: HashSet<&str> = team_ids.iter().map(String::as_str).collect();
    let mut mine: Vec<(&SnapshotTeam, Vec<&SnapshotMember>)> = snapshot
        .teams
        .iter()
        .filter(|t| wanted.contains(t.id.as_str()))
        .map(|t| {
            let members: Vec<&SnapshotMember> = active
                .iter()
                .copied()
                .filter(|m| m.team_id.as_deref() == Some(t.id.as_str()))
                .collect();
            (t, members)
        })
        .filter(|(_, members)| !members.is_empty())
        .collect();
    if mine.is_empty() {
        return None;
    }

    mine.sort_by_key(|a| fold_text(&a.0.name));
    let all_members: Vec<&SnapshotMember> = mine
        .iter()
        .flat_map(|(_, members)| members.iter().copied())
        .collect();
    let member_ids: HashSet<&str> = all_members.iter().map(|m| m.id.as_str()).collect();
    let overall = kpi_for(&all_members, &snapshot.records, start, end);
    let teams = mine
        .into_iter()
        .map(|(t, members)| TeamKpi {
            team_id: Some(t.id.clone()),
            team_name: t.name.clone(),
            kpi: kpi_for(&members, &snapshot.records, start, end),
        })
        .collect();
    let upcoming = upcoming_all
        .iter()
        .filter(|i| member_ids.contains(i.member_id.as_str()))
        .cloned()
        .collect();
    Some(ScopedReportData {
        scope: ReportScope::Teams,
        overall,
        teams,
        upcoming,
    })
}

pub fn plan_monthly_reports(snapshot: &Snapshot, month: &str) -> (Vec<MonthlyReport>, Vec<String>) {
    let Some((start, end)) = month_range(month) else {
        return (Vec::new(), Vec::new());
    };
    let active: Vec<&SnapshotMember> = snapshot.members.iter().filter(|m| m.is_active).collect();
    let members_by_id: HashMap<&str, &SnapshotMember> = snapshot
        .members
        .iter()
        .map(|m| (m.id.as_str(), m))
        .collect();

    let mut upcoming_all: Vec<ExpiryItem> = build_expiry_items(&snapshot.records, &members_by_id)
        .into_iter()
        .filter(|i| i.bucket != ExpiryBucket::Expired)
        .collect();
    upcoming_all.sort_by(cmp_urgency);

    let known_team_ids: HashSet<&str> = snapshot.teams.iter().map(|t| t.id.as_str()).collect();

    let mut staff_sorted: Vec<&StaffUser> = snapshot.staff.iter().collect();
    staff_sorted.sort_by_key(|u| if u.role == UserRole::Admin { 0 } else { 1 });

    let mut reports: HashMap<String, MonthlyReport> = HashMap::new();
    let mut undeliverable = BTreeSet::new();

    for u in staff_sorted {
        if u.role != UserRole::Admin && u.role != UserRole::Manager {
            continue;
        }
        let self_member = u
            .member_id
            .as_deref()
            .and_then(|mid| members_by_id.get(mid).copied());
        if self_member.is_some_and(|m| !m.is_active) {
            continue;
        }

        let scoped = if u.role == UserRole::Admin {
            build_admin_monthly_scope(
                snapshot,
                &active,
                &known_team_ids,
                &upcoming_all,
                &start,
                &end,
            )
        } else {
            build_manager_monthly_scope(snapshot, &active, &u.team_ids, &upcoming_all, &start, &end)
        };

        let Some(ScopedReportData {
            scope,
            overall,
            teams,
            upcoming,
        }) = scoped
        else {
            continue;
        };
        if !is_deliverable(&u.email) {
            undeliverable.insert(u.email.clone());
            continue;
        }
        let key = normalize_email(&u.email);
        if reports.contains_key(&key) {
            continue;
        }
        reports.insert(
            key.clone(),
            MonthlyReport {
                email: key,
                name: self_member.map(|m| m.full_name.clone()),
                scope,
                month: month.to_string(),
                overall,
                teams,
                upcoming,
            },
        );
    }

    let mut result: Vec<MonthlyReport> = reports.into_values().collect();
    result.sort_by(|a, b| a.email.cmp(&b.email));
    (result, undeliverable.into_iter().collect())
}

fn html_escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
}

const FOOTER: &str = "This is an automated email from CertTracker. Do not reply.";

/// Hidden inbox preview line, as `@react-email` `<Preview>` renders it.
fn preheader(preview: &str) -> String {
    format!(
        "<div style=\"display:none;overflow:hidden;line-height:1px;opacity:0;max-height:0;max-width:0\">{}</div>",
        html_escape(preview)
    )
}

fn append_app_link(text: &mut String, html: &mut String, app_url: Option<&str>) {
    text.push_str(&format!("\n{FOOTER}\n"));
    html.push_str(&format!("<hr><p>{FOOTER}</p>"));
    if let Some(url) = app_url {
        text.push_str(&format!("Open CertTracker: {url}\n"));
        html.push_str(&format!(
            "<p><a href=\"{0}\">Open CertTracker</a></p>",
            html_escape(url)
        ));
    }
    html.push_str("</body></html>");
}

/// `Intl.NumberFormat("en-US")` for whole numbers: `1,234`.
fn format_number(value: i64) -> String {
    let digits = value.unsigned_abs().to_string();
    let mut out = String::with_capacity(digits.len() + digits.len() / 3 + 1);
    if value < 0 {
        out.push('-');
    }
    for (i, ch) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            out.push(',');
        }
        out.push(ch);
    }
    out
}

fn pluralize(count: i64, singular: &str) -> String {
    format!(
        "{} {singular}{}",
        format_number(count),
        if count == 1 { "" } else { "s" }
    )
}

fn app_path(app_url: Option<&str>, path: &str) -> Option<String> {
    app_url.map(|u| format!("{}{path}", u.trim_end_matches('/')))
}

fn hello_line(name: Option<&str>) -> String {
    match name.filter(|n| !n.is_empty()) {
        Some(n) => format!("Hello {n},"),
        None => "Hello,".to_string(),
    }
}

fn bucket_text(item: &ExpiryItem) -> String {
    let days = i64::from(item.days_to_expiry);
    if item.bucket == ExpiryBucket::Expired {
        format!("Expired {} ago", pluralize(-days, "day"))
    } else {
        format!("{} left", pluralize(days, "day"))
    }
}

fn display_date(iso: &str) -> String {
    format_date_vn(iso).unwrap_or_else(|_| iso.to_string())
}

/// Items are capped at MAX_LINES; the rest collapse into "and N more certificates" (+ a link when known).
fn append_expiry_table(
    text: &mut String,
    html: &mut String,
    items: &[ExpiryItem],
    with_member: bool,
    more_href: Option<&str>,
) {
    html.push_str("<table><thead><tr>");
    if with_member {
        html.push_str("<th>Member</th>");
    }
    html.push_str("<th>Certificate</th><th>Expiry</th><th>Time left</th></tr></thead><tbody>");
    for item in items.iter().take(MAX_LINES) {
        let member = format!("{} ({})", item.member_name, item.member_code);
        let when = format!(
            "expires {}, {}",
            display_date(&item.expiry_date),
            bucket_text(item)
        );
        if with_member {
            text.push_str(&format!(
                "- {member} — {} ({when})\n",
                item.certificate_name
            ));
            html.push_str(&format!("<tr><td>{}</td>", html_escape(&member)));
        } else {
            text.push_str(&format!("- {} ({when})\n", item.certificate_name));
            html.push_str("<tr>");
        }
        html.push_str(&format!(
            "<td>{}</td><td>{}</td><td>{}</td></tr>",
            html_escape(&item.certificate_name),
            display_date(&item.expiry_date),
            html_escape(&bucket_text(item))
        ));
    }
    if items.len() > MAX_LINES {
        let more = pluralize((items.len() - MAX_LINES) as i64, "more certificate");
        let cols = if with_member { 4 } else { 3 };
        text.push_str(&format!("and {more}"));
        html.push_str(&format!("<tr><td colspan=\"{cols}\">and {more}"));
        if let Some(href) = more_href {
            text.push_str(&format!(" — View all: {href}"));
            html.push_str(&format!(
                " — <a href=\"{}\">View all</a>",
                html_escape(href)
            ));
        }
        text.push('\n');
        html.push_str("</td></tr>");
    }
    html.push_str("</tbody></table>");
}

pub fn render_expiry_email(
    alert: &ExpiryAlert,
    period: &str,
    app_url: Option<&str>,
) -> RenderedEmail {
    let total = alert.own.len() + alert.teams.iter().map(|t| t.items.len()).sum::<usize>();
    let verb = if total == 1 {
        "expires soon or has expired"
    } else {
        "expire soon or have expired"
    };
    let period_display = week_label(period).unwrap_or_else(|| period.to_string());
    let headline = format!(
        "{} {verb} ({period_display})",
        pluralize(total as i64, "certificate")
    );
    let subject = format!("[CertTracker] {headline}");

    let intro = format!(
        "These certificates expire within the next 60 days or expired within the last 30 days ({period_display})."
    );
    let hello = hello_line(alert.name.as_deref());
    let mut text = format!("CertTracker\n\n{hello}\n{intro}\n");
    let mut html = format!(
        "<!doctype html><html lang=\"en\"><head><title>{}</title></head><body>{}<h1>CertTracker</h1><p>{}</p><p>{}</p>",
        html_escape(&headline),
        preheader(&headline),
        html_escape(&hello),
        html_escape(&intro)
    );

    if !alert.own.is_empty() {
        text.push_str("\nYour certificates\n");
        html.push_str("<h2>Your certificates</h2>");
        append_expiry_table(
            &mut text,
            &mut html,
            &alert.own,
            false,
            app_path(app_url, "/me").as_deref(),
        );
    }

    for team in &alert.teams {
        text.push_str(&format!("\nTeam {}\n", team.team_name));
        html.push_str(&format!("<h2>Team {}</h2>", html_escape(&team.team_name)));
        append_expiry_table(
            &mut text,
            &mut html,
            &team.items,
            true,
            app_path(app_url, "/records").as_deref(),
        );
    }

    append_app_link(&mut text, &mut html, app_url);

    RenderedEmail {
        subject,
        html,
        text,
    }
}

pub fn render_monthly_email(
    report: &MonthlyReport,
    app_url: Option<&str>,
    today: &str,
) -> RenderedEmail {
    let label = month_label(&report.month).unwrap_or_else(|| report.month.clone());
    let subject = format!("[CertTracker] Monthly report for {label}");
    let title = format!("Monthly report for {label}");
    let hello = hello_line(report.name.as_deref());
    let scope = match report.scope {
        ReportScope::Teams => "Figures for the teams you manage.",
        ReportScope::Org => "Figures for the whole organisation.",
    };
    let as_of = format!("Figures as of {}", display_date(today));

    let k = report.overall;
    // Labels match the Dashboard KPI tiles, as in the TS template.
    let kpis = [
        ("Active members", k.members),
        ("Certificates", k.records),
        ("Completed", k.done),
        ("In progress", k.in_progress),
        ("Valid", k.valid),
        ("Expiring within 60 days", k.expiring),
        ("Expired", k.expired),
        ("Issued this month", k.issued_in_month),
        ("Expired this month", k.expired_in_month),
    ];
    let mut text = format!("CertTracker\n\n{hello}\n{title}\n{scope}\n{as_of}\n\n");
    let mut html = format!(
        "<!doctype html><html lang=\"en\"><head><title>{0}</title></head><body>{4}<h1>CertTracker</h1><p>{1}</p><h2>{0}</h2><p>{2}</p><p>{3}</p><table><tbody>",
        html_escape(&title),
        html_escape(&hello),
        html_escape(scope),
        html_escape(&as_of),
        preheader(&title)
    );
    for (name, value) in kpis {
        let value = format_number(value as i64);
        text.push_str(&format!("{name}: {value}\n"));
        html.push_str(&format!("<tr><td>{name}</td><td>{value}</td></tr>"));
    }
    html.push_str("</tbody></table>");

    if !report.teams.is_empty() {
        text.push_str("\nBy team\n");
        html.push_str(
            "<h2>By team</h2><table><thead><tr><th>Team</th><th>Members</th><th>Completed</th><th>Valid</th><th>Expiring</th><th>Expired</th></tr></thead><tbody>",
        );
        for t in &report.teams {
            text.push_str(&format!(
                "- {}: {} members, {} completed, {} valid, {} expiring, {} expired\n",
                t.team_name,
                format_number(t.kpi.members as i64),
                format_number(t.kpi.done as i64),
                format_number(t.kpi.valid as i64),
                format_number(t.kpi.expiring as i64),
                format_number(t.kpi.expired as i64)
            ));
            html.push_str(&format!(
                "<tr><td>{}</td><td>{}</td><td>{}</td><td>{}</td><td>{}</td><td>{}</td></tr>",
                html_escape(&t.team_name),
                format_number(t.kpi.members as i64),
                format_number(t.kpi.done as i64),
                format_number(t.kpi.valid as i64),
                format_number(t.kpi.expiring as i64),
                format_number(t.kpi.expired as i64)
            ));
        }
        html.push_str("</tbody></table>");
    }

    if !report.upcoming.is_empty() {
        text.push_str("\nExpiring in the next 60 days\n");
        html.push_str("<h2>Expiring in the next 60 days</h2>");
        append_expiry_table(
            &mut text,
            &mut html,
            &report.upcoming,
            true,
            app_path(app_url, "/records").as_deref(),
        );
    }

    append_app_link(&mut text, &mut html, app_url);

    RenderedEmail {
        subject,
        html,
        text,
    }
}

pub struct OutboundEmail {
    pub email: String,
    pub detail: BTreeMap<String, usize>,
    pub rendered: RenderedEmail,
}

#[async_trait]
pub trait NotificationLedgerPort: Send + Sync {
    async fn claim(
        &self,
        kind: NotificationKind,
        period: &str,
        email: &str,
    ) -> Result<NotificationClaim, String>;
    async fn mark_sent(
        &self,
        id: &str,
        attempt: i32,
        provider_id: Option<&str>,
    ) -> Result<bool, String>;
    async fn mark_failed(&self, id: &str, attempt: i32, error: &str) -> Result<bool, String>;
}

#[async_trait]
pub trait NotificationEmailPort: Send + Sync {
    async fn send_email(
        &self,
        to: &str,
        email: &RenderedEmail,
        idempotency_key: &str,
    ) -> EmailSendOutcome;
}

pub struct DeliveryOptions<'a> {
    pub kind: NotificationKind,
    pub period: &'a str,
    pub dry_run: bool,
    pub deadline_ms: i64,
}

pub async fn deliver_notifications<F>(
    options: DeliveryOptions<'_>,
    outbound: Vec<OutboundEmail>,
    ledger: &dyn NotificationLedgerPort,
    sender: &dyn NotificationEmailPort,
    now_ms: F,
) -> DeliverResult
where
    F: Fn() -> i64,
{
    let DeliveryOptions {
        kind,
        period,
        dry_run,
        deadline_ms,
    } = options;
    let mut result = DeliverResult {
        planned: outbound.len(),
        sent: 0,
        skipped: 0,
        in_flight: 0,
        failed: 0,
        truncated: false,
        failures: Vec::new(),
        warnings: Vec::new(),
        recipients: None,
    };

    if dry_run {
        result.recipients = Some(
            outbound
                .into_iter()
                .map(|o| RecipientDetail {
                    email: o.email,
                    detail: o.detail,
                })
                .collect(),
        );
        return result;
    }

    for item in outbound {
        if now_ms() >= deadline_ms {
            result.truncated = true;
            break;
        }

        let claim = match ledger.claim(kind, period, &item.email).await {
            Ok(c) => c,
            Err(err) => {
                result.failed += 1;
                result.failures.push(DeliveryFailure {
                    email: item.email,
                    error: format!("claim: {err}"),
                });
                continue;
            }
        };

        let (claim_id, attempt) = match claim {
            NotificationClaim::Claimed { id, attempt } => (id, attempt),
            NotificationClaim::AlreadySent => {
                result.skipped += 1;
                continue;
            }
            NotificationClaim::InFlight => {
                result.in_flight += 1;
                result.warnings.push(format!(
                    "{}: another run holds the claim; re-run after ~15 minutes if it does not finish",
                    item.email
                ));
                continue;
            }
        };

        let idempotency_key = format!("{}:{period}:{}", kind.as_str(), item.email);
        match sender
            .send_email(&item.email, &item.rendered, &idempotency_key)
            .await
        {
            EmailSendOutcome::Failed { error } => {
                result.failed += 1;
                result.failures.push(DeliveryFailure {
                    email: item.email.clone(),
                    error: error.clone(),
                });
                if let Err(e) = ledger.mark_failed(&claim_id, attempt, &error).await {
                    result.warnings.push(format!(
                        "{}: could not record the failure ({e})",
                        item.email
                    ));
                }
            }
            EmailSendOutcome::Sent { provider_id } => {
                let first_try = ledger
                    .mark_sent(&claim_id, attempt, provider_id.as_deref())
                    .await;
                let final_try = match first_try {
                    Ok(held) => Ok(held),
                    Err(_) => {
                        ledger
                            .mark_sent(&claim_id, attempt, provider_id.as_deref())
                            .await
                    }
                };
                match final_try {
                    Ok(held) => {
                        if !held {
                            result.warnings.push(format!(
                                "{}: claim lost before it was recorded as sent",
                                item.email
                            ));
                        }
                        result.sent += 1;
                    }
                    Err(e) => {
                        result.failed += 1;
                        result.failures.push(DeliveryFailure {
                            email: item.email,
                            error: format!(
                                "sent but could not be recorded (a re-send after ~24 h may duplicate): {e}"
                            ),
                        });
                    }
                }
            }
        }
    }

    result
}

#[cfg(test)]
mod tests {
    #[test]
    fn format_number_matches_en_us_grouping() {
        for (n, want) in [
            (0, "0"),
            (999, "999"),
            (1000, "1,000"),
            (1234567, "1,234,567"),
            (-1234, "-1,234"),
        ] {
            assert_eq!(super::format_number(n), want);
        }
        assert_eq!(super::pluralize(1200, "day"), "1,200 days");
    }

    use super::*;

    fn sample_snapshot() -> Snapshot {
        Snapshot {
            teams: vec![SnapshotTeam {
                id: "t1".into(),
                name: "Platform".into(),
            }],
            members: vec![
                SnapshotMember {
                    id: "m1".into(),
                    code: "EMP001".into(),
                    full_name: "Alice".into(),
                    email: "alice@example.com".into(),
                    team_id: Some("t1".into()),
                    is_active: true,
                },
                SnapshotMember {
                    id: "m2".into(),
                    code: "EMP002".into(),
                    full_name: "Bob Inactive".into(),
                    email: "bob@example.com".into(),
                    team_id: Some("t1".into()),
                    is_active: false,
                },
                SnapshotMember {
                    id: "m3".into(),
                    code: "EMP003".into(),
                    full_name: "Charlie NoTeam".into(),
                    email: "charlie@example.com".into(),
                    team_id: None,
                    is_active: true,
                },
            ],
            staff: vec![
                StaffUser {
                    user_id: "u-admin".into(),
                    email: "admin@example.com".into(),
                    role: UserRole::Admin,
                    member_id: None,
                    team_ids: vec![],
                },
                StaffUser {
                    user_id: "u-mgr".into(),
                    email: "mgr@example.com".into(),
                    role: UserRole::Manager,
                    member_id: None,
                    team_ids: vec!["t1".into()],
                },
                StaffUser {
                    user_id: "u-bad".into(),
                    email: "not-an-email".into(),
                    role: UserRole::Manager,
                    member_id: None,
                    team_ids: vec!["t1".into()],
                },
            ],
            records: vec![
                SnapshotRecord {
                    id: "r1".into(),
                    member_id: "m1".into(),
                    status: RecordStatus::Done,
                    approval: Some(ApprovalState::Approved),
                    renewed: false,
                    certificate_name: "AWS SAA".into(),
                    issued_date: Some("2025-12-10".into()),
                    expiry_date: Some("2026-01-25".into()),
                    days_to_expiry: Some(10),
                    expiry_status: "Expiring Soon".into(),
                },
                // Renewed: excluded
                SnapshotRecord {
                    id: "r2".into(),
                    member_id: "m1".into(),
                    status: RecordStatus::Done,
                    approval: Some(ApprovalState::Approved),
                    renewed: true,
                    certificate_name: "Old AWS".into(),
                    issued_date: Some("2023-01-01".into()),
                    expiry_date: Some("2026-01-01".into()),
                    days_to_expiry: Some(-5),
                    expiry_status: "Expired".into(),
                },
                // Expired > 30 days ago: excluded from expiry alerts
                SnapshotRecord {
                    id: "r3".into(),
                    member_id: "m1".into(),
                    status: RecordStatus::Done,
                    approval: Some(ApprovalState::Approved),
                    renewed: false,
                    certificate_name: "Ancient Cert".into(),
                    issued_date: Some("2020-01-01".into()),
                    expiry_date: Some("2025-11-01".into()),
                    days_to_expiry: Some(-45),
                    expiry_status: "Expired".into(),
                },
                // Inactive member: excluded
                SnapshotRecord {
                    id: "r4".into(),
                    member_id: "m2".into(),
                    status: RecordStatus::Done,
                    approval: Some(ApprovalState::Approved),
                    renewed: false,
                    certificate_name: "Inactive Cert".into(),
                    issued_date: Some("2025-01-01".into()),
                    expiry_date: Some("2026-01-20".into()),
                    days_to_expiry: Some(5),
                    expiry_status: "Expiring Soon".into(),
                },
                // Waiting approval: excluded
                SnapshotRecord {
                    id: "r5".into(),
                    member_id: "m3".into(),
                    status: RecordStatus::Done,
                    approval: Some(ApprovalState::Waiting),
                    renewed: false,
                    certificate_name: "Pending Cert".into(),
                    issued_date: Some("2025-12-01".into()),
                    expiry_date: Some("2026-01-20".into()),
                    days_to_expiry: Some(5),
                    expiry_status: "Expiring Soon".into(),
                },
            ],
        }
    }

    #[test]
    fn plan_expiry_alerts_filters_inactive_unapproved_renewed_and_old_expired() {
        let snap = sample_snapshot();
        let (alerts, undeliverable) = plan_expiry_alerts(&snap);

        assert_eq!(undeliverable, vec!["not-an-email".to_string()]);
        assert_eq!(alerts.len(), 2);
        assert_eq!(alerts[0].email, "alice@example.com");
        assert_eq!(alerts[0].own.len(), 1);
        assert_eq!(alerts[0].own[0].certificate_name, "AWS SAA");
        assert_eq!(alerts[1].email, "mgr@example.com");
        assert_eq!(alerts[1].teams.len(), 1);
        assert_eq!(alerts[1].teams[0].items.len(), 1);
    }

    #[test]
    fn plan_monthly_reports_assigns_org_to_admin_and_teams_to_manager() {
        let snap = sample_snapshot();
        let (reports, undeliverable) = plan_monthly_reports(&snap, "2025-12");

        assert_eq!(undeliverable, vec!["not-an-email".to_string()]);
        assert_eq!(reports.len(), 2);

        let admin = reports
            .iter()
            .find(|r| r.email == "admin@example.com")
            .unwrap();
        assert_eq!(admin.scope, ReportScope::Org);
        assert_eq!(admin.overall.members, 2); // Alice + Charlie (Bob is inactive)
        assert_eq!(admin.teams.len(), 2); // Platform + No team
        assert_eq!(admin.teams[1].team_name, NO_TEAM_LABEL);

        let mgr = reports
            .iter()
            .find(|r| r.email == "mgr@example.com")
            .unwrap();
        assert_eq!(mgr.scope, ReportScope::Teams);
        assert_eq!(mgr.overall.members, 1);
        assert_eq!(mgr.teams.len(), 1);
    }

    fn item(days: i32, bucket: ExpiryBucket) -> ExpiryItem {
        ExpiryItem {
            record_id: "r1".into(),
            member_id: "m1".into(),
            member_name: "A <b>".into(),
            member_code: "E1".into(),
            certificate_name: "AWS SAA".into(),
            expiry_date: "2026-05-01".into(),
            days_to_expiry: days,
            bucket,
        }
    }

    #[test]
    fn expiry_email_matches_ts_wording_dates_and_escaping() {
        let alert = ExpiryAlert {
            email: "a@x.test".into(),
            name: Some("An <x>".into()),
            own: vec![item(-3, ExpiryBucket::Expired)],
            teams: vec![TeamSection {
                team_id: "t".into(),
                team_name: "Cloud".into(),
                items: (0..26).map(|_| item(5, ExpiryBucket::Soon)).collect(),
            }],
        };
        let e = render_expiry_email(&alert, "2026-W18", Some("https://app.test/"));
        assert_eq!(
            e.subject,
            "[CertTracker] 27 certificates expire soon or have expired (Week 18, 2026)"
        );
        assert!(e.html.contains("Hello An &lt;x&gt;,"));
        assert!(e.html.contains("01/05/2026"));
        assert!(e.html.contains("Expired 3 days ago"));
        assert!(e.html.contains("A &lt;b&gt; (E1)"));
        assert!(e.html.contains("5 days left"));
        assert!(e.html.contains("and 1 more certificate"));
        assert!(e.html.contains("https://app.test/records"));
        assert!(e.text.contains("Expired 3 days ago"));
        assert!(!e.text.contains("-3 days"));
    }

    #[test]
    fn monthly_email_has_kpis_and_upcoming_in_html_and_text() {
        let report = MonthlyReport {
            email: "a@x.test".into(),
            name: None,
            scope: ReportScope::Org,
            month: "2026-04".into(),
            overall: Kpi {
                done: 7,
                in_progress: 2,
                issued_in_month: 4,
                expired_in_month: 1,
                ..Kpi::default()
            },
            teams: vec![],
            upcoming: vec![item(10, ExpiryBucket::Soon)],
        };
        let e = render_monthly_email(&report, None, "2026-04-15");
        for body in [&e.html, &e.text] {
            assert!(body.contains("Expiring in the next 60 days"));
            assert!(body.contains("Completed"));
            assert!(body.contains("In progress"));
            assert!(body.contains("Issued this month"));
            assert!(body.contains("Expired this month"));
            assert!(body.contains("15/04/2026"));
        }
    }
}
