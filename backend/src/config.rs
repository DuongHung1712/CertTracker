use std::collections::HashMap;
use std::fmt;
use std::net::IpAddr;
use std::path::Path;

use thiserror::Error;

use crate::db::{DbConfig, DEFAULT_DB_POOL_SIZE, DEFAULT_DB_STATEMENT_TIMEOUT_MS};
use url::Url;

pub const DEFAULT_BE_PORT: u16 = 3001;
pub const DEFAULT_JWT_AUDIENCE: &str = "authenticated";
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

/// Where session JWTs are verified: asymmetric keys published at `jwks_url`.
#[derive(Clone, Debug)]
pub struct JwtConfig {
    pub jwks_url: String,
    pub audience: String,
    pub issuer: Option<String>,
}

#[derive(Clone)]
pub struct Config {
    pub be_port: u16,
    /// Listen address: `127.0.0.1` by default, `0.0.0.0` inside a container.
    pub be_host: IpAddr,
    /// Supabase Storage only (evidence signing); `None` disables signed URLs.
    pub supabase_url: Option<String>,
    pub supabase_anon_key: Option<String>,
    /// `None` only in tests of the parser; `AppState::live` refuses to start without it.
    pub database: Option<DbConfig>,
    /// Required whenever `database` is set (the Postgres gateway verifies tokens locally).
    pub jwt: Option<JwtConfig>,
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
            .field("be_host", &self.be_host)
            .field("supabase_url", &self.supabase_url)
            .field(
                "supabase_anon_key",
                &self.supabase_anon_key.as_ref().map(|_| "[REDACTED]"),
            )
            .field("database", &self.database)
            .field("jwt", &self.jwt)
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
        let be_host = match non_empty("BE_HOST") {
            Some(raw) => raw.parse::<IpAddr>().map_err(|_| ConfigError::Invalid {
                name: "BE_HOST",
                reason: format!("expected an IP address such as 0.0.0.0, got '{raw}'"),
            })?,
            None => IpAddr::from([127, 0, 0, 1]),
        };

        let supabase_url = match non_empty("NEXT_PUBLIC_SUPABASE_URL") {
            Some(raw) => Some(
                normalize_http_url(&raw).ok_or_else(|| ConfigError::Invalid {
                    name: "NEXT_PUBLIC_SUPABASE_URL",
                    reason: "must be a valid http:// or https:// URL".to_string(),
                })?,
            ),
            None => None,
        };
        let supabase_anon_key = non_empty("NEXT_PUBLIC_SUPABASE_ANON_KEY");

        let database = match non_empty("DATABASE_URL") {
            Some(url) => Some(DbConfig {
                url,
                pool_size: parse_num(
                    "DB_POOL_SIZE",
                    non_empty("DB_POOL_SIZE"),
                    DEFAULT_DB_POOL_SIZE,
                )?,
                statement_timeout_ms: parse_num(
                    "DB_STATEMENT_TIMEOUT_MS",
                    non_empty("DB_STATEMENT_TIMEOUT_MS"),
                    DEFAULT_DB_STATEMENT_TIMEOUT_MS,
                )?,
            }),
            None => None,
        };
        let cron_secret = non_empty("CRON_SECRET");
        let app_url = non_empty("APP_URL").and_then(|v| normalize_app_url(&v));

        // Fail closed: an unset or misspelled APP_ENV must never silently become "development".
        let is_production = match non_empty("APP_ENV").as_deref() {
            Some("production") => true,
            Some("development") => false,
            Some(other) => {
                return Err(ConfigError::Invalid {
                    name: "APP_ENV",
                    reason: format!("expected 'development' or 'production', got '{other}'"),
                })
            }
            None => return Err(ConfigError::Missing("APP_ENV")),
        };
        if !is_production && non_empty("NODE_ENV").as_deref() == Some("production") {
            return Err(ConfigError::Invalid {
                name: "APP_ENV",
                reason: "APP_ENV=development conflicts with NODE_ENV=production".to_string(),
            });
        }

        let jwt = match non_empty("JWT_JWKS_URL") {
            Some(raw) => {
                let invalid = |reason: &str| ConfigError::Invalid {
                    name: "JWT_JWKS_URL",
                    reason: reason.to_string(),
                };
                let jwks_url = normalize_http_url(&raw)
                    .ok_or_else(|| invalid("must be a valid http:// or https:// URL"))?;
                if is_production && !jwks_url.starts_with("https://") {
                    return Err(invalid("must use https:// in production"));
                }
                Some(JwtConfig {
                    jwks_url,
                    audience: non_empty("JWT_AUDIENCE")
                        .unwrap_or_else(|| DEFAULT_JWT_AUDIENCE.to_string()),
                    issuer: non_empty("JWT_ISSUER"),
                })
            }
            None if database.is_some() => return Err(ConfigError::Missing("JWT_JWKS_URL")),
            None => None,
        };

