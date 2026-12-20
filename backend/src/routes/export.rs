use axum::extract::{FromRequestParts, State};
use axum::http::header::{CONTENT_DISPOSITION, CONTENT_TYPE};
use axum::http::request::Parts;
use axum::http::{HeaderValue, StatusCode};
use axum::response::{IntoResponse, Response};
use url::form_urlencoded;

use crate::domain::export::{
    catalogue_to_csv, catalogue_to_xlsx, learning_export_rows, records_to_csv, records_to_xlsx,
    with_career_columns, CSV_CONTENT_TYPE, XLSX_CONTENT_TYPE,
};
use crate::domain::models::CatalogueStatus;
use crate::error::AppError;
use crate::middleware::auth::{AdminUser, AuthUser};
use crate::routes::with_private_no_store;
use crate::state::AppState;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ExportFormat {
    Csv,
    Xlsx,
}

impl ExportFormat {
    fn ext(self) -> &'static str {
        match self {
            Self::Csv => "csv",
            Self::Xlsx => "xlsx",
        }
    }

    fn content_type(self) -> &'static str {
        match self {
            Self::Csv => CSV_CONTENT_TYPE,
            Self::Xlsx => XLSX_CONTENT_TYPE,
        }
    }
}

/// Validates `?format=csv|xlsx` before authentication so malformed format requests fail fast with 400.
pub struct ValidatedFormat(pub ExportFormat);

impl FromRequestParts<AppState> for ValidatedFormat {
    type Rejection = AppError;

    async fn from_request_parts(
        parts: &mut Parts,
        _state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let query = parts.uri.query().unwrap_or("");
        let mut found: Option<String> = None;
        for (k, v) in form_urlencoded::parse(query.as_bytes()) {
            if k == "format" {
                found = Some(v.into_owned());
                break;
            }
        }
        match found.as_deref() {
            Some("csv") => Ok(Self(ExportFormat::Csv)),
            Some("xlsx") => Ok(Self(ExportFormat::Xlsx)),
            _ => Err(AppError::bad_request("invalid_format", "Invalid format.")),
        }
    }
}

fn file_download_response(
    bytes: Vec<u8>,
    filename: &str,
    format: ExportFormat,
) -> Result<Response, AppError> {
    let disposition = HeaderValue::from_str(&format!("attachment; filename=\"{filename}\""))
        .map_err(|e| {
            AppError::internal(
                "invalid_header",
                "Could not export the data. Try again.",
                Some(e.to_string()),
            )
        })?;
    let mut resp = with_private_no_store((StatusCode::OK, bytes).into_response());
    let headers = resp.headers_mut();
    headers.insert(CONTENT_DISPOSITION, disposition);
    headers.insert(
        CONTENT_TYPE,
        HeaderValue::from_static(format.content_type()),
    );
    Ok(resp)
}

pub async fn export_records(
    ValidatedFormat(format): ValidatedFormat,
    AuthUser(user): AuthUser,
    State(state): State<AppState>,
) -> Result<Response, AppError> {
    let jwt = &user.access_token;
    let (records, careers, items) = tokio::try_join!(
        state.supabase.list_records(jwt),
        state.supabase.list_member_careers(jwt),
        state.supabase.list_learning_items(jwt),
    )?;

    let mut rows = with_career_columns(records, &careers);
    rows.extend(learning_export_rows(items, &careers));

    let body = match format {
        ExportFormat::Csv => records_to_csv(&rows).into_bytes(),
        ExportFormat::Xlsx => records_to_xlsx(&rows)?,
    };

    let today = state.clock.today_vn();
    let filename = format!("certtracker-certificates-{today}.{}", format.ext());
    file_download_response(body, &filename, format)
}

pub async fn export_catalogue(
    ValidatedFormat(format): ValidatedFormat,
    AdminUser(AuthUser(user)): AdminUser,
    State(state): State<AppState>,
) -> Result<Response, AppError> {
    let jwt = &user.access_token;
    let (certificates, courses) = tokio::try_join!(
        state.supabase.list_certificates(jwt),
        state.supabase.list_courses(jwt),
    )?;
    // Only approved entries are exported (TS: catalogueStatus === "approved").
    let certificates: Vec<_> = certificates
        .into_iter()
        .filter(|c| c.catalogue_status == CatalogueStatus::Approved)
        .collect();
    let courses: Vec<_> = courses
        .into_iter()
        .filter(|c| c.catalogue_status == CatalogueStatus::Approved)
        .collect();

    let body = match format {
        ExportFormat::Csv => catalogue_to_csv(&certificates).into_bytes(),
        ExportFormat::Xlsx => catalogue_to_xlsx(&certificates, &courses)?,
    };

    let today = state.clock.today_vn();
    let filename = format!("certtracker-catalogue-{today}.{}", format.ext());
    file_download_response(body, &filename, format)
}
