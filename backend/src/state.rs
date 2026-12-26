use std::sync::Arc;

use async_trait::async_trait;
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use chrono::{DateTime, Utc};

use crate::auth::jwt::JwksVerifier;
use crate::clients::ai::{AiGatewayFactory, LiveAiGatewayFactory};
use crate::clients::data::DataGateway;
use crate::clients::email::{EmailSenderFactory, LiveEmailSenderFactory};
use crate::clients::postgres::PgGateway;
use crate::clients::storage::{StorageGateway, SupabaseStorage};
use crate::config::Config;
use crate::db::Db;
use crate::domain::ai::{AiErrorCode, EvidenceMime, ImagePage};
use crate::domain::dates::today_vn;
use crate::error::AppError;

pub trait Clock: Send + Sync {
    fn now_utc(&self) -> DateTime<Utc>;

    fn now_ms(&self) -> i64 {
        self.now_utc().timestamp_millis()
    }

    fn today_vn(&self) -> String {
        today_vn(self.now_utc())
    }
}

pub struct SystemClock;

impl Clock for SystemClock {
    fn now_utc(&self) -> DateTime<Utc> {
        Utc::now()
    }
}

/// Converts an uploaded evidence file into image pages for the AI gateway.
/// Image files (PNG/JPEG/WebP) are encoded directly; PDFs can be handled by a pluggable renderer.
#[async_trait]
pub trait PageRenderer: Send + Sync {
    async fn render_pages(
        &self,
        bytes: &[u8],
        mime: EvidenceMime,
    ) -> Result<Vec<ImagePage>, AiErrorCode>;
}

pub struct DefaultPageRenderer;

#[async_trait]
impl PageRenderer for DefaultPageRenderer {
    async fn render_pages(
        &self,
        bytes: &[u8],
        mime: EvidenceMime,
    ) -> Result<Vec<ImagePage>, AiErrorCode> {
        match mime {
            // shortcut: PDF certificates are not rendered yet (TS uses unpdf, ≤3 pages, ≤1600px); needs a PDF rasteriser decision before Rust serves /api/records/ai-read. Rust must not serve /api/records/ai-read in production until then.
            EvidenceMime::Pdf => Err(AiErrorCode::Unreadable),
            EvidenceMime::Png | EvidenceMime::Jpeg | EvidenceMime::Webp => Ok(vec![ImagePage {
                mime: mime.as_str().to_string(),
                bytes_base64: BASE64.encode(bytes),
            }]),
        }
    }
}

#[derive(Clone)]
pub struct AppState {
    pub config: Arc<Config>,
    pub data: Arc<dyn DataGateway>,
    pub storage: Arc<dyn StorageGateway>,
    pub ai_gateway_factory: Arc<dyn AiGatewayFactory>,
    pub email_sender_factory: Arc<dyn EmailSenderFactory>,
    pub page_renderer: Arc<dyn PageRenderer>,
    pub clock: Arc<dyn Clock>,
}

impl AppState {
    /// Refuses to start without `DATABASE_URL` and `JWT_JWKS_URL`: there is no other data path.
    pub async fn live(config: Config) -> Result<Self, AppError> {
        let http = reqwest::Client::builder().build().map_err(|_| {
            AppError::internal("http_client_failed", "Could not start the server.", None)
        })?;
        let config = Arc::new(config);
        let (Some(db_cfg), Some(jwt_cfg)) = (&config.database, &config.jwt) else {
            return Err(AppError::internal(
                "database_not_configured",
                "DATABASE_URL and JWT_JWKS_URL are required.",
                None,
            ));
        };
        let db = Db::connect(db_cfg).await?;
        let verifier = JwksVerifier::new(jwt_cfg, http.clone());
        if !verifier.warm().await {
            tracing::warn!("jwks_warm_failed");
        }
        let data: Arc<dyn DataGateway> = Arc::new(PgGateway::new(db, verifier));
        if config.supabase_url.is_none() || config.supabase_anon_key.is_none() {
            tracing::warn!(
                code = "storage_not_configured",
                "evidence links will answer 404"
            );
        }
        let storage: Arc<dyn StorageGateway> =
            Arc::new(SupabaseStorage::new(http.clone(), &config));
        let ai_gateway_factory: Arc<dyn AiGatewayFactory> =
            Arc::new(LiveAiGatewayFactory::new(http.clone()));
        let email_sender_factory: Arc<dyn EmailSenderFactory> =
            Arc::new(LiveEmailSenderFactory::new(http));
        let page_renderer: Arc<dyn PageRenderer> = Arc::new(DefaultPageRenderer);
        let clock: Arc<dyn Clock> = Arc::new(SystemClock);

        Ok(Self {
            config,
            data,
            storage,
            ai_gateway_factory,
            email_sender_factory,
            page_renderer,
            clock,
        })
    }
}
