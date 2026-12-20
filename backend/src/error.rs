use axum::extract::Request;
use axum::http::{header, HeaderValue, StatusCode};
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use axum::Json;
use serde::Serialize;
use thiserror::Error;

pub const CACHE_CONTROL_PRIVATE_NO_STORE: &str = "private, no-store";

#[derive(Debug, Error)]
pub enum AppError {
    #[error("{message}")]
    BadRequest { code: &'static str, message: String },
    #[error("{message}")]
    Unauthorized { code: &'static str, message: String },
    #[error("{message}")]
    Forbidden { code: &'static str, message: String },
    #[error("{message}")]
    NotFound { code: &'static str, message: String },
    #[error("{message}")]
    PayloadTooLarge { code: &'static str, message: String },
    #[error("{message}")]
    UnsupportedMediaType { code: &'static str, message: String },
    #[error("{message}")]
    UnprocessableEntity { code: &'static str, message: String },
    #[error("{message}")]
    ServiceUnavailable { code: &'static str, message: String },
    #[error("{message}")]
    Internal {
        code: &'static str,
        message: String,
        source_detail: Option<String>,
    },
}

impl AppError {
    pub fn bad_request(code: &'static str, message: impl Into<String>) -> Self {
        Self::BadRequest {
            code,
            message: message.into(),
        }
    }

    pub fn unauthorized(code: &'static str, message: impl Into<String>) -> Self {
        Self::Unauthorized {
            code,
            message: message.into(),
        }
    }

    pub fn forbidden(code: &'static str, message: impl Into<String>) -> Self {
        Self::Forbidden {
            code,
            message: message.into(),
        }
    }

    pub fn not_found(code: &'static str, message: impl Into<String>) -> Self {
        Self::NotFound {
            code,
            message: message.into(),
        }
    }

    pub fn payload_too_large(code: &'static str, message: impl Into<String>) -> Self {
        Self::PayloadTooLarge {
            code,
            message: message.into(),
        }
    }

    pub fn unsupported_media_type(code: &'static str, message: impl Into<String>) -> Self {
        Self::UnsupportedMediaType {
            code,
            message: message.into(),
        }
    }

    pub fn unprocessable_entity(code: &'static str, message: impl Into<String>) -> Self {
        Self::UnprocessableEntity {
            code,
            message: message.into(),
        }
    }

    pub fn service_unavailable(code: &'static str, message: impl Into<String>) -> Self {
        Self::ServiceUnavailable {
            code,
            message: message.into(),
        }
    }

    pub fn internal(
        code: &'static str,
        message: impl Into<String>,
        source_detail: Option<String>,
    ) -> Self {
        Self::Internal {
            code,
            message: message.into(),
            source_detail,
        }
    }

    pub fn status_code(&self) -> StatusCode {
        match self {
            Self::BadRequest { .. } => StatusCode::BAD_REQUEST,
            Self::Unauthorized { .. } => StatusCode::UNAUTHORIZED,
            Self::Forbidden { .. } => StatusCode::FORBIDDEN,
            Self::NotFound { .. } => StatusCode::NOT_FOUND,
            Self::PayloadTooLarge { .. } => StatusCode::PAYLOAD_TOO_LARGE,
            Self::UnsupportedMediaType { .. } => StatusCode::UNSUPPORTED_MEDIA_TYPE,
            Self::UnprocessableEntity { .. } => StatusCode::UNPROCESSABLE_ENTITY,
            Self::ServiceUnavailable { .. } => StatusCode::SERVICE_UNAVAILABLE,
            Self::Internal { .. } => StatusCode::INTERNAL_SERVER_ERROR,
        }
    }

    pub fn code(&self) -> &'static str {
        match self {
            Self::BadRequest { code, .. }
            | Self::Unauthorized { code, .. }
            | Self::Forbidden { code, .. }
            | Self::NotFound { code, .. }
            | Self::PayloadTooLarge { code, .. }
            | Self::UnsupportedMediaType { code, .. }
            | Self::UnprocessableEntity { code, .. }
            | Self::ServiceUnavailable { code, .. }
            | Self::Internal { code, .. } => code,
        }
    }
}

#[derive(Serialize)]
struct ErrorEnvelope<'a> {
    ok: bool,
    error: ErrorBody<'a>,
}

#[derive(Serialize)]
struct ErrorBody<'a> {
    code: &'a str,
    message: &'a str,
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let status = self.status_code();
        let code = self.code();

        // `source_detail` is built from status codes / PostgREST error codes only (never response bodies).
        if let Self::Internal {
            source_detail: Some(ref detail),
            ..
        } = self
        {
            tracing::error!(error_code = code, detail = %detail, "internal error");
        }

        let message = match &self {
            Self::BadRequest { message, .. }
            | Self::Unauthorized { message, .. }
            | Self::Forbidden { message, .. }
            | Self::NotFound { message, .. }
            | Self::PayloadTooLarge { message, .. }
            | Self::UnsupportedMediaType { message, .. }
            | Self::UnprocessableEntity { message, .. }
            | Self::ServiceUnavailable { message, .. }
            | Self::Internal { message, .. } => message.as_str(),
        };

        let body = ErrorEnvelope {
            ok: false,
            error: ErrorBody { code, message },
        };

        let info = ErrorInfo {
            code,
            message: message.to_string(),
        };
        let mut response = (status, Json(body)).into_response();
        response.extensions_mut().insert(info);
        response.headers_mut().insert(
            header::CACHE_CONTROL,
            HeaderValue::from_static(CACHE_CONTROL_PRIVATE_NO_STORE),
        );
        response
    }
}

/// Attached to every `AppError` response so a route-group layer can re-render it in the shape the TS route used.
#[derive(Clone, Debug)]
pub struct ErrorInfo {
    pub code: &'static str,
    pub message: String,
}

#[derive(Clone, Copy, Debug)]
pub enum ErrorKind {
    /// `{ "error": "<message>" }` (TS `fail()` in import / ai-read).
    Json,
    /// Plain-text body (TS export routes).
    Text,
    /// `{ "error": "<kebab-code>" }` (TS notifications handler).
    Cron,
}

/// Per-route error rendering; the `Option`s replace the message for that status class like the TS route texts.
#[derive(Clone, Copy, Debug)]
pub struct ErrorFormat {
    pub kind: ErrorKind,
    pub unauthorized: Option<&'static str>,
    pub forbidden: Option<&'static str>,
    pub internal: Option<&'static str>,
}

const CRON_CODES: [&str; 4] = [
    "cron-not-configured",
    "unauthorized",
    "unknown-parameter",
    "email-not-configured",
];

fn render(fmt: ErrorFormat, status: StatusCode, info: &ErrorInfo) -> Response {
    let override_msg = match status {
        StatusCode::UNAUTHORIZED => fmt.unauthorized,
        StatusCode::FORBIDDEN => fmt.forbidden,
        s if s.is_server_error() => fmt.internal,
        _ => None,
    };
    let message = override_msg.unwrap_or(info.message.as_str());
    let mut response = match fmt.kind {
        ErrorKind::Json => (status, Json(serde_json::json!({ "error": message }))).into_response(),
        ErrorKind::Text => (status, message.to_string()).into_response(),
        ErrorKind::Cron => {
            let code = if CRON_CODES.contains(&info.code) {
                info.code
            } else {
                "internal"
            };
            (status, Json(serde_json::json!({ "error": code }))).into_response()
        }
    };
    response.headers_mut().insert(
        header::CACHE_CONTROL,
        HeaderValue::from_static(CACHE_CONTROL_PRIVATE_NO_STORE),
    );
    response
}

/// Route-group middleware: rewrites any `AppError` response (extractor rejections and panics included).
pub async fn render_errors(fmt: ErrorFormat, request: Request, next: Next) -> Response {
    let response = next.run(request).await;
    match response.extensions().get::<ErrorInfo>().cloned() {
        Some(info) => render(fmt, response.status(), &info),
        // Axum's own rejections (bad multipart body, wrong content type) carry no `ErrorInfo`; TS answers those with
        // "Invalid request." (400) in the same JSON shape.
        None if matches!(fmt.kind, ErrorKind::Json)
            && matches!(response.status().as_u16(), 400 | 415 | 422) =>
        {
            let info = ErrorInfo {
                code: "invalid_request",
                message: "Invalid request.".to_string(),
            };
            render(fmt, StatusCode::BAD_REQUEST, &info)
        }
        None => response,
    }
}

/// Response for a caught handler panic. The payload may hold user data, so it is never logged.
pub fn panic_response(_payload: Box<dyn std::any::Any + Send + 'static>) -> Response {
    tracing::error!("request handler panicked");
    AppError::internal("panic", "Something went wrong. Try again.", None).into_response()
}
