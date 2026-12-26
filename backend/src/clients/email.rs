use std::time::Duration;

use async_trait::async_trait;
use serde_json::{json, Value};
use thiserror::Error;
use tokio::sync::Mutex;
use tokio::time::Instant;

use crate::config::Config;
use crate::domain::notifications::{EmailSendOutcome, NotificationEmailPort, RenderedEmail};

const RESEND_ENDPOINT: &str = "https://api.resend.com/emails";
const RESEND_PACING: Duration = Duration::from_millis(550);
const RESEND_TIMEOUT: Duration = Duration::from_secs(15);

#[derive(Debug, Error)]
pub enum EmailConfigError {
    #[error("{0}")]
    Invalid(String),
}

#[async_trait]
pub trait EmailSender: NotificationEmailPort + Send + Sync {
    fn transport(&self) -> &'static str;
}

pub trait EmailSenderFactory: Send + Sync {
    fn create(&self, config: &Config) -> Result<Box<dyn EmailSender>, EmailConfigError>;
}

pub struct LiveEmailSenderFactory {
    http: reqwest::Client,
}

impl LiveEmailSenderFactory {
    pub fn new(http: reqwest::Client) -> Self {
        Self { http }
    }
}

impl EmailSenderFactory for LiveEmailSenderFactory {
    fn create(&self, config: &Config) -> Result<Box<dyn EmailSender>, EmailConfigError> {
        let transport = config
            .email_transport
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty());

        match transport {
            Some("console") => {
                if config.is_production {
                    return Err(EmailConfigError::Invalid(
                        "EMAIL_TRANSPORT=console is refused in production".to_string(),
                    ));
                }
                Ok(Box::new(ConsoleEmailSender))
            }
            Some("resend") => build_resend_sender(&self.http, config),
            Some(other) => Err(EmailConfigError::Invalid(format!(
                "unknown EMAIL_TRANSPORT: {other}"
            ))),
            None => {
                if config.resend_api_key.is_some() {
                    build_resend_sender(&self.http, config)
                } else if !config.is_production {
                    Ok(Box::new(ConsoleEmailSender))
                } else {
                    Err(EmailConfigError::Invalid(
                        "RESEND_API_KEY is required in production".to_string(),
                    ))
                }
            }
        }
    }
}

fn build_resend_sender(
    http: &reqwest::Client,
    config: &Config,
) -> Result<Box<dyn EmailSender>, EmailConfigError> {
    let api_key = config
        .resend_api_key
        .as_deref()
        .ok_or_else(|| EmailConfigError::Invalid("RESEND_API_KEY is not configured".to_string()))?;
    let from = config
        .email_from
        .as_deref()
        .ok_or_else(|| EmailConfigError::Invalid("EMAIL_FROM is not configured".to_string()))?;
    Ok(Box::new(ResendEmailSender::new(
        http.clone(),
        api_key.to_string(),
        from.to_string(),
    )))
}

pub struct ConsoleEmailSender;

#[async_trait]
impl NotificationEmailPort for ConsoleEmailSender {
    async fn send_email(
        &self,
        _to: &str,
        email: &RenderedEmail,
        idempotency_key: &str,
    ) -> EmailSendOutcome {
        let key_prefix = idempotency_key
            .rsplit_once(':')
            .map(|(prefix, _)| prefix)
            .unwrap_or("console");
        tracing::info!(
            transport = "console",
            subject = %email.subject,
            job_period = %key_prefix,
            "simulated email send"
        );
        EmailSendOutcome::Sent {
            provider_id: Some(format!("console:{idempotency_key}")),
        }
    }
}

#[async_trait]
impl EmailSender for ConsoleEmailSender {
    fn transport(&self) -> &'static str {
        "console"
    }
}

pub struct ResendEmailSender {
    http: reqwest::Client,
    api_key: String,
    from: String,
    last_send: Mutex<Option<Instant>>,
}

impl ResendEmailSender {
    pub fn new(http: reqwest::Client, api_key: String, from: String) -> Self {
        Self {
            http,
            api_key,
            from,
            last_send: Mutex::new(None),
        }
    }
}

#[async_trait]
impl NotificationEmailPort for ResendEmailSender {
    async fn send_email(
        &self,
        to: &str,
        email: &RenderedEmail,
        idempotency_key: &str,
    ) -> EmailSendOutcome {
        // Sequential 550ms pacing to respect Resend's 2 req/s rate limit.
        let mut guard = self.last_send.lock().await;
        if let Some(prev) = *guard {
            let elapsed = prev.elapsed();
            if elapsed < RESEND_PACING {
                tokio::time::sleep(RESEND_PACING - elapsed).await;
            }
        }
        *guard = Some(Instant::now());
        drop(guard);

        let payload = json!({
            "from": self.from,
            "to": [to],
            "subject": email.subject,
            "html": email.html,
            "text": email.text,
        });

        let resp = match self
            .http
            .post(RESEND_ENDPOINT)
            .bearer_auth(&self.api_key)
            .header("Idempotency-Key", idempotency_key)
            .timeout(RESEND_TIMEOUT)
            .json(&payload)
            .send()
            .await
        {
            Ok(r) => r,
            Err(err) => {
                return EmailSendOutcome::Failed {
                    error: format!("resend request failed: {err}"),
                };
            }
        };

        let status = resp.status();
        let body = resp.json::<Value>().await.ok();
        if !status.is_success() {
            let detail = body
                .as_ref()
                .and_then(|v| v.get("message").and_then(Value::as_str))
                .unwrap_or("provider rejected request");
            return EmailSendOutcome::Failed {
                error: format!("resend HTTP {}: {detail}", status.as_u16()),
            };
        }

        let provider_id = body
            .as_ref()
            .and_then(|v| v.get("id").and_then(Value::as_str))
            .map(str::to_string);
        EmailSendOutcome::Sent { provider_id }
    }
}

#[async_trait]
impl EmailSender for ResendEmailSender {
    fn transport(&self) -> &'static str {
        "resend"
    }
}
