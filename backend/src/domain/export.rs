use std::collections::HashMap;

use rust_xlsxwriter::{Format, Workbook};

use crate::domain::dates::{format_date_vn, iso_to_excel_serial};
use crate::domain::models::{
    expiry_status_label, ApprovalState, CertificateKind, CertificateRow, CourseRow, LearningRow,
    MemberCareer, RecordRow, RecordStatus, RefundStatus,
};
use crate::error::AppError;

pub const XLSX_CONTENT_TYPE: &str =
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
pub const CSV_CONTENT_TYPE: &str = "text/csv; charset=utf-8";
const EXPORT_ERROR_MESSAGE: &str = "Could not export the data. Try again.";
const CATALOGUE_NAME_COLUMN_WIDTH: f64 = 32.0;
const CATALOGUE_DEFAULT_COLUMN_WIDTH: f64 = 18.0;

fn export_write_error(err: impl std::fmt::Display) -> AppError {
    AppError::internal("export_failed", EXPORT_ERROR_MESSAGE, Some(err.to_string()))
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExportItemType {
    Certificate,
    Learning,
}

#[derive(Debug, Clone, PartialEq)]
pub struct ExportRow {
    pub record: RecordRow,
    pub career_role_name: Option<String>,
    pub yoe_years: Option<f64>,
    pub item_type: Option<ExportItemType>,
}

#[derive(Debug, Clone)]
pub enum CsvCell {
    Text(String),
    Number(f64),
    Null,
}

impl From<String> for CsvCell {
    fn from(value: String) -> Self {
        Self::Text(value)
    }
}

impl From<&str> for CsvCell {
    fn from(value: &str) -> Self {
        Self::Text(value.to_string())
    }
}

impl From<Option<String>> for CsvCell {
    fn from(value: Option<String>) -> Self {
        match value {
            Some(s) => Self::Text(s),
            None => Self::Null,
        }
    }
}

impl From<Option<f64>> for CsvCell {
    fn from(value: Option<f64>) -> Self {
        match value {
            Some(n) => Self::Number(n),
            None => Self::Null,
        }
    }
}

impl From<Option<i32>> for CsvCell {
    fn from(value: Option<i32>) -> Self {
        match value {
            Some(n) => Self::Number(f64::from(n)),
            None => Self::Null,
        }
    }
}

/// OWASP CSV injection guard: text cells starting with `=`, `+`, `-`, `@`, `\t`, or `\r`
/// receive a leading apostrophe `'`. Real finite numbers pass through untouched.
pub fn escape_csv_cell(cell: &CsvCell) -> String {
    match cell {
        CsvCell::Null => String::new(),
        CsvCell::Number(n) => {
            if !n.is_finite() {
                return String::new();
            }
            format_number(*n)
        }
        CsvCell::Text(value) => {
            let needs_guard = value
                .chars()
                .next()
                .is_some_and(|c| matches!(c, '=' | '+' | '-' | '@' | '\t' | '\r'));
            let guarded = if needs_guard {
                format!("'{value}")
            } else {
                value.clone()
            };
            if guarded.contains(['"', ',', '\r', '\n']) {
                format!("\"{}\"", guarded.replace('"', "\"\""))
            } else {
                guarded
            }
        }
    }
}

fn format_number(n: f64) -> String {
    if n == 0.0 {
        return "0".to_string();
    }
    if n.fract() == 0.0 && n.abs() < 1e15 {
        format!("{}", n as i64)
    } else {
        format!("{n}")
    }
}

/// Builds UTF-8 BOM CSV with CRLF row terminators.
pub fn to_csv(headers: &[&str], rows: &[Vec<CsvCell>]) -> String {
    let mut out = String::from("\u{FEFF}");
    let header_cells: Vec<String> = headers
        .iter()
        .map(|h| escape_csv_cell(&CsvCell::Text((*h).to_string())))
        .collect();
    out.push_str(&header_cells.join(","));
    out.push_str("\r\n");

    for row in rows {
        let cells: Vec<String> = row.iter().map(escape_csv_cell).collect();
        out.push_str(&cells.join(","));
        out.push_str("\r\n");
    }
    out
}

pub fn with_career_columns(
    rows: Vec<RecordRow>,
    profiles: &HashMap<String, MemberCareer>,
) -> Vec<ExportRow> {
    rows.into_iter()
        .map(|record| {
            let profile = profiles.get(&record.member_id);
            ExportRow {
                career_role_name: profile.and_then(|p| p.career_role_name.clone()),
                yoe_years: profile.and_then(|p| p.yoe_years),
                item_type: None,
                record,
            }
        })
        .collect()
}

/// Converts open (status != Done) learning items into export rows matching decision #72.
pub fn learning_export_rows(
    items: Vec<LearningRow>,
    profiles: &HashMap<String, MemberCareer>,
) -> Vec<ExportRow> {
    items
        .into_iter()
        .filter(|item| item.status != RecordStatus::Done)
        .map(|item| {
            let profile = profiles.get(&item.member_id);
            let record = RecordRow {
                id: item.id,
                member_id: item.member_id,
                member_code: item.member_code,
                member_name: item.member_name,
                member_email: item.member_email,
                team_id: item.team_id,
                team_name: item.team_name,
                certificate_id: item.target_certificate_id.unwrap_or_default(),
                certificate_name: item.target_certificate_name.unwrap_or_default(),
                certificate_kind: CertificateKind::Exam,
                course_id: item.course_id,
                course_name: item.course_name,
                cert_type_name: None,
                provider_name: None,
                validity_months: None,
                cost: None,
                cost_currency: None,
                est_hours: None,
                status: item.status,
                progress: item.progress,
                planned_exam_date: item.planned_date,
                issued_date: None,
                certificate_url: None,
                has_evidence: false,
                via_company: false,
                refund_status: RefundStatus::NA,
                notes: item.notes,
                expiry_date: None,
                days_to_expiry: None,
                expiry_status: Some("N/A".to_string()),
                approval: None,
                approval_note: None,
                certificate_catalogue_status: None,
                renewed: false,
            };
            ExportRow {
                career_role_name: profile.and_then(|p| p.career_role_name.clone()),
                yoe_years: profile.and_then(|p| p.yoe_years),
                item_type: Some(ExportItemType::Learning),
                record,
            }
        })
        .collect()
}

pub const EXPORT_HEADERS: [&str; 28] = [
    "Code",
    "Full name",
    "Email",
    "Team",
    "Career role",
    "YoE",
    "Certificate",
    "Kind",
    "Provider",
    "Certificate type",
    "Validity (months)",
    "Course studied",
    "Cost",
    "Currency",
    "Duration (hours)",
    "Status",
    "Approval",
    "Progress (%)",
    "Planned exam date",
    "Issue date",
    "Expiry date",
    "Days left",
    "Expiry status",
    "Certificate link",
    "Registered through the company",
    "Refund status",
    "Notes",
    "Item type",
];

const EXPORT_COLUMN_WIDTHS: [f64; 28] = [
    16.0, 28.0, 28.0, 16.0, 16.0, 16.0, 28.0, 16.0, 16.0, 16.0, 16.0, 28.0, 16.0, 16.0, 16.0, 16.0,
    16.0, 16.0, 14.0, 14.0, 14.0, 16.0, 16.0, 16.0, 16.0, 16.0, 40.0, 16.0,
];

fn approval_cell(row: &RecordRow) -> Option<String> {
    if row.status == RecordStatus::Done {
        Some(
            row.approval
                .unwrap_or(ApprovalState::Approved)
                .label()
                .to_string(),
        )
    } else {
        None
    }
}

fn item_type_label(row: &ExportRow) -> &'static str {
    let resolved = row
        .item_type
        .unwrap_or(if row.record.status == RecordStatus::Done {
            ExportItemType::Certificate
        } else {
            ExportItemType::Learning
        });
    match resolved {
        ExportItemType::Learning => "Learning",
        ExportItemType::Certificate => "Certificate",
    }
}

