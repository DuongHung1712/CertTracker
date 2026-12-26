use std::collections::{BTreeMap, HashMap};
use std::io::{Cursor, Read};

use calamine::{Data, DataRef, ExcelDateTime, ExcelDateTimeType, Reader, Sheets};
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use url::Url;

use crate::domain::dates::{excel_serial_to_date, fold_text, to_iso_date};
use crate::domain::models::{Currency, RecordStatus, RefundStatus};

pub const MAX_IMPORT_BYTES: usize = 4 * 1024 * 1024;
pub const MAX_IMPORT_ROWS: usize = 2000;
pub const MAX_RAW_ROWS: usize = 20_000;
pub const MAX_IMPORT_COLUMNS: usize = 200;
pub const MAX_SCANNED_SHEETS: usize = 10;
pub const MAX_VALUE_CELLS: usize = 400_000;
pub const IMPORT_CHUNK_SIZE: usize = 500;
pub const MAX_STORED_TEXT: usize = 500;
const SCAN_ROWS: usize = 10;
const MAX_EMAIL_LENGTH: usize = 254;
const MAX_NOTES_LENGTH: usize = 2000;
const MAX_HOURS: i32 = 10_000;
const MAX_COST: f64 = 9_999_999_999.99;

const ZIP_MAGIC: [u8; 4] = [0x50, 0x4b, 0x03, 0x04];
const OLE_MAGIC: [u8; 8] = [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1];

/// `.xlsx` starts with ZIP magic `PK\x03\x04`, `.xls` starts with OLE magic.
pub fn is_excel_file(bytes: &[u8]) -> bool {
    bytes.starts_with(&ZIP_MAGIC) || bytes.starts_with(&OLE_MAGIC)
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum CellValue {
    String(String),
    Number(f64),
    Bool(bool),
    Null,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub enum ImportField {
    MemberName,
    Email,
    Team,
    RecordType,
    CourseName,
    Provider,
    CertType,
    ValidityMonths,
    Cost,
    CostCurrency,
    EstHours,
    CourseStudied,
    Status,
    Progress,
    PlannedExamDate,
    IssuedDate,
    CertificateUrl,
    ViaCompany,
    RefundStatus,
    Notes,
}

impl ImportField {
    pub const ALL: [ImportField; 20] = [
        Self::MemberName,
        Self::Email,
        Self::Team,
        Self::RecordType,
        Self::CourseName,
        Self::Provider,
        Self::CertType,
        Self::ValidityMonths,
        Self::Cost,
        Self::CostCurrency,
        Self::EstHours,
        Self::CourseStudied,
        Self::Status,
        Self::Progress,
        Self::PlannedExamDate,
        Self::IssuedDate,
        Self::CertificateUrl,
        Self::ViaCompany,
        Self::RefundStatus,
        Self::Notes,
    ];

    pub fn label(self) -> &'static str {
        match self {
            Self::MemberName => "Full name",
            Self::Email => "Email",
            Self::Team => "Team",
            Self::RecordType => "Item type",
            Self::CourseName => "Certificate",
            Self::Provider => "Provider",
            Self::CertType => "Certificate type",
            Self::ValidityMonths => "Validity (months)",
            Self::Cost => "Cost",
            Self::CostCurrency => "Currency",
            Self::EstHours => "Study hours",
            Self::CourseStudied => "Course studied",
            Self::Status => "Status",
            Self::Progress => "Progress (%)",
            Self::PlannedExamDate => "Planned exam date",
            Self::IssuedDate => "Issued date",
            Self::CertificateUrl => "Certificate link",
            Self::ViaCompany => "Registered through the company",
            Self::RefundStatus => "Refund status",
            Self::Notes => "Notes",
        }
    }

    pub fn aliases(self) -> &'static [&'static str] {
        match self {
            Self::MemberName => &[
                "ho ten",
                "ho va ten",
                "ten",
                "full name",
                "name",
                "thanh vien",
                "member",
                "nhan vien",
            ],
            Self::Email => &["email", "e-mail", "mail", "email cong ty"],
            Self::Team => &["team", "nhom"],
            Self::RecordType => &["item type", "loai muc"],
            Self::CourseName => &[
                "khoa hoc",
                "ten khoa hoc",
                "chung chi",
                "ten chung chi",
                "course",
                "cert",
                "certification",
                "certificate",
            ],
            Self::Provider => &["nha cung cap", "provider", "hang", "vendor", "to chuc cap"],
            Self::CertType => &[
                "loai",
                "loai chung chi",
                "cert type",
                "certtype",
                "certificate type",
                "type",
                "linh vuc",
            ],
            Self::ValidityMonths => &[
                "thoi han",
                "thoi han (thang)",
                "validity",
                "validity months",
                "validity (months)",
            ],
            Self::Cost => &["cost", "chi phi"],
            Self::CostCurrency => &["currency", "loai tien", "tien te"],
            Self::EstHours => &[
                "study hours",
                "duration",
                "duration (hours)",
                "so gio",
                "gio hoc",
            ],
            Self::CourseStudied => &["course studied", "khoa hoc da hoc"],
            Self::Status => &["trang thai", "status", "tinh trang"],
            Self::Progress => &["tien do", "tien do (%)", "progress", "progress (%)", "%"],
            Self::PlannedExamDate => &[
                "ngay thi du kien",
                "ngay thi",
                "planned exam date",
                "exam date",
                "du kien thi",
            ],
            Self::IssuedDate => &[
                "ngay cap",
                "issued date",
                "issue date",
                "ngay dat",
                "ngay nhan",
            ],
            Self::CertificateUrl => &[
                "link chung chi",
                "certificate url",
                "certificate link",
                "link",
                "url",
            ],
            Self::ViaCompany => &[
                "qua cong ty",
                "dang ky qua cong ty",
                "via company",
                "registered through the company",
                "cong ty tai tro",
            ],
            Self::RefundStatus => &[
                "hoan tien",
                "trang thai hoan tien",
                "refund",
                "refund status",
            ],
            Self::Notes => &["ghi chu", "notes", "note", "mo ta"],
        }
    }
}

fn lookup_header_field(folded: &str) -> Option<ImportField> {
    ImportField::ALL
        .into_iter()
        .find(|&field| field.aliases().contains(&folded))
}

#[derive(Debug, Clone)]
pub struct ImportTableRow {
    pub row_number: usize,
    pub cells: Vec<CellValue>,
}

