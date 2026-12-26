#![forbid(unsafe_code)]

pub mod auth;
pub mod clients;
pub mod config;
pub mod db;
pub mod domain;
pub mod error;
pub mod middleware;
pub mod routes;
pub mod state;

use axum::extract::DefaultBodyLimit;
use axum::http::header::{AUTHORIZATION, CONTENT_TYPE};
use axum::http::{HeaderValue, Method};
use axum::routing::{get, post};
use axum::Router;
use tower_http::catch_panic::CatchPanicLayer;
use tower_http::cors::{AllowOrigin, CorsLayer};
use tower_http::trace::TraceLayer;

use crate::error::{render_errors, ErrorFormat, ErrorKind};
use crate::state::AppState;

const MAX_BODY_LIMIT: usize = 4 * 1024 * 1024 + 64 * 1024;

const EXPORT_ERRORS: ErrorFormat = ErrorFormat {
    kind: ErrorKind::Text,
    unauthorized: Some("Not signed in."),
    forbidden: None,
    internal: Some("Could not export the data. Try again."),
};

fn with_errors(router: Router<AppState>, fmt: ErrorFormat) -> Router<AppState> {
    router
        .layer(CatchPanicLayer::custom(error::panic_response))
        .layer(axum::middleware::from_fn(move |req, next| {
            render_errors(fmt, req, next)
        }))
}

pub fn build_router(state: AppState) -> Router {
    let allowed_origins: Vec<HeaderValue> = state
        .config
        .cors_origins
        .iter()
        .filter_map(|origin| HeaderValue::from_str(origin).ok())
        .collect();

    let cors = CorsLayer::new()
        .allow_origin(AllowOrigin::list(allowed_origins))
        .allow_methods([Method::GET, Method::POST, Method::OPTIONS])
        .allow_headers([AUTHORIZATION, CONTENT_TYPE]);

    // Each group renders errors the way its TS route does (see error.rs); panics become a 500 in that shape.
    let api = Router::new()
        .route("/health", get(routes::health::health))
        .merge(with_errors(
            Router::new().route("/export/records", get(routes::export::export_records)),
            EXPORT_ERRORS,
        ))
        .merge(with_errors(
            Router::new().route("/export/catalogue", get(routes::export::export_catalogue)),
            ErrorFormat {
                forbidden: Some("Only admins can export the catalogue."),
                ..EXPORT_ERRORS
            },
        ))
        .merge(with_errors(
            Router::new().route("/import/parse", post(routes::import::parse_import)),
            ErrorFormat {
                kind: ErrorKind::Json,
                unauthorized: None,
                forbidden: Some("Only admins can import data."),
                internal: None,
            },
        ))
        .merge(with_errors(
            Router::new().route("/records/ai-read", post(routes::ai_read::ai_read)),
            ErrorFormat {
                kind: ErrorKind::Json,
                unauthorized: None,
                forbidden: None,
                internal: None,
            },
        ))
        .merge(with_errors(
            Router::new()
                .route(
                    "/records/{id}/evidence",
                    get(routes::evidence::record_evidence),
                )
                .route(
                    "/skills/{id}/evidence",
                    get(routes::evidence::skill_evidence),
                ),
            ErrorFormat {
                kind: ErrorKind::Text,
                unauthorized: None,
                forbidden: None,
                internal: Some(routes::evidence::NOT_FOUND_TEXT),
            },
        ))
        // TS exports GET only (Vercel Cron); any other method is a 405.
        .merge(with_errors(
            Router::new()
                .route("/cron/expiry-alerts", get(routes::cron::cron_expiry_alerts))
                .route(
                    "/cron/monthly-report",
                    get(routes::cron::cron_monthly_report),
                ),
            ErrorFormat {
                kind: ErrorKind::Cron,
                unauthorized: None,
                forbidden: None,
                internal: None,
            },
        ));

    Router::new()
        .nest("/api", api)
        .layer(CatchPanicLayer::custom(error::panic_response))
        .layer(DefaultBodyLimit::max(MAX_BODY_LIMIT))
        .layer(cors)
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}
