use std::collections::HashMap;

use serde::{Deserialize, Serialize};

use crate::domain::models::CertificateKind;

pub const MAX_EVIDENCE_BYTES: usize = 4 * 1024 * 1024;
pub const MAX_CATALOGUE: usize = 300;
pub const MAX_PAGES: usize = 3;

pub const EVIDENCE_TOO_LARGE_MESSAGE: &str =
    "That file is larger than 4 MB. Compress it or choose a smaller file, then try again.";
pub const EVIDENCE_EMPTY_MESSAGE: &str = "That file is empty. Choose another file.";
pub const EVIDENCE_WRONG_TYPE_MESSAGE: &str = "Only PDF, JPG, PNG or WebP files are accepted.";

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum EvidenceMime {
    #[serde(rename = "application/pdf")]
    Pdf,
    #[serde(rename = "image/png")]
    Png,
    #[serde(rename = "image/jpeg")]
    Jpeg,
    #[serde(rename = "image/webp")]
    Webp,
}

impl EvidenceMime {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Pdf => "application/pdf",
            Self::Png => "image/png",
            Self::Jpeg => "image/jpeg",
            Self::Webp => "image/webp",
        }
    }
}

/// Sniffs magic bytes to identify PDF, PNG, JPEG, or WebP.
pub fn sniff_evidence_type(bytes: &[u8]) -> Option<EvidenceMime> {
    if bytes.starts_with(b"%PDF-") {
        return Some(EvidenceMime::Pdf);
    }
    if bytes.starts_with(&[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) {
        return Some(EvidenceMime::Png);
    }
    if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        return Some(EvidenceMime::Jpeg);
    }
    if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        return Some(EvidenceMime::Webp);
    }
    None
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum AiErrorCode {
    Disabled,
    DailyLimit,
    Unreadable,
    Timeout,
    ProviderError,
    InvalidOutput,
}