#[derive(Debug, Clone)]
pub struct ImportTable {
    pub sheet_name: String,
    pub header_row_number: usize,
    pub headers: Vec<String>,
    pub map: HashMap<ImportField, usize>,
    pub unknown_columns: Vec<String>,
    pub rows: Vec<ImportTableRow>,
    pub date1904: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ImportRecordType {
    Certificate,
    Learning,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProgressMode {
    Fraction,
    Percent,
}

fn is_excel_error(text: &str) -> bool {
    matches!(
        text.to_ascii_uppercase().as_str(),
        "#N/A"
            | "#REF!"
            | "#VALUE!"
            | "#DIV/0!"
            | "#NAME?"
            | "#NULL!"
            | "#NUM!"
            | "#SPILL!"
            | "#CALC!"
    )
}

fn strip_invisible(text: &str) -> String {
    text.chars()
        .filter(|&c| !matches!(c, '\u{200b}'..='\u{200d}' | '\u{feff}'))
        .collect()
}

fn cell_to_raw_string(cell: &CellValue) -> Option<String> {
    match cell {
        CellValue::Null => None,
        CellValue::String(s) => Some(s.clone()),
        CellValue::Bool(b) => Some(b.to_string()),
        CellValue::Number(n) => {
            if !n.is_finite() {
                None
            } else if n.fract() == 0.0 && n.abs() < 1e15 {
                Some(format!("{}", *n as i64))
            } else {
                Some(format!("{n}"))
            }
        }
    }
}

pub fn cell_text(cell: Option<&CellValue>) -> Option<String> {
    let raw = cell.and_then(cell_to_raw_string)?;
    let cleaned = strip_invisible(&raw);
    let collapsed = cleaned.split_whitespace().collect::<Vec<_>>().join(" ");
    if collapsed.is_empty() || is_excel_error(&collapsed) {
        None
    } else {
        Some(collapsed)
    }
}

pub fn normalize_notes(cell: Option<&CellValue>) -> Option<String> {
    let raw = cell.and_then(cell_to_raw_string)?;
    let cleaned = strip_invisible(&raw)
        .replace("\r\n", "\n")
        .replace('\r', "\n");
    let lines: Vec<String> = cleaned
        .split('\n')
        .map(|line| line.split_whitespace().collect::<Vec<_>>().join(" "))
        .collect();
    let joined = lines.join("\n").trim().to_string();
    if joined.is_empty() || is_excel_error(&joined) {
        None
    } else {
        Some(joined)
    }
}

pub fn normalize_name(cell: Option<&CellValue>) -> Option<String> {
    cell_text(cell)
}

pub fn normalize_email(cell: Option<&CellValue>) -> Result<String, String> {
    let raw = match cell_text(cell) {
        Some(s) => s,
        None => return Err("a value is required.".to_string()),
    };
    let text = if raw
        .get(..7)
        .is_some_and(|p| p.eq_ignore_ascii_case("mailto:"))
    {
        &raw[7..]
    } else {
        raw.as_str()
    };
    if text.is_empty() {
        return Err("a value is required.".to_string());
    }
    if text.chars().count() > MAX_EMAIL_LENGTH {
        return Err(format!("too long ({MAX_EMAIL_LENGTH} characters at most)."));
    }
    let email = text.to_lowercase();
    if is_valid_email_shape(&email) {
        Ok(email)
    } else {
        Err(format!("\"{text}\" is not a valid email address."))
    }
}

pub fn is_valid_email_shape(email: &str) -> bool {
    if email.is_empty() || email.chars().any(char::is_whitespace) {
        return false;
    }
    let mut parts = email.split('@');
    let Some(local) = parts.next() else {
        return false;
    };
    let Some(domain) = parts.next() else {
        return false;
    };
    if parts.next().is_some() || local.is_empty() || domain.is_empty() {
        return false;
    }
    let Some((host, tld)) = domain.split_once('.') else {
        return false;
    };
    !host.is_empty() && !tld.is_empty() && !domain.ends_with('.')
}

pub fn normalize_record_type(cell: Option<&CellValue>) -> Result<Option<ImportRecordType>, String> {
    let Some(text) = cell_text(cell) else {
        return Ok(None);
    };
    match fold_text(&text).as_str() {
        "certificate" | "cert" | "chung chi" => Ok(Some(ImportRecordType::Certificate)),
        "learning" | "course" | "hoc tap" | "dang hoc" => Ok(Some(ImportRecordType::Learning)),
        _ => Err(format!(
            "\"{text}\" is not an item type. Use Certificate or Learning."
        )),
    }
}

pub fn normalize_status(cell: Option<&CellValue>) -> Result<Option<RecordStatus>, String> {
    let Some(text) = cell_text(cell) else {
        return Ok(None);
    };
    let normalized = text
        .chars()
        .map(|c| if c == '_' || c == '-' { ' ' } else { c })
        .collect::<String>();
    let key = fold_text(&normalized);
    let status = match key.as_str() {
        "done" | "completed" | "complete" | "hoan thanh" | "da hoan thanh" | "xong" | "da xong"
        | "pass" | "passed" | "dat" | "da dat" | "da thi dat" | "certified" | "co chung chi" => {
            Some(RecordStatus::Done)
        }
        "in progress" | "inprogress" | "dang hoc" | "dang lam" | "dang on" | "dang on thi"
        | "studying" | "learning" | "ongoing" | "doing" | "wip" => Some(RecordStatus::InProgress),
        "not started" | "chua bat dau" | "chua hoc" | "chua" | "todo" | "to do" | "planned"
        | "ke hoach" | "du kien" => Some(RecordStatus::NotStarted),
        _ => None,
    };
    match status {
        Some(s) => Ok(Some(s)),
        None => Err(format!(
            "\"{text}\" is not a known status. Use Completed, In progress or Not started."
        )),
    }
}

pub fn parse_number(cell: Option<&CellValue>) -> Option<f64> {
    if let Some(CellValue::Number(n)) = cell {
        return if n.is_finite() { Some(*n) } else { None };
    }
    let text = cell_text(cell)?;
    let normalized = if is_comma_decimal(&text) {
        text.replace(',', ".")
    } else {
        text
    };
    if is_plain_decimal(&normalized) {
        normalized.parse::<f64>().ok().filter(|n| n.is_finite())
    } else {
        None
    }
}

fn is_comma_decimal(s: &str) -> bool {
    let body = s.strip_prefix('-').unwrap_or(s);
    let Some((int_part, frac_part)) = body.split_once(',') else {
        return false;
    };
    !int_part.is_empty()
        && !frac_part.is_empty()
        && int_part.bytes().all(|b| b.is_ascii_digit())
        && frac_part.bytes().all(|b| b.is_ascii_digit())
}

fn is_plain_decimal(s: &str) -> bool {
    let body = s.strip_prefix('-').unwrap_or(s);
    if let Some((int_part, frac_part)) = body.split_once('.') {
        !int_part.is_empty()
            && !frac_part.is_empty()
            && int_part.bytes().all(|b| b.is_ascii_digit())
            && frac_part.bytes().all(|b| b.is_ascii_digit())
    } else {
        !body.is_empty() && body.bytes().all(|b| b.is_ascii_digit())
    }
}

/// Decision #23: fractions only if every numeric (non-"%") cell is within 0..=1.
pub fn detect_progress_mode(cells: &[Option<&CellValue>]) -> ProgressMode {
    let mut count = 0usize;
    let mut all_unit = true;
    for cell in cells {
        if let Some(CellValue::String(s)) = cell {
            if s.contains('%') {
                continue;
            }
        }
        if let Some(value) = parse_number(*cell) {
            count += 1;
            if !(0.0..=1.0).contains(&value) {
                all_unit = false;
            }
        }
    }
    if count > 0 && all_unit {
        ProgressMode::Fraction
    } else {
        ProgressMode::Percent
    }
}

/// Rounds scaled float using 6-decimal stabilization to avoid `0.285 * 100 = 28.499999999999996` drift.
pub fn progress_to_percent(
    cell: Option<&CellValue>,
    mode: ProgressMode,
) -> Result<Option<i32>, String> {
    let Some(text) = cell_text(cell) else {
        return Ok(None);
    };
    let is_percent_text = text.ends_with('%');
    let stripped_cell = if is_percent_text {
        CellValue::String(text[..text.len() - 1].to_string())
    } else {
        cell.cloned().unwrap_or(CellValue::Null)
    };
    let Some(value) = parse_number(Some(&stripped_cell)) else {
        return Err(format!("\"{text}\" is not a number."));
    };
    let scaled = if is_percent_text || mode == ProgressMode::Percent {
        value
    } else {
        value * 100.0
    };
    let stabilized = (scaled * 1_000_000.0).round() / 1_000_000.0;
    let percent = js_math_round(stabilized);
    if !(0..=100).contains(&percent) {
        Err(format!("\"{text}\" is outside 0–100%."))
    } else {
        Ok(Some(percent))
    }
}

fn js_math_round(v: f64) -> i32 {
    (v + 0.5).floor() as i32
}

pub fn parse_import_date(
    cell: Option<&CellValue>,
    date1904: bool,
) -> Result<Option<String>, String> {
    if let Some(CellValue::Number(serial)) = cell {
        return match excel_serial_to_date(*serial, date1904) {
            Some(iso) => Ok(Some(iso)),
            None => Err(format!("\"{serial}\" is not a valid date (dd/mm/yyyy).")),
        };
    }
    let Some(text) = cell_text(cell) else {
        return Ok(None);
    };
    if is_five_digit_serial(&text) {
        if let Ok(serial) = text.parse::<f64>() {
            return match excel_serial_to_date(serial, date1904) {
                Some(iso) => Ok(Some(iso)),
                None => Err(format!("\"{text}\" is not a valid date (dd/mm/yyyy).")),
            };
        }
    }
    let date_part = text.split(' ').next().unwrap_or(&text);
    let iso = if let Some((y, rest)) = date_part.split_once('-') {
        if y.len() == 4 {
            if let Some((m, d)) = rest.split_once('-') {
                to_iso_date(&format!("{y}-{m:0>2}-{d:0>2}"))
            } else {
                None
            }
        } else {
            to_iso_date(&date_part.replace(['.', '-'], "/"))
        }
    } else {
        to_iso_date(&date_part.replace(['.', '-'], "/"))
    };
    match iso {
        Some(v) => Ok(Some(v)),
        None => Err(format!("\"{text}\" is not a valid date (dd/mm/yyyy).")),
    }
}

fn is_five_digit_serial(text: &str) -> bool {
    let (int_part, frac_part) = match text.split_once('.') {
        Some((i, f)) => (i, Some(f)),
        None => (text, None),
    };
    int_part.len() == 5
        && int_part.bytes().all(|b| b.is_ascii_digit())
        && frac_part
            .map(|f| !f.is_empty() && f.bytes().all(|b| b.is_ascii_digit()))
            .unwrap_or(true)
}

pub fn normalize_boolean(cell: Option<&CellValue>) -> Result<Option<bool>, String> {
    if let Some(CellValue::Bool(b)) = cell {
        return Ok(Some(*b));
    }
    let Some(text) = cell_text(cell) else {
        return Ok(None);
    };
    match fold_text(&text).as_str() {
        "x" | "v" | "yes" | "y" | "true" | "1" | "co" | "dung" => Ok(Some(true)),
        "no" | "n" | "false" | "0" | "khong" | "sai" => Ok(Some(false)),
        _ => Err(format!("\"{text}\" is not yes or no.")),
    }
}

pub fn normalize_refund(cell: Option<&CellValue>) -> Result<Option<RefundStatus>, String> {
    let Some(text) = cell_text(cell) else {
        return Ok(None);
    };
    let status = match fold_text(&text).as_str() {
        "not applicable" | "n a" | "na" | "n/a" | "khong" | "khong ap dung" | "n_a" => {
            Some(RefundStatus::NA)
        }
        "pending" | "cho" | "dang cho" | "cho duyet" => Some(RefundStatus::Pending),
        "approved" | "duyet" | "da duyet" => Some(RefundStatus::Approved),
        "rejected" | "tu choi" => Some(RefundStatus::Rejected),
        "refunded" | "paid" | "da hoan" | "da hoan tien" | "da tra" => Some(RefundStatus::Paid),
        _ => None,
    };
    match status {
        Some(s) => Ok(Some(s)),
        None => Err(format!(
            "\"{text}\" is not a known refund status. Use Not applicable, Pending, Approved, Rejected or Refunded."
        )),
    }
}

pub fn normalize_url(cell: Option<&CellValue>) -> Result<Option<String>, String> {
    let Some(text) = cell_text(cell) else {
        return Ok(None);
    };
    let starts_with_ci = |prefix: &str| {
        text.get(..prefix.len())
            .is_some_and(|p| p.eq_ignore_ascii_case(prefix))
    };
    let ok_scheme = starts_with_ci("http://") || starts_with_ci("https://");
    if ok_scheme && Url::parse(&text).is_ok() {
        Ok(Some(text))
    } else {
        Err(format!("\"{text}\" must start with http:// or https://."))
    }
}

pub fn parse_validity_months(cell: Option<&CellValue>) -> Result<Option<i32>, String> {
    let Some(text) = cell_text(cell) else {
        return Ok(None);
    };
    let key = fold_text(&text);
    if matches!(
        key.as_str(),
        "khong het han"
            | "khong thoi han"
            | "vinh vien"
            | "no expiry"
            | "lifetime"
            | "none"
            | "khong"
    ) {
        return Ok(None);
    }

    let digits_end = key.bytes().take_while(|b| b.is_ascii_digit()).count();
    if digits_end == 0 {
        return Err(format!(
            "\"{text}\" is not a valid number of months (a whole number up to 600, or \"no expiry\")."
        ));
    }
    let num: i32 = key[..digits_end].parse().unwrap_or(0);
    let unit = key[digits_end..].trim();
    let months = match unit {
        "" | "thang" | "month" | "months" | "m" => Some(num),
        "nam" | "year" | "years" | "y" => num.checked_mul(12),
        _ => None,
    };
    match months {
        Some(m) if (1..=600).contains(&m) => Ok(Some(m)),
        _ => Err(format!(
            "\"{text}\" is not a valid number of months (a whole number up to 600, or \"no expiry\")."
        )),
    }
}

pub fn parse_cost(cell: Option<&CellValue>) -> Result<Option<f64>, String> {
    let Some(text) = cell_text(cell) else {
        return Ok(None);
    };
    if let Some(CellValue::Number(n)) = cell {
        return if n.is_finite() && *n >= 0.0 && *n <= MAX_COST {
            Ok(Some(*n))
        } else {
            Err(format!("\"{text}\" is not a valid amount."))
        };
    }
    let folded = fold_text(&text);
    let stripped = folded
        .replace(['$', '₫'], "")
        .replace("vnd", "")
        .replace("usd", "");
    let bare = stripped.split_whitespace().collect::<String>();
    let bare = bare.strip_suffix('d').unwrap_or(&bare);
    let normalized = if is_us_thousands(bare) {
        bare.replace(',', "")
    } else if is_eu_thousands(bare) {
        bare.replace('.', "").replace(',', ".")
    } else {
        bare.to_string()
    };
    let val = parse_number(Some(&CellValue::String(normalized)));
    match val {
        Some(v) if (0.0..=MAX_COST).contains(&v) => Ok(Some(v)),
        _ => Err(format!("\"{text}\" is not a valid amount.")),
    }
}

fn is_us_thousands(s: &str) -> bool {
    let (int_part, frac_part) = match s.split_once('.') {
        Some((i, f)) => (i, Some(f)),
        None => (s, None),
    };
    let groups: Vec<&str> = int_part.split(',').collect();
    groups.len() >= 2
        && (1..=3).contains(&groups[0].len())
        && groups[0].bytes().all(|b| b.is_ascii_digit())
        && groups[1..]
            .iter()
            .all(|g| g.len() == 3 && g.bytes().all(|b| b.is_ascii_digit()))
        && frac_part
            .map(|f| !f.is_empty() && f.bytes().all(|b| b.is_ascii_digit()))
            .unwrap_or(true)
}

fn is_eu_thousands(s: &str) -> bool {
    let (int_part, frac_part) = match s.split_once(',') {
        Some((i, f)) => (i, Some(f)),
        None => (s, None),
    };
    let groups: Vec<&str> = int_part.split('.').collect();
    groups.len() >= 2
        && (1..=3).contains(&groups[0].len())
        && groups[0].bytes().all(|b| b.is_ascii_digit())
        && groups[1..]
            .iter()
            .all(|g| g.len() == 3 && g.bytes().all(|b| b.is_ascii_digit()))
        && frac_part
            .map(|f| !f.is_empty() && f.bytes().all(|b| b.is_ascii_digit()))
            .unwrap_or(true)
}

pub fn parse_currency(cell: Option<&CellValue>) -> Result<Option<Currency>, String> {
    let Some(text) = cell_text(cell) else {
        return Ok(None);
    };
    match fold_text(&text).as_str() {
        "vnd" | "d" | "₫" | "dong" | "viet nam dong" => Ok(Some(Currency::Vnd)),
        "usd" | "$" | "us$" | "dollar" | "dollars" | "us dollar" | "do la" | "do la my" | "do" => {
            Ok(Some(Currency::Usd))
        }
        _ => Err(format!(
            "\"{text}\" is not a known currency. Use VND or USD."
        )),
    }
}

pub fn parse_study_hours(cell: Option<&CellValue>) -> Result<Option<i32>, String> {
    let Some(text) = cell_text(cell) else {
        return Ok(None);
    };
    let key = fold_text(&text);
    let digits_end = key.bytes().take_while(|b| b.is_ascii_digit()).count();
    if digits_end == 0 {
        return Err(format!("\"{text}\" must be a whole number above 0."));
    }
    let unit = key[digits_end..].trim();
    if !matches!(unit, "" | "h" | "hour" | "hours" | "gio") {
        return Err(format!("\"{text}\" must be a whole number above 0."));
    }
    match key[..digits_end].parse::<i32>() {
        Ok(v) if (1..=MAX_HOURS).contains(&v) => Ok(Some(v)),
        _ => Err(format!("\"{text}\" must be a whole number above 0.")),
    }
}

fn calamine_data_to_cell(data: &Data) -> CellValue {
    match data {
        Data::Empty | Data::Error(_) => CellValue::Null,
        Data::String(s) | Data::DateTimeIso(s) | Data::DurationIso(s) => {
            CellValue::String(s.clone())
        }
        Data::Int(i) => CellValue::Number(*i as f64),
        Data::Float(f) => CellValue::Number(*f),
        Data::Bool(b) => CellValue::Bool(*b),
        Data::DateTime(dt) => CellValue::Number(dt.as_f64()),
    }
}

fn map_headers(row: &[CellValue]) -> (HashMap<ImportField, usize>, Vec<String>, Vec<String>) {
    let mut map = HashMap::new();
    let mut unknown = Vec::new();
    let mut duplicates = Vec::new();
    for (idx, cell) in row.iter().enumerate() {
        let Some(text) = cell_text(Some(cell)) else {
            continue;
        };
        match lookup_header_field(&fold_text(&text)) {
            None => unknown.push(text),
            Some(field) => match map.entry(field) {
                std::collections::hash_map::Entry::Vacant(e) => {
                    e.insert(idx);
                }
                std::collections::hash_map::Entry::Occupied(_) => {
                    duplicates.push(text);
                }
            },
        }
    }
    (map, unknown, duplicates)
}

const READ_ERROR: &str = "Could not read the file. It may be damaged or password protected.";
const MAX_MERGED_CELLS: usize = 300_000;
const MERGE_TOO_LARGE: &str = "The file has merged cell ranges that are too large.";
const MAX_UNCOMPRESSED_BYTES: u64 = 50 * 1024 * 1024;
const ZIP_TOO_LARGE: &str =
    "The Excel file is too large once unpacked (50 MB at most). Split it and import it in parts.";
const BAD_ZIP: &str = "The Excel file is not valid (its zip structure is damaged).";

/// Zip-bomb guard: declared sizes are attacker-controlled, so every entry is actually inflated
/// under a hard output cap shared across the archive.
fn check_zip(bytes: &[u8]) -> Result<(), String> {
    let mut archive = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| BAD_ZIP.to_string())?;
    let mut declared = 0u64;
    for i in 0..archive.len() {
        let entry = archive.by_index_raw(i).map_err(|_| BAD_ZIP.to_string())?;
        declared = declared.saturating_add(entry.size());
        if declared > MAX_UNCOMPRESSED_BYTES {
            return Err(ZIP_TOO_LARGE.to_string());
        }
    }
    let mut inflated = 0u64;
    for i in 0..archive.len() {
        let entry = archive.by_index(i).map_err(|_| BAD_ZIP.to_string())?;
        let budget = MAX_UNCOMPRESSED_BYTES - inflated;
        let n = std::io::copy(&mut entry.take(budget + 1), &mut std::io::sink())
            .map_err(|_| BAD_ZIP.to_string())?;
        inflated += n;
        if inflated > MAX_UNCOMPRESSED_BYTES {
            return Err(ZIP_TOO_LARGE.to_string());
        }
    }
    Ok(())
}

/// Workbook-level `date1904` flag of an xlsx (calamine keeps it private). Part name is matched
/// case-insensitively like calamine does; the attribute tolerates whitespace and either quote.
fn read_date1904(bytes: &[u8]) -> bool {
    let Ok(mut archive) = zip::ZipArchive::new(Cursor::new(bytes)) else {
        return false;
    };
    let Some(name) = archive
        .file_names()
        .find(|n| n.eq_ignore_ascii_case("xl/workbook.xml"))
        .map(str::to_owned)
    else {
        return false;
    };
    let Ok(file) = archive.by_name(&name) else {
        return false;
    };
    let mut xml = String::new();
    if file
        .take(MAX_UNCOMPRESSED_BYTES)
        .read_to_string(&mut xml)
        .is_err()
    {
        return false;
    }
    let Some(pos) = xml.find("date1904") else {
        return false;
    };
    let rest = xml[pos + "date1904".len()..].trim_start();
    let Some(rest) = rest.strip_prefix('=') else {
        return false;
    };
    let mut chars = rest.trim_start().chars();
    let Some(quote @ ('"' | '\'')) = chars.next() else {
        return false;
    };
    let value: String = chars.take_while(|c| *c != quote).collect();
    matches!(value.trim().to_ascii_lowercase().as_str(), "1" | "true")
}

/// True when calamine converted this date with the 1904 epoch (its flag is private, so compare
/// against the 1900 conversion of the same serial).
fn datetime_is_1904(dt: &ExcelDateTime) -> bool {
    dt.as_datetime()
        != ExcelDateTime::new(dt.as_f64(), ExcelDateTimeType::DateTime, false).as_datetime()
}

enum ScanFail {
    /// The sheet could not be read; it is skipped like TS skips an empty sheet.
    Unreadable,
    Limit(String),
}

/// Non-empty cells of one sheet plus the bounds calamine would have given its dense range.
struct SheetScan {
    start: (usize, usize),
    end: (usize, usize),
    cells: Vec<(usize, usize, CellValue)>,
    non_empty_count: usize,
    max_val_row: usize,
    saw_1904: bool,
}

/// Single sparse pass over a sheet's cells: never allocates from the (untrusted) used range, only
/// from cells that hold text, which are charged to the workbook-wide `remaining` budget.
fn scan_cells(
    cells: impl Iterator<Item = Result<(u32, u32, Data), ()>>,
    remaining: usize,
) -> Result<Option<SheetScan>, ScanFail> {
    let mut scan = SheetScan {
        start: (usize::MAX, usize::MAX),
        end: (0, 0),
        cells: Vec::new(),
        non_empty_count: 0,
        max_val_row: 0,
        saw_1904: false,
    };
    let mut any = false;
    for item in cells {
        let (r, c, data) = item.map_err(|()| ScanFail::Unreadable)?;
        let (r, c) = (r as usize, c as usize);
        any = true;
        scan.start = (scan.start.0.min(r), scan.start.1.min(c));
        scan.end = (scan.end.0.max(r), scan.end.1.max(c));
        if let Data::DateTime(dt) = &data {
            scan.saw_1904 |= datetime_is_1904(dt);
        }
        let cell = calamine_data_to_cell(&data);
        if cell_text(Some(&cell)).is_none() {
            continue;
        }
        scan.non_empty_count += 1;
        if scan.non_empty_count > remaining {
            return Err(ScanFail::Limit(
                "The file has too many cells with data. Split it and import it in parts."
                    .to_string(),
            ));
        }
        scan.max_val_row = scan.max_val_row.max(r);
        if r < MAX_RAW_ROWS {
            scan.cells.push((r, c, cell));
        }
    }
    Ok(any.then_some(scan))
}

/// Adapts a calamine streaming cell reader (xlsx/xlsb), dropping empty cells.
fn stream_cells<'a, E>(
    mut next: impl FnMut() -> Result<Option<calamine::Cell<DataRef<'a>>>, E>,
) -> impl Iterator<Item = Result<(u32, u32, Data), ()>> {
    std::iter::from_fn(move || loop {
        return match next() {
            Ok(Some(cell)) if matches!(cell.get_value(), DataRef::Empty) => continue,
            Ok(Some(cell)) => {
                let (r, c) = cell.get_position();
                Some(Ok((r, c, Data::from(cell.get_value().clone()))))
            }
            Ok(None) => None,
            Err(_) => Some(Err(())),
        };
    })
}

