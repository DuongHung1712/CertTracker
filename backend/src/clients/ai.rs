use std::collections::HashMap;
use std::time::Duration;

use async_trait::async_trait;
use serde_json::{json, Value};
use thiserror::Error;
use url::Url;

use crate::config::Config;
use crate::domain::ai::{AiErrorCode, ExtractRequest, ExtractResponse, ExtractResult, TokenUsage};
use crate::domain::dates::{is_valid_guid, parse_strict_iso_date};
use crate::domain::models::CertificateKind;

const DEEPSEEK_TIMEOUT: Duration = Duration::from_secs(45);
const DEEPSEEK_MAX_TOKENS: u32 = 800;
const DEEPSEEK_TEMPERATURE: u8 = 0;

const SYSTEM_PROMPT: &str = "\
You read one certificate (an image, possibly several pages of one document) and answer with a single json object, nothing else.\n\
First decide the kind: \"exam\" if it is earned by passing an exam and may expire, \"completion\" if it only confirms finishing a course.\n\
exam json: {\"kind\":\"exam\",\"certificateId\":null,\"certificateName\":null,\"provider\":null,\"issuedDate\":null,\"validUntil\":null,\"verifyUrl\":null,\"confidence\":{}}\n\
completion json: {\"kind\":\"completion\",\"certificateId\":null,\"courseName\":null,\"provider\":null,\"completedDate\":null,\"confidence\":{}}\n\
certificateId: pick the id of the catalogue line that is this certificate, copied exactly, or null if none matches. Never invent an id.\n\
Dates are YYYY-MM-DD only. If the document shows only a month and year, or no date, use null.\n\
Use null for anything you cannot read. confidence maps each field name you filled to a number from 0 to 1.\n\
Never output the holder's name, email or any personal data.\n\
If the image is not a certificate or cannot be read, answer {\"unreadable\":true}.";

#[derive(Debug, Error)]
pub enum AiConfigError {
    #[error("{0}")]
    Invalid(String),
}

#[async_trait]
pub trait AiGateway: Send + Sync {
    fn transport(&self) -> &'static str;
    async fn extract_certificate(&self, request: &ExtractRequest) -> ExtractResponse;
}

pub trait AiGatewayFactory: Send + Sync {
    fn create(&self, config: &Config) -> Result<Box<dyn AiGateway>, AiConfigError>;
}

pub struct LiveAiGatewayFactory {
    http: reqwest::Client,
}

impl LiveAiGatewayFactory {
    pub fn new(http: reqwest::Client) -> Self {
        Self { http }
    }
}

impl AiGatewayFactory for LiveAiGatewayFactory {
    fn create(&self, config: &Config) -> Result<Box<dyn AiGateway>, AiConfigError> {
        let transport = config
            .ai_transport
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());

        match transport {
            Some("fake") => {
                if config.is_production {
                    return Err(AiConfigError::Invalid(
                        "AI_TRANSPORT=fake is refused in production".to_string(),
                    ));
                }
                Ok(Box::new(FakeAiGateway))
            }
            Some("deepseek") => {
                let api_key = config.deepseek_api_key.as_deref().ok_or_else(|| {
                    AiConfigError::Invalid(
                        "DEEPSEEK_API_KEY is required when AI_TRANSPORT=deepseek".to_string(),
                    )
                })?;
                Ok(Box::new(DeepSeekAiGateway::new(
                    self.http.clone(),
                    api_key.to_string(),
                    config.deepseek_base_url.clone(),
                    config.deepseek_model.clone(),
                )))
            }
            Some(other) => Err(AiConfigError::Invalid(format!(
                "unknown AI_TRANSPORT: {other}"
            ))),
            None => {
                if let Some(ref key) = config.deepseek_api_key {
                    Ok(Box::new(DeepSeekAiGateway::new(
                        self.http.clone(),
                        key.clone(),
                        config.deepseek_base_url.clone(),
                        config.deepseek_model.clone(),
                    )))
                } else if !config.is_production {
                    Ok(Box::new(FakeAiGateway))
                } else {
                    Err(AiConfigError::Invalid(
                        "DEEPSEEK_API_KEY is not configured in production".to_string(),
                    ))
                }
            }
        }
    }
}

/// Sample answers for dev and tests (mirrors `src/lib/ai/fake-gateway.ts`).
pub struct FakeAiGateway;

