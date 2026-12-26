//! HTTP routes through `build_router` against the real database: `PgGateway` + a fake storage
//! gateway (no network). RLS, not the routes, decides what each caller sees.
use std::collections::{BTreeSet, HashMap};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::Arc;

use async_trait::async_trait;
use axum::body::Body;
use axum::http::header::{AUTHORIZATION, CONTENT_TYPE};
use axum::http::{Request, StatusCode};
use axum::Router;
use certtracker_backend::build_router;
use certtracker_backend::clients::ai::{AiConfigError, AiGateway, AiGatewayFactory, FakeAiGateway};
use certtracker_backend::clients::email::{
    ConsoleEmailSender, EmailConfigError, EmailSender, EmailSenderFactory,
};
use certtracker_backend::clients::storage::StorageGateway;
use certtracker_backend::config::Config;
use certtracker_backend::domain::models::CurrentUser;
use certtracker_backend::error::AppError;
use certtracker_backend::state::{AppState, DefaultPageRenderer, SystemClock};
use http_body_util::BodyExt;
use rust_xlsxwriter::Workbook;
use tower::ServiceExt;

use crate::support::*;

const CRON_SECRET: &str = "0123456789abcdef-test-cron-secret";

struct CountingStorage(AtomicUsize);

#[async_trait]
impl StorageGateway for CountingStorage {
    async fn signed_url(
        &self,
        _user: &CurrentUser,
        _bucket: &str,
        _path: &str,
        _expires_in_secs: u32,
    ) -> Result<String, AppError> {
        self.0.fetch_add(1, Ordering::SeqCst);
        Ok("https://storage.example.test/signed".into())
    }
}

struct FakeAiFactory;

impl AiGatewayFactory for FakeAiFactory {
    fn create(&self, _config: &Config) -> Result<Box<dyn AiGateway>, AiConfigError> {
        Ok(Box::new(FakeAiGateway))
    }
}

struct FakeEmailFactory;

impl EmailSenderFactory for FakeEmailFactory {
    fn create(&self, _config: &Config) -> Result<Box<dyn EmailSender>, EmailConfigError> {
        Ok(Box::new(ConsoleEmailSender))
    }
}

async fn app() -> (Router, Arc<CountingStorage>) {
    let config = Config::from_map(&HashMap::from([
        ("APP_ENV".to_string(), "development".to_string()),
        ("CRON_SECRET".to_string(), CRON_SECRET.to_string()),
        ("APP_URL".to_string(), "http://localhost:5172".to_string()),
    ]))
    .unwrap();
    let storage = Arc::new(CountingStorage(AtomicUsize::new(0)));
    let state = AppState {
        config: Arc::new(config),
        data: Arc::new(test_gateway().await),
        storage: storage.clone(),
        ai_gateway_factory: Arc::new(FakeAiFactory),
        email_sender_factory: Arc::new(FakeEmailFactory),
        page_renderer: Arc::new(DefaultPageRenderer),
        clock: Arc::new(SystemClock),
    };
    (build_router(state), storage)
}

fn get(uri: &str, bearer: &str) -> Request<Body> {
    Request::builder()
        .uri(uri)
        .header(AUTHORIZATION, format!("Bearer {bearer}"))
        .body(Body::empty())
        .unwrap()
}

async fn text(resp: axum::response::Response) -> String {
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    String::from_utf8(bytes.to_vec()).unwrap()
}

async fn count(pool: &sqlx::PgPool, sql: &str) -> i64 {
    sqlx::query_scalar(sql).fetch_one(pool).await.unwrap()
}

#[tokio::test]
async fn export_records_csv_as_member_contains_only_own_rows() {
    let _lock = db_write_lock().await;
    let pool = admin_pool().await;
    let (app, _) = app().await;
    let own_code: String =
        sqlx::query_scalar("select code from public.members where id = $1::uuid")
            .bind(MEMBER_ID)
            .fetch_one(&pool)
            .await
            .unwrap();
    let own_rows = sqlx::query_scalar::<_, i64>(
        "select count(*) from public.training_records where member_id = $1::uuid",
    )
    .bind(MEMBER_ID)
    .fetch_one(&pool)
    .await
    .unwrap();
    // The export also lists the member's open learning items (decision #72).
    let open_learning = sqlx::query_scalar::<_, i64>(
        "select count(*) from public.learning_items where member_id = $1::uuid and status <> 'done'",
    )
    .bind(MEMBER_ID)
    .fetch_one(&pool)
    .await
    .unwrap();
    let all_rows = count(&pool, "select count(*) from public.training_records").await;
    assert!(own_rows > 0 && own_rows < all_rows);

    let resp = app
        .oneshot(get(
            "/api/export/records?format=csv",
            &sign_for(MEMBER_USER),
        ))
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let body = text(resp).await;
    let lines: Vec<&str> = body.trim_start_matches('\u{feff}').lines().collect();
    assert_eq!(lines[0].split(',').next(), Some("Code"));
    let codes: BTreeSet<&str> = lines[1..]
        .iter()
        .map(|l| l.split(',').next().unwrap().trim_matches('"'))
        .collect();
    assert_eq!(codes, BTreeSet::from([own_code.as_str()]));
    assert_eq!(lines.len() as i64 - 1, own_rows + open_learning);
}

#[tokio::test]
async fn export_catalogue_requires_admin() {
    let (app, _) = app().await;
    let resp = app
        .clone()
        .oneshot(get(
            "/api/export/catalogue?format=csv",
            &sign_for(MEMBER_USER),
        ))
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::FORBIDDEN);
    assert_eq!(text(resp).await, "Only admins can export the catalogue.");

    let resp = app
        .oneshot(get(
            "/api/export/catalogue?format=csv",
            &sign_for(ADMIN_USER),
        ))
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
}