fn format_date_or_raw(iso: Option<&str>) -> Option<String> {
    iso.map(|s| format_date_vn(s).unwrap_or_else(|_| s.to_string()))
}

pub fn records_to_csv(rows: &[ExportRow]) -> String {
    let body: Vec<Vec<CsvCell>> = rows
        .iter()
        .map(|row| {
            let r = &row.record;
            vec![
                CsvCell::from(r.member_code.as_str()),
                CsvCell::from(r.member_name.as_str()),
                CsvCell::from(r.member_email.as_str()),
                CsvCell::from(r.team_name.clone()),
                CsvCell::from(row.career_role_name.clone()),
                CsvCell::from(row.yoe_years),
                CsvCell::from(r.certificate_name.as_str()),
                CsvCell::from(r.certificate_kind.label()),
                CsvCell::from(r.provider_name.clone()),
                CsvCell::from(r.cert_type_name.clone()),
                CsvCell::from(r.validity_months),
                CsvCell::from(r.course_name.clone()),
                CsvCell::from(r.cost),
                CsvCell::from(r.cost_currency.map(|c| c.as_str().to_string())),
                CsvCell::from(r.est_hours),
                CsvCell::from(r.status.label()),
                CsvCell::from(approval_cell(r)),
                CsvCell::from(format!("{}%", r.progress)),
                CsvCell::from(format_date_or_raw(r.planned_exam_date.as_deref())),
                CsvCell::from(format_date_or_raw(r.issued_date.as_deref())),
                CsvCell::from(format_date_or_raw(r.expiry_date.as_deref())),
                CsvCell::from(r.days_to_expiry),
                CsvCell::from(expiry_status_label(r.expiry_status.as_deref())),
                CsvCell::from(r.certificate_url.clone()),
                CsvCell::from(if r.via_company { "Yes" } else { "No" }),
                CsvCell::from(r.refund_status.label()),
                CsvCell::from(r.notes.clone()),
                CsvCell::from(item_type_label(row)),
            ]
        })
        .collect();
    to_csv(&EXPORT_HEADERS, &body)
}

