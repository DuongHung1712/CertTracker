use std::collections::HashMap;
use std::fmt;
use std::path::Path;

use thiserror::Error;
use url::Url;

pub const DEFAULT_BE_PORT: u16 = 3001;
pub const DEFAULT_DEEPSEEK_BASE_URL: &str = "https://api.deepseek.com";
pub const DEFAULT_DEEPSEEK_MODEL: &str = "deepseek-flash";
pub const DEFAULT_AI_CONFIDENCE_THRESHOLD: f64 = 0.6;
pub const DEFAULT_AI_PRICE_INPUT_PER_M: f64 = 0.30;
pub const DEFAULT_AI_PRICE_OUTPUT_PER_M: f64 = 1.20;

#[derive(Debug, Error)]
pub enum ConfigError {
    #[error("missing required environment variable: {0}")]
    Missing(&'static str),
    #[error("invalid environment variable {name}: {reason}")]
    Invalid { name: &'static str, reason: String },
}

#[derive(Clone)]
pub struct Config {
    pub be_port: u16,
    pub supabase_url: String,
    pub supabase_anon_key: String,
    pub supabase_service_role_key: Option<String>,
    pub cron_secret: Option<String>,
    pub app_url: Option<String>,
    pub is_production: bool,
    pub cors_origins: Vec<String>,
    // AI config
    pub ai_transport: Option<String>,
    pub deepseek_api_key: Option<String>,
    pub deepseek_base_url: String,
    pub deepseek_model: String,
    pub ai_confidence_threshold: f64,
    pub ai_price_input_per_m: f64,
    pub ai_price_output_per_m: f64,
    // Email config
    pub email_transport: Option<String>,
    pub resend_api_key: Option<String>,
    pub email_from: Option<String>,
}

impl fmt::Debug for Config {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("Config")
            .field("be_port", &self.be_port)
            .field("supabase_url", &self.supabase_url)
            .field("supabase_anon_key", &"[REDACTED]")
            .field(
                "supabase_service_role_key",
                &self.supabase_service_role_key.as_ref().map(|_| "[REDACTED]"),
            )
            .field(
                "cron_secret",
                &self.cron_secret.as_ref().map(|_| "[REDACTED]"),
            )
            .field("app_url", &self.app_url)
            .field("is_production", &self.is_production)
            .field("cors_origins", &self.cors_origins)
            .field("ai_transport", &self.ai_transport)
            .field(
                "deepseek_api_key",
                &self.deepseek_api_key.as_ref().map(|_| "[REDACTED]"),
            )
            .field("deepseek_base_url", &self.deepseek_base_url)
            .field("deepseek_model", &self.deepseek_model)
            .field("ai_confidence_threshold", &self.ai_confidence_threshold)
            .field("ai_price_input_per_m", &self.ai_price_input_per_m)
            .field("ai_price_output_per_m", &self.ai_price_output_per_m)
            .field("email_transport", &self.email_transport)
            .field(
                "resend_api_key",
                &self.resend_api_key.as_ref().map(|_| "[REDACTED]"),
            )
            .field("email_from", &self.email_from)
            .finish()
    }
}

impl Config {
    /// Loads `.env.local`, `.env`, `../.env.local`, `../.env` without overwriting existing
    /// process environment variables, then parses typed configuration.
    pub fn from_env() -> Result<Self, ConfigError> {
        load_dotenv_files();
        Self::from_getter(|key| std::env::var(key).ok())
    }

    /// Parses configuration from a deterministic map (used in unit & integration tests).
    pub fn from_map(map: &HashMap<String, String>) -> Result<Self, ConfigError> {
        Self::from_getter(|key| map.get(key).cloned())
    }