impl AiErrorCode {
    pub fn user_message(self) -> &'static str {
        match self {
            Self::Disabled => "AI reading is not available right now. Fill in the form by hand.",
            Self::DailyLimit => {
                "You have used all of today's AI reads. Fill in the form by hand, or try again tomorrow."
            }
            Self::Unreadable => "The AI could not read this file. Fill in the form by hand.",
            Self::Timeout => "The AI took too long to answer. Fill in the form by hand, or try again.",
            Self::ProviderError | Self::InvalidOutput => {
                "The AI could not read this file right now. Fill in the form by hand."
            }
        }
    }

    pub fn finish_outcome(self) -> &'static str {
        match self {
            Self::Disabled | Self::DailyLimit | Self::ProviderError => "provider_error",
            Self::Unreadable => "unreadable",
            Self::Timeout => "timeout",
            Self::InvalidOutput => "invalid_output",
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ImagePage {
    pub mime: String,
    pub bytes_base64: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CatalogueEntry {
    pub id: String,
    pub kind: CertificateKind,
    pub name: String,
    pub provider: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExtractRequest {
    pub feature: String,
    pub requested_by: String,
    pub pages: Vec<ImagePage>,
    pub catalogue: Vec<CatalogueEntry>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum ExtractResult {
    Exam {
        #[serde(rename = "certificateId")]
        certificate_id: Option<String>,
        #[serde(rename = "certificateName")]
        certificate_name: Option<String>,
        provider: Option<String>,
        #[serde(rename = "issuedDate")]
        issued_date: Option<String>,
        #[serde(rename = "validUntil")]
        valid_until: Option<String>,
        #[serde(rename = "verifyUrl")]
        verify_url: Option<String>,
    },
    Completion {
        #[serde(rename = "certificateId")]
        certificate_id: Option<String>,
        #[serde(rename = "courseName")]
        course_name: Option<String>,
        provider: Option<String>,
        #[serde(rename = "completedDate")]
        completed_date: Option<String>,
    },
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TokenUsage {
    pub input_tokens: u64,
    pub output_tokens: u64,
}

#[derive(Debug, Clone, PartialEq)]
pub enum ExtractResponse {
    Ok {
        result: Box<ExtractResult>,
        confidence: HashMap<String, f64>,
        usage: TokenUsage,
    },
    Err(AiErrorCode),
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Rates {
    pub input_per_million_usd: f64,
    pub output_per_million_usd: f64,
}

/// USD per million tokens equals micro-USD per token. Rounded up with 6-decimal stabilization.
pub fn estimate_cost_micro_usd(usage: TokenUsage, rates: Rates) -> u64 {
    let micro = (usage.input_tokens as f64) * rates.input_per_million_usd
        + (usage.output_tokens as f64) * rates.output_per_million_usd;
    if !micro.is_finite() || micro <= 0.0 {
        return 0;
    }
    let stabilized = (micro * 1_000_000.0).round() / 1_000_000.0;
    stabilized.ceil() as u64
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CertificateSuggestion {
    pub kind: CertificateKind,
    pub certificate_id: Option<String>,
    pub issued_date: Option<String>,
    pub certificate_url: Option<String>,
    pub valid_until: Option<String>,
    pub read_name: Option<String>,
    pub read_provider: Option<String>,
    pub ai_fields: Vec<String>,
}

fn clean_opt_text(value: Option<&str>) -> Option<String> {
    value
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string)
}

/// Filters AI output against the catalogue allowlist, confidence threshold, and `issuedDate <= today_vn`.
pub fn apply_suggestion(
    result: &ExtractResult,
    confidence: &HashMap<String, f64>,
    catalogue: &[CatalogueEntry],
    threshold: f64,
    today_vn: &str,
) -> CertificateSuggestion {
    let is_sure = |field: &str| -> bool {
        confidence.get(field).copied().unwrap_or(0.0) >= threshold
    };

    let mut ai_fields: Vec<String> = Vec::new();

    let (raw_kind, raw_cert_id, date_field, raw_date, raw_url, raw_valid_until, raw_name, raw_provider) =
        match result {
            ExtractResult::Exam {
                certificate_id,
                certificate_name,
                provider,
                issued_date,
                valid_until,
                verify_url,
            } => (
                CertificateKind::Exam,
                certificate_id.as_deref(),
                "issuedDate",
                issued_date.as_deref(),
                verify_url.as_deref(),
                valid_until.as_deref(),
                certificate_name.as_deref(),
                provider.as_deref(),
            ),
            ExtractResult::Completion {
                certificate_id,
                course_name,
                provider,
                completed_date,
            } => (
                CertificateKind::Completion,
                certificate_id.as_deref(),
                "completedDate",
                completed_date.as_deref(),
                None,
                None,
                course_name.as_deref(),
                provider.as_deref(),
            ),
        };

    let matched = raw_cert_id
        .filter(|_| is_sure("certificateId"))
        .and_then(|id| catalogue.iter().find(|entry| entry.id == id));

    if matched.is_some() {
        ai_fields.push("certificateId".to_string());
    }

    let issued_date = raw_date
        .filter(|d| is_sure(date_field) && *d <= today_vn)
        .map(str::to_string);
    if issued_date.is_some() {
        ai_fields.push("issuedDate".to_string());
    }

    let certificate_url = raw_url
        .filter(|_| raw_kind == CertificateKind::Exam && is_sure("verifyUrl"))
        .map(str::to_string);
    if certificate_url.is_some() {
        ai_fields.push("certificateUrl".to_string());
    }

    let valid_until = raw_valid_until
        .filter(|_| raw_kind == CertificateKind::Exam && is_sure("validUntil"))
        .map(str::to_string);

    CertificateSuggestion {
        kind: matched.map(|m| m.kind).unwrap_or(raw_kind),
        certificate_id: matched.map(|m| m.id.clone()),
        issued_date,
        certificate_url,
        valid_until,
        read_name: clean_opt_text(raw_name),
        read_provider: clean_opt_text(raw_provider),
        ai_fields,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sniff_evidence_type_detects_all_four_formats() {
        assert_eq!(sniff_evidence_type(b"%PDF-1.7\n"), Some(EvidenceMime::Pdf));
        assert_eq!(
            sniff_evidence_type(&[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]),
            Some(EvidenceMime::Png)
        );
        assert_eq!(
            sniff_evidence_type(&[0xff, 0xd8, 0xff, 0xe0]),
            Some(EvidenceMime::Jpeg)
        );
        assert_eq!(
            sniff_evidence_type(b"RIFF\x24\x00\x00\x00WEBPVP8 "),
            Some(EvidenceMime::Webp)
        );
        assert_eq!(sniff_evidence_type(b"hello world"), None);
        assert_eq!(sniff_evidence_type(&[]), None);
    }

    #[test]
    fn apply_suggestion_filters_unknown_ids_low_confidence_and_future_dates() {
        let catalogue = vec![CatalogueEntry {
            id: "00000000-0000-0000-0000-000000000001".into(),
            kind: CertificateKind::Exam,
            name: "AWS SAA".into(),
            provider: "AWS".into(),
        }];
        let result = ExtractResult::Exam {
            certificate_id: Some("00000000-0000-0000-0000-000000000999".into()),
            certificate_name: Some("AWS SAA".into()),
            provider: Some("AWS".into()),
            issued_date: Some("2026-12-31".into()),
            valid_until: Some("2029-12-31".into()),
            verify_url: Some("https://example.com/verify".into()),
        };
        let conf = HashMap::from([
            ("certificateId".to_string(), 0.95),
            ("issuedDate".to_string(), 0.95),
            ("validUntil".to_string(), 0.50),
            ("verifyUrl".to_string(), 0.80),
        ]);

        let suggestion = apply_suggestion(&result, &conf, &catalogue, 0.6, "2026-03-14");
        assert_eq!(suggestion.certificate_id, None);
        assert_eq!(suggestion.issued_date, None);
        assert_eq!(suggestion.valid_until, None);
        assert_eq!(
            suggestion.certificate_url.as_deref(),
            Some("https://example.com/verify")
        );
        assert_eq!(suggestion.ai_fields, vec!["certificateUrl"]);
    }

    #[test]
    fn estimate_cost_micro_usd_rounds_up_without_float_noise() {
        let rates = Rates {
            input_per_million_usd: 0.30,
            output_per_million_usd: 1.20,
        };
        assert_eq!(
            estimate_cost_micro_usd(
                TokenUsage {
                    input_tokens: 1000,
                    output_tokens: 100
                },
                rates
            ),
            420
        );
        assert_eq!(
            estimate_cost_micro_usd(
                TokenUsage {
                    input_tokens: 1,
                    output_tokens: 0
                },
                rates
            ),
            1
        );
    }
}
