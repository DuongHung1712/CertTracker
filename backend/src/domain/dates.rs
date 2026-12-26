use chrono::{DateTime, Datelike, Duration, FixedOffset, NaiveDate, Utc};
use unicode_normalization::UnicodeNormalization;
use uuid::Uuid;

use crate::error::AppError;

const VN_OFFSET_SECONDS: i32 = 7 * 3600;
const MIN_YEAR: i32 = 1990;
const MAX_YEAR: i32 = 2100;

/// Vietnam timezone (UTC+7, `Asia/Ho_Chi_Minh`).
pub fn vn_offset() -> FixedOffset {
    use chrono::Offset;
    // 7 * 3600 is strictly inside FixedOffset bounds (-86_399..=86_399).
    FixedOffset::east_opt(VN_OFFSET_SECONDS).unwrap_or_else(|| Utc.fix())
}

/// Today's date in Vietnam (`Asia/Ho_Chi_Minh`, UTC+7) formatted as `YYYY-MM-DD`.
pub fn today_vn(now: DateTime<Utc>) -> String {
    let vn = now.with_timezone(&vn_offset());
    vn.format("%Y-%m-%d").to_string()
}

/// Formats an ISO date (`YYYY-MM-DD`) as `dd/mm/yyyy`.
pub fn format_date_vn(iso: &str) -> Result<String, AppError> {
    let date = parse_strict_iso_date(iso).ok_or_else(|| {
        AppError::bad_request(
            "invalid_date",
            format!("Expected YYYY-MM-DD, got \"{iso}\""),
        )
    })?;
    Ok(date.format("%d/%m/%Y").to_string())
}

/// Parses strictly `YYYY-MM-DD` with a real calendar date.
pub fn parse_strict_iso_date(iso: &str) -> Option<NaiveDate> {
    let bytes = iso.as_bytes();
    if bytes.len() != 10 || bytes[4] != b'-' || bytes[7] != b'-' {
        return None;
    }
    let year: i32 = iso[0..4].parse().ok()?;
    let month: u32 = iso[5..7].parse().ok()?;
    let day: u32 = iso[8..10].parse().ok()?;
    NaiveDate::from_ymd_opt(year, month, day)
}

/// Parses `YYYY-MM-DD` or `d/m/yyyy` / `dd/mm/yyyy` enforcing `1990..=2100` and real calendar dates.
pub fn to_iso_date(text: &str) -> Option<String> {
    let trimmed = text.trim();
    if trimmed.is_empty() {
        return None;
    }

    let date = if let Some((y, rest)) = trimmed.split_once('-') {
        let (m, d) = rest.split_once('-')?;
        if y.len() != 4 || !(1..=2).contains(&m.len()) || !(1..=2).contains(&d.len()) {
            return None;
        }
        let year: i32 = y.parse().ok()?;
        let month: u32 = m.parse().ok()?;
        let day: u32 = d.parse().ok()?;
        NaiveDate::from_ymd_opt(year, month, day)?
    } else if let Some((d, rest)) = trimmed.split_once('/') {
        let (m, y) = rest.split_once('/')?;
        if !(1..=2).contains(&d.len()) || !(1..=2).contains(&m.len()) || y.len() != 4 {
            return None;
        }
        let day: u32 = d.parse().ok()?;
        let month: u32 = m.parse().ok()?;
        let year: i32 = y.parse().ok()?;
        NaiveDate::from_ymd_opt(year, month, day)?
    } else {
        return None;
    };

    if !(MIN_YEAR..=MAX_YEAR).contains(&date.year()) {
        return None;
    }
    Some(date.format("%Y-%m-%d").to_string())
}

fn excel_epoch_1900() -> Option<NaiveDate> {
    NaiveDate::from_ymd_opt(1899, 12, 30)
}

fn excel_epoch_1904() -> Option<NaiveDate> {
    NaiveDate::from_ymd_opt(1904, 1, 1)
}

