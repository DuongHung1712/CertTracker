use axum::extract::{Multipart, State};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Serialize;

use crate::clients::supabase::{NewImportBatch, NewImportRow};
use crate::domain::import::{
    build_import_plan, cap_messages, cap_raw, is_excel_file, read_import_table, sanitize_json,
    truncate_text, IMPORT_CHUNK_SIZE, MAX_IMPORT_BYTES,
};
use crate::error::AppError;
use crate::middleware::auth::{AdminUser, AuthUser};
use crate::routes::{read_multipart_file, with_private_no_store};
use crate::state::AppState;

const TOO_LARGE_MSG: &str = "The file is larger than 4 MB. Split it and import it in parts.";
const DEFAULT_IMPORT_FILENAME: &str = "import.xlsx";
const MAX_FILENAME_CHARS: usize = 255;

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ImportParseResponse {
    pub batch_id: String,
}

pub async fn parse_import(
    AdminUser(AuthUser(user)): AdminUser,
    State(state): State<AppState>,
    headers: HeaderMap,
    mut multipart: Multipart,
) -> Result<Response, AppError> {
    let uploaded =
        read_multipart_file(&headers, &mut multipart, MAX_IMPORT_BYTES, TOO_LARGE_MSG).await?;
    if uploaded.file_name.is_none() {
        return Err(AppError::bad_request(
            "missing_file",
            "Choose a file first.",
        ));
    }
    let file_name = uploaded
        .file_name
        .as_deref()
        .map(|name| truncate_text(name, MAX_FILENAME_CHARS).trim().to_string())
        .filter(|cleaned| !cleaned.is_empty())
        .unwrap_or_else(|| DEFAULT_IMPORT_FILENAME.to_string());
    let bytes = uploaded.bytes;
    if bytes.is_empty() {
        return Err(AppError::bad_request("empty_file", "The file is empty."));
    }
    if bytes.len() > MAX_IMPORT_BYTES {
        return Err(AppError::payload_too_large(
            "payload_too_large",
            TOO_LARGE_MSG,
        ));
    }

    if !is_excel_file(&bytes) {
        return Err(AppError::unsupported_media_type(
            "unsupported_media_type",
            "Only Excel files (.xlsx or .xls) are accepted.",
        ));
    }

    let table = read_import_table(&bytes)
        .map_err(|msg| AppError::unprocessable_entity("invalid_workbook", msg))?;

    let jwt = &user.access_token;
    let lookups = state.supabase.load_import_lookups(jwt).await?;
    let today = state.clock.today_vn();
    let plan = build_import_plan(&table, &lookups, &today);

    let batch_id = state
        .supabase
        .create_import_batch(
            jwt,
            NewImportBatch {
                file_name,
                sheet_name: truncate_text(&table.sheet_name, MAX_FILENAME_CHARS),
                notes: cap_messages(&plan.notes),
                expected_rows: plan.rows.len(),
            },
        )
        .await?;

    let staged_rows: Vec<NewImportRow> = plan
        .rows
        .iter()
        .map(|row| {
            let normalized = row
                .normalized
                .as_ref()
                .and_then(|n| serde_json::to_value(n).ok())
                .map(sanitize_json);
            NewImportRow {
                batch_id: batch_id.clone(),
                row_no: row.row_number,
                raw: cap_raw(&row.raw),
                normalized,
                action: row.action,
                errors: cap_messages(&row.errors),
                warnings: cap_messages(&row.warnings),
            }
        })
        .collect();

    for chunk in staged_rows.chunks(IMPORT_CHUNK_SIZE) {
        if let Err(err) = state.supabase.insert_import_rows(jwt, chunk).await {
            let _ = state.supabase.cleanup_import_batch(jwt, &batch_id).await;
            return Err(err);
        }
    }

    Ok(with_private_no_store(
        (StatusCode::CREATED, Json(ImportParseResponse { batch_id })).into_response(),
    ))
}
