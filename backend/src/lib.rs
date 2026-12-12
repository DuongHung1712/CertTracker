#![forbid(unsafe_code)]

pub mod clients;
pub mod config;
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
use tower_http::cors::{AllowOrigin, CorsLayer};
use tower_http::trace::TraceLayer;

use crate::state::AppState;

const MAX_BODY_LIMIT: usize = 4 * 1024 * 1024 + 64 * 1024;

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

    let api = Router::new()
        .route("/health", get(routes::health::health))
        .route("/export/records", get(routes::export::export_records))
        .route("/export/catalogue", get(routes::export::export_catalogue))
        .route("/import/parse", post(routes::import::parse_import))
        .route("/records/ai-read", post(routes::ai_read::ai_read))
        .route(
            "/records/{id}/evidence",
            get(routes::evidence::record_evidence),
        )
        .route(
            "/skills/{id}/evidence",
            get(routes::evidence::skill_evidence),
        )
        .route(
            "/cron/expiry-alerts",
            post(routes::cron::cron_expiry_alerts).get(routes::cron::cron_expiry_alerts),
        )
        .route(
            "/cron/monthly-report",
            post(routes::cron::cron_monthly_report).get(routes::cron::cron_monthly_report),
        );

    Router::new()
        .nest("/api", api)
        .layer(DefaultBodyLimit::max(MAX_BODY_LIMIT))
        .layer(cors)
        .layer(TraceLayer::new_for_http())
        .with_state(state)
}