pub fn records_to_xlsx(rows: &[ExportRow]) -> Result<Vec<u8>, AppError> {
    let mut workbook = Workbook::new();
    let worksheet = workbook.add_worksheet();
    worksheet
        .set_name("Certificates")
        .map_err(export_write_error)?;

    let date_format = Format::new().set_num_format("dd/mm/yyyy");
    let percent_format = Format::new().set_num_format("0%");

    for (col_idx, (header, width)) in EXPORT_HEADERS
        .iter()
        .zip(EXPORT_COLUMN_WIDTHS.iter())
        .enumerate()
    {
        let c = col_idx as u16;
        worksheet
            .write_string(0, c, *header)
            .map_err(export_write_error)?;
        worksheet
            .set_column_width(c, *width)
            .map_err(export_write_error)?;
    }

    for (idx, row) in rows.iter().enumerate() {
        let r_idx = (idx + 1) as u32;
        let r = &row.record;

        write_opt_str(worksheet, r_idx, 0, Some(r.member_code.as_str()))?;
        write_opt_str(worksheet, r_idx, 1, Some(r.member_name.as_str()))?;
        write_opt_str(worksheet, r_idx, 2, Some(r.member_email.as_str()))?;
        write_opt_str(worksheet, r_idx, 3, r.team_name.as_deref())?;
        write_opt_str(worksheet, r_idx, 4, row.career_role_name.as_deref())?;
        write_opt_num(worksheet, r_idx, 5, row.yoe_years)?;
        write_opt_str(worksheet, r_idx, 6, Some(r.certificate_name.as_str()))?;
        write_opt_str(worksheet, r_idx, 7, Some(r.certificate_kind.label()))?;
        write_opt_str(worksheet, r_idx, 8, r.provider_name.as_deref())?;
        write_opt_str(worksheet, r_idx, 9, r.cert_type_name.as_deref())?;
        write_opt_num(worksheet, r_idx, 10, r.validity_months.map(f64::from))?;
        write_opt_str(worksheet, r_idx, 11, r.course_name.as_deref())?;
        write_opt_num(worksheet, r_idx, 12, r.cost)?;
        write_opt_str(worksheet, r_idx, 13, r.cost_currency.map(|c| c.as_str()))?;
        write_opt_num(worksheet, r_idx, 14, r.est_hours.map(f64::from))?;
        write_opt_str(worksheet, r_idx, 15, Some(r.status.label()))?;
        write_opt_str(worksheet, r_idx, 16, approval_cell(r).as_deref())?;
        worksheet
            .write_number_with_format(r_idx, 17, f64::from(r.progress) / 100.0, &percent_format)
            .map_err(export_write_error)?;
        write_opt_date(
            worksheet,
            r_idx,
            18,
            r.planned_exam_date.as_deref(),
            &date_format,
        )?;
        write_opt_date(worksheet, r_idx, 19, r.issued_date.as_deref(), &date_format)?;
        write_opt_date(worksheet, r_idx, 20, r.expiry_date.as_deref(), &date_format)?;
        write_opt_num(worksheet, r_idx, 21, r.days_to_expiry.map(f64::from))?;
        write_opt_str(
            worksheet,
            r_idx,
            22,
            Some(expiry_status_label(r.expiry_status.as_deref())),
        )?;
        write_opt_str(worksheet, r_idx, 23, r.certificate_url.as_deref())?;
        write_opt_str(
            worksheet,
            r_idx,
            24,
            Some(if r.via_company { "Yes" } else { "No" }),
        )?;
        write_opt_str(worksheet, r_idx, 25, Some(r.refund_status.label()))?;
        write_opt_str(worksheet, r_idx, 26, r.notes.as_deref())?;
        write_opt_str(worksheet, r_idx, 27, Some(item_type_label(row)))?;
    }

    workbook.save_to_buffer().map_err(export_write_error)
}

