use axum::extract::{Path, State};
use axum::http::header::LOCATION;
use axum::http::{HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;

use crate::clients::supabase::EVIDENCE_BUCKET;
use crate::domain::dates::is_valid_guid;
use crate::domain::models::MemberSkillEvidence;
use crate::error::AppError;
use crate::middleware::auth::AuthUser;
use crate::routes::with_private_no_store;
use crate::state::AppState;

const SIGNED_URL_TTL_SEC: u64 = 60;

pub async fn record_evidence(
    AuthUser(user): AuthUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> Result<Response, AppError> {
    if !is_valid_guid(&id) {
        return Err(AppError::bad_request(
            "invalid_id",
            "Invalid record identifier.",
        ));
    }

    let path = state
        .supabase
        .get_record_evidence_path(&user.access_token, &id)
        .await?
        .ok_or_else(|| AppError::not_found("evidence_not_found", "Evidence not found."))?;

    let signed_url = state
        .supabase
        .create_signed_storage_url(&user.access_token, EVIDENCE_BUCKET, &path, SIGNED_URL_TTL_SEC)
        .await?;

    let location = HeaderValue::from_str(&signed_url).map_err(|e| {
        AppError::internal(
            "invalid_redirect_url",
            "Could not sign evidence URL.",
            Some(e.to_string()),
        )
    })?;

    let mut resp = with_private_no_store(StatusCode::TEMPORARY_REDIRECT.into_response());
    resp.headers_mut().insert(LOCATION, location);
    Ok(resp)
}

pub async fn skill_evidence(
    AuthUser(user): AuthUser,
    Path(id): Path<String>,
    State(state): State<AppState>,
) -> Result<Response, AppError> {
    if !is_valid_guid(&id) {
        return Err(AppError::bad_request(
            "invalid_id",
            "Invalid skill identifier.",
        ));
    }

    let lookup = state
        .supabase
        .get_skill_evidence(&user.access_token, &id)
        .await?
        .ok_or_else(|| AppError::not_found("evidence_not_found", "Skill evidence not found."))?;

    let evidence_url = match lookup.evidence_path.as_deref() {
        Some(path) => Some(
            state
                .supabase
                .create_signed_storage_url(
                    &user.access_token,
                    EVIDENCE_BUCKET,
                    path,
                    SIGNED_URL_TTL_SEC,
                )
                .await?,
        ),
        None => None,
    };

    let payload = MemberSkillEvidence {
        member_skill_id: lookup.member_skill_id,
        member_id: lookup.member_id,
        skill_id: lookup.skill_id,
        current_level: lookup.current_level,
        verification_status: lookup.verification_status,
        evidence_note: lookup.evidence_note,
        linked_certificate_id: lookup.linked_certificate_id,
        linked_record_id: lookup.linked_record_id,
        evidence_url,
    };

    Ok(with_private_no_store(
        (StatusCode::OK, Json(payload)).into_response(),
    ))
}