#[async_trait]
impl AiGateway for FakeAiGateway {
    fn transport(&self) -> &'static str {
        "fake"
    }

    async fn extract_certificate(&self, request: &ExtractRequest) -> ExtractResponse {
        let first = request.catalogue.first();
        let certificate_id = first.map(|e| e.id.clone());
        let usage = TokenUsage {
            input_tokens: 1000,
            output_tokens: 100,
        };

        if let Some(entry) = first.filter(|e| e.kind == CertificateKind::Completion) {
            return ExtractResponse::Ok {
                result: Box::new(ExtractResult::Completion {
                    certificate_id,
                    course_name: Some(entry.name.clone()),
                    provider: Some(entry.provider.clone()),
                    completed_date: Some("2026-02-01".to_string()),
                }),
                confidence: HashMap::from([
                    ("certificateId".to_string(), 0.9),
                    ("completedDate".to_string(), 0.9),
                ]),
                usage,
            };
        }

        ExtractResponse::Ok {
            result: Box::new(ExtractResult::Exam {
                certificate_id,
                certificate_name: Some(
                    first
                        .map(|e| e.name.clone())
                        .unwrap_or_else(|| "Sample Exam Certificate".to_string()),
                ),
                provider: Some(
                    first
                        .map(|e| e.provider.clone())
                        .unwrap_or_else(|| "Sample Provider".to_string()),
                ),
                issued_date: Some("2026-03-14".to_string()),
                valid_until: Some("2029-03-14".to_string()),
                verify_url: Some("https://example.com/verify/sample".to_string()),
            }),
            confidence: HashMap::from([
                ("certificateId".to_string(), 0.9),
                ("issuedDate".to_string(), 0.9),
                ("validUntil".to_string(), 0.8),
                ("verifyUrl".to_string(), 0.7),
            ]),
            usage,
        }
    }
}

pub struct DeepSeekAiGateway {
    http: reqwest::Client,
    api_key: String,
    base_url: String,
    model: String,
    timeout: Duration,
}

impl DeepSeekAiGateway {
    pub fn new(http: reqwest::Client, api_key: String, base_url: String, model: String) -> Self {
        Self {
            http,
            api_key,
            base_url: base_url.trim_end_matches('/').to_string(),
            model,
            timeout: DEEPSEEK_TIMEOUT,
        }
    }

    fn catalogue_text(request: &ExtractRequest) -> String {
        if request.catalogue.is_empty() {
            return "Catalogue: (empty)".to_string();
        }
        let mut lines = vec!["Catalogue (id | kind | provider | name):".to_string()];
        for entry in &request.catalogue {
            let kind_str = match entry.kind {
                CertificateKind::Exam => "exam",
                CertificateKind::Completion => "completion",
            };
            lines.push(format!(
                "{} | {} | {} | {}",
                entry.id, kind_str, entry.provider, entry.name
            ));
        }
        lines.join("\n")
    }

