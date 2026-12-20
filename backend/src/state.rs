use std::sync::Arc;

use async_trait::async_trait;
use base64::engine::general_purpose::STANDARD as BASE64;
use base64::Engine;
use chrono::{DateTime, Utc};

use crate::clients::ai::{AiGatewayFactory, LiveAiGatewayFactory};
use crate::clients::email::{EmailSenderFactory, LiveEmailSenderFactory};
use crate::clients::storage::{StorageGateway, SupabaseStorage};
use crate::clients::supabase::{DataGateway, HttpSupabaseGateway};
use crate::config::Config;
use crate::domain::ai::{AiErrorCode, EvidenceMime, ImagePage};
use crate::domain::dates::today_vn;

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
    pub fn live(config: Config) -> Result<Self, reqwest::Error> {
        let http = reqwest::Client::builder().build()?;
        let config = Arc::new(config);
        let data: Arc<dyn DataGateway> = Arc::new(HttpSupabaseGateway::new(http.clone(), &config));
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