/// Copies a merged range's top-left value into every other cell of the range, clamped to the
/// rows read and charged to the workbook-wide `budget`.
fn fill_merged_region(
    rows: &mut [Vec<CellValue>],
    origin: (u32, u32),
    dim: &calamine::Dimensions,
    budget: &mut usize,
) -> Result<(), String> {
    let (r0, c0) = (origin.0 as usize, origin.1 as usize);
    let (sr, sc) = (dim.start.0 as usize, dim.start.1 as usize);
    let Some(value) = sr
        .checked_sub(r0)
        .zip(sc.checked_sub(c0))
        .and_then(|(r, c)| rows.get(r)?.get(c))
        .filter(|v| !matches!(v, CellValue::Null))
        .cloned()
    else {
        return Ok(());
    };
    let first_row = sr.max(r0);
    let last_row = (dim.end.0 as usize).min(r0 + rows.len().saturating_sub(1));
    let width = rows.first().map_or(0, Vec::len);
    let first_col = sc.max(c0);
    let last_col = (dim.end.1 as usize).min(c0 + width.saturating_sub(1));
    if first_row > last_row || first_col > last_col {
        return Ok(());
    }
    let cells = (last_row - first_row + 1) * (last_col - first_col + 1);
    *budget = budget
        .checked_sub(cells)
        .ok_or_else(|| MERGE_TOO_LARGE.to_string())?;
    for r in first_row..=last_row {
        for c in first_col..=last_col {
            if (r, c) != (sr, sc) {
                rows[r - r0][c - c0] = value.clone();
            }
        }
    }
    Ok(())
}