pub const CERTIFICATE_HEADERS: [&str; 8] = [
    "Name",
    "Kind",
    "Certificate type",
    "Provider",
    "Level",
    "Validity (months)",
    "Link",
    "Granting course",
];

pub const COURSE_HEADERS: [&str; 9] = [
    "Name",
    "Provider",
    "Grants",
    "Cost",
    "Currency",
    "Duration (hours)",
    "Refundable",
    "Refund conditions",
    "Link",
];

pub fn certificate_export_rows(certificates: &[CertificateRow]) -> Vec<Vec<CsvCell>> {
    certificates
        .iter()
        .map(|c| {
            let validity = if c.kind == CertificateKind::Exam {
                c.validity_months
            } else {
                None
            };
            vec![
                CsvCell::from(c.name.as_str()),
                CsvCell::from(c.kind.label()),
                CsvCell::from(c.cert_type_name.as_str()),
                CsvCell::from(c.provider_name.as_str()),
                CsvCell::from(c.level.clone()),
                CsvCell::from(validity),
                CsvCell::from(c.url.clone()),
                CsvCell::from(c.course_name.clone()),
            ]
        })
        .collect()
}

pub fn course_export_rows(courses: &[CourseRow]) -> Vec<Vec<CsvCell>> {
    courses
        .iter()
        .map(|c| {
            vec![
                CsvCell::from(c.name.as_str()),
                CsvCell::from(c.provider_name.as_str()),
                CsvCell::from(c.grants_certificate_name.clone()),
                CsvCell::from(c.cost),
                CsvCell::from(c.cost_currency.map(|cur| cur.as_str().to_string())),
                CsvCell::from(c.est_hours),
                CsvCell::from(if c.refundable { "Yes" } else { "No" }),
                CsvCell::from(if c.refundable {
                    c.refund_conditions.clone()
                } else {
                    None
                }),
                CsvCell::from(c.url.clone()),
            ]
        })
        .collect()
}

/// CSV holds the Certificates list only (same as the TS export).
pub fn catalogue_to_csv(certificates: &[CertificateRow]) -> String {
    let rows = certificate_export_rows(certificates);
    to_csv(&CERTIFICATE_HEADERS, &rows)
}