fn sample_xlsx() -> Vec<u8> {
    let mut wb = Workbook::new();
    let ws = wb.add_worksheet();
    ws.set_name("Records").unwrap();
    for (col, head) in [
        "Email",
        "Full name",
        "Certificate",
        "Provider",
        "Status",
        "Issue date",
    ]
    .iter()
    .enumerate()
    {
        ws.write_string(0, col as u16, *head).unwrap();
    }
    for (col, v) in [
        "routes-test@example.test",
        "Routes Test",
        "AWS SAA",
        "AWS",
        "Completed",
        "14/03/2026",
    ]
    .iter()
    .enumerate()
    {
        ws.write_string(1, col as u16, *v).unwrap();
    }
    wb.save_to_buffer().unwrap()
}

#[tokio::test]
async fn import_parse_creates_batch_as_admin() {
    let _lock = db_write_lock().await;
    let pool = admin_pool().await;
    let (app, _) = app().await;
    let boundary = "ROUTESBOUNDARY";
    let mut body = format!(
        "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"; filename=\"routes-test.xlsx\"\r\nContent-Type: application/octet-stream\r\n\r\n"
    )
    .into_bytes();
    body.extend_from_slice(&sample_xlsx());
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());

    let resp = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/import/parse")
                .header(AUTHORIZATION, format!("Bearer {}", sign_for(ADMIN_USER)))
                .header(
                    CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = resp.status();
    let json: serde_json::Value = serde_json::from_str(&text(resp).await).unwrap();
    let batch_id = json["batchId"].as_str().map(str::to_string);
    let found = match &batch_id {
        Some(id) => Some(
            sqlx::query_scalar::<_, i64>(
                "select count(*) from public.import_batches where id = $1::uuid",
            )
            .bind(id)
            .fetch_one(&pool)
            .await,
        ),
        None => None,
    };
    // Cleanup before any assert, so a failure cannot leak the batch.
    if let Some(id) = &batch_id {
        sqlx::query("delete from public.import_batches where id = $1::uuid")
            .bind(id)
            .execute(&pool)
            .await
            .unwrap();
    }

    assert_eq!(status, StatusCode::CREATED);
    assert!(batch_id.is_some(), "batchId missing: {json}");
    assert_eq!(found.unwrap().unwrap(), 1);
}

#[tokio::test]
async fn record_evidence_of_other_member_is_404() {
    let _lock = db_write_lock().await;
    let pool = admin_pool().await;
    let (app, storage) = app().await;
    let record_id: String = sqlx::query_scalar(
        "select id::text from public.training_records where member_id = $1::uuid limit 1",
    )
    .bind(OTHER_MEMBER_ID)
    .fetch_one(&pool)
    .await
    .unwrap();
    let original: Option<String> =
        sqlx::query_scalar("select evidence_path from public.training_records where id = $1::uuid")
            .bind(&record_id)
            .fetch_one(&pool)
            .await
            .unwrap();
    // The seed has no evidence paths, and a null path is a 404 on its own: give the row a valid
    // path so that only RLS can hide it from the member.
    let path = format!("{OTHER_MEMBER_ID}/{record_id}/1700000000000.pdf");
    let set =
        sqlx::query("update public.training_records set evidence_path = $1 where id = $2::uuid")
            .bind(&path)
            .bind(&record_id)
            .execute(&pool)
            .await;

    let uri = format!("/api/records/{record_id}/evidence");
    let denied = app
        .clone()
        .oneshot(get(&uri, &sign_for(MEMBER_USER)))
        .await
        .unwrap();
    let denied_status = denied.status();
    let denied_body = text(denied).await;
    let calls_after_denied = storage.0.load(Ordering::SeqCst);
    // Positive control: the admin sees the same row, so the 404 above is RLS and not the data.
    let allowed = app.oneshot(get(&uri, &sign_for(ADMIN_USER))).await.unwrap();
    let allowed_status = allowed.status();
    let calls_after_allowed = storage.0.load(Ordering::SeqCst);

    let restored =
        sqlx::query("update public.training_records set evidence_path = $1 where id = $2::uuid")
            .bind(&original)
            .bind(&record_id)
            .execute(&pool)
            .await;
    restored.unwrap();
    set.unwrap();

    assert_eq!(denied_status, StatusCode::NOT_FOUND);
    assert_eq!(denied_body, "Evidence not found.");
    assert_eq!(calls_after_denied, 0, "must not sign anything");
    assert_eq!(allowed_status, StatusCode::TEMPORARY_REDIRECT);
    assert_eq!(calls_after_allowed, 1);
}

#[tokio::test]
async fn cron_expiry_alerts_dry_run_reads_snapshot() {
    let _lock = db_write_lock().await;
    let pool = admin_pool().await;
    let (app, _) = app().await;
    let before = count(&pool, "select count(*) from public.notification_log").await;
    let resp = app
        .oneshot(get("/api/cron/expiry-alerts?dryRun=1", CRON_SECRET))
        .await
        .unwrap();
    let status = resp.status();
    let json: serde_json::Value = serde_json::from_str(&text(resp).await).unwrap();
    let after = count(&pool, "select count(*) from public.notification_log").await;
    assert_eq!(status, StatusCode::OK, "{json}");
    assert_eq!(json["dryRun"], true);
    assert_eq!(json["sent"], 0);
    assert_eq!(
        before, after,
        "a dry run must not write the notification log"
    );
}
