use axum::extract::{Multipart, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Serialize;

use crate::clients::supabase::{AiClaimRefusal, AiClaimResult, AiUsageFinish};
use crate::domain::ai::{
    apply_suggestion, estimate_cost_micro_usd, sniff_evidence_type, AiErrorCode, CatalogueEntry,
    CertificateSuggestion, EvidenceMime, ExtractRequest, ExtractResponse, Rates, TokenUsage,
    EVIDENCE_EMPTY_MESSAGE, EVIDENCE_TOO_LARGE_MESSAGE, EVIDENCE_WRONG_TYPE_MESSAGE, MAX_CATALOGUE,
    MAX_EVIDENCE_BYTES,
};
use crate::domain::models::CatalogueStatus;
use crate::error::AppError;
use crate::middleware::auth::AuthUser;
use crate::routes::{read_multipart_file, with_private_no_store};
use crate::state::AppState;

const FEATURE: &str = "certificate-reader";
const PDF_UNREADABLE_MSG: &str = "That PDF could not be read.";
const UNAVAILABLE_MSG: &str = "AI reading is not available right now. Fill in the form by hand.";

#[derive(Serialize)]
pub struct AiReadResponse {
    pub suggestion: CertificateSuggestion,
}

pub async fn ai_read(
    AuthUser(user): AuthUser,
    State(state): State<AppState>,
    headers: HeaderMap,
    mut multipart: Multipart,
) -> Result<Response, AppError> {
    let uploaded = read_multipart_file(
        &headers,
        &mut multipart,
        MAX_EVIDENCE_BYTES,
        EVIDENCE_TOO_LARGE_MESSAGE,
    )
    .await?;
    // A `file` field without a filename is a text field, not a File (TS `instanceof File`).
    if uploaded.file_name.is_none() {
        return Err(AppError::bad_request(
            "missing_file",
            "Choose a file first.",
        ));
    }
    let bytes = uploaded.bytes;

    // File checks come first: refused files never hit gateway or consume a daily AI call.
    if bytes.is_empty() {
        return Err(AppError::unprocessable_entity(
            "empty_file",
            EVIDENCE_EMPTY_MESSAGE,
        ));
    }
    if bytes.len() > MAX_EVIDENCE_BYTES {
        return Err(AppError::payload_too_large(
            "payload_too_large",
            EVIDENCE_TOO_LARGE_MESSAGE,
        ));
    }
    let mime = sniff_evidence_type(&bytes).ok_or_else(|| {
        AppError::unprocessable_entity("unsupported_evidence_type", EVIDENCE_WRONG_TYPE_MESSAGE)
    })?;

    let gateway = state
        .ai_gateway_factory
        .create(&state.config)
        .map_err(|cause| {
            tracing::error!(reason = %cause, "ai gateway config error");
            AppError::service_unavailable("ai_unavailable", UNAVAILABLE_MSG)
        })?;

    let member_code = resolve_limit_key(
        &state,
        &user.access_token,
        &user.id,
        user.member_id.as_deref(),
    )
    .await;

    let usage_id = match state.supabase.claim_ai_call(FEATURE, &member_code).await? {
        AiClaimResult::Claimed { usage_id } => usage_id,
        AiClaimResult::Refused {
            reason: AiClaimRefusal::DailyLimit,
        } => {
            return Err(AppError::unprocessable_entity(
                "daily_limit",
                AiErrorCode::DailyLimit.user_message(),
            ));
        }
        AiClaimResult::Refused {
            reason: AiClaimRefusal::Disabled,
        } => {
            return Err(AppError::unprocessable_entity(
                "disabled",
                AiErrorCode::Disabled.user_message(),
            ));
        }
    };

    // Same order as TS: claim first, then render; an unreadable file is charged and finished as "unreadable".
    let pages = match state.page_renderer.render_pages(&bytes, mime).await {
        Ok(pages) => pages,
        Err(code) => {
            finish_ai_failure(&state, &usage_id, code.finish_outcome()).await;
            let message = if mime == EvidenceMime::Pdf {
                PDF_UNREADABLE_MSG
            } else {
                code.user_message()
            };
            return Err(AppError::unprocessable_entity("unreadable", message));
        }
    };

    let rates = Rates {
        input_per_million_usd: state.config.ai_price_input_per_m,
        output_per_million_usd: state.config.ai_price_output_per_m,
    };

    let certs = match state.supabase.list_certificates(&user.access_token).await {
        Ok(c) => c,
        Err(_) => {
            finish_ai_failure(&state, &usage_id, "provider_error").await;
            return Err(AppError::unprocessable_entity(
                "ai_read_failed",
                AiErrorCode::ProviderError.user_message(),
            ));
        }
    };

    let catalogue: Vec<CatalogueEntry> = certs
        .into_iter()
        .filter(|row| row.catalogue_status == CatalogueStatus::Approved)
        .take(MAX_CATALOGUE)
        .map(|row| CatalogueEntry {
            id: row.id,
            kind: row.kind,
            name: row.name,
            provider: row.provider_name,
        })
        .collect();

    let extract_req = ExtractRequest {
        feature: FEATURE.to_string(),
        requested_by: member_code,
        pages,
        catalogue: catalogue.clone(),
    };

    match gateway.extract_certificate(&extract_req).await {
        ExtractResponse::Err(code) => {
            finish_ai_failure(&state, &usage_id, code.finish_outcome()).await;
            Err(AppError::unprocessable_entity(
                "ai_read_failed",
                code.user_message(),
            ))
        }
        ExtractResponse::Ok {
            result,
            confidence,
            usage,
        } => {
            let cost = estimate_cost_micro_usd(
                TokenUsage {
                    input_tokens: usage.input_tokens,
                    output_tokens: usage.output_tokens,
                },
                rates,
            );
            let _ = state
                .supabase
                .finish_ai_call(
                    &usage_id,
                    AiUsageFinish {
                        input_tokens: usage.input_tokens,
                        output_tokens: usage.output_tokens,
                        cost_micro_usd: cost,
                        outcome: "ok".to_string(),
                    },
                )
                .await;

            let today = state.clock.today_vn();
            let suggestion = apply_suggestion(
                &result,
                &confidence,
                &catalogue,
                state.config.ai_confidence_threshold,
                &today,
            );

            Ok(with_private_no_store(
                (StatusCode::OK, Json(AiReadResponse { suggestion })).into_response(),
            ))
        }
    }
}

async fn finish_ai_failure(state: &AppState, usage_id: &str, outcome: &str) {
    let _ = state
        .supabase
        .finish_ai_call(
            usage_id,
            AiUsageFinish {
                input_tokens: 0,
                output_tokens: 0,
                cost_micro_usd: 0,
                outcome: outcome.to_string(),
            },
        )
        .await;
}

async fn resolve_limit_key(
    state: &AppState,
    jwt: &str,
    user_id: &str,
    member_id: Option<&str>,
) -> String {
    if let Some(mid) = member_id {
        if let Ok(Some(code)) = state.supabase.get_member_code(jwt, mid).await {
            if !code.is_empty() {
                return code;
            }
        }
    }
    let short: String = user_id.chars().take(8).collect();
    format!("U-{short}")
}