    pub fn parse_response_body(body: &Value) -> ExtractResponse {
        let content = body
            .pointer("/choices/0/message/content")
            .and_then(Value::as_str)
            .map(str::trim)
            .filter(|s| !s.is_empty());

        let Some(content_str) = content else {
            return ExtractResponse::Err(AiErrorCode::InvalidOutput);
        };

        let Ok(parsed_val) = serde_json::from_str::<Value>(content_str) else {
            return ExtractResponse::Err(AiErrorCode::InvalidOutput);
        };
        let Some(obj) = parsed_val.as_object() else {
            return ExtractResponse::Err(AiErrorCode::InvalidOutput);
        };
        if obj.get("unreadable").and_then(Value::as_bool) == Some(true) {
            return ExtractResponse::Err(AiErrorCode::Unreadable);
        }

        let kind = obj.get("kind").and_then(Value::as_str);
        let raw_conf = obj.get("confidence").and_then(Value::as_object);

        let mut confidence = HashMap::new();
        let read_conf = |key: &str, valid: bool, conf_out: &mut HashMap<String, f64>| {
            if !valid {
                return;
            }
            if let Some(level) = raw_conf
                .and_then(|c| c.get(key))
                .and_then(Value::as_f64)
                .filter(|v| v.is_finite() && (0.0..=1.0).contains(v))
            {
                conf_out.insert(key.to_string(), level);
            }
        };

        let result = match kind {
            Some("exam") => {
                let certificate_id = opt_guid(obj.get("certificateId"));
                read_conf("certificateId", certificate_id.is_some(), &mut confidence);
                let certificate_name = opt_string(obj.get("certificateName"));
                read_conf("certificateName", certificate_name.is_some(), &mut confidence);
                let provider = opt_string(obj.get("provider"));
                read_conf("provider", provider.is_some(), &mut confidence);
                let issued_date = opt_iso_date(obj.get("issuedDate"));
                read_conf("issuedDate", issued_date.is_some(), &mut confidence);
                let valid_until = opt_iso_date(obj.get("validUntil"));
                read_conf("validUntil", valid_until.is_some(), &mut confidence);
                let verify_url = opt_http_url(obj.get("verifyUrl"));
                read_conf("verifyUrl", verify_url.is_some(), &mut confidence);

                ExtractResult::Exam {
                    certificate_id,
                    certificate_name,
                    provider,
                    issued_date,
                    valid_until,
                    verify_url,
                }
            }
            Some("completion") => {
                let certificate_id = opt_guid(obj.get("certificateId"));
                read_conf("certificateId", certificate_id.is_some(), &mut confidence);
                let course_name = opt_string(obj.get("courseName"));
                read_conf("courseName", course_name.is_some(), &mut confidence);
                let provider = opt_string(obj.get("provider"));
                read_conf("provider", provider.is_some(), &mut confidence);
                let completed_date = opt_iso_date(obj.get("completedDate"));
                read_conf("completedDate", completed_date.is_some(), &mut confidence);

                ExtractResult::Completion {
                    certificate_id,
                    course_name,
                    provider,
                    completed_date,
                }
            }
            _ => return ExtractResponse::Err(AiErrorCode::InvalidOutput),
        };

        let input_tokens = body
            .pointer("/usage/prompt_tokens")
            .and_then(Value::as_u64)
            .unwrap_or(0);
        let output_tokens = body
            .pointer("/usage/completion_tokens")
            .and_then(Value::as_u64)
            .unwrap_or(0);

        ExtractResponse::Ok {
            result: Box::new(result),
            confidence,
            usage: TokenUsage {
                input_tokens,
                output_tokens,
            },
        }
    }
}

fn opt_string(val: Option<&Value>) -> Option<String> {
    val.and_then(Value::as_str).map(str::to_string)
}

fn opt_guid(val: Option<&Value>) -> Option<String> {
    let s = val.and_then(Value::as_str)?;
    if is_valid_guid(s) {
        Some(s.to_string())
    } else {
        None
    }
}

fn opt_iso_date(val: Option<&Value>) -> Option<String> {
    let s = val.and_then(Value::as_str)?;
    parse_strict_iso_date(s)?;
    Some(s.to_string())
}

fn opt_http_url(val: Option<&Value>) -> Option<String> {
    let s = val.and_then(Value::as_str)?;
    let parsed = Url::parse(s).ok()?;
    if parsed.scheme() == "http" || parsed.scheme() == "https" {
        Some(s.to_string())
    } else {
        None
    }
}

#[async_trait]
impl AiGateway for DeepSeekAiGateway {
    fn transport(&self) -> &'static str {
        "deepseek"
    }

    async fn extract_certificate(&self, request: &ExtractRequest) -> ExtractResponse {
        let mut content_parts = vec![json!({
            "type": "text",
            "text": Self::catalogue_text(request),
        })];
        for page in &request.pages {
            content_parts.push(json!({
                "type": "image_url",
                "image_url": {
                    "url": format!("data:{};base64,{}", page.mime, page.bytes_base64),
                }
            }));
        }

        let payload = json!({
            "model": self.model,
            "temperature": DEEPSEEK_TEMPERATURE,
            "max_tokens": DEEPSEEK_MAX_TOKENS,
            "response_format": { "type": "json_object" },
            "thinking": { "type": "disabled" },
            "messages": [
                { "role": "system", "content": SYSTEM_PROMPT },
                { "role": "user", "content": content_parts },
            ],
        });

        let endpoint = format!("{}/chat/completions", self.base_url);
        let resp = match self
            .http
            .post(&endpoint)
            .bearer_auth(&self.api_key)
            .timeout(self.timeout)
            .json(&payload)
            .send()
            .await
        {
            Ok(r) => r,
            Err(err) => {
                return ExtractResponse::Err(if err.is_timeout() {
                    AiErrorCode::Timeout
                } else {
                    AiErrorCode::ProviderError
                });
            }
        };

        if !resp.status().is_success() {
            return ExtractResponse::Err(AiErrorCode::ProviderError);
        }

        match resp.json::<Value>().await {
            Ok(body) => Self::parse_response_body(&body),
            Err(_) => ExtractResponse::Err(AiErrorCode::InvalidOutput),
        }
    }
}