pub fn catalogue_to_xlsx(
    certificates: &[CertificateRow],
    courses: &[CourseRow],
) -> Result<Vec<u8>, AppError> {
    let mut workbook = Workbook::new();

    write_csv_sheet(
        &mut workbook,
        "Certificates",
        &CERTIFICATE_HEADERS,
        &certificate_export_rows(certificates),
    )?;
    write_csv_sheet(
        &mut workbook,
        "Courses",
        &COURSE_HEADERS,
        &course_export_rows(courses),
    )?;

    workbook.save_to_buffer().map_err(export_write_error)
}

fn write_csv_sheet(
    workbook: &mut Workbook,
    name: &str,
    headers: &[&str],
    rows: &[Vec<CsvCell>],
) -> Result<(), AppError> {
    let ws = workbook.add_worksheet();
    ws.set_name(name).map_err(export_write_error)?;
    for (col_idx, header) in headers.iter().enumerate() {
        let c = col_idx as u16;
        ws.write_string(0, c, *header).map_err(export_write_error)?;
        let width = if *header == "Name" {
            CATALOGUE_NAME_COLUMN_WIDTH
        } else {
            CATALOGUE_DEFAULT_COLUMN_WIDTH
        };
        ws.set_column_width(c, width).map_err(export_write_error)?;
    }
    for (row_idx, row) in rows.iter().enumerate() {
        let r = (row_idx + 1) as u32;
        for (col_idx, cell) in row.iter().enumerate() {
            let c = col_idx as u16;
            match cell {
                CsvCell::Null => {}
                CsvCell::Text(s) => {
                    ws.write_string(r, c, s).map_err(export_write_error)?;
                }
                CsvCell::Number(n) if n.is_finite() => {
                    ws.write_number(r, c, *n).map_err(export_write_error)?;
                }
                CsvCell::Number(_) => {}
            }
        }
    }
    Ok(())
}

fn write_opt_str(
    ws: &mut rust_xlsxwriter::Worksheet,
    row: u32,
    col: u16,
    value: Option<&str>,
) -> Result<(), AppError> {
    if let Some(s) = value {
        ws.write_string(row, col, s).map_err(export_write_error)?;
    }
    Ok(())
}

fn write_opt_num(
    ws: &mut rust_xlsxwriter::Worksheet,
    row: u32,
    col: u16,
    value: Option<f64>,
) -> Result<(), AppError> {
    if let Some(n) = value.filter(|v| v.is_finite()) {
        ws.write_number(row, col, n).map_err(export_write_error)?;
    }
    Ok(())
}