/// Converts an ISO date (`YYYY-MM-DD`) to an Excel 1900 date serial number.
pub fn iso_to_excel_serial(iso: &str) -> Option<i64> {
    let date = parse_strict_iso_date(iso)?;
    let epoch = excel_epoch_1900()?;
    Some(date.signed_duration_since(epoch).num_days())
}

/// Converts an Excel serial number (1900 or 1904 epoch) to `YYYY-MM-DD` within `1990..=2100`.
pub fn excel_serial_to_date(serial: f64, date1904: bool) -> Option<String> {
    if !serial.is_finite() {
        return None;
    }
    let days = serial.floor();
    if !(i64::MIN as f64..=i64::MAX as f64).contains(&days) {
        return None;
    }
    let epoch = if date1904 {
        excel_epoch_1904()?
    } else {
        excel_epoch_1900()?
    };
    let date = epoch.checked_add_signed(Duration::days(days as i64))?;
    if !(MIN_YEAR..=MAX_YEAR).contains(&date.year()) {
        return None;
    }
    Some(date.format("%Y-%m-%d").to_string())
}

/// ISO-8601 week key as `YYYY-Www`.
pub fn iso_week_key(iso: &str) -> Option<String> {
    let date = parse_strict_iso_date(iso)?;
    let iso_week = date.iso_week();
    Some(format!("{:04}-W{:02}", iso_week.year(), iso_week.week()))
}

/// Human-readable label for `YYYY-Www` -> `Week W, YYYY`.
pub fn week_label(key: &str) -> Option<String> {
    let (year_s, week_s) = key.split_once("-W")?;
    if year_s.len() != 4 || week_s.len() != 2 {
        return None;
    }
    let year: u32 = year_s.parse().ok()?;
    let week: u32 = week_s.parse().ok()?;
    if !(1..=53).contains(&week) {
        return None;
    }
    Some(format!("Week {week}, {year:04}"))
}

/// The calendar month before `today_iso`'s month, as `YYYY-MM`.
pub fn previous_month_key(today_iso: &str) -> Option<String> {
    let date = parse_strict_iso_date(today_iso)?;
    if date.month() == 1 {
        Some(format!("{:04}-12", date.year() - 1))
    } else {
        Some(format!("{:04}-{:02}", date.year(), date.month() - 1))
    }
}

/// Start and end ISO dates (`YYYY-MM-01`, `YYYY-MM-last`) for a `YYYY-MM` key.
pub fn month_range(key: &str) -> Option<(String, String)> {
    let (year_s, month_s) = key.split_once('-')?;
    if year_s.len() != 4 || month_s.len() != 2 {
        return None;
    }
    let year: i32 = year_s.parse().ok()?;
    let month: u32 = month_s.parse().ok()?;
    if !(1..=12).contains(&month) {
        return None;
    }
    let first = NaiveDate::from_ymd_opt(year, month, 1)?;
    let next_month = if month == 12 {
        NaiveDate::from_ymd_opt(year + 1, 1, 1)?
    } else {
        NaiveDate::from_ymd_opt(year, month + 1, 1)?
    };
    let last = next_month.pred_opt()?;
    Some((
        first.format("%Y-%m-%d").to_string(),
        last.format("%Y-%m-%d").to_string(),
    ))
}

/// Human-readable label for `YYYY-MM` -> `MonthName YYYY`.
pub fn month_label(key: &str) -> Option<String> {
    const MONTHS: [&str; 12] = [
        "January",
        "February",
        "March",
        "April",
        "May",
        "June",
        "July",
        "August",
        "September",
        "October",
        "November",
        "December",
    ];
    let (start, _) = month_range(key)?;
    let year = &start[0..4];
    let month_idx: usize = start[5..7].parse::<usize>().ok()?.checked_sub(1)?;
    let name = MONTHS.get(month_idx)?;
    Some(format!("{name} {year}"))
}