/// Reads an Excel workbook from bytes, scanning up to 10 sheets for the first header row
/// within the first 10 rows containing both `email` and `courseName` aliases.
pub fn read_import_table(bytes: &[u8]) -> Result<ImportTable, String> {
    if bytes.len() > MAX_IMPORT_BYTES {
        return Err("The file is larger than 4 MB. Split it and import it in parts.".to_string());
    }

    if bytes.starts_with(&ZIP_MAGIC[..2]) {
        check_zip(bytes)?;
    }

    let cursor = Cursor::new(bytes);
    let mut workbook = calamine::open_workbook_auto_from_rs(cursor).map_err(|_| {
        "Could not read the file. It may be damaged or password protected.".to_string()
    })?;

    let mut date1904 = read_date1904(bytes);
    let mut merge_budget = MAX_MERGED_CELLS;
    let sheet_names: Vec<String> = workbook
        .sheet_names()
        .into_iter()
        .take(MAX_SCANNED_SHEETS)
        .collect();

    let mut remaining_cells = MAX_VALUE_CELLS;
    let mut skipped_wide: Option<String> = None;

    for sheet_name in sheet_names {
        let scanned = match &mut workbook {
            Sheets::Xlsx(x) => match x.worksheet_cells_reader(&sheet_name) {
                Ok(mut reader) => scan_cells(stream_cells(|| reader.next_cell()), remaining_cells),
                Err(_) => continue,
            },
            Sheets::Xlsb(x) => match x.worksheet_cells_reader(&sheet_name) {
                Ok(mut reader) => scan_cells(stream_cells(|| reader.next_cell()), remaining_cells),
                Err(_) => continue,
            },
            // shortcut: .xls/.ods have no sparse reader and calamine builds their dense ranges at
            // open (.xls is bounded by the format at 65,536 x 256), use a sparse reader if one appears.
            other => {
                let Ok(range) = other.worksheet_range(&sheet_name) else {
                    continue;
                };
                scan_cells(
                    range
                        .cells()
                        .map(|(r, c, d)| Ok((r as u32, c as u32, d.clone())))
                        .filter(|i| !matches!(i, Ok((_, _, Data::Empty)))),
                    remaining_cells,
                )
            }
        };
        let scan = match scanned {
            Ok(Some(scan)) => scan,
            Ok(None) | Err(ScanFail::Unreadable) => continue,
            Err(ScanFail::Limit(message)) => return Err(message),
        };
        date1904 |= scan.saw_1904;
        remaining_cells -= scan.non_empty_count;

        if scan.non_empty_count == 0 {
            continue;
        }
        let ((start_r, start_c), (end_r, end_c)) = (scan.start, scan.end);
        if scan.max_val_row >= MAX_RAW_ROWS - 1 || end_r >= MAX_RAW_ROWS {
            return Err(format!(
                "The sheet has data too far down (past row {MAX_RAW_ROWS}). Delete the extra rows and try again."
            ));
        }
        let col_span = end_c - start_c + 1;
        if col_span > MAX_IMPORT_COLUMNS {
            if skipped_wide.is_none() {
                skipped_wide = Some(sheet_name);
            }
            continue;
        }

        let mut all_rows = vec![vec![CellValue::Null; col_span]; end_r - start_r + 1];
        for (r, c, cell) in scan.cells {
            all_rows[r - start_r][c - start_c] = cell;
        }
        let origin = (start_r as u32, start_c as u32);
        let merges = match &mut workbook {
            Sheets::Xlsx(x) => x
                .worksheet_merge_cells(&sheet_name)
                .transpose()
                .map_err(|_| READ_ERROR.to_string())?
                .unwrap_or_default(),
            Sheets::Xls(x) => x.worksheet_merge_cells(&sheet_name).unwrap_or_default(),
            _ => Vec::new(),
        };
        for dim in &merges {
            fill_merged_region(&mut all_rows, origin, dim, &mut merge_budget)?;
        }

        let mut found_header = None;
        for (idx, row) in all_rows.iter().take(SCAN_ROWS).enumerate() {
            let (map, unknown, duplicates) = map_headers(row);
            if map.contains_key(&ImportField::Email) && map.contains_key(&ImportField::CourseName) {
                found_header = Some((idx, map, unknown, duplicates));
                break;
            }
        }

        let Some((header_idx, map, unknown, duplicates)) = found_header else {
            continue;
        };

        if let Some(dup) = duplicates.first() {
            return Err(format!(
                "Column \"{dup}\" means the same as another column. Delete or rename one of them."
            ));
        }

        let first_row = start_r;
        let headers: Vec<String> = all_rows[header_idx]
            .iter()
            .enumerate()
            .map(|(i, c)| cell_text(Some(c)).unwrap_or_else(|| format!("Column {}", i + 1)))
            .collect();

        let data_rows: Vec<ImportTableRow> = all_rows
            .into_iter()
            .skip(header_idx + 1)
            .enumerate()
            .map(|(offset, cells)| ImportTableRow {
                row_number: first_row + header_idx + 2 + offset,
                cells,
            })
            .filter(|row| row.cells.iter().any(|c| cell_text(Some(c)).is_some()))
            .collect();

        if data_rows.len() > MAX_IMPORT_ROWS {
            return Err(format!(
                "The file has {} data rows, {MAX_IMPORT_ROWS} at most. Split it and import it in parts.",
                data_rows.len()
            ));
        }

        return Ok(ImportTable {
            sheet_name,
            header_row_number: first_row + header_idx + 1,
            headers,
            map,
            unknown_columns: unknown,
            rows: data_rows,
            date1904,
        });
    }

    let suffix = skipped_wide
        .map(|s| {
            format!(
                " Sheet \"{s}\" was skipped because it has too many columns (more than {MAX_IMPORT_COLUMNS})."
            )
        })
        .unwrap_or_default();
    Err(format!(
        "No header row with an Email column and a Certificate column was found in the first 10 rows of the sheets.{suffix}"
    ))
}

#[derive(Debug, Clone)]
pub struct LookupMember {
    pub id: String,
    pub email: String,
    pub full_name: String,
    pub team_id: Option<String>,
    pub is_active: bool,
}

#[derive(Debug, Clone)]
pub struct LookupNamed {
    pub id: String,
    pub name: String,
}

#[derive(Debug, Clone)]
pub struct LookupCertificate {
    pub id: String,
    pub name: String,
    pub provider_id: Option<String>,
    pub cert_type_id: Option<String>,
    pub validity_months: Option<i32>,
    pub cost: Option<f64>,
    pub cost_currency: Option<Currency>,
    pub est_hours: Option<i32>,
    pub grants_course_id: Option<String>,
}

#[derive(Debug, Clone)]
pub struct LookupStudyCourse {
    pub id: String,
    pub name: String,
    pub prepares_for_id: Option<String>,
    pub grants_id: Option<String>,
    pub cost: Option<f64>,
    pub cost_currency: Option<Currency>,
    pub est_hours: Option<i32>,
}

#[derive(Debug, Clone)]
pub struct ExistingRecord {
    pub id: String,
    pub member_id: String,
    pub certificate_id: String,
    pub course_id: Option<String>,
    pub status: RecordStatus,
    pub progress: i32,
    pub planned_exam_date: Option<String>,
    pub issued_date: Option<String>,
    pub certificate_url: Option<String>,
    pub via_company: bool,
    pub refund_status: RefundStatus,
    pub notes: Option<String>,
}

#[derive(Debug, Clone)]
pub struct ExistingLearningItem {
    pub id: String,
    pub member_id: String,
    pub course_id: Option<String>,
    pub target_certificate_id: Option<String>,
    pub status: RecordStatus,
    pub progress: i32,
    pub planned_date: Option<String>,
    pub finished_date: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, Default)]
