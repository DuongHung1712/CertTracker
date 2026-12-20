use axum::extract::{Path, State};
use axum::http::header::{CACHE_CONTROL, LOCATION};
use axum::http::{HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};

use crate::clients::supabase::{EvidenceRef, EVIDENCE_BUCKET};
use crate::domain::dates::is_valid_guid;
use crate::error::AppError;
use crate::middleware::auth::AuthUser;
use crate::state::AppState;

const SIGNED_URL_TTL_SEC: u64 = 60;
pub const NOT_FOUND_TEXT: &str = "Evidence not found.";

fn not_found() -> AppError {
    AppError::not_found("evidence_not_found", NOT_FOUND_TEXT)
}

/// TS `isOwnEvidencePath`: directly under `prefix`, with a plain file name.
fn is_own_record_path(path: &str, prefix: &str) -> bool {
    path.strip_prefix(prefix).is_some_and(|name| {
        !name.is_empty() && !name.contains(['/', '\\']) && name != "." && name != ".."
    })
}

/// Like TS, a missing session, a hidden row, a foreign path or a storage failure all read as "not found":
/// nothing about the row's existence leaks, and storage HTTP statuses never reach the client.
async fn redirect_to_evidence(
    state: &AppState,
    jwt: &str,
    path: &str,
) -> Result<Response, AppError> {
    let signed_url = state
        .supabase
        .create_signed_storage_url(jwt, EVIDENCE_BUCKET, path, SIGNED_URL_TTL_SEC)
        .await
        .map_err(|_| not_found())?;
    let location = HeaderValue::from_str(&signed_url).map_err(|_| not_found())?;

    let mut resp = StatusCode::TEMPORARY_REDIRECT.into_response();
    resp.headers_mut().insert(LOCATION, location);
    resp.headers_mut()
        .insert(CACHE_CONTROL, HeaderValue::from_static("no-store"));
    Ok(resp)
}

fn own_path(found: Option<EvidenceRef>) -> Result<(String, String), AppError> {
    let row = found.ok_or_else(not_found)?;
    let path = row.evidence_path.ok_or_else(not_found)?;
    Ok((row.member_id, path))
}

pub async fn record_evidence(
    user: Result<AuthUser, AppError>,
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> Result<Response, AppError> {
    let AuthUser(user) = user.map_err(|_| not_found())?;
    if !is_valid_guid(&id) {
        return Err(not_found());
    }
    let found = state
        .supabase
        .get_record_evidence_path(&user.access_token, &id)
        .await
        .map_err(|_| not_found())?;
    let (member_id, path) = own_path(found)?;
    if !is_own_record_path(&path, &format!("{member_id}/{id}/")) {
        return Err(not_found());
    }
    redirect_to_evidence(&state, &user.access_token, &path).await
}

pub async fn skill_evidence(
    user: Result<AuthUser, AppError>,
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> Result<Response, AppError> {
    let AuthUser(user) = user.map_err(|_| not_found())?;
    if !is_valid_guid(&id) {
        return Err(not_found());
    }
    let found = state
        .supabase
        .get_skill_evidence(&user.access_token, &id)
        .await
        .map_err(|_| not_found())?;
    let (member_id, path) = own_path(found)?;
    // Same check as TS: only keys under this row's own folder are signed.
    if !path.starts_with(&format!("{member_id}/skills/{id}/")) {
        return Err(not_found());
    }
    redirect_to_evidence(&state, &user.access_token, &path).await
}