fn write_opt_date(
    ws: &mut rust_xlsxwriter::Worksheet,
    row: u32,
    col: u16,
    iso: Option<&str>,
    format: &Format,
) -> Result<(), AppError> {
    if let Some(serial) = iso.and_then(iso_to_excel_serial) {
        ws.write_number_with_format(row, col, serial as f64, format)
            .map_err(export_write_error)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::models::{CatalogueStatus, Currency};

    #[test]
    fn csv_injection_guard_prefixes_dangerous_strings_but_not_numbers() {
        assert_eq!(
            escape_csv_cell(&CsvCell::from("=SUM(A1:A2)")),
            "'=SUM(A1:A2)"
        );
        assert_eq!(escape_csv_cell(&CsvCell::from("+cmd")), "'+cmd");
        assert_eq!(escape_csv_cell(&CsvCell::from("-1+1")), "'-1+1");
        assert_eq!(escape_csv_cell(&CsvCell::from("@evil")), "'@evil");
        assert_eq!(escape_csv_cell(&CsvCell::from("\tcell")), "'\tcell");
        assert_eq!(escape_csv_cell(&CsvCell::from("\rcell")), "\"'\rcell\"");
        assert_eq!(escape_csv_cell(&CsvCell::Number(-42.0)), "-42");
        assert_eq!(
            escape_csv_cell(&CsvCell::from("a, \"b\"")),
            "\"a, \"\"b\"\"\""
        );
    }

    #[test]
    fn to_csv_emits_utf8_bom_and_crlf() {
        let csv = to_csv(
            &["Name", "Formula"],
            &[vec![CsvCell::from("Nguyễn Văn A"), CsvCell::from("=1+1")]],
        );
        assert!(csv.starts_with('\u{FEFF}'));
        assert!(csv.ends_with("\r\n"));
        assert!(csv.contains("Name,Formula\r\nNguyễn Văn A,'=1+1\r\n"));
    }

    #[test]
    fn xlsx_exports_produce_valid_zip_bytes() {
        let row = ExportRow {
            record: RecordRow {
                id: "r1".into(),
                member_id: "m1".into(),
                member_code: "EMP001".into(),
                member_name: "Nguyen Van A".into(),
                member_email: "a@example.com".into(),
                team_id: None,
                team_name: Some("Platform".into()),
                certificate_id: "c1".into(),
                certificate_name: "AWS SAA".into(),
                certificate_kind: CertificateKind::Exam,
                course_id: None,
                course_name: None,
                cert_type_name: Some("Cloud".into()),
                provider_name: Some("AWS".into()),
                validity_months: Some(36),
                cost: Some(150.0),
                cost_currency: Some(Currency::Usd),
                est_hours: Some(40),
                status: RecordStatus::Done,
                progress: 100,
                planned_exam_date: None,
                issued_date: Some("2026-03-14".into()),
                certificate_url: Some("https://example.com".into()),
                has_evidence: true,
                via_company: true,
                refund_status: RefundStatus::Paid,
                notes: Some("Passed".into()),
                expiry_date: Some("2029-03-14".into()),
                days_to_expiry: Some(1000),
                expiry_status: Some("Active".into()),
                approval: Some(ApprovalState::Approved),
                approval_note: None,
                certificate_catalogue_status: Some(CatalogueStatus::Approved),
                renewed: false,
            },
            career_role_name: Some("Senior Engineer".into()),
            yoe_years: Some(5.0),
            item_type: Some(ExportItemType::Certificate),
        };
        let bytes = records_to_xlsx(&[row]).unwrap();
        assert_eq!(&bytes[0..4], b"PK\x03\x04");

        let cert = CertificateRow {
            id: "c1".into(),
            name: "AWS SAA".into(),
            kind: CertificateKind::Exam,
            cert_type_id: None,
            cert_type_name: "Cloud".into(),
            provider_id: None,
            provider_name: "AWS".into(),
            level: Some("Associate".into()),
            validity_months: Some(36),
            url: None,
            course_id: None,
            course_name: None,
            catalogue_status: CatalogueStatus::Approved,
            proposed_provider: None,
            proposal_reason: None,
        };
        let cat_bytes = catalogue_to_xlsx(&[cert], &[]).unwrap();
        assert_eq!(&cat_bytes[0..4], b"PK\x03\x04");
    }

    #[test]
    fn catalogue_csv_matches_ts_columns_and_kind_labels() {
        let mk = |kind, validity| CertificateRow {
            id: "c".into(),
            name: "AWS SAA".into(),
            kind,
            cert_type_id: None,
            cert_type_name: "Cloud".into(),
            provider_id: None,
            provider_name: "AWS".into(),
            level: Some("Associate".into()),
            validity_months: validity,
            url: Some("https://x.test".into()),
            course_id: None,
            course_name: None,
            catalogue_status: CatalogueStatus::Approved,
            proposed_provider: None,
            proposal_reason: None,
        };
        let csv = catalogue_to_csv(&[
            mk(CertificateKind::Exam, Some(36)),
            mk(CertificateKind::Completion, Some(12)),
        ]);
        let lines: Vec<&str> = csv.trim_start_matches('\u{FEFF}').lines().collect();
        assert_eq!(
            lines[0],
            "Name,Kind,Certificate type,Provider,Level,Validity (months),Link,Granting course"
        );
        assert_eq!(
            lines[1],
            "AWS SAA,Certificate,Cloud,AWS,Associate,36,https://x.test,"
        );
        assert_eq!(
            lines[2],
            "AWS SAA,Course completion,Cloud,AWS,Associate,,https://x.test,"
        );
        assert_eq!(COURSE_HEADERS.len(), 9);
        assert!(!COURSE_HEADERS.contains(&"Prepares for"));
    }
}
