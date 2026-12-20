use axum::extract::FromRequestParts;
use axum::http::header::AUTHORIZATION;
use axum::http::request::Parts;
use axum::http::HeaderMap;
use sha2::{Digest, Sha256};
use subtle::ConstantTimeEq;

use crate::domain::models::{CurrentUser, UserRole};
use crate::error::AppError;
use crate::state::AppState;

pub const MIN_CRON_SECRET_BYTES: usize = 16;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum CronAuthStatus {
    Ok,
    Unauthorized,
    Misconfigured,
}

/// Strictly parses `Authorization: Bearer <non-empty-token>`.
pub fn extract_bearer_token(headers: &HeaderMap) -> Option<&str> {
    let raw = headers.get(AUTHORIZATION)?.to_str().ok()?;
    let token = raw.strip_prefix("Bearer ")?;
    if token.is_empty() {
        None
    } else {
        Some(token)
    }
}

/// Constant-time SHA-256 verification for cron Bearer tokens.
pub fn verify_cron_auth(auth_header: Option<&str>, secret: Option<&str>) -> CronAuthStatus {
    let Some(secret) = secret.filter(|s| s.len() >= MIN_CRON_SECRET_BYTES) else {
        return CronAuthStatus::Misconfigured;
    };
    let Some(raw) = auth_header else {
        return CronAuthStatus::Unauthorized;
    };
    let Some(token) = raw.strip_prefix("Bearer ").filter(|t| !t.is_empty()) else {
        return CronAuthStatus::Unauthorized;
    };

    let token_hash = Sha256::digest(token.as_bytes());
    let secret_hash = Sha256::digest(secret.as_bytes());

    if bool::from(token_hash.ct_eq(&secret_hash)) {
        CronAuthStatus::Ok
    } else {
        CronAuthStatus::Unauthorized
    }
}

#[derive(Debug, Clone)]
pub struct AuthUser(pub CurrentUser);

impl FromRequestParts<AppState> for AuthUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let token = extract_bearer_token(&parts.headers).ok_or_else(|| {
            AppError::unauthorized(
                "unauthorized",
                "Your session has expired. Sign in again and retry.",
            )
        })?;

        match state.supabase.authenticate_user(token).await? {
            Some(user) => Ok(AuthUser(user)),
            None => Err(AppError::unauthorized(
                "unauthorized",
                "Your session has expired. Sign in again and retry.",
            )),
        }
    }
}

#[derive(Debug, Clone)]
pub struct AdminUser(pub AuthUser);

impl FromRequestParts<AppState> for AdminUser {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let user = AuthUser::from_request_parts(parts, state).await?;
        if user.0.role != UserRole::Admin {
            return Err(AppError::forbidden(
                "forbidden",
                "Only admins can perform this action.",
            ));
        }
        Ok(AdminUser(user))
    }
}

#[derive(Debug, Clone, Copy)]
pub struct CronGuard;

impl FromRequestParts<AppState> for CronGuard {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let auth_header = parts
            .headers
            .get(AUTHORIZATION)
            .and_then(|v| v.to_str().ok());

        match verify_cron_auth(auth_header, state.config.cron_secret.as_deref()) {
            CronAuthStatus::Ok => Ok(CronGuard),
            CronAuthStatus::Misconfigured => Err(AppError::internal(
                "cron-not-configured",
                "Cron secret is not configured.",
                None,
            )),
            CronAuthStatus::Unauthorized => {
                Err(AppError::unauthorized("unauthorized", "Unauthorized."))
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cron_auth_rejects_missing_or_short_secret() {
        assert_eq!(
            verify_cron_auth(Some("Bearer abcdefghijklmnop"), None),
            CronAuthStatus::Misconfigured
        );
        assert_eq!(
            verify_cron_auth(Some("Bearer short"), Some("short-secret-15")),
            CronAuthStatus::Misconfigured
        );
    }

    #[test]
    fn cron_auth_checks_bearer_prefix_and_secret_match() {
        let secret = "0123456789abcdef-strong-secret";
        assert_eq!(
            verify_cron_auth(None, Some(secret)),
            CronAuthStatus::Unauthorized
        );
        assert_eq!(
            verify_cron_auth(Some("Basic 0123456789abcdef"), Some(secret)),
            CronAuthStatus::Unauthorized
        );
        assert_eq!(
            verify_cron_auth(Some("Bearer wrong-secret-value"), Some(secret)),
            CronAuthStatus::Unauthorized
        );
        assert_eq!(
            verify_cron_auth(Some(&format!("Bearer {secret}")), Some(secret)),
            CronAuthStatus::Ok
        );
    }
}