    pub fn from_getter<F>(get: F) -> Result<Self, ConfigError>
    where
        F: Fn(&str) -> Option<String>,
    {
        let non_empty = |key: &str| -> Option<String> {
            get(key)
                .map(|v| v.trim().to_string())
                .filter(|v| !v.is_empty())
        };

        let be_port = match non_empty("BE_PORT") {
            Some(raw) => raw.parse::<u16>().map_err(|_| ConfigError::Invalid {
                name: "BE_PORT",
                reason: format!("expected a valid u16 port, got '{raw}'"),
            })?,
            None => DEFAULT_BE_PORT,
        };

        let raw_supabase_url = non_empty("NEXT_PUBLIC_SUPABASE_URL")
            .ok_or(ConfigError::Missing("NEXT_PUBLIC_SUPABASE_URL"))?;
        let supabase_url =
            normalize_http_url(&raw_supabase_url).ok_or_else(|| ConfigError::Invalid {
                name: "NEXT_PUBLIC_SUPABASE_URL",
                reason: "must be a valid http:// or https:// URL".to_string(),
            })?;

        let supabase_anon_key = non_empty("NEXT_PUBLIC_SUPABASE_ANON_KEY")
            .ok_or(ConfigError::Missing("NEXT_PUBLIC_SUPABASE_ANON_KEY"))?;

        let supabase_service_role_key = non_empty("SUPABASE_SERVICE_ROLE_KEY");
        let cron_secret = non_empty("CRON_SECRET");
        let app_url = non_empty("APP_URL").and_then(|v| normalize_http_url(&v));

        let is_production = non_empty("APP_ENV").as_deref() == Some("production")
            || non_empty("NODE_ENV").as_deref() == Some("production");

        let cors_origins = match non_empty("CORS_ORIGINS") {
            Some(raw) => raw
                .split(',')
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(str::to_string)
                .collect(),
            None if !is_production => {
                let mut defaults = Vec::new();
                if let Some(ref url) = app_url {
                    defaults.push(url.clone());
                }
                for origin in [
                    "http://localhost:3000",
                    "http://127.0.0.1:3000",
                    "http://localhost:5172",
                    "http://127.0.0.1:5172",
                ] {
                    if !defaults.iter().any(|existing| existing == origin) {
                        defaults.push(origin.to_string());
                    }
                }
                defaults
            }
            None => app_url.clone().into_iter().collect(),
        };

        let ai_transport = non_empty("AI_TRANSPORT");
        let deepseek_api_key = non_empty("DEEPSEEK_API_KEY");
        let deepseek_base_url = non_empty("DEEPSEEK_BASE_URL")
            .and_then(|v| normalize_http_url(&v))
            .unwrap_or_else(|| DEFAULT_DEEPSEEK_BASE_URL.to_string());
        let deepseek_model =
            non_empty("DEEPSEEK_MODEL").unwrap_or_else(|| DEFAULT_DEEPSEEK_MODEL.to_string());
        let ai_confidence_threshold = parse_unit_interval(
            non_empty("AI_CONFIDENCE_THRESHOLD").as_deref(),
            DEFAULT_AI_CONFIDENCE_THRESHOLD,
        );
        let ai_price_input_per_m = parse_positive_finite(
            non_empty("AI_PRICE_INPUT_PER_M").as_deref(),
            DEFAULT_AI_PRICE_INPUT_PER_M,
        );
        let ai_price_output_per_m = parse_positive_finite(
            non_empty("AI_PRICE_OUTPUT_PER_M").as_deref(),
            DEFAULT_AI_PRICE_OUTPUT_PER_M,
        );

        let email_transport = non_empty("EMAIL_TRANSPORT");
        let resend_api_key = non_empty("RESEND_API_KEY");
        let email_from = non_empty("EMAIL_FROM");

        Ok(Self {
            be_port,
            supabase_url,
            supabase_anon_key,
            supabase_service_role_key,
            cron_secret,
            app_url,
            is_production,
            cors_origins,
            ai_transport,
            deepseek_api_key,
            deepseek_base_url,
            deepseek_model,
            ai_confidence_threshold,
            ai_price_input_per_m,
            ai_price_output_per_m,
            email_transport,
            resend_api_key,
            email_from,
        })
    }
}

fn load_dotenv_files() {
    for candidate in [".env.local", ".env", "../.env.local", "../.env"] {
        let path = Path::new(candidate);
        if path.is_file() {
            // dotenvy::from_path never overrides already-set process env vars.
            let _ = dotenvy::from_path(path);
        }
    }
}

pub fn normalize_http_url(raw: &str) -> Option<String> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }
    let parsed = Url::parse(trimmed).ok()?;
    if parsed.scheme() != "http" && parsed.scheme() != "https" {
        return None;
    }
    parsed.host_str()?;
    Some(trimmed.trim_end_matches('/').to_string())
}