/// NFD-decomposes, strips combining marks (`\u{0300}..=\u{036f}`), maps `đ`/`Đ` -> `d`,
/// lowercases, collapses whitespace, and trims (matches `src/lib/text.ts`).
pub fn fold_text(text: &str) -> String {
    let mut folded = String::with_capacity(text.len());
    let mut prev_space = true;

    for ch in text.nfd() {
        if ('\u{0300}'..='\u{036f}').contains(&ch) {
            continue;
        }
        let mapped = match ch {
            'đ' | 'Đ' => 'd',
            other => other,
        };
        if mapped.is_whitespace() {
            if !prev_space {
                folded.push(' ');
                prev_space = true;
            }
        } else {
            for lc in mapped.to_lowercase() {
                folded.push(lc);
            }
            prev_space = false;
        }
    }

    if folded.ends_with(' ') {
        folded.pop();
    }
    folded
}

/// Validates any hyphenated 8-4-4-4-12 GUID (including CertTracker's non-RFC4122 seed GUIDs);
/// the simple, braced and `urn:` forms the uuid crate also parses are refused.
pub fn is_valid_guid(raw: &str) -> bool {
    raw.len() == 36 && Uuid::parse_str(raw).is_ok()
}

#[cfg(test)]
mod tests {
    use super::*;
    use chrono::TimeZone;

    #[test]
    fn today_vn_advances_date_at_utc_evening() {
        let dt = Utc.with_ymd_and_hms(2026, 10, 19, 18, 0, 0).unwrap();
        assert_eq!(today_vn(dt), "2026-10-20");

        let dt_before = Utc.with_ymd_and_hms(2026, 10, 19, 16, 59, 59).unwrap();
        assert_eq!(today_vn(dt_before), "2026-10-19");
    }

    #[test]
    fn period_keys_handle_year_boundaries() {
        assert_eq!(iso_week_key("2026-01-01").as_deref(), Some("2026-W01"));
        assert_eq!(iso_week_key("2025-12-31").as_deref(), Some("2026-W01"));
        assert_eq!(previous_month_key("2026-01-15").as_deref(), Some("2025-12"));
        assert_eq!(previous_month_key("2026-10-01").as_deref(), Some("2026-09"));
        assert_eq!(
            month_range("2024-02"),
            Some(("2024-02-01".to_string(), "2024-02-29".to_string()))
        );
        assert_eq!(month_label("2025-12").as_deref(), Some("December 2025"));
        assert_eq!(week_label("2026-W01").as_deref(), Some("Week 1, 2026"));
    }

    #[test]
    fn date_parsing_and_excel_serial_roundtrip() {
        assert_eq!(to_iso_date("2026-03-14").as_deref(), Some("2026-03-14"));
        assert_eq!(to_iso_date("14/3/2026").as_deref(), Some("2026-03-14"));
        assert_eq!(to_iso_date("31/02/2026"), None);
        assert_eq!(to_iso_date("1989-12-31"), None);
        assert_eq!(format_date_vn("2026-03-14").unwrap(), "14/03/2026");

        let serial = iso_to_excel_serial("2026-03-14").unwrap();
        assert_eq!(
            excel_serial_to_date(serial as f64, false).as_deref(),
            Some("2026-03-14")
        );
    }

    #[test]
    fn fold_text_handles_vietnamese_diacritics_and_d() {
        assert_eq!(
            fold_text("  Đăng   ký   chứng   chỉ  Đà Nẵng "),
            "dang ky chung chi da nang"
        );
        assert_eq!(fold_text("Họ và tên"), "ho va ten");
    }

    #[test]
    fn guid_validation_accepts_seed_uuids_and_rejects_garbage() {
        assert!(is_valid_guid("00000000-0000-0000-0000-000000000001"));
        assert!(!is_valid_guid("not-a-guid"));
        assert!(!is_valid_guid(""));
    }
}
