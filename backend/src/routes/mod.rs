pub mod ai_read;
pub mod cron;
pub mod evidence;
pub mod export;
pub mod health;
pub mod import;

use axum::extract::Multipart;
use axum::http::header::{CACHE_CONTROL, CONTENT_LENGTH};
use axum::http::{HeaderMap, HeaderValue};
use axum::response::Response;

use crate::error::{AppError, CACHE_CONTROL_PRIVATE_NO_STORE};

const MULTIPART_OVERHEAD: usize = 64 * 1024;

pub(crate) struct UploadedFile {
    pub file_name: Option<String>,
    pub bytes: Vec<u8>,
}

pub(crate) fn with_private_no_store(mut response: Response) -> Response {
    response.headers_mut().insert(
        CACHE_CONTROL,
        HeaderValue::from_static(CACHE_CONTROL_PRIVATE_NO_STORE),
    );
    response
}

fn map_multipart_error(err: impl std::fmt::Display, too_large_message: &'static str) -> AppError {
    if err.to_string().contains("length limit") {
        AppError::payload_too_large("payload_too_large", too_large_message)
    } else {
        AppError::bad_request("invalid_multipart", "Invalid request.")
    }
}

pub(crate) async fn read_multipart_file(
    headers: &HeaderMap,
    multipart: &mut Multipart,
    max_bytes: usize,
    too_large_message: &'static str,
) -> Result<UploadedFile, AppError> {
    if let Some(declared_len) = headers
        .get(CONTENT_LENGTH)
        .and_then(|v| v.to_str().ok())
        .and_then(|s| s.parse::<usize>().ok())
    {
        if declared_len > max_bytes + MULTIPART_OVERHEAD {
            return Err(AppError::payload_too_large(
                "payload_too_large",
                too_large_message,
            ));
        }
    }

    while let Some(field) = multipart
        .next_field()
        .await
        .map_err(|err| map_multipart_error(err, too_large_message))?
    {
        if field.name() == Some("file") {
            let file_name = field.file_name().map(str::to_string);
            let data = field
                .bytes()
                .await
                .map_err(|err| map_multipart_error(err, too_large_message))?;
            return Ok(UploadedFile {
                file_name,
                bytes: data.to_vec(),
            });
        }
    }

    Err(AppError::bad_request(
        "missing_file",
        "Choose a file first.",
    ))
}