pub struct ImportLookups {
    pub members: Vec<LookupMember>,
    pub teams: Vec<LookupNamed>,
    pub providers: Vec<LookupNamed>,
    pub cert_types: Vec<LookupNamed>,
    pub certificates: Vec<LookupCertificate>,
    pub study_courses: Vec<LookupStudyCourse>,
    pub records: Vec<ExistingRecord>,
    pub learning_items: Vec<ExistingLearningItem>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum CatalogRef {
    Existing { id: String },
    New { name: String },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum MemberRef {
    Existing {
        id: String,
    },
    New {
        email: String,
        #[serde(rename = "fullName")]
        full_name: String,
        #[serde(rename = "teamId")]
        team_id: Option<String>,
    },
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewCertificateRef {
    pub name: String,
    pub provider: CatalogRef,
    pub cert_type: Option<CatalogRef>,
    pub validity_months: Option<i32>,
    pub cost: Option<f64>,
    pub cost_currency: Option<Currency>,
    pub est_hours: Option<i32>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum CertificateRef {
    Existing { id: String },
    New(NewCertificateRef),
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NormalizedRecord {
    pub status: RecordStatus,
    pub progress: i32,
    pub planned_exam_date: Option<String>,
    pub issued_date: Option<String>,
    pub certificate_url: Option<String>,
    pub via_company: Option<bool>,
    pub refund_status: Option<RefundStatus>,
    pub notes: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct CourseIdRef {
    pub id: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NormalizedRow {
    pub kind: ImportRecordType,
    pub member: MemberRef,
    pub course: Option<CertificateRef>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub course_studied: Option<CourseIdRef>,
    pub record: NormalizedRecord,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PlannedAction {
    Create,
    Update,
    Skip,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RawImportRow {
    pub cells: BTreeMap<String, CellValue>,
    pub email: Option<String>,
    pub course: Option<String>,
}

#[derive(Debug, Clone)]
pub struct PlannedRow {
    pub row_number: usize,
    pub raw: RawImportRow,
    pub normalized: Option<NormalizedRow>,
    pub action: PlannedAction,
    pub errors: Vec<String>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone)]
pub struct ImportPlan {
    pub rows: Vec<PlannedRow>,
    pub notes: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ReconcileInput {
    pub status: Option<RecordStatus>,
    pub progress: Option<i32>,
    pub issued_date: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ExistingState {
    pub status: RecordStatus,
    pub progress: i32,
    pub issued_date: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Reconciled {
    pub status: RecordStatus,
    pub progress: i32,
    pub errors: Vec<String>,
    pub warnings: Vec<String>,
}

pub fn route_import_row(
    record_type: Option<ImportRecordType>,
    status: RecordStatus,
) -> ImportRecordType {
    record_type.unwrap_or(if status == RecordStatus::Done {
        ImportRecordType::Certificate
    } else {
        ImportRecordType::Learning
    })
}

pub fn record_rule_issues(
    status: RecordStatus,
    progress: i32,
    issued_date: Option<&str>,
    today: &str,
) -> Vec<(&'static str, &'static str)> {
    let mut issues = Vec::new();
    if status == RecordStatus::Done && progress != 100 {
        issues.push(("progress", "A completed course must have progress 100%"));
    }
    if status == RecordStatus::Done && issued_date.is_none() {
        issues.push(("issuedDate", "A completed item needs a date"));
    }
    if status == RecordStatus::NotStarted && progress != 0 {
        issues.push((
            "progress",
            "A course that has not started must have progress 0%",
        ));
    }
    if status == RecordStatus::InProgress && progress > 99 {
        issues.push((
            "progress",
            "Set the status to Completed when progress is 100%",
        ));
    }
    if let Some(date) = issued_date {
        if date > today {
            issues.push(("issuedDate", "The date cannot be in the future"));
        }
    }
    issues
}

/// Decision #22: status wins over progress; every correction leaves a warning.
pub fn reconcile_record<F>(
    input: &ReconcileInput,
    existing: Option<&ExistingState>,
    today: &str,
    format_column: F,
) -> Reconciled
where
    F: Fn(&str, &str) -> String,
{
    let mut warnings = Vec::new();
    let issued_date = input
        .issued_date
        .as_deref()
        .or_else(|| existing.and_then(|e| e.issued_date.as_deref()));

    let (status, progress) = match (input.status, input.progress) {
        (None, None) => match existing {
            Some(ex) => (ex.status, ex.progress),
            None => {
                return Reconciled {
                    status: RecordStatus::NotStarted,
                    progress: 0,
                    errors: vec!["Status and progress are missing".to_string()],
                    warnings,
                };
            }
        },
        (None, Some(value)) => {
            let inferred = if value == 0 {
                RecordStatus::NotStarted
            } else {
                RecordStatus::InProgress
            };
            if value != 100 {
                warnings.push("Status taken from progress".to_string());
            }
            (inferred, value)
        }
        (Some(s), None) => {
            let derived = match s {
                RecordStatus::Done => 100,
                RecordStatus::NotStarted => 0,
                RecordStatus::InProgress => {
                    if let Some(ex) = existing.filter(|e| e.status == RecordStatus::InProgress) {
                        ex.progress
                    } else {
                        warnings.push("No progress given — set to 0%".to_string());
                        0
                    }
                }
            };
            (s, derived)
        }
        (Some(s), Some(p)) => (s, p),
    };

    let (aligned_status, aligned_progress) =
        align_with_status(status, progress, issued_date.is_some(), &mut warnings);

    let errors = record_rule_issues(aligned_status, aligned_progress, issued_date, today)
        .into_iter()
        .map(|(path, msg)| format_column(path, msg))
        .collect();

    Reconciled {
        status: aligned_status,
        progress: aligned_progress,
        errors,
        warnings,
    }
}

fn align_with_status(
    status: RecordStatus,
    progress: i32,
    has_issued_date: bool,
    warnings: &mut Vec<String>,
) -> (RecordStatus, i32) {
    if status == RecordStatus::Done && progress != 100 {
        warnings.push(format!(
            "Status {}: progress set to 100% (the file says {progress}%)",
            RecordStatus::Done.label()
        ));
        return (status, 100);
    }
    if status == RecordStatus::NotStarted && progress > 0 {
        let next = if progress == 100 {
            RecordStatus::Done
        } else {
            RecordStatus::InProgress
        };
        warnings.push(format!(
            "Progress is {progress}% — status changed to {}",
            next.label()
        ));
        return (next, progress);
    }
    if status == RecordStatus::InProgress && progress == 100 {
        if has_issued_date {
            warnings.push(format!(
                "Progress is 100% — status changed to {}",
                RecordStatus::Done.label()
            ));
            return (RecordStatus::Done, progress);
        }
        warnings.push("Progress is 100% but there is no issue date — set to 99%".to_string());
        return (status, 99);
    }
    (status, progress)
}

struct FirstNewMember {
    ref_val: MemberRef,
    full_name: String,
    row_number: usize,
}

struct FirstNewCertificate {
    ref_val: NewCertificateRef,
    row_number: usize,
}

struct PlanContext<'a> {
    headers: HashMap<ImportField, String>,
    today: &'a str,
    date1904: bool,
    progress_mode: ProgressMode,
    members_by_email: HashMap<String, &'a LookupMember>,
    teams_by_name: HashMap<String, Vec<&'a LookupNamed>>,
    providers_by_name: HashMap<String, String>,
    cert_types_by_name: HashMap<String, String>,
    cert_type_name_by_id: HashMap<String, String>,
    certificates_by_name: HashMap<String, Vec<&'a LookupCertificate>>,
    study_courses_by_name: HashMap<String, Vec<&'a LookupStudyCourse>>,
    records_by_key: HashMap<String, &'a ExistingRecord>,
    learning_by_key: HashMap<String, &'a ExistingLearningItem>,
    grants_course_by_cert: HashMap<String, String>,
    new_members: HashMap<String, FirstNewMember>,
    new_providers: HashMap<String, String>,
    new_cert_types: HashMap<String, String>,
    new_certificates: HashMap<String, FirstNewCertificate>,
    seen_records: HashMap<String, usize>,
}

fn learning_key(member_id: &str, course_id: Option<&str>, target_id: Option<&str>) -> String {
    if let Some(target) = target_id {
        format!("{member_id}||{target}")
    } else {
        format!("{member_id}|{}|", course_id.unwrap_or(""))
    }
}

fn preferred_records(records: &[ExistingRecord]) -> HashMap<String, &ExistingRecord> {
    let mut by_key: HashMap<String, &ExistingRecord> = HashMap::new();
    for rec in records {
        let key = format!("{}|{}", rec.member_id, rec.certificate_id);
        let replace = match by_key.get(&key) {
            None => true,
            Some(cur) => record_rank(rec) > record_rank(cur),
        };
        if replace {
            by_key.insert(key, rec);
        }
    }
    by_key
}

fn record_rank(r: &ExistingRecord) -> (u8, &str, &str) {
    let active_score = if r.status == RecordStatus::Done { 0 } else { 1 };
    (active_score, r.issued_date.as_deref().unwrap_or(""), &r.id)
}

impl<'a> PlanContext<'a> {
    fn in_column(&self, field: ImportField, message: &str) -> String {
        let header = self
            .headers
            .get(&field)
            .map(String::as_str)
            .unwrap_or_else(|| field.label());
        format!("{header}: {message}")
    }
}

pub fn build_import_plan(table: &ImportTable, lookups: &ImportLookups, today: &str) -> ImportPlan {
    let mut headers = HashMap::new();
    for field in ImportField::ALL {
        if let Some(&col) = table.map.get(&field) {
            if let Some(h) = table.headers.get(col) {
                if !h.is_empty() {
                    headers.insert(field, h.clone());
                }
            }
        }
    }

    let progress_mode = match table.map.get(&ImportField::Progress) {
        None => ProgressMode::Percent,
        Some(&col) => {
            let cells: Vec<Option<&CellValue>> =
                table.rows.iter().map(|r| r.cells.get(col)).collect();
            detect_progress_mode(&cells)
        }
    };

    let mut teams_by_name: HashMap<String, Vec<&LookupNamed>> = HashMap::new();
    for team in &lookups.teams {
        teams_by_name
            .entry(fold_text(&team.name))
            .or_default()
            .push(team);
    }

    let mut providers_by_name = HashMap::new();
    for p in &lookups.providers {
        providers_by_name
            .entry(fold_text(&p.name))
            .or_insert_with(|| p.id.clone());
    }

    let mut cert_types_by_name = HashMap::new();
    let mut cert_type_name_by_id = HashMap::new();
    for ct in &lookups.cert_types {
        cert_types_by_name
            .entry(fold_text(&ct.name))
            .or_insert_with(|| ct.id.clone());
        cert_type_name_by_id.insert(ct.id.clone(), ct.name.clone());
    }

    let mut certificates_by_name: HashMap<String, Vec<&LookupCertificate>> = HashMap::new();
    let mut grants_course_by_cert = HashMap::new();
    for cert in &lookups.certificates {
        certificates_by_name
            .entry(fold_text(&cert.name))
            .or_default()
            .push(cert);
        if let Some(ref cid) = cert.grants_course_id {
            grants_course_by_cert.insert(cert.id.clone(), cid.clone());
        }
    }

    let mut study_courses_by_name: HashMap<String, Vec<&LookupStudyCourse>> = HashMap::new();
    for course in &lookups.study_courses {
        study_courses_by_name
            .entry(fold_text(&course.name))
            .or_default()
            .push(course);
    }

    let members_by_email = lookups
        .members
        .iter()
        .map(|m| (m.email.to_lowercase(), m))
        .collect();

    let records_by_key = preferred_records(&lookups.records);
    let learning_by_key = lookups
        .learning_items
        .iter()
        .filter(|item| item.status != RecordStatus::Done)
        .map(|item| {
            (
                learning_key(
                    &item.member_id,
                    item.course_id.as_deref(),
                    item.target_certificate_id.as_deref(),
                ),
                item,
            )
        })
        .collect();

    let mut ctx = PlanContext {
        headers,
        today,
        date1904: table.date1904,
        progress_mode,
        members_by_email,
        teams_by_name,
        providers_by_name,
        cert_types_by_name,
        cert_type_name_by_id,
        certificates_by_name,
        study_courses_by_name,
        records_by_key,
        learning_by_key,
        grants_course_by_cert,
        new_members: HashMap::new(),
        new_providers: HashMap::new(),
        new_cert_types: HashMap::new(),
        new_certificates: HashMap::new(),
        seen_records: HashMap::new(),
    };

    let rows: Vec<PlannedRow> = table
        .rows
        .iter()
        .map(|source| plan_row(&mut ctx, table, source))
        .collect();

    let mut notes = vec![format!(
        "Sheet \"{}\", headers in row {}.",
        table.sheet_name, table.header_row_number
    )];
    if ctx.progress_mode == ProgressMode::Fraction {
        notes.push(
            "The progress column is read as a fraction from 0 to 1 (for example 0.75 = 75%)."
                .to_string(),
        );
    }
    if !table.unknown_columns.is_empty() {
        notes.push(format!(
            "Ignored columns: {}.",
            table.unknown_columns.join(", ")
        ));
    }

    ImportPlan { rows, notes }
}

fn take_field<T>(
    ctx: &PlanContext<'_>,
    field: ImportField,
    cleaned: Result<Option<T>, String>,
    errors: &mut Vec<String>,
) -> Option<T> {
    match cleaned {
        Ok(v) => v,
        Err(msg) => {
            errors.push(ctx.in_column(field, &msg));
            None
        }
    }
}

fn skipped_row(
    row_number: usize,
    raw: RawImportRow,
    errors: Vec<String>,
    warnings: Vec<String>,
) -> PlannedRow {
    PlannedRow {
        row_number,
        raw,
        normalized: None,
        action: PlannedAction::Skip,
        errors,
        warnings,
    }
}

struct CertificateCells<'a> {
    name: Option<&'a CellValue>,
    provider: Option<&'a CellValue>,
    cert_type: Option<&'a CellValue>,
    validity: Option<&'a CellValue>,
    cost: Option<&'a CellValue>,
    currency: Option<&'a CellValue>,
    hours: Option<&'a CellValue>,
    course_studied: Option<&'a CellValue>,
}

fn plan_row(ctx: &mut PlanContext<'_>, table: &ImportTable, source: &ImportTableRow) -> PlannedRow {
    let get_cell = |field: ImportField| -> Option<&CellValue> {
        table.map.get(&field).and_then(|&col| source.cells.get(col))
    };

    let mut raw_cells = BTreeMap::new();
    for (idx, header) in table.headers.iter().enumerate() {
        raw_cells.insert(
            header.clone(),
            source.cells.get(idx).cloned().unwrap_or(CellValue::Null),
        );
    }
    let raw = RawImportRow {
        cells: raw_cells,
        email: cell_text(get_cell(ImportField::Email)),
        course: cell_text(get_cell(ImportField::CourseName)),
    };

    let mut errors = Vec::new();
    let mut warnings = Vec::new();

    let record_type = take_field(
        ctx,
        ImportField::RecordType,
        normalize_record_type(get_cell(ImportField::RecordType)),
        &mut errors,
    );

    let notes = normalize_notes(get_cell(ImportField::Notes));
    if let Some(ref n) = notes {
        if n.chars().count() > MAX_NOTES_LENGTH {
            errors.push(ctx.in_column(
                ImportField::Notes,
                &format!("longer than {MAX_NOTES_LENGTH} characters."),
            ));
        }
    }

    let status = take_field(
        ctx,
        ImportField::Status,
        normalize_status(get_cell(ImportField::Status)),
        &mut errors,
    );
    let progress = take_field(
        ctx,
        ImportField::Progress,
        progress_to_percent(get_cell(ImportField::Progress), ctx.progress_mode),
        &mut errors,
    );
    let planned_exam_date = take_field(
        ctx,
        ImportField::PlannedExamDate,
        parse_import_date(get_cell(ImportField::PlannedExamDate), ctx.date1904),
        &mut errors,
    );
    let issued_date = take_field(
        ctx,
        ImportField::IssuedDate,
        parse_import_date(get_cell(ImportField::IssuedDate), ctx.date1904),
        &mut errors,
    );
    let certificate_url = take_field(
        ctx,
        ImportField::CertificateUrl,
        normalize_url(get_cell(ImportField::CertificateUrl)),
        &mut errors,
    );
    let via_company = take_field(
        ctx,
        ImportField::ViaCompany,
        normalize_boolean(get_cell(ImportField::ViaCompany)),
        &mut errors,
    );
    let refund_status = take_field(
        ctx,
        ImportField::RefundStatus,
        normalize_refund(get_cell(ImportField::RefundStatus)),
        &mut errors,
    );

    let (member_email, member_ref) = resolve_member(
        ctx,
        get_cell(ImportField::Email),
        get_cell(ImportField::MemberName),
        get_cell(ImportField::Team),
        source.row_number,
        &mut errors,
        &mut warnings,
    );

    let (cert_ref, cert_key, cert_name) = resolve_certificate(
        ctx,
        &CertificateCells {
            name: get_cell(ImportField::CourseName),
            provider: get_cell(ImportField::Provider),
            cert_type: get_cell(ImportField::CertType),
            validity: get_cell(ImportField::ValidityMonths),
            cost: get_cell(ImportField::Cost),
            currency: get_cell(ImportField::CostCurrency),
            hours: get_cell(ImportField::EstHours),
            course_studied: get_cell(ImportField::CourseStudied),
        },
        source.row_number,
        &mut errors,
        &mut warnings,
    );

    let existing_record = match (&member_ref, &cert_ref) {
        (Some(MemberRef::Existing { id: m_id }), Some(CertificateRef::Existing { id: c_id })) => {
            ctx.records_by_key.get(&format!("{m_id}|{c_id}")).copied()
        }
        _ => None,
    };

    let reconcile_input = ReconcileInput {
        status,
        progress,
        issued_date: issued_date.clone(),
    };
    let existing_rec_state = existing_record.map(|r| ExistingState {
        status: r.status,
        progress: r.progress,
        issued_date: r.issued_date.clone(),
    });
    let first_status = reconcile_record(
        &reconcile_input,
        existing_rec_state.as_ref(),
        ctx.today,
        |_, _| String::new(),
    )
    .status;

    let kind = route_import_row(record_type, first_status);
    if kind == ImportRecordType::Certificate
        && normalize_name(get_cell(ImportField::CourseName)).is_none()
    {
        errors.push(ctx.in_column(ImportField::CourseName, "a value is required."));
    }

    if kind == ImportRecordType::Learning {
        let mut course =
            resolve_learning_course(ctx, get_cell(ImportField::CourseStudied), &mut errors);
        let granting_course = match &cert_ref {
            Some(CertificateRef::Existing { id }) => ctx.grants_course_by_cert.get(id).cloned(),
            _ => None,
        };
        let target_ref = if granting_course.is_some() {
            None
        } else {
            cert_ref.clone()
        };
        if let Some(gc_id) = granting_course {
            if course.is_none() {
                course = Some(CourseIdRef { id: gc_id });
            }
        }
        if normalize_name(get_cell(ImportField::CourseName)).is_none()
            && normalize_name(get_cell(ImportField::CourseStudied)).is_none()
        {
            errors.push("Certificate or Course studied is required on a Learning row.".to_string());
        }
        if let Some(ref email) = member_email {
            let exam_key = if target_ref.is_none() {
                ""
            } else {
                cert_key.as_deref().unwrap_or("")
            };
            let course_part = if exam_key.is_empty() {
                course.as_ref().map(|c| c.id.as_str()).unwrap_or("")
            } else {
                ""
            };
            let rec_key = format!("{email}|learning|{course_part}|{exam_key}");
            if let Some(&first_row) = ctx.seen_records.get(&rec_key) {
                let what = if exam_key.is_empty() {
                    "course"
                } else {
                    "exam"
                };
                errors.push(format!(
                    "Duplicate of row {first_row} (same email and {what})"
                ));
            } else {
                ctx.seen_records.insert(rec_key, source.row_number);
            }
        }

        if !errors.is_empty() || member_ref.is_none() {
            return skipped_row(source.row_number, raw, errors, warnings);
        }

        let target_id = match &target_ref {
            Some(CertificateRef::Existing { id }) => Some(id.as_str()),
            _ => None,
        };
        let is_new_target = target_ref.is_some() && target_id.is_none();
        let existing_learning = match (&member_ref, is_new_target) {
            (Some(MemberRef::Existing { id: m_id }), false) => ctx
                .learning_by_key
                .get(&learning_key(
                    m_id,
                    course.as_ref().map(|c| c.id.as_str()),
                    target_id,
                ))
                .copied(),
            _ => None,
        };
        let existing_l_state = existing_learning.map(|li| ExistingState {
            status: li.status,
            progress: li.progress,
            issued_date: li.finished_date.clone(),
        });
        let reconciled = reconcile_record(
            &reconcile_input,
            existing_l_state.as_ref(),
            ctx.today,
            |path, msg| {
                let field = if path == "progress" {
                    ImportField::Progress
                } else {
                    ImportField::IssuedDate
                };
                ctx.in_column(field, msg)
            },
        );
        errors.extend(reconciled.errors);
        warnings.extend(reconciled.warnings);
        if !errors.is_empty() {
            return skipped_row(source.row_number, raw, errors, warnings);
        }

        let final_issued = if reconciled.status == RecordStatus::Done {
            issued_date
                .clone()
                .or_else(|| existing_learning.and_then(|e| e.finished_date.clone()))
        } else {
            issued_date
        };
        let norm_record = NormalizedRecord {
            status: reconciled.status,
            progress: reconciled.progress,
            planned_exam_date,
            issued_date: final_issued,
            certificate_url,
            via_company,
            refund_status,
            notes,
        };
        let action = decide_learning_action(&norm_record, course.as_ref(), existing_learning);
        let Some(member_val) = member_ref else {
            return skipped_row(source.row_number, raw, errors, warnings);
        };
        return PlannedRow {
            row_number: source.row_number,
            raw,
            normalized: Some(NormalizedRow {
                kind: ImportRecordType::Learning,
                member: member_val,
                course: target_ref,
                course_studied: course,
                record: norm_record,
            }),
            action,
            errors,
            warnings,
        };
    }

    let course_studied = resolve_course_studied(
        ctx,
        get_cell(ImportField::CourseStudied),
        cert_ref.as_ref(),
        cert_name.as_deref(),
        &mut errors,
    );
    if record_type == Some(ImportRecordType::Certificate) && first_status != RecordStatus::Done {
        errors.push(ctx.in_column(
            ImportField::Status,
            "a certificate is Completed. Use Item type Learning for a course or exam in progress.",
        ));
    }
    if let (Some(ref email), Some(ref key)) = (&member_email, &cert_key) {
        let rec_key = format!("{email}|{key}");
        if let Some(&first_row) = ctx.seen_records.get(&rec_key) {
            errors.push(format!(
                "Duplicate of row {first_row} (same email and certificate)"
            ));
        } else {
            ctx.seen_records.insert(rec_key, source.row_number);
        }
    }

    if !errors.is_empty() || member_ref.is_none() || cert_ref.is_none() {
        return skipped_row(source.row_number, raw, errors, warnings);
    }

    let reconciled = reconcile_record(
        &reconcile_input,
        existing_rec_state.as_ref(),
        ctx.today,
        |path, msg| {
            let field = if path == "progress" {
                ImportField::Progress
            } else {
                ImportField::IssuedDate
            };
            ctx.in_column(field, msg)
        },
    );
    errors.extend(reconciled.errors);
    warnings.extend(reconciled.warnings);
    if !errors.is_empty() {
        return skipped_row(source.row_number, raw, errors, warnings);
    }

    let final_issued = if reconciled.status == RecordStatus::Done {
        issued_date
            .clone()
            .or_else(|| existing_record.and_then(|e| e.issued_date.clone()))
    } else {
        issued_date
    };
    let norm_record = NormalizedRecord {
        status: reconciled.status,
        progress: reconciled.progress,
        planned_exam_date,
        issued_date: final_issued,
        certificate_url,
        via_company,
        refund_status,
        notes,
    };
    let action = decide_action(&norm_record, course_studied.as_ref(), existing_record);
    let Some(member_val) = member_ref else {
        return skipped_row(source.row_number, raw, errors, warnings);
    };

    PlannedRow {
        row_number: source.row_number,
        raw,
        normalized: Some(NormalizedRow {
            kind: ImportRecordType::Certificate,
            member: member_val,
            course: cert_ref,
            course_studied,
            record: norm_record,
        }),
        action,
        errors,
        warnings,
    }
}

fn resolve_member(
    ctx: &mut PlanContext<'_>,
    email_cell: Option<&CellValue>,
    name_cell: Option<&CellValue>,
    team_cell: Option<&CellValue>,
    row_number: usize,
    errors: &mut Vec<String>,
    warnings: &mut Vec<String>,
) -> (Option<String>, Option<MemberRef>) {
    let email = match normalize_email(email_cell) {
        Ok(v) => v,
        Err(msg) => {
            errors.push(ctx.in_column(ImportField::Email, &msg));
            return (None, None);
        }
    };
    let file_name = normalize_name(name_cell);
    let team_text = normalize_name(team_cell);

    if let Some(existing) = ctx.members_by_email.get(&email) {
        if let Some(ref fname) = file_name {
            if fold_text(fname) != fold_text(&existing.full_name) {
                warnings.push(format!(
                    "Name in the file \"{fname}\" differs from the existing name \"{}\" — keeping the existing name",
                    existing.full_name
                ));
            }
        }
        if let Some(ref tname) = team_text {
            let matches = ctx
                .teams_by_name
                .get(&fold_text(tname))
                .map(Vec::as_slice)
                .unwrap_or(&[]);
            if !matches
                .iter()
                .any(|t| Some(t.id.as_str()) == existing.team_id.as_deref())
            {
                warnings.push(format!(
                    "Team in the file \"{tname}\" differs from the current team — import does not move members"
                ));
            }
        }
        if !existing.is_active {
            warnings.push("This member is inactive".to_string());
        }
        return (
            Some(email),
            Some(MemberRef::Existing {
                id: existing.id.clone(),
            }),
        );
    }

    if let Some(first) = ctx.new_members.get(&email) {
        if let Some(ref fname) = file_name {
            if fold_text(fname) != fold_text(&first.full_name) {
                warnings.push(format!(
                    "Same email as row {} but a different name — using the name from row {}",
                    first.row_number, first.row_number
                ));
            }
        }
        return (Some(email), Some(first.ref_val.clone()));
    }

    let errors_before = errors.len();
    if file_name.is_none() {
        errors.push(ctx.in_column(
            ImportField::MemberName,
            "a value is required to create the new member.",
        ));
    }
    let team_id = match team_text {
        None => {
            warnings.push("The new member has no team".to_string());
            None
        }
        Some(ref tname) => {
            let matches = ctx
                .teams_by_name
                .get(&fold_text(tname))
                .map(Vec::as_slice)
                .unwrap_or(&[]);
            if matches.len() == 1 {
                Some(matches[0].id.clone())
            } else {
                let msg = if matches.is_empty() {
                    format!("\"{tname}\" not found.")
                } else {
                    format!("more than one team is named \"{tname}\". Rename them so they differ.")
                };
                errors.push(ctx.in_column(ImportField::Team, &msg));
                None
            }
        }
    };

    let Some(full_name) = file_name else {
        return (Some(email), None);
    };
    if errors.len() > errors_before {
        return (Some(email), None);
    }
    let ref_val = MemberRef::New {
        email: email.clone(),
        full_name: full_name.clone(),
        team_id,
    };
    ctx.new_members.insert(
        email.clone(),
        FirstNewMember {
            ref_val: ref_val.clone(),
            full_name,
            row_number,
        },
    );
    (Some(email), Some(ref_val))
}

fn resolve_certificate(
    ctx: &mut PlanContext<'_>,
    cells: &CertificateCells<'_>,
    row_number: usize,
    errors: &mut Vec<String>,
    warnings: &mut Vec<String>,
) -> (Option<CertificateRef>, Option<String>, Option<String>) {
    let Some(name) = normalize_name(cells.name) else {
        return (None, None, None);
    };
    let provider_text = normalize_name(cells.provider);
    let cert_type_text = normalize_name(cells.cert_type);
    let validity_res = parse_validity_months(cells.validity);
    let validity_ok = validity_res.is_ok();
    let validity_months = match validity_res {
        Ok(v) => v,
        Err(msg) => {
            errors.push(ctx.in_column(ImportField::ValidityMonths, &msg));
            None
        }
    };
    let errors_before_extras = errors.len();
    let cost = take_field(ctx, ImportField::Cost, parse_cost(cells.cost), errors);
    let cost_currency = take_field(
        ctx,
        ImportField::CostCurrency,
        parse_currency(cells.currency),
        errors,
    );
    let est_hours = take_field(
        ctx,
        ImportField::EstHours,
        parse_study_hours(cells.hours),
        errors,
    );

    let same_name = ctx
        .certificates_by_name
        .get(&fold_text(&name))
        .cloned()
        .unwrap_or_default();

    let existing = match &provider_text {
        None => {
            if same_name.len() > 1 {
                errors.push(ctx.in_column(
                    ImportField::CourseName,
                    &format!("\"{name}\" matches more than one certificate. Fill in the Provider column to pick one."),
                ));
                return (None, None, None);
            }
            if same_name.is_empty() {
                errors.push(ctx.in_column(
                    ImportField::CourseName,
                    &format!("\"{name}\" is not in the catalogue. Fill in the Provider column to create it."),
                ));
                return (None, None, None);
            }
            same_name.first().copied()
        }
        Some(ptext) => ctx
            .providers_by_name
            .get(&fold_text(ptext))
            .and_then(|pid| {
                same_name
                    .iter()
                    .find(|c| c.provider_id.as_deref() == Some(pid.as_str()))
                    .copied()
            }),
    };

    if let Some(cert) = existing {
        let studied = find_study_course(ctx, cells.course_studied, &cert.id);
        let priced_cost = studied.map(|s| s.cost).unwrap_or(cert.cost);
        let priced_cur = studied
            .map(|s| s.cost_currency)
            .unwrap_or(cert.cost_currency);
        let priced_hours = studied.map(|s| s.est_hours).unwrap_or(cert.est_hours);

        if let Some(ref ct_text) = cert_type_text {
            let catalog_name = cert
                .cert_type_id
                .as_ref()
                .and_then(|id| ctx.cert_type_name_by_id.get(id));
            if catalog_name.map(|n| fold_text(n)) != Some(fold_text(ct_text)) {
                warnings.push(
                    "Certificate type in the file differs from the catalogue — keeping the catalogue"
                        .to_string(),
                );
            }
        }
        if validity_months.is_some() && validity_months != cert.validity_months {
            warnings.push(
                "Validity in the file differs from the catalogue — keeping the catalogue"
                    .to_string(),
            );
        }
        if cost.is_some()
            && cost_currency.is_some()
            && (cost != priced_cost || cost_currency != priced_cur)
        {
            warnings.push(
                "Cost in the file differs from the catalogue — keeping the catalogue".to_string(),
            );
        }
        if est_hours.is_some() && est_hours != priced_hours {
            warnings.push(
                "Study hours in the file differ from the catalogue — keeping the catalogue"
                    .to_string(),
            );
        }
        return (
            Some(CertificateRef::Existing {
                id: cert.id.clone(),
            }),
            Some(cert.id.clone()),
            Some(cert.name.clone()),
        );
    }

    let Some(ptext) = provider_text else {
        return (None, None, None);
    };
    if !validity_ok {
        return (None, None, None);
    }
    if cost.is_some() && cost_currency.is_none() {
        let raw_cost = cell_text(cells.cost).unwrap_or_default();
        errors.push(ctx.in_column(
            ImportField::CostCurrency,
            &format!("choose VND or USD for the cost \"{raw_cost}\"."),
        ));
    }
    if cost.is_none() && cost_currency.is_some() {
        let raw_cur = cell_text(cells.currency).unwrap_or_default();
        errors.push(ctx.in_column(
            ImportField::Cost,
            &format!("enter a cost for the currency \"{raw_cur}\", or clear the currency."),
        ));
    }
    if errors.len() > errors_before_extras {
        return (None, None, None);
    }

    let cert_key_inner = format!("{}|{}", fold_text(&ptext), fold_text(&name));
    let key = format!("new:{cert_key_inner}");
    if let Some(first) = ctx.new_certificates.get(&cert_key_inner) {
        if validity_months.is_some() && validity_months != first.ref_val.validity_months {
            warnings.push(format!(
                "Validity differs from the new certificate defined in row {} — using the first definition",
                first.row_number
            ));
        }
        if cost.is_some()
            && cost_currency.is_some()
            && (cost != first.ref_val.cost || cost_currency != first.ref_val.cost_currency)
        {
            warnings.push(format!(
                "Cost differs from the new certificate defined in row {} — using the first definition",
                first.row_number
            ));
        }
        if est_hours.is_some() && est_hours != first.ref_val.est_hours {
            warnings.push(format!(
                "Study hours differ from the new certificate defined in row {} — using the first definition",
                first.row_number
            ));
        }
        return (
            Some(CertificateRef::New(first.ref_val.clone())),
            Some(key),
            Some(first.ref_val.name.clone()),
        );
    }

    let provider_ref = resolve_catalog_ref(&ctx.providers_by_name, &mut ctx.new_providers, &ptext);
    let cert_type_ref = cert_type_text
        .as_deref()
        .map(|ct| resolve_catalog_ref(&ctx.cert_types_by_name, &mut ctx.new_cert_types, ct));
    let new_ref = NewCertificateRef {
        name: name.clone(),
        provider: provider_ref,
        cert_type: cert_type_ref,
        validity_months,
        cost,
        cost_currency,
        est_hours,
    };
    ctx.new_certificates.insert(
        cert_key_inner,
        FirstNewCertificate {
            ref_val: new_ref.clone(),
            row_number,
        },
    );
    (Some(CertificateRef::New(new_ref)), Some(key), Some(name))
}

fn resolve_catalog_ref(
    existing: &HashMap<String, String>,
    created: &mut HashMap<String, String>,
    text: &str,
) -> CatalogRef {
    let key = fold_text(text);
    if let Some(id) = existing.get(&key) {
        return CatalogRef::Existing { id: id.clone() };
    }
    let name = created
        .entry(key)
        .or_insert_with(|| text.to_string())
        .clone();
    CatalogRef::New { name }
}

fn find_study_course<'a>(
    ctx: &PlanContext<'a>,
    cell: Option<&CellValue>,
    certificate_id: &str,
) -> Option<&'a LookupStudyCourse> {
    let name = normalize_name(cell)?;
    let same_name = ctx.study_courses_by_name.get(&fold_text(&name))?;
    same_name
        .iter()
        .find(|c| {
            c.prepares_for_id.as_deref() == Some(certificate_id)
                || c.grants_id.as_deref() == Some(certificate_id)
        })
        .copied()
}

fn resolve_course_studied(
    ctx: &PlanContext<'_>,
    cell: Option<&CellValue>,
    cert_ref: Option<&CertificateRef>,
    cert_name: Option<&str>,
    errors: &mut Vec<String>,
) -> Option<CourseIdRef> {
    let name = normalize_name(cell)?;
    if !ctx.study_courses_by_name.contains_key(&fold_text(&name)) {
        errors.push(ctx.in_column(
            ImportField::CourseStudied,
            &format!("\"{name}\" not found."),
        ));
        return None;
    }
    let cert = cert_ref?;
    let course = match cert {
        CertificateRef::Existing { id } => find_study_course(ctx, cell, id),
        CertificateRef::New(_) => None,
    };
    match course {
        Some(c) => Some(CourseIdRef { id: c.id.clone() }),
        None => {
            let cname = cert_name.unwrap_or("");
            errors.push(ctx.in_column(
                ImportField::CourseStudied,
                &format!("\"{name}\" does not prepare for \"{cname}\"."),
            ));
            None
        }
    }
}

fn resolve_learning_course(
    ctx: &PlanContext<'_>,
    cell: Option<&CellValue>,
    errors: &mut Vec<String>,
) -> Option<CourseIdRef> {
    let name = normalize_name(cell)?;
    match ctx
        .study_courses_by_name
        .get(&fold_text(&name))
        .and_then(|list| list.first())
    {
        Some(c) => Some(CourseIdRef { id: c.id.clone() }),
        None => {
            errors.push(ctx.in_column(
                ImportField::CourseStudied,
                &format!("\"{name}\" not found."),
            ));
            None
        }
    }
}

fn decide_action(
    record: &NormalizedRecord,
    course_studied: Option<&CourseIdRef>,
    existing: Option<&ExistingRecord>,
) -> PlannedAction {
    let Some(ex) = existing else {
        return PlannedAction::Create;
    };
    let unchanged = (course_studied.is_none()
        || course_studied.map(|c| c.id.as_str()) == ex.course_id.as_deref())
        && record.status == ex.status
        && record.progress == ex.progress
        && (record.planned_exam_date.is_none()
            || record.planned_exam_date.as_deref() == ex.planned_exam_date.as_deref())
        && (record.issued_date.is_none()
            || record.issued_date.as_deref() == ex.issued_date.as_deref())
        && (record.certificate_url.is_none()
            || record.certificate_url.as_deref() == ex.certificate_url.as_deref())
        && (record.via_company.is_none() || record.via_company == Some(ex.via_company))
        && (record.refund_status.is_none() || record.refund_status == Some(ex.refund_status))
        && (record.notes.is_none() || record.notes.as_deref() == ex.notes.as_deref());
    if unchanged {
        PlannedAction::Skip
    } else {
        PlannedAction::Update
    }
}

fn decide_learning_action(
    record: &NormalizedRecord,
    course: Option<&CourseIdRef>,
    existing: Option<&ExistingLearningItem>,
) -> PlannedAction {
    let Some(ex) = existing else {
        return PlannedAction::Create;
    };
    let unchanged = (course.is_none() || course.map(|c| c.id.as_str()) == ex.course_id.as_deref())
        && record.status == ex.status
        && record.progress == ex.progress
        && (record.planned_exam_date.is_none()
            || record.planned_exam_date.as_deref() == ex.planned_date.as_deref())
        && (record.issued_date.is_none()
            || record.issued_date.as_deref() == ex.finished_date.as_deref())
        && (record.notes.is_none() || record.notes.as_deref() == ex.notes.as_deref());
    if unchanged {
        PlannedAction::Skip
    } else {
        PlannedAction::Update
    }
}

fn storable_text(text: &str) -> String {
    text.replace('\0', "")
}

pub fn truncate_text(text: &str, max_chars: usize) -> String {
    let clean = storable_text(text);
    let char_count = clean.chars().count();
    if char_count > max_chars {
        let mut cut: String = clean.chars().take(max_chars).collect();
        cut.push('…');
        cut
    } else {
        clean
    }
}

pub fn sanitize_json(value: Value) -> Value {
    match value {
        Value::String(s) => Value::String(storable_text(&s)),
        Value::Array(arr) => Value::Array(arr.into_iter().map(sanitize_json).collect()),
        Value::Object(map) => {
            let mut out = Map::with_capacity(map.len());
            for (k, v) in map {
                out.insert(storable_text(&k), sanitize_json(v));
            }
            Value::Object(out)
        }
        other => other,
    }
}

pub fn cap_raw(raw: &RawImportRow) -> RawImportRow {
    let mut cells = BTreeMap::new();
    for (k, v) in &raw.cells {
        let capped_key = truncate_text(k, MAX_STORED_TEXT);
        if cells.contains_key(&capped_key) {
            continue;
        }
        let capped_val = match v {
            CellValue::String(s) => CellValue::String(truncate_text(s, MAX_STORED_TEXT)),
            other => other.clone(),
        };
        cells.insert(capped_key, capped_val);
    }
    RawImportRow {
        cells,
        email: raw
            .email
            .as_deref()
            .map(|s| truncate_text(s, MAX_STORED_TEXT)),
        course: raw
            .course
            .as_deref()
            .map(|s| truncate_text(s, MAX_STORED_TEXT)),
    }
}

pub fn cap_messages(messages: &[String]) -> Vec<String> {
    messages
        .iter()
        .map(|m| truncate_text(m, MAX_STORED_TEXT))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn is_excel_file_detects_zip_and_ole_only() {
        assert!(is_excel_file(&[0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]));
        assert!(is_excel_file(&[
            0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00
        ]));
        assert!(!is_excel_file(b"Email,Certificate\na@b.com,AWS\n"));
        assert!(!is_excel_file(&[
            0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a
        ]));
    }

    #[test]
    fn progress_to_percent_handles_fraction_without_float_drift() {
        let cell = CellValue::Number(0.285);
        assert_eq!(
            progress_to_percent(Some(&cell), ProgressMode::Fraction).unwrap(),
            Some(29)
        );
        assert_eq!(
            progress_to_percent(
                Some(&CellValue::String("75%".into())),
                ProgressMode::Fraction
            )
            .unwrap(),
            Some(75)
        );
        assert!(
            progress_to_percent(Some(&CellValue::Number(1.2)), ProgressMode::Fraction).is_err()
        );
    }

    #[test]
    fn reconcile_record_enforces_status_over_progress_and_future_date_check() {
        let res = reconcile_record(
            &ReconcileInput {
                status: Some(RecordStatus::Done),
                progress: Some(50),
                issued_date: Some("2026-03-10".into()),
            },
            None,
            "2026-03-14",
            |_, m| m.to_string(),
        );
        assert_eq!(res.status, RecordStatus::Done);
        assert_eq!(res.progress, 100);
        assert!(res.errors.is_empty());
        assert!(!res.warnings.is_empty());

        let future = reconcile_record(
            &ReconcileInput {
                status: Some(RecordStatus::Done),
                progress: Some(100),
                issued_date: Some("2026-04-01".into()),
            },
            None,
            "2026-03-14",
            |_, m| m.to_string(),
        );
        assert!(future
            .errors
            .iter()
            .any(|e| e.contains("cannot be in the future")));
    }

    #[test]
    fn sanitize_json_strips_nul_bytes() {
        let input = serde_json::json!({"ke\0y": "val\0ue", "nested": ["a\0b"]});
        let cleaned = sanitize_json(input);
        assert_eq!(
            cleaned,
            serde_json::json!({"key": "value", "nested": ["ab"]})
        );
    }

    fn s(v: &str) -> CellValue {
        CellValue::String(v.to_string())
    }

    #[test]
    fn utf8_cells_do_not_panic_in_email_and_url() {
        for text in ["Chưa có", "Võ Thị Ánh", "ĐĐĐĐĐĐĐ", "mailtĐ:x"] {
            let _ = normalize_email(Some(&s(text)));
            assert!(normalize_url(Some(&s(text))).is_err());
        }
        assert_eq!(
            normalize_email(Some(&s("MAILTO:a@b.com"))).unwrap(),
            "a@b.com"
        );
        assert!(normalize_url(Some(&s("HTTPS://example.com"))).is_ok());
    }

    fn xlsx_with_workbook_patch(
        build: impl FnOnce(&mut rust_xlsxwriter::Worksheet),
        patch_1904: bool,
    ) -> Vec<u8> {
        let mut wb = rust_xlsxwriter::Workbook::new();
        build(wb.add_worksheet());
        let bytes = wb.save_to_buffer().unwrap();
        if !patch_1904 {
            return bytes;
        }
        use std::io::Write;
        let mut src = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
        let mut out = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let opts = zip::write::SimpleFileOptions::default();
        for i in 0..src.len() {
            let mut f = src.by_index(i).unwrap();
            let mut buf = Vec::new();
            f.read_to_end(&mut buf).unwrap();
            if f.name() == "xl/workbook.xml" {
                let xml = String::from_utf8(buf).unwrap();
                assert!(xml.contains("<workbookPr"));
                buf = xml
                    .replacen("<workbookPr", "<workbookPr date1904=\"1\"", 1)
                    .into_bytes();
            }
            out.start_file(f.name().to_string(), opts).unwrap();
            out.write_all(&buf).unwrap();
        }
        out.finish().unwrap().into_inner()
    }

    fn header_row(ws: &mut rust_xlsxwriter::Worksheet) {
        ws.write_string(0, 0, "Email").unwrap();
        ws.write_string(0, 1, "Certificate").unwrap();
    }

    #[test]
    fn merged_cells_are_filled_from_top_left() {
        let bytes = xlsx_with_workbook_patch(
            |ws| {
                header_row(ws);
                let fmt = rust_xlsxwriter::Format::new();
                ws.merge_range(1, 0, 3, 0, "a@b.com", &fmt).unwrap();
                ws.write_string(1, 1, "AWS").unwrap();
                ws.write_string(2, 1, "GCP").unwrap();
                ws.write_string(3, 1, "CKA").unwrap();
            },
            false,
        );
        let table = read_import_table(&bytes).unwrap();
        assert_eq!(table.rows.len(), 3);
        for row in &table.rows {
            assert_eq!(row.cells[0], s("a@b.com"));
        }
        assert!(!table.date1904);
    }

    #[test]
    fn workbook_date1904_flag_is_honoured() {
        let bytes = xlsx_with_workbook_patch(header_row_and_row, true);
        assert!(read_import_table(&bytes).unwrap().date1904);
    }

    fn header_row_and_row(ws: &mut rust_xlsxwriter::Worksheet) {
        header_row(ws);
        ws.write_string(1, 0, "a@b.com").unwrap();
        ws.write_string(1, 1, "AWS").unwrap();
    }

    #[test]
    fn far_corner_cell_is_rejected_without_dense_allocation() {
        let bytes = xlsx_with_workbook_patch(
            |ws| {
                header_row(ws);
                ws.write_string(1_048_575, 16_383, "x").unwrap();
            },
            false,
        );
        let started = std::time::Instant::now();
        let err = read_import_table(&bytes).unwrap_err();
        assert!(err.starts_with("The sheet has data too far down"), "{err}");
        assert!(started.elapsed() < std::time::Duration::from_secs(5));
    }

    #[test]
    fn date1904_attribute_tolerates_spacing_and_quotes() {
        for attr in ["date1904 = '1'", "date1904=\"true\""] {
            let bytes = xlsx_with_workbook_patch(header_row_and_row, true);
            let mut src = zip::ZipArchive::new(Cursor::new(bytes)).unwrap();
            let mut out = zip::ZipWriter::new(Cursor::new(Vec::new()));
            for i in 0..src.len() {
                use std::io::Write;
                let mut f = src.by_index(i).unwrap();
                let mut buf = Vec::new();
                f.read_to_end(&mut buf).unwrap();
                if f.name() == "xl/workbook.xml" {
                    let xml = String::from_utf8(buf)
                        .unwrap()
                        .replace("date1904=\"1\"", attr);
                    buf = xml.into_bytes();
                }
                out.start_file(
                    f.name().to_string(),
                    zip::write::SimpleFileOptions::default(),
                )
                .unwrap();
                out.write_all(&buf).unwrap();
            }
            let patched = out.finish().unwrap().into_inner();
            assert!(read_date1904(&patched), "{attr}");
        }
    }

    #[test]
    fn zip_bomb_is_rejected_before_parsing() {
        use std::io::Write;
        let mut out = zip::ZipWriter::new(Cursor::new(Vec::new()));
        let opts = zip::write::SimpleFileOptions::default()
            .compression_method(zip::CompressionMethod::Deflated);
        out.start_file("xl/big.bin", opts).unwrap();
        let chunk = vec![0u8; 1024 * 1024];
        for _ in 0..60 {
            out.write_all(&chunk).unwrap();
        }
        let bytes = out.finish().unwrap().into_inner();
        assert!(bytes.len() < MAX_IMPORT_BYTES);
        assert_eq!(read_import_table(&bytes).unwrap_err(), ZIP_TOO_LARGE);
    }

    #[test]
    fn damaged_zip_reports_bad_zip() {
        assert_eq!(
            read_import_table(&[0x50, 0x4b, 0x03, 0x04, 1, 2, 3]).unwrap_err(),
            BAD_ZIP
        );
    }
}