        let cors_origins = match non_empty("CORS_ORIGINS") {
            Some(raw) => raw
                .split(',')
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .map(parse_cors_origin)
                .collect::<Result<Vec<_>, _>>()?,
            None if !is_production => {
                let mut defaults = Vec::new();
                if let Some(origin) = app_url.as_deref().and_then(origin_of) {
                    defaults.push(origin);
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
            None => app_url.as_deref().and_then(origin_of).into_iter().collect(),
        };
        if is_production && cors_origins.iter().any(|o| is_local_origin(o)) {
            return Err(ConfigError::Invalid {
                name: "CORS_ORIGINS",
                reason: "a localhost origin is not allowed in production (check APP_URL and CORS_ORIGINS)"
                    .to_string(),
            });
        }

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
            be_host,
            supabase_url,
            supabase_anon_key,
            database,
            jwt,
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

fn parse_num<T: std::str::FromStr + PartialOrd + Default>(
    name: &'static str,
    raw: Option<String>,
    default: T,
) -> Result<T, ConfigError> {
    match raw {
        None => Ok(default),
        Some(r) => match r.parse::<T>() {
            Ok(v) if v > T::default() => Ok(v),
            _ => Err(ConfigError::Invalid {
                name,
                reason: format!("expected a positive integer, got '{r}'"),
            }),
        },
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

/// Mirrors `src/features/notifications/app-url.ts`: https only (http for localhost / 127.0.0.1),
/// credentials, query and fragment dropped, trailing slashes stripped.
pub fn normalize_app_url(raw: &str) -> Option<String> {
    let parsed = Url::parse(raw.trim()).ok()?;
    let host = parsed.host_str()?;
    let allowed = parsed.scheme() == "https"
        || (parsed.scheme() == "http" && matches!(host, "localhost" | "127.0.0.1"));
    if !allowed {
        return None;
    }
    let origin = parsed.origin().ascii_serialization();
    Some(
        format!("{origin}{}", parsed.path())
            .trim_end_matches('/')
            .to_string(),
    )
}

/// A CORS entry must be a bare http(s) origin: no `*`, path, query, fragment or credentials.
fn parse_cors_origin(raw: &str) -> Result<String, ConfigError> {
    let invalid = |reason: &str| ConfigError::Invalid {
        name: "CORS_ORIGINS",
        reason: format!("'{raw}' {reason}"),
    };
    let url = Url::parse(raw).map_err(|_| invalid("is not a valid origin"))?;
    if !matches!(url.scheme(), "http" | "https") || url.host_str().is_none() {
        return Err(invalid("must be an http:// or https:// origin"));
    }
    if !url.username().is_empty()
        || url.password().is_some()
        || url.query().is_some()
        || url.fragment().is_some()
        || url.path() != "/"
        || raw.ends_with("//")
    {
        return Err(invalid(
            "must be a bare origin without path, query or credentials",
        ));
    }
    Ok(url.origin().ascii_serialization())
}

fn is_local_origin(origin: &str) -> bool {
    Url::parse(origin).is_ok_and(|u| {
        matches!(
            u.host_str(),
            Some("localhost" | "127.0.0.1" | "[::1]" | "::1")
        ) || u.host_str().is_some_and(|h| h.ends_with(".localhost"))
    })
}

fn origin_of(app_url: &str) -> Option<String> {
    Some(Url::parse(app_url).ok()?.origin().ascii_serialization())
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
            ("APP_ENV".to_string(), "development".to_string()),
            (
                "NEXT_PUBLIC_SUPABASE_URL".to_string(),
                "https://example.supabase.co/".to_string(),
            ),
            (
                "NEXT_PUBLIC_SUPABASE_ANON_KEY".to_string(),
                "super-secret-anon-key".to_string(),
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
        assert!(!rendered.contains("super-secret-cron-token-123456"));
        assert!(!rendered.contains("sk-deepseek-secret-xyz"));
        assert!(!rendered.contains("re_resend_secret_abc"));
        assert!(rendered.contains("[REDACTED]"));
        assert_eq!(
            cfg.supabase_url.as_deref(),
            Some("https://example.supabase.co")
        );
        assert_eq!(cfg.be_port, 3001);
    }

    #[test]
    fn database_config_defaults_and_redacts_password() {
        let mut env = base_env();
        assert!(Config::from_map(&env).unwrap().database.is_none());
        env.insert(
            "DATABASE_URL".to_string(),
            "postgres://u:hunter2@127.0.0.1:5432/d".to_string(),
        );
        assert!(matches!(
            Config::from_map(&env),
            Err(ConfigError::Missing("JWT_JWKS_URL"))
        ));
        env.insert(
            "JWT_JWKS_URL".to_string(),
            "http://127.0.0.1:54321/auth/v1/.well-known/jwks.json".to_string(),
        );
        let cfg = Config::from_map(&env).unwrap();
        let db = cfg.database.as_ref().unwrap();
        assert_eq!((db.pool_size, db.statement_timeout_ms), (10, 10_000));
        assert!(!format!("{cfg:?}").contains("hunter2"));
        env.insert("DB_POOL_SIZE".to_string(), "0".to_string());
        assert!(Config::from_map(&env).is_err());
    }

    #[test]
    fn jwt_config_defaults_and_https_in_production() {
        let mut env = base_env();
        assert!(Config::from_map(&env).unwrap().jwt.is_none());
        env.insert(
            "JWT_JWKS_URL".to_string(),
            "http://127.0.0.1:1/j".to_string(),
        );
        let jwt = Config::from_map(&env).unwrap().jwt.unwrap();
        assert_eq!((jwt.audience.as_str(), jwt.issuer), ("authenticated", None));
        env.insert("JWT_ISSUER".to_string(), "https://x/auth/v1".to_string());
        env.insert("APP_ENV".to_string(), "production".to_string());
        assert!(matches!(
            Config::from_map(&env),
            Err(ConfigError::Invalid {
                name: "JWT_JWKS_URL",
                ..
            })
        ));
        env.insert(
            "JWT_JWKS_URL".to_string(),
            "https://a.example.com/j".to_string(),
        );
        assert_eq!(
            Config::from_map(&env)
                .unwrap()
                .jwt
                .unwrap()
                .issuer
                .as_deref(),
            Some("https://x/auth/v1")
        );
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
    fn parses_bind_host_defaulting_to_loopback() {
        let mut env = base_env();
        assert_eq!(
            Config::from_map(&env).unwrap().be_host.to_string(),
            "127.0.0.1"
        );
        env.insert("BE_HOST".to_string(), "0.0.0.0".to_string());
        assert_eq!(
            Config::from_map(&env).unwrap().be_host.to_string(),
            "0.0.0.0"
        );
        env.insert("BE_HOST".to_string(), "localhost".to_string());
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

    #[test]
    fn app_env_is_required_and_validated() {
        let mut env = base_env();
        env.remove("APP_ENV");
        assert!(matches!(
            Config::from_map(&env),
            Err(ConfigError::Missing("APP_ENV"))
        ));
        env.insert("APP_ENV".to_string(), "prod".to_string());
        assert!(Config::from_map(&env).is_err());
        env.insert("APP_ENV".to_string(), "development".to_string());
        env.insert("NODE_ENV".to_string(), "production".to_string());
        assert!(Config::from_map(&env).is_err());
        env.insert("APP_ENV".to_string(), "production".to_string());
        assert!(Config::from_map(&env).unwrap().is_production);
    }

    #[test]
    fn production_cors_has_no_localhost_defaults() {
        let mut env = base_env();
        env.insert("APP_ENV".to_string(), "production".to_string());
        assert!(Config::from_map(&env).unwrap().cors_origins.is_empty());
        env.insert(
            "APP_URL".to_string(),
            "https://app.example.com/x".to_string(),
        );
        assert_eq!(
            Config::from_map(&env).unwrap().cors_origins,
            vec!["https://app.example.com".to_string()]
        );
    }

    #[test]
    fn production_refuses_localhost_origins() {
        let mut env = base_env();
        env.insert("APP_ENV".to_string(), "production".to_string());
        env.insert("APP_URL".to_string(), "http://localhost:3000".to_string());
        assert!(matches!(
            Config::from_map(&env),
            Err(ConfigError::Invalid {
                name: "CORS_ORIGINS",
                ..
            })
        ));
        env.remove("APP_URL");
        env.insert(
            "CORS_ORIGINS".to_string(),
            "https://a.example.com,http://127.0.0.1:3000".to_string(),
        );
        assert!(Config::from_map(&env).is_err());
    }

    #[test]
    fn cors_origins_are_validated_not_panicked_on() {
        let mut env = base_env();
        for bad in [
            "*",
            "https://a.example.com/path",
            "ftp://a.example.com",
            "not a url",
            "https://u:p@a.example.com",
            "https://a.example.com?x=1",
        ] {
            env.insert("CORS_ORIGINS".to_string(), bad.to_string());
            assert!(
                matches!(
                    Config::from_map(&env),
                    Err(ConfigError::Invalid {
                        name: "CORS_ORIGINS",
                        ..
                    })
                ),
                "{bad}"
            );
        }
        env.insert(
            "CORS_ORIGINS".to_string(),
            "https://a.example.com/, http://localhost:3000".to_string(),
        );
        assert_eq!(
            Config::from_map(&env).unwrap().cors_origins,
            vec![
                "https://a.example.com".to_string(),
                "http://localhost:3000".to_string()
            ]
        );
    }

    #[test]
    fn app_url_matches_ts_normalisation() {
        assert_eq!(
            normalize_app_url("https://user:pw@app.example.com/base/?q=1#f"),
            Some("https://app.example.com/base".to_string())
        );
        assert_eq!(
            normalize_app_url("http://localhost:3000/"),
            Some("http://localhost:3000".to_string())
        );
        assert_eq!(normalize_app_url("http://app.example.com"), None);
        assert_eq!(normalize_app_url("javascript:alert(1)"), None);
        assert_eq!(normalize_app_url("app.example.com"), None);
    }
}