fn parse_unit_interval(raw: Option<&str>, fallback: f64) -> f64 {
    match raw.and_then(|s| s.parse::<f64>().ok()) {
        Some(v) if v.is_finite() && (0.0..=1.0).contains(&v) => v,
        _ => fallback,
    }
}

fn parse_positive_finite(raw: Option<&str>, fallback: f64) -> f64 {
    match raw.and_then(|s| s.parse::<f64>().ok()) {
        Some(v) if v.is_finite() && v > 0.0 => v,
        _ => fallback,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn base_env() -> HashMap<String, String> {
        HashMap::from([
            (
                "NEXT_PUBLIC_SUPABASE_URL".to_string(),
                "https://example.supabase.co/".to_string(),
            ),
            (
                "NEXT_PUBLIC_SUPABASE_ANON_KEY".to_string(),
                "super-secret-anon-key".to_string(),
            ),
            (
                "SUPABASE_SERVICE_ROLE_KEY".to_string(),
                "super-secret-service-role-key".to_string(),
            ),
            (
                "CRON_SECRET".to_string(),
                "super-secret-cron-token-123456".to_string(),
            ),
            (
                "DEEPSEEK_API_KEY".to_string(),
                "sk-deepseek-secret-xyz".to_string(),
            ),
            (
                "RESEND_API_KEY".to_string(),
                "re_resend_secret_abc".to_string(),
            ),
        ])
    }

    #[test]
    fn debug_redacts_all_secrets() {
        let cfg = Config::from_map(&base_env()).unwrap();
        let rendered = format!("{cfg:?}");
        assert!(!rendered.contains("super-secret-anon-key"));
        assert!(!rendered.contains("super-secret-service-role-key"));
        assert!(!rendered.contains("super-secret-cron-token-123456"));
        assert!(!rendered.contains("sk-deepseek-secret-xyz"));
        assert!(!rendered.contains("re_resend_secret_abc"));
        assert!(rendered.contains("[REDACTED]"));
        assert_eq!(cfg.supabase_url, "https://example.supabase.co");
        assert_eq!(cfg.be_port, 3001);
    }

    #[test]
    fn parses_custom_port_and_rejects_invalid_port() {
        let mut env = base_env();
        env.insert("BE_PORT".to_string(), "3002".to_string());
        assert_eq!(Config::from_map(&env).unwrap().be_port, 3002);

        env.insert("BE_PORT".to_string(), "not-a-port".to_string());
        assert!(Config::from_map(&env).is_err());
    }

    #[test]
    fn threshold_and_prices_fall_back_on_out_of_range_values() {
        let mut env = base_env();
        env.insert("AI_CONFIDENCE_THRESHOLD".to_string(), "1.5".to_string());
        env.insert("AI_PRICE_INPUT_PER_M".to_string(), "-2".to_string());
        env.insert("AI_PRICE_OUTPUT_PER_M".to_string(), "NaN".to_string());
        let cfg = Config::from_map(&env).unwrap();
        assert!((cfg.ai_confidence_threshold - 0.6).abs() < f64::EPSILON);
        assert!((cfg.ai_price_input_per_m - 0.30).abs() < f64::EPSILON);
        assert!((cfg.ai_price_output_per_m - 1.20).abs() < f64::EPSILON);
    }
}
