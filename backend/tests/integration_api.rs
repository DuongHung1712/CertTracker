use std::collections::HashMap;
use std::io::Cursor;
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex};

use async_trait::async_trait;
use axum::body::Body;
use axum::http::header::{
    AUTHORIZATION, CACHE_CONTROL, CONTENT_DISPOSITION, CONTENT_LENGTH, CONTENT_TYPE, LOCATION,
};
use axum::http::{Request, StatusCode};
use calamine::{open_workbook_auto_from_rs, Reader};
use chrono::{DateTime, TimeZone, Utc};
use http_body_util::BodyExt;
use rust_xlsxwriter::Workbook;
use serde_json::{json, Value};
use tower::ServiceExt;

use certtracker_backend::build_router;
use certtracker_backend::clients::ai::{
    AiConfigError, AiGateway, AiGatewayFactory, DeepSeekAiGateway, FakeAiGateway,
    LiveAiGatewayFactory,
};
use certtracker_backend::clients::email::{
    ConsoleEmailSender, EmailConfigError, EmailSender, EmailSenderFactory, LiveEmailSenderFactory,
};
use certtracker_backend::clients::storage::{build_storage_sign_url, StorageGateway};
use certtracker_backend::clients::supabase::{
    AiClaimRefusal, AiClaimResult, AiUsageFinish, DataGateway, EvidenceRef, NewImportBatch,
    NewImportRow,
};
use certtracker_backend::config::Config;
use certtracker_backend::domain::ai::{AiErrorCode, ExtractResponse, ExtractResult};
use certtracker_backend::domain::import::ImportLookups;
use certtracker_backend::domain::models::{
    ApprovalState, CatalogueStatus, CertificateKind, CertificateRow, CourseRow, Currency,
    CurrentUser, LearningRow, MemberCareer, RecordRow, RecordStatus, RefundStatus, UserRole,
};
use certtracker_backend::domain::notifications::{
    EmailSendOutcome, NotificationClaim, NotificationEmailPort, RenderedEmail, Snapshot,
    SnapshotMember, SnapshotRecord, SnapshotTeam, StaffUser,
};
use certtracker_backend::error::AppError;
use certtracker_backend::state::{AppState, Clock, DefaultPageRenderer};

const VALID_GUID: &str = "00000000-0000-0000-0000-000000000001";
const NO_CERT_SKILL_GUID: &str = "00000000-0000-0000-0000-000000000002";
const FOREIGN_PATH_GUID: &str = "00000000-0000-0000-0000-000000000003";
const TRAVERSAL_GUID: &str = "00000000-0000-0000-0000-000000000004";
const MISSING_GUID: &str = "00000000-0000-0000-0000-000000000999";
const CRON_SECRET: &str = "0123456789abcdef-test-cron-secret";

struct FixedClock(DateTime<Utc>);

impl Clock for FixedClock {
    fn now_utc(&self) -> DateTime<Utc> {
        self.0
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

struct FakeSupabase {
    ai_claim_calls: AtomicUsize,
    ai_claim_refusal: Mutex<Option<AiClaimRefusal>>,
    ai_finishes: Mutex<Vec<AiUsageFinish>>,
    fail_auth_with_internal: AtomicBool,
    panic_on_auth: AtomicBool,
    fail_insert_import_rows: AtomicBool,
    inserted_chunk_sizes: Mutex<Vec<usize>>,
    cleaned_batches: Mutex<Vec<String>>,
    snapshot_calls: AtomicUsize,
    notification_claim_override: Mutex<Option<NotificationClaim>>,
}

impl FakeSupabase {
    fn new() -> Self {
        Self {
            ai_claim_calls: AtomicUsize::new(0),
            ai_claim_refusal: Mutex::new(None),
            ai_finishes: Mutex::new(Vec::new()),
            fail_auth_with_internal: AtomicBool::new(false),
            panic_on_auth: AtomicBool::new(false),
            fail_insert_import_rows: AtomicBool::new(false),
            inserted_chunk_sizes: Mutex::new(Vec::new()),
            cleaned_batches: Mutex::new(Vec::new()),
            snapshot_calls: AtomicUsize::new(0),
            notification_claim_override: Mutex::new(None),
        }
    }
}

#[async_trait]
impl DataGateway for FakeSupabase {
    async fn authenticate_user(&self, jwt: &str) -> Result<Option<CurrentUser>, AppError> {
        if self.panic_on_auth.load(Ordering::SeqCst) {
            panic!("boom alice@example.com");
        }
        if self.fail_auth_with_internal.load(Ordering::SeqCst) {
            return Err(AppError::internal(
                "auth_service_error",
                "Could not verify session.",
                Some("postgres://secret-password@db.internal:5432/postgres".to_string()),
            ));
        }
        match jwt {
            "admin-token" => Ok(Some(CurrentUser {
                id: "11111111-1111-1111-1111-111111111111".into(),
                email: "admin@example.com".into(),
                role: UserRole::Admin,
                member_id: Some("m-admin".into()),
                access_token: jwt.to_string(),
                claims: serde_json::json!({}),
            })),
            "manager-token" => Ok(Some(CurrentUser {
                id: "33333333-3333-3333-3333-333333333333".into(),
                email: "manager@example.com".into(),
                role: UserRole::Manager,
                member_id: Some("m-mgr".into()),
                access_token: jwt.to_string(),
                claims: serde_json::json!({}),
            })),
            "member-token" => Ok(Some(CurrentUser {
                id: "22222222-2222-2222-2222-222222222222".into(),
                email: "member@example.com".into(),
                role: UserRole::Member,
                member_id: Some("m-1".into()),
                access_token: jwt.to_string(),
                claims: serde_json::json!({}),
            })),
            _ => Ok(None),
        }
    }

    async fn list_records(&self, _user: &CurrentUser) -> Result<Vec<RecordRow>, AppError> {
        Ok(vec![RecordRow {
            id: VALID_GUID.into(),
            member_id: "m-1".into(),
            member_code: "EMP001".into(),
            member_name: "Alice Nguyen".into(),
            member_email: "member@example.com".into(),
            team_id: Some("t-1".into()),
            team_name: Some("Platform".into()),
            certificate_id: VALID_GUID.into(),
            certificate_name: "AWS SAA".into(),
            certificate_kind: CertificateKind::Exam,
            course_id: None,
            course_name: None,
            cert_type_name: Some("Cloud".into()),
            provider_name: Some("AWS".into()),
            validity_months: Some(36),
            cost: Some(150.0),
            cost_currency: Some(Currency::Usd),
            est_hours: Some(40),
            status: RecordStatus::Done,
            progress: 100,
            planned_exam_date: None,
            issued_date: Some("2026-03-14".into()),
            certificate_url: Some("https://example.com/cert".into()),
            has_evidence: true,
            via_company: true,
            refund_status: RefundStatus::Paid,
            notes: None,
            expiry_date: Some("2029-03-14".into()),
            days_to_expiry: Some(1000),
            expiry_status: Some("Active".into()),
            approval: Some(ApprovalState::Approved),
            approval_note: None,
            certificate_catalogue_status: Some(CatalogueStatus::Approved),
            renewed: false,
        }])
    }

    async fn list_member_careers(
        &self,
        _user: &CurrentUser,
    ) -> Result<HashMap<String, MemberCareer>, AppError> {
        Ok(HashMap::from([(
            "m-1".to_string(),
            MemberCareer {
                career_role_id: Some("cr-1".into()),
                career_role_name: Some("Senior Engineer".into()),
                career_start: Some("2021-01-01".into()),
                yoe_years: Some(5.0),
            },
        )]))
    }

    async fn list_learning_items(&self, _user: &CurrentUser) -> Result<Vec<LearningRow>, AppError> {
        Ok(vec![
            LearningRow {
                id: "l-open".into(),
                member_id: "m-1".into(),
                member_code: "EMP001".into(),
                member_name: "Alice Nguyen".into(),
                member_email: "member@example.com".into(),
                team_id: Some("t-1".into()),
                team_name: Some("Platform".into()),
                course_id: Some("c-1".into()),
                course_name: Some("AWS SAA Prep".into()),
                provider_name: Some("AWS".into()),
                course_catalogue_status: Some(CatalogueStatus::Approved),
                target_certificate_id: Some(VALID_GUID.into()),
                target_certificate_name: Some("AWS SAA".into()),
                status: RecordStatus::InProgress,
                progress: 40,
                planned_date: Some("2026-06-01".into()),
                finished_date: None,
                notes: None,
                is_self_study: false,
            },
            LearningRow {
                id: "l-done".into(),
                member_id: "m-1".into(),
                member_code: "EMP001".into(),
                member_name: "Alice Nguyen".into(),
                member_email: "member@example.com".into(),
                team_id: Some("t-1".into()),
                team_name: Some("Platform".into()),
                course_id: Some("c-2".into()),
                course_name: Some("Completed Study".into()),
                provider_name: Some("AWS".into()),
                course_catalogue_status: Some(CatalogueStatus::Approved),
                target_certificate_id: None,
                target_certificate_name: Some("Should Be Excluded".into()),
                status: RecordStatus::Done,
                progress: 100,
                planned_date: None,
                finished_date: Some("2026-02-01".into()),
                notes: None,
                is_self_study: false,
            },
        ])
    }

    async fn list_certificates(
        &self,
        _user: &CurrentUser,
    ) -> Result<Vec<CertificateRow>, AppError> {
        Ok(vec![CertificateRow {
            id: VALID_GUID.into(),
            name: "AWS SAA".into(),
            kind: CertificateKind::Exam,
            cert_type_id: None,
            cert_type_name: "Cloud".into(),
            provider_id: None,
            provider_name: "AWS".into(),
            level: Some("Associate".into()),
            validity_months: Some(36),
            url: Some("https://aws.amazon.com".into()),
            course_id: None,
            course_name: None,
            catalogue_status: CatalogueStatus::Approved,
            proposed_provider: None,
            proposal_reason: None,
        }])
    }

    async fn list_courses(&self, _user: &CurrentUser) -> Result<Vec<CourseRow>, AppError> {
        Ok(vec![CourseRow {
            id: "c-1".into(),
            name: "AWS SAA Prep".into(),
            provider_id: None,
            provider_name: "AWS".into(),
            prepares_for_id: Some(VALID_GUID.into()),
            prepares_for_name: Some("AWS SAA".into()),
            grants_certificate_name: None,
            refundable: true,
            cost: Some(50.0),
            cost_currency: Some(Currency::Usd),
            est_hours: Some(20),
            url: None,
            refund_conditions: Some("Pass exam".into()),
            catalogue_status: CatalogueStatus::Approved,
        }])
    }

    async fn load_import_lookups(&self, _user: &CurrentUser) -> Result<ImportLookups, AppError> {
        Ok(ImportLookups::default())
    }

    async fn create_import_batch(
        &self,
        _user: &CurrentUser,
        _payload: NewImportBatch,
    ) -> Result<String, AppError> {
        Ok("batch-1234".to_string())
    }

    async fn insert_import_rows(
        &self,
        _user: &CurrentUser,
        rows: &[NewImportRow],
    ) -> Result<(), AppError> {
        self.inserted_chunk_sizes.lock().unwrap().push(rows.len());
        if self.fail_insert_import_rows.load(Ordering::SeqCst) {
            return Err(AppError::internal(
                "import_rows_insert_failed",
                "Could not save the checked rows. Try again.",
                Some("simulated db constraint detail secret".to_string()),
            ));
        }
        Ok(())
    }

    async fn cleanup_import_batch(
        &self,
        _user: &CurrentUser,
        batch_id: &str,
    ) -> Result<(), AppError> {
        self.cleaned_batches
            .lock()
            .unwrap()
            .push(batch_id.to_string());
        Ok(())
    }

    async fn get_member_code(
        &self,
        _user: &CurrentUser,
        _member_id: &str,
    ) -> Result<Option<String>, AppError> {
        Ok(Some("EMP001".to_string()))
    }

    async fn get_record_evidence_path(
        &self,
        _user: &CurrentUser,
        record_id: &str,
    ) -> Result<Option<EvidenceRef>, AppError> {
        let path = match record_id {
            VALID_GUID => format!("m-1/{VALID_GUID}/1700000000.png"),
            FOREIGN_PATH_GUID => format!("m-2/{FOREIGN_PATH_GUID}/1700000000.png"),
            TRAVERSAL_GUID => format!("m-1/{TRAVERSAL_GUID}/.."),
            _ => return Ok(None),
        };
        Ok(Some(EvidenceRef {
            member_id: "m-1".into(),
            evidence_path: Some(path),
        }))
    }

    async fn get_skill_evidence(
        &self,
        _user: &CurrentUser,
        member_skill_id: &str,
    ) -> Result<Option<EvidenceRef>, AppError> {
        let path = match member_skill_id {
            VALID_GUID => Some(format!("m-1/skills/{VALID_GUID}/1700000000.png")),
            NO_CERT_SKILL_GUID => None,
            FOREIGN_PATH_GUID => Some(format!("m-2/skills/{FOREIGN_PATH_GUID}/x.png")),
            TRAVERSAL_GUID => Some(format!("m-1/skills/{TRAVERSAL_GUID}/../x.png")),
            _ => return Ok(None),
        };
        Ok(Some(EvidenceRef {
            member_id: "m-1".into(),
            evidence_path: path,
        }))
    }

    async fn claim_ai_call(
        &self,
        _feature: &str,
        _member_code: &str,
    ) -> Result<AiClaimResult, AppError> {
        self.ai_claim_calls.fetch_add(1, Ordering::SeqCst);
        if let Some(reason) = *self.ai_claim_refusal.lock().unwrap() {
            return Ok(AiClaimResult::Refused { reason });
        }
        Ok(AiClaimResult::Claimed {
            usage_id: "usage-1".to_string(),
        })
    }

    async fn finish_ai_call(&self, _usage_id: &str, finish: AiUsageFinish) -> Result<(), AppError> {
        self.ai_finishes.lock().unwrap().push(finish);
        Ok(())
    }

    async fn load_notification_snapshot(&self) -> Result<Snapshot, AppError> {
        self.snapshot_calls.fetch_add(1, Ordering::SeqCst);
        Ok(Snapshot {
            teams: vec![SnapshotTeam {
                id: "t-1".into(),
                name: "Platform".into(),
            }],
            members: vec![SnapshotMember {
                id: "m-1".into(),
                code: "EMP001".into(),
                full_name: "Alice".into(),
                email: "alice@example.com".into(),
                team_id: Some("t-1".into()),
                is_active: true,
            }],
            staff: vec![StaffUser {
                user_id: "u-admin".into(),
                email: "admin@example.com".into(),
                role: UserRole::Admin,
                member_id: None,
                team_ids: vec![],
            }],
            records: vec![SnapshotRecord {
                id: VALID_GUID.into(),
                member_id: "m-1".into(),
                status: RecordStatus::Done,
                approval: Some(ApprovalState::Approved),
                renewed: false,
                certificate_name: "AWS SAA".into(),
                issued_date: Some("2026-03-01".into()),
                expiry_date: Some("2026-04-25".into()),
                days_to_expiry: Some(10),
                expiry_status: "Expiring Soon".into(),
            }],
        })
    }

    async fn claim_notification(
        &self,
        _kind: &str,
        _period: &str,
        _email: &str,
    ) -> Result<NotificationClaim, AppError> {
        if let Some(ref ov) = *self.notification_claim_override.lock().unwrap() {
            return Ok(ov.clone());
        }
        Ok(NotificationClaim::Claimed {
            id: "log-1".into(),
            attempt: 1,
        })
    }

    async fn mark_notification_sent(
        &self,
        _id: &str,
        _attempt: i32,
        _provider_id: Option<&str>,
    ) -> Result<bool, AppError> {
        Ok(true)
    }

    async fn mark_notification_failed(
        &self,
        _id: &str,
        _attempt: i32,
        _error: &str,
    ) -> Result<bool, AppError> {
        Ok(true)
    }
}

#[async_trait]
impl StorageGateway for FakeSupabase {
    async fn signed_url(
        &self,
        _user: &CurrentUser,
        bucket: &str,
        path: &str,
        expires_in_secs: u32,
    ) -> Result<String, AppError> {
        let base = build_storage_sign_url("https://example.supabase.co", bucket, path)?;
        Ok(format!("{base}?token=signed&expires={expires_in_secs}"))
    }
}

fn make_config(cron_secret: Option<&str>) -> Config {
    let mut env = HashMap::from([
        ("APP_ENV".to_string(), "development".to_string()),
        (
            "NEXT_PUBLIC_SUPABASE_URL".to_string(),
            "https://example.supabase.co".to_string(),
        ),
        (
            "NEXT_PUBLIC_SUPABASE_ANON_KEY".to_string(),
            "test-anon-key".to_string(),
        ),
        ("APP_URL".to_string(), "http://localhost:5172".to_string()),
    ]);
    if let Some(secret) = cron_secret {
        env.insert("CRON_SECRET".to_string(), secret.to_string());
    }
    Config::from_map(&env).unwrap()
}

fn make_state(cron_secret: Option<&str>) -> (AppState, Arc<FakeSupabase>) {
    let supabase = Arc::new(FakeSupabase::new());
    let state = AppState {
        config: Arc::new(make_config(cron_secret)),
        data: supabase.clone(),
        storage: supabase.clone(),
        ai_gateway_factory: Arc::new(FakeAiFactory),
        email_sender_factory: Arc::new(FakeEmailFactory),
        page_renderer: Arc::new(DefaultPageRenderer),
        clock: Arc::new(FixedClock(
            Utc.with_ymd_and_hms(2026, 4, 15, 3, 0, 0).unwrap(),
        )),
    };
    (state, supabase)
}

async fn read_text(resp: axum::response::Response) -> String {
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    String::from_utf8(bytes.to_vec()).unwrap()
}

async fn read_json(resp: axum::response::Response) -> Value {
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    serde_json::from_slice(&bytes).unwrap()
}

fn build_multipart(boundary: &str, field_name: &str, filename: &str, content: &[u8]) -> Vec<u8> {
    let mut body = Vec::new();
    body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
    body.extend_from_slice(
        format!(
            "Content-Disposition: form-data; name=\"{field_name}\"; filename=\"{filename}\"\r\n\
             Content-Type: application/octet-stream\r\n\r\n"
        )
        .as_bytes(),
    );
    body.extend_from_slice(content);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    body
}

fn sample_xlsx_bytes() -> Vec<u8> {
    let mut wb = Workbook::new();
    let ws = wb.add_worksheet();
    ws.set_name("Records").unwrap();
    ws.write_string(0, 0, "Email").unwrap();
    ws.write_string(0, 1, "Full name").unwrap();
    ws.write_string(0, 2, "Certificate").unwrap();
    ws.write_string(0, 3, "Provider").unwrap();
    ws.write_string(0, 4, "Status").unwrap();
    ws.write_string(0, 5, "Issue date").unwrap();

    ws.write_string(1, 0, "alice@example.com").unwrap();
    ws.write_string(1, 1, "Alice").unwrap();
    ws.write_string(1, 2, "AWS SAA").unwrap();
    ws.write_string(1, 3, "AWS").unwrap();
    ws.write_string(1, 4, "Completed").unwrap();
    ws.write_string(1, 5, "14/03/2026").unwrap();

    wb.save_to_buffer().unwrap()
}

#[tokio::test]
async fn test_health_endpoint() {
    let (state, _) = make_state(Some(CRON_SECRET));
    let app = build_router(state);

    let resp = app
        .oneshot(
            Request::builder()
                .uri("/api/health")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let json = read_json(resp).await;
    assert_eq!(json["ok"], true);
    assert_eq!(json["service"], "certtracker-backend");
}

#[tokio::test]
async fn test_export_validation_auth_and_downloads() {
    let (state, _) = make_state(Some(CRON_SECRET));
    let app = build_router(state);

    // Invalid format -> 400
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/export/records?format=pdf")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::BAD_REQUEST);
    assert_eq!(
        resp.headers().get(CACHE_CONTROL).unwrap(),
        "private, no-store"
    );
    assert_eq!(read_text(resp).await, "Invalid format.");

    // Missing Authorization -> 401
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/export/records?format=csv")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);
    assert_eq!(
        resp.headers().get(CACHE_CONTROL).unwrap(),
        "private, no-store"
    );
    assert_eq!(read_text(resp).await, "Not signed in.");

    // Catalogue with member token -> 403
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/export/catalogue?format=csv")
                .header(AUTHORIZATION, "Bearer member-token")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::FORBIDDEN);
    assert_eq!(
        resp.headers().get(CACHE_CONTROL).unwrap(),
        "private, no-store"
    );
    assert_eq!(
        read_text(resp).await,
        "Only admins can export the catalogue."
    );

    // Catalogue CSV with admin token -> 200
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/export/catalogue?format=csv")
                .header(AUTHORIZATION, "Bearer admin-token")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    assert_eq!(
        resp.headers().get(CONTENT_TYPE).unwrap(),
        "text/csv; charset=utf-8"
    );
    assert!(resp
        .headers()
        .get(CONTENT_DISPOSITION)
        .unwrap()
        .to_str()
        .unwrap()
        .contains("certtracker-catalogue-2026-04-15.csv"));

    // Catalogue XLSX with admin token -> 200
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/export/catalogue?format=xlsx")
                .header(AUTHORIZATION, "Bearer admin-token")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    assert_eq!(
        resp.headers().get(CONTENT_TYPE).unwrap(),
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    );
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(&bytes[0..4], b"PK\x03\x04");

    // Records CSV with member token -> 200, BOM + 28 columns
    let resp = app
        .oneshot(
            Request::builder()
                .uri("/api/export/records?format=csv")
                .header(AUTHORIZATION, "Bearer member-token")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    assert_eq!(
        resp.headers().get(CONTENT_TYPE).unwrap(),
        "text/csv; charset=utf-8"
    );
    let body = String::from_utf8(
        resp.into_body()
            .collect()
            .await
            .unwrap()
            .to_bytes()
            .to_vec(),
    )
    .unwrap();
    assert!(body.starts_with('\u{FEFF}'));
    let header_line = body.trim_start_matches('\u{FEFF}').lines().next().unwrap();
    assert_eq!(header_line.split(',').count(), 28);
}

#[tokio::test]
async fn test_import_parse_auth_validation_and_happy_path() {
    let (state, _) = make_state(Some(CRON_SECRET));
    let app = build_router(state);

    // No token -> 401
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/import/parse")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);
    assert_eq!(
        resp.headers().get(CACHE_CONTROL).unwrap(),
        "private, no-store"
    );

    // Member token -> 403
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/import/parse")
                .header(AUTHORIZATION, "Bearer member-token")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::FORBIDDEN);
    assert_eq!(
        resp.headers().get(CACHE_CONTROL).unwrap(),
        "private, no-store"
    );

    // Admin with missing "file" field -> 400
    let boundary = "BOUNDARY123";
    let body = build_multipart(boundary, "other", "test.txt", b"hello");
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/import/parse")
                .header(AUTHORIZATION, "Bearer admin-token")
                .header(
                    CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::BAD_REQUEST);
    let json = read_json(resp).await;
    assert_eq!(json["error"], "Choose a file first.");

    // Admin with non-Excel bytes -> 415
    let body = build_multipart(boundary, "file", "fake.xlsx", b"not an excel file");
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/import/parse")
                .header(AUTHORIZATION, "Bearer admin-token")
                .header(
                    CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNSUPPORTED_MEDIA_TYPE);
    let json = read_json(resp).await;
    assert_eq!(
        json["error"],
        "Only Excel files (.xlsx or .xls) are accepted."
    );

    // Admin with valid generated .xlsx -> 201 Created
    let xlsx = sample_xlsx_bytes();
    let body = build_multipart(boundary, "file", "records.xlsx", &xlsx);
    let resp = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/import/parse")
                .header(AUTHORIZATION, "Bearer admin-token")
                .header(
                    CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::CREATED);
    let json = read_json(resp).await;
    assert_eq!(json["batchId"], "batch-1234");
}

#[tokio::test]
async fn test_ai_read_validation_and_happy_path() {
    let (state, supabase) = make_state(Some(CRON_SECRET));
    let app = build_router(state);
    let boundary = "AIBOUNDARY";

    // No token -> 401
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/records/ai-read")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);
    assert_eq!(
        resp.headers().get(CACHE_CONTROL).unwrap(),
        "private, no-store"
    );

    // Missing file field -> 400
    let body = build_multipart(boundary, "wrong", "a.png", b"data");
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/records/ai-read")
                .header(AUTHORIZATION, "Bearer member-token")
                .header(
                    CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::BAD_REQUEST);
    assert_eq!(supabase.ai_claim_calls.load(Ordering::SeqCst), 0);

    // Unrecognized bytes -> 422 and claim NOT invoked
    let body = build_multipart(boundary, "file", "bad.bin", b"not-an-image");
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/records/ai-read")
                .header(AUTHORIZATION, "Bearer member-token")
                .header(
                    CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(supabase.ai_claim_calls.load(Ordering::SeqCst), 0);

    // Valid PNG -> 200 OK with suggestion
    let png_bytes = [0x89u8, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00];
    let body = build_multipart(boundary, "file", "cert.png", &png_bytes);
    let resp = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/records/ai-read")
                .header(AUTHORIZATION, "Bearer member-token")
                .header(
                    CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    assert_eq!(supabase.ai_claim_calls.load(Ordering::SeqCst), 1);
    let json = read_json(resp).await;
    assert_eq!(json["suggestion"]["kind"], "exam");
    assert_eq!(json["suggestion"]["certificateId"], VALID_GUID);
}

#[tokio::test]
async fn test_evidence_endpoints() {
    let (state, _) = make_state(Some(CRON_SECRET));
    let app = build_router(state);

    let get = |uri: String, token: Option<&'static str>| {
        let app = app.clone();
        async move {
            let mut req = Request::builder().uri(uri);
            if let Some(t) = token {
                req = req.header(AUTHORIZATION, format!("Bearer {t}"));
            }
            app.oneshot(req.body(Body::empty()).unwrap()).await.unwrap()
        }
    };
    let assert_plain_404 = |resp: axum::response::Response| async move {
        assert_eq!(resp.status(), StatusCode::NOT_FOUND);
        assert_eq!(
            resp.headers().get(CONTENT_TYPE).unwrap(),
            "text/plain; charset=utf-8"
        );
        assert_eq!(read_text(resp).await, "Evidence not found.");
    };

    for kind in ["records", "skills"] {
        // No session reads as "not found" (TS relies on RLS), never a 401/JSON body.
        assert_plain_404(get(format!("/api/{kind}/{VALID_GUID}/evidence"), None).await).await;
        // Malformed id, hidden row, other member's folder, traversal: all the same 404.
        assert_plain_404(
            get(
                format!("/api/{kind}/not-a-guid/evidence"),
                Some("member-token"),
            )
            .await,
        )
        .await;
        assert_plain_404(
            get(
                format!("/api/{kind}/00000000000000000000000000000001/evidence"),
                Some("member-token"),
            )
            .await,
        )
        .await;
        assert_plain_404(
            get(
                format!("/api/{kind}/{MISSING_GUID}/evidence"),
                Some("member-token"),
            )
            .await,
        )
        .await;
        assert_plain_404(
            get(
                format!("/api/{kind}/{FOREIGN_PATH_GUID}/evidence"),
                Some("member-token"),
            )
            .await,
        )
        .await;
        assert_plain_404(
            get(
                format!("/api/{kind}/{TRAVERSAL_GUID}/evidence"),
                Some("member-token"),
            )
            .await,
        )
        .await;
    }

    // Own record evidence -> 307 + Location + no-store
    let resp = get(
        format!("/api/records/{VALID_GUID}/evidence"),
        Some("member-token"),
    )
    .await;
    assert_eq!(resp.status(), StatusCode::TEMPORARY_REDIRECT);
    assert_eq!(resp.headers().get(CACHE_CONTROL).unwrap(), "no-store");
    let location = resp.headers().get(LOCATION).unwrap().to_str().unwrap();
    assert!(location.contains(&format!("m-1/{VALID_GUID}/1700000000.png")));

    // Skill evidence under `${member}/skills/${id}/` -> 307 as well (no JSON metadata any more)
    let resp = get(
        format!("/api/skills/{VALID_GUID}/evidence"),
        Some("member-token"),
    )
    .await;
    assert_eq!(resp.status(), StatusCode::TEMPORARY_REDIRECT);
    assert_eq!(resp.headers().get(CACHE_CONTROL).unwrap(), "no-store");
    assert!(resp
        .headers()
        .get(LOCATION)
        .unwrap()
        .to_str()
        .unwrap()
        .contains(&format!("m-1/skills/{VALID_GUID}/1700000000.png")));

    // A skill row without evidence -> 404
    assert_plain_404(
        get(
            format!("/api/skills/{NO_CERT_SKILL_GUID}/evidence"),
            Some("member-token"),
        )
        .await,
    )
    .await;
}

#[tokio::test]
async fn test_cron_endpoints_auth_validation_and_dry_run() {
    // Missing secret -> 500 cron_not_configured
    let (state_no_secret, _) = make_state(None);
    let app_no_secret = build_router(state_no_secret);
    for path in ["/api/cron/expiry-alerts", "/api/cron/monthly-report"] {
        let resp = app_no_secret
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri(path)
                    .header(AUTHORIZATION, format!("Bearer {CRON_SECRET}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::INTERNAL_SERVER_ERROR);
        assert_eq!(
            resp.headers().get(CACHE_CONTROL).unwrap(),
            "private, no-store"
        );
        let json = read_json(resp).await;
        assert_eq!(json["error"], "cron-not-configured");
    }

    // Short secret (<16 chars) -> 500 cron_not_configured
    let (state_short, _) = make_state(Some("too-short-15chr"));
    let app_short = build_router(state_short);
    let resp = app_short
        .oneshot(
            Request::builder()
                .method("GET")
                .uri("/api/cron/expiry-alerts")
                .header(AUTHORIZATION, "Bearer too-short-15chr")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::INTERNAL_SERVER_ERROR);
    let json = read_json(resp).await;
    assert_eq!(json["error"], "cron-not-configured");

    // Valid secret configured
    let (state, _) = make_state(Some(CRON_SECRET));
    let app = build_router(state);

    // Wrong / missing token -> 401
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("GET")
                .uri("/api/cron/expiry-alerts")
                .header(AUTHORIZATION, "Bearer wrong-token-value")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);
    assert_eq!(
        resp.headers().get(CACHE_CONTROL).unwrap(),
        "private, no-store"
    );
    let json = read_json(resp).await;
    assert_eq!(json["error"], "unauthorized");

    // Unknown query param -> 400 unknown_parameter
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("GET")
                .uri("/api/cron/expiry-alerts?foo=1")
                .header(AUTHORIZATION, format!("Bearer {CRON_SECRET}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::BAD_REQUEST);
    let json = read_json(resp).await;
    assert_eq!(json["error"], "unknown-parameter");

    // Valid dryRun=1 -> 200 RunSummary JSON for both cron endpoints
    for (path, expected_job) in [
        ("/api/cron/expiry-alerts?dryRun=1", "expiry-alert"),
        ("/api/cron/monthly-report?dryRun=1", "monthly-report"),
    ] {
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri(path)
                    .header(AUTHORIZATION, format!("Bearer {CRON_SECRET}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        assert_eq!(
            resp.headers().get(CACHE_CONTROL).unwrap(),
            "private, no-store"
        );
        let json = read_json(resp).await;
        assert_eq!(json["job"], expected_job);
        assert_eq!(json["dryRun"], true);
        assert_eq!(json["sent"], 0);
        assert!(json["planned"].as_u64().unwrap() >= 1);
    }
}

/* ------------------------------------------- Extended QA Edge-Case Tests */

struct BrokenAiFactory;

impl AiGatewayFactory for BrokenAiFactory {
    fn create(&self, _config: &Config) -> Result<Box<dyn AiGateway>, AiConfigError> {
        Err(AiConfigError::Invalid(
            "DEEPSEEK_API_KEY is missing".to_string(),
        ))
    }
}

struct BrokenEmailFactory;

impl EmailSenderFactory for BrokenEmailFactory {
    fn create(&self, _config: &Config) -> Result<Box<dyn EmailSender>, EmailConfigError> {
        Err(EmailConfigError::Invalid(
            "RESEND_API_KEY is not configured".to_string(),
        ))
    }
}

struct FailingEmailSender;

#[async_trait]
impl NotificationEmailPort for FailingEmailSender {
    async fn send_email(
        &self,
        _to: &str,
        _email: &RenderedEmail,
        _idempotency_key: &str,
    ) -> EmailSendOutcome {
        EmailSendOutcome::Failed {
            error: "resend HTTP 500: upstream failure".to_string(),
        }
    }
}

#[async_trait]
impl EmailSender for FailingEmailSender {
    fn transport(&self) -> &'static str {
        "resend"
    }
}

struct FailingEmailFactory;

impl EmailSenderFactory for FailingEmailFactory {
    fn create(&self, _config: &Config) -> Result<Box<dyn EmailSender>, EmailConfigError> {
        Ok(Box::new(FailingEmailSender))
    }
}

struct AdvancingClock {
    base: DateTime<Utc>,
    step_ms: i64,
    calls: AtomicI64,
}

impl Clock for AdvancingClock {
    fn now_utc(&self) -> DateTime<Utc> {
        self.base
    }

    fn now_ms(&self) -> i64 {
        let n = self.calls.fetch_add(1, Ordering::SeqCst);
        self.base.timestamp_millis() + n * self.step_ms
    }
}

fn sample_xlsx_with_rows(row_count: usize) -> Vec<u8> {
    let mut wb = Workbook::new();
    let ws = wb.add_worksheet();
    ws.set_name("Records").unwrap();
    ws.write_string(0, 0, "Email").unwrap();
    ws.write_string(0, 1, "Full name").unwrap();
    ws.write_string(0, 2, "Certificate").unwrap();
    ws.write_string(0, 3, "Provider").unwrap();
    ws.write_string(0, 4, "Status").unwrap();
    ws.write_string(0, 5, "Issue date").unwrap();

    for i in 0..row_count {
        let r = (i + 1) as u32;
        ws.write_string(r, 0, format!("user{i}@example.com"))
            .unwrap();
        ws.write_string(r, 1, format!("User {i}")).unwrap();
        ws.write_string(r, 2, "AWS SAA").unwrap();
        ws.write_string(r, 3, "AWS").unwrap();
        ws.write_string(r, 4, "Completed").unwrap();
        ws.write_string(r, 5, "14/03/2026").unwrap();
    }
    wb.save_to_buffer().unwrap()
}

fn sample_xlsx_missing_headers() -> Vec<u8> {
    let mut wb = Workbook::new();
    let ws = wb.add_worksheet();
    ws.write_string(0, 0, "Foo").unwrap();
    ws.write_string(0, 1, "Bar").unwrap();
    ws.write_string(1, 0, "1").unwrap();
    ws.write_string(1, 1, "2").unwrap();
    wb.save_to_buffer().unwrap()
}

#[tokio::test]
async fn test_auth_edge_cases_and_no_internal_detail_leaks() {
    let (state, supabase) = make_state(Some(CRON_SECRET));
    let app = build_router(state);

    // Invalid/expired bearer token -> 401
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/export/records?format=csv")
                .header(AUTHORIZATION, "Bearer expired-or-unknown")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);
    assert_eq!(
        resp.headers().get(CACHE_CONTROL).unwrap(),
        "private, no-store"
    );
    assert_eq!(read_text(resp).await, "Not signed in.");

    // Manager token on admin-only route -> 403
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/export/catalogue?format=csv")
                .header(AUTHORIZATION, "Bearer manager-token")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::FORBIDDEN);
    assert_eq!(
        resp.headers().get(CACHE_CONTROL).unwrap(),
        "private, no-store"
    );
    assert_eq!(
        read_text(resp).await,
        "Only admins can export the catalogue."
    );

    // Auth backend failure -> 500 without leaking source_detail
    supabase
        .fail_auth_with_internal
        .store(true, Ordering::SeqCst);
    let resp = app
        .oneshot(
            Request::builder()
                .uri("/api/export/records?format=csv")
                .header(AUTHORIZATION, "Bearer member-token")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::INTERNAL_SERVER_ERROR);
    assert_eq!(
        resp.headers().get(CACHE_CONTROL).unwrap(),
        "private, no-store"
    );
    let raw = String::from_utf8(
        resp.into_body()
            .collect()
            .await
            .unwrap()
            .to_bytes()
            .to_vec(),
    )
    .unwrap();
    assert!(!raw.contains("secret-password"));
    assert_eq!(raw, "Could not export the data. Try again.");
}

#[tokio::test]
async fn test_export_edge_cases_and_xlsx_workbook_structure() {
    let (state, _) = make_state(Some(CRON_SECRET));
    let app = build_router(state);

    // Missing format param -> 400 on both export endpoints
    for uri in ["/api/export/records", "/api/export/catalogue"] {
        let resp = app
            .clone()
            .oneshot(Request::builder().uri(uri).body(Body::empty()).unwrap())
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::BAD_REQUEST);
        assert_eq!(
            resp.headers().get(CACHE_CONTROL).unwrap(),
            "private, no-store"
        );
        assert_eq!(read_text(resp).await, "Invalid format.");
    }

    // Catalogue without token -> 401
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/export/catalogue?format=csv")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);

    // Records XLSX includes certificate + open learning item, excludes Done learning item
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/export/records?format=xlsx")
                .header(AUTHORIZATION, "Bearer member-token")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    assert_eq!(
        resp.headers().get(CACHE_CONTROL).unwrap(),
        "private, no-store"
    );
    assert!(resp
        .headers()
        .get(CONTENT_DISPOSITION)
        .unwrap()
        .to_str()
        .unwrap()
        .contains("certtracker-certificates-2026-04-15.xlsx"));
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(&bytes[0..4], b"PK\x03\x04");
    let mut wb = open_workbook_auto_from_rs(Cursor::new(bytes.as_ref())).unwrap();
    assert_eq!(wb.sheet_names(), vec!["Certificates".to_string()]);
    let range = wb.worksheet_range("Certificates").unwrap();
    assert_eq!(range.width(), 28);
    // 1 header + 1 certificate record + 1 open learning item (done learning item excluded)
    assert_eq!(range.height(), 3);

    // Catalogue XLSX contains both "Certificates" (8 cols) and "Courses" (9 cols) sheets
    let resp = app
        .oneshot(
            Request::builder()
                .uri("/api/export/catalogue?format=xlsx")
                .header(AUTHORIZATION, "Bearer admin-token")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let bytes = resp.into_body().collect().await.unwrap().to_bytes();
    let mut cat_wb = open_workbook_auto_from_rs(Cursor::new(bytes.as_ref())).unwrap();
    assert_eq!(
        cat_wb.sheet_names(),
        vec!["Certificates".to_string(), "Courses".to_string()]
    );
    assert_eq!(cat_wb.worksheet_range("Certificates").unwrap().width(), 8);
    assert_eq!(cat_wb.worksheet_range("Courses").unwrap().width(), 9);
}

#[tokio::test]
async fn test_import_parse_edge_cases_cleanup_and_chunking() {
    let (state, supabase) = make_state(Some(CRON_SECRET));
    let app = build_router(state);
    let boundary = "IMPEDGEBOUNDARY";

    // Empty file -> 400 empty_file
    let body = build_multipart(boundary, "file", "empty.xlsx", b"");
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/import/parse")
                .header(AUTHORIZATION, "Bearer admin-token")
                .header(
                    CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::BAD_REQUEST);
    let json = read_json(resp).await;
    assert_eq!(json["error"], "The file is empty.");

    // Oversized Content-Length -> 413 payload_too_large
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/import/parse")
                .header(AUTHORIZATION, "Bearer admin-token")
                .header(CONTENT_LENGTH, (5 * 1024 * 1024).to_string())
                .header(
                    CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(
        resp.headers().get(CACHE_CONTROL).unwrap(),
        "private, no-store"
    );
    let json = read_json(resp).await;
    assert_eq!(
        json["error"],
        "The file is larger than 4 MB. Split it and import it in parts."
    );

    // File body slightly over 4 MiB (inside multipart overhead) -> 413 payload_too_large
    let oversized = vec![0u8; 4 * 1024 * 1024 + 1];
    let body = build_multipart(boundary, "file", "huge.xlsx", &oversized);
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/import/parse")
                .header(AUTHORIZATION, "Bearer admin-token")
                .header(
                    CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::PAYLOAD_TOO_LARGE);
    let json = read_json(resp).await;
    assert_eq!(
        json["error"],
        "The file is larger than 4 MB. Split it and import it in parts."
    );

    // Corrupted ZIP (Excel magic bytes but invalid workbook) -> 422
    let body = build_multipart(boundary, "file", "corrupt.xlsx", b"PK\x03\x04corrupted");
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/import/parse")
                .header(AUTHORIZATION, "Bearer admin-token")
                .header(
                    CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
    let json = read_json(resp).await;
    assert!(json["error"].is_string());

    // Valid .xlsx missing required headers -> 422
    let bad_headers = sample_xlsx_missing_headers();
    let body = build_multipart(boundary, "file", "bad-headers.xlsx", &bad_headers);
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/import/parse")
                .header(AUTHORIZATION, "Bearer admin-token")
                .header(
                    CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
    let json = read_json(resp).await;
    assert!(json["error"].is_string());

    // Chunked insert (> 500 rows -> 500 + 5 chunks) -> 201 Created
    let chunked_xlsx = sample_xlsx_with_rows(505);
    let body = build_multipart(boundary, "file", "chunked.xlsx", &chunked_xlsx);
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/import/parse")
                .header(AUTHORIZATION, "Bearer admin-token")
                .header(
                    CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::CREATED);
    assert_eq!(*supabase.inserted_chunk_sizes.lock().unwrap(), vec![500, 5]);

    // Insert failure triggers partial-batch cleanup and hides internal detail
    supabase
        .fail_insert_import_rows
        .store(true, Ordering::SeqCst);
    let xlsx = sample_xlsx_bytes();
    let body = build_multipart(boundary, "file", "fail.xlsx", &xlsx);
    let resp = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/import/parse")
                .header(AUTHORIZATION, "Bearer admin-token")
                .header(
                    CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::INTERNAL_SERVER_ERROR);
    let raw = String::from_utf8(
        resp.into_body()
            .collect()
            .await
            .unwrap()
            .to_bytes()
            .to_vec(),
    )
    .unwrap();
    assert!(!raw.contains("simulated db constraint detail secret"));
    assert_eq!(
        *supabase.cleaned_batches.lock().unwrap(),
        vec!["batch-1234".to_string()]
    );
}

#[tokio::test]
async fn test_ai_read_edge_cases_and_gateway_parsing() {
    let boundary = "AIEDGEBOUNDARY";
    let png_bytes = [0x89u8, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00];
    let jpeg_bytes = [0xffu8, 0xd8, 0xff, 0xe0, 0x00, 0x10];
    let webp_bytes = b"RIFF\x24\x00\x00\x00WEBPVP8 ";
    let pdf_bytes = b"%PDF-1.7\n%test";

    // Misconfigured AI gateway -> 503 ai_unavailable, claim NOT invoked
    let (mut state, supabase) = make_state(Some(CRON_SECRET));
    state.ai_gateway_factory = Arc::new(BrokenAiFactory);
    let app_broken = build_router(state);
    let body = build_multipart(boundary, "file", "cert.png", &png_bytes);
    let resp = app_broken
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/records/ai-read")
                .header(AUTHORIZATION, "Bearer member-token")
                .header(
                    CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::SERVICE_UNAVAILABLE);
    assert_eq!(
        resp.headers().get(CACHE_CONTROL).unwrap(),
        "private, no-store"
    );
    let json = read_json(resp).await;
    assert_eq!(
        json["error"],
        "AI reading is not available right now. Fill in the form by hand."
    );
    assert_eq!(supabase.ai_claim_calls.load(Ordering::SeqCst), 0);

    // Normal state for remaining AI edge cases
    let (state, supabase) = make_state(Some(CRON_SECRET));
    let app = build_router(state);

    // Empty file -> 422 empty_file, claim NOT invoked
    let body = build_multipart(boundary, "file", "empty.png", b"");
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/records/ai-read")
                .header(AUTHORIZATION, "Bearer member-token")
                .header(
                    CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
    let json = read_json(resp).await;
    assert!(json["error"].is_string());
    assert_eq!(supabase.ai_claim_calls.load(Ordering::SeqCst), 0);

    // File > 4 MiB -> 413 payload_too_large, claim NOT invoked
    let oversized = vec![0x89u8; 4 * 1024 * 1024 + 1];
    let body = build_multipart(boundary, "file", "huge.png", &oversized);
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/records/ai-read")
                .header(AUTHORIZATION, "Bearer member-token")
                .header(
                    CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(supabase.ai_claim_calls.load(Ordering::SeqCst), 0);

    // DailyLimit refusal -> 422 daily_limit
    *supabase.ai_claim_refusal.lock().unwrap() = Some(AiClaimRefusal::DailyLimit);
    let body = build_multipart(boundary, "file", "cert.png", &png_bytes);
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/records/ai-read")
                .header(AUTHORIZATION, "Bearer member-token")
                .header(
                    CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
    let json = read_json(resp).await;
    assert!(json["error"].is_string());

    // Disabled refusal -> 422 disabled
    *supabase.ai_claim_refusal.lock().unwrap() = Some(AiClaimRefusal::Disabled);
    let body = build_multipart(boundary, "file", "cert.png", &png_bytes);
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/records/ai-read")
                .header(AUTHORIZATION, "Bearer member-token")
                .header(
                    CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
    let json = read_json(resp).await;
    assert!(json["error"].is_string());

    // A refused claim answers before any rendering: a PDF (unrenderable) gets the limit message, not the PDF one.
    let claims_before_refused_pdf = supabase.ai_claim_calls.load(Ordering::SeqCst);
    let body = build_multipart(boundary, "file", "cert.pdf", pdf_bytes);
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/records/ai-read")
                .header(AUTHORIZATION, "Bearer member-token")
                .header(
                    CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
    let json = read_json(resp).await;
    assert_eq!(json["error"], AiErrorCode::Disabled.user_message());
    assert_eq!(
        supabase.ai_claim_calls.load(Ordering::SeqCst),
        claims_before_refused_pdf + 1
    );

    // Clear refusal; a PDF cannot be rendered yet: 422 with TS's PDF text, claimed first and finished "unreadable" (TS order)
    *supabase.ai_claim_refusal.lock().unwrap() = None;
    let claims_before_pdf = supabase.ai_claim_calls.load(Ordering::SeqCst);
    let finishes_before_pdf = supabase.ai_finishes.lock().unwrap().len();
    let body = build_multipart(boundary, "file", "cert.pdf", pdf_bytes);
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/records/ai-read")
                .header(AUTHORIZATION, "Bearer member-token")
                .header(
                    CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
    let json = read_json(resp).await;
    assert_eq!(json["error"], "That PDF could not be read.");
    assert_eq!(
        supabase.ai_claim_calls.load(Ordering::SeqCst),
        claims_before_pdf + 1
    );
    let finishes = supabase.ai_finishes.lock().unwrap().clone();
    assert_eq!(finishes.len(), finishes_before_pdf + 1);
    assert_eq!(finishes.last().unwrap().outcome, "unreadable");

    // A `file` field without a filename is not a file: 400 before any claim
    let claims_before_nameless = supabase.ai_claim_calls.load(Ordering::SeqCst);
    let nameless = format!(
        "--{boundary}\r\nContent-Disposition: form-data; name=\"file\"\r\n\r\nhello\r\n--{boundary}--\r\n"
    );
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/records/ai-read")
                .header(AUTHORIZATION, "Bearer member-token")
                .header(
                    CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(nameless))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::BAD_REQUEST);
    assert_eq!(read_json(resp).await["error"], "Choose a file first.");
    assert_eq!(
        supabase.ai_claim_calls.load(Ordering::SeqCst),
        claims_before_nameless
    );

    // JPEG & WebP happy path -> 200 OK + finish outcome="ok" + cost_micro_usd=420
    for (filename, content) in [
        ("cert.jpg", jpeg_bytes.as_slice()),
        ("cert.webp", webp_bytes.as_slice()),
    ] {
        let body = build_multipart(boundary, "file", filename, content);
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/records/ai-read")
                    .header(AUTHORIZATION, "Bearer member-token")
                    .header(
                        CONTENT_TYPE,
                        format!("multipart/form-data; boundary={boundary}"),
                    )
                    .body(Body::from(body))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        assert_eq!(
            resp.headers().get(CACHE_CONTROL).unwrap(),
            "private, no-store"
        );
        let last = supabase.ai_finishes.lock().unwrap().last().unwrap().clone();
        assert_eq!(last.outcome, "ok");
        assert_eq!(last.cost_micro_usd, 420);
    }

    // LiveAiGatewayFactory refuses AI_TRANSPORT=fake in production
    let mut prod_env = HashMap::from([
        (
            "NEXT_PUBLIC_SUPABASE_URL".to_string(),
            "https://example.supabase.co".to_string(),
        ),
        (
            "NEXT_PUBLIC_SUPABASE_ANON_KEY".to_string(),
            "anon-key".to_string(),
        ),
        ("APP_ENV".to_string(), "production".to_string()),
        ("AI_TRANSPORT".to_string(), "fake".to_string()),
    ]);
    let prod_cfg = Config::from_map(&prod_env).unwrap();
    let live_factory = LiveAiGatewayFactory::new(reqwest::Client::new());
    assert!(live_factory.create(&prod_cfg).is_err());

    // Unset transport in production is a config error even when a DeepSeek key exists (TS gateway.ts)
    prod_env.remove("AI_TRANSPORT");
    prod_env.insert("DEEPSEEK_API_KEY".to_string(), "sk-test".to_string());
    let prod_no_transport = Config::from_map(&prod_env).unwrap();
    assert!(live_factory.create(&prod_no_transport).is_err());

    // ... and in development it is the fake gateway, not DeepSeek
    prod_env.insert("APP_ENV".to_string(), "development".to_string());
    let dev_cfg = Config::from_map(&prod_env).unwrap();
    assert_eq!(live_factory.create(&dev_cfg).unwrap().transport(), "fake");

    // DeepSeekAiGateway::parse_response_body strict field validation
    let unreadable = json!({
        "choices": [{ "message": { "content": "{\"unreadable\":true}" } }]
    });
    assert_eq!(
        DeepSeekAiGateway::parse_response_body(&unreadable),
        ExtractResponse::Err(AiErrorCode::Unreadable)
    );

    let invalid = json!({
        "choices": [{ "message": { "content": "not-json" } }]
    });
    assert_eq!(
        DeepSeekAiGateway::parse_response_body(&invalid),
        ExtractResponse::Err(AiErrorCode::InvalidOutput)
    );

    let exam_payload = json!({
        "choices": [{
            "message": {
                "content": json!({
                    "kind": "exam",
                    "certificateId": "not-a-guid",
                    "certificateName": "AWS SAA",
                    "provider": "AWS",
                    "issuedDate": "2026-03-14",
                    "validUntil": "2029-99-99",
                    "verifyUrl": "javascript:alert(1)",
                    "confidence": {
                        "issuedDate": 0.92,
                        "validUntil": 0.9,
                        "verifyUrl": 0.9
                    }
                }).to_string()
            }
        }],
        "usage": { "prompt_tokens": 500, "completion_tokens": 50 }
    });
    match DeepSeekAiGateway::parse_response_body(&exam_payload) {
        ExtractResponse::Ok {
            result,
            confidence,
            usage,
        } => {
            assert_eq!(usage.input_tokens, 500);
            assert_eq!(usage.output_tokens, 50);
            assert_eq!(confidence.get("issuedDate").copied(), Some(0.92));
            assert!(!confidence.contains_key("verifyUrl"));
            match *result {
                ExtractResult::Exam {
                    certificate_id,
                    issued_date,
                    valid_until,
                    verify_url,
                    ..
                } => {
                    assert_eq!(certificate_id, None);
                    assert_eq!(issued_date.as_deref(), Some("2026-03-14"));
                    assert_eq!(valid_until, None);
                    assert_eq!(verify_url, None);
                }
                other => panic!("expected exam result, got {other:?}"),
            }
        }
        other => panic!("expected Ok response, got {other:?}"),
    }
}

#[tokio::test]
async fn test_cron_live_delivery_failures_truncation_and_prod_guards() {
    // Missing Authorization header -> 401
    let (state, _) = make_state(Some(CRON_SECRET));
    let app = build_router(state);
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("GET")
                .uri("/api/cron/monthly-report")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNAUTHORIZED);
    assert_eq!(
        resp.headers().get(CACHE_CONTROL).unwrap(),
        "private, no-store"
    );

    // Misconfigured email sender -> 500 email_not_configured before snapshotting
    let (mut state_bad_email, supabase_bad_email) = make_state(Some(CRON_SECRET));
    state_bad_email.email_sender_factory = Arc::new(BrokenEmailFactory);
    let app_bad_email = build_router(state_bad_email);
    let resp = app_bad_email
        .oneshot(
            Request::builder()
                .method("GET")
                .uri("/api/cron/expiry-alerts")
                .header(AUTHORIZATION, format!("Bearer {CRON_SECRET}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::INTERNAL_SERVER_ERROR);
    assert_eq!(
        resp.headers().get(CACHE_CONTROL).unwrap(),
        "private, no-store"
    );
    let json = read_json(resp).await;
    assert_eq!(json["error"], "email-not-configured");
    assert_eq!(supabase_bad_email.snapshot_calls.load(Ordering::SeqCst), 0);

    // Live (non-dry-run) delivery -> 200 OK with sent >= 1
    let (state_live, supabase_live) = make_state(Some(CRON_SECRET));
    let app_live = build_router(state_live);
    let resp = app_live
        .clone()
        .oneshot(
            Request::builder()
                .method("GET")
                .uri("/api/cron/expiry-alerts")
                .header(AUTHORIZATION, format!("Bearer {CRON_SECRET}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let json = read_json(resp).await;
    assert_eq!(json["dryRun"], false);
    assert!(json["sent"].as_u64().unwrap() >= 1);
    assert_eq!(json["failed"], 0);

    // Idempotency: AlreadySent -> skipped, stays 200
    *supabase_live.notification_claim_override.lock().unwrap() =
        Some(NotificationClaim::AlreadySent);
    let resp = app_live
        .clone()
        .oneshot(
            Request::builder()
                .method("GET")
                .uri("/api/cron/expiry-alerts")
                .header(AUTHORIZATION, format!("Bearer {CRON_SECRET}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let json = read_json(resp).await;
    assert_eq!(json["sent"], 0);
    assert!(json["skipped"].as_u64().unwrap() >= 1);

    // InFlight -> inFlight >= 1, stays 200
    *supabase_live.notification_claim_override.lock().unwrap() = Some(NotificationClaim::InFlight);
    let resp = app_live
        .oneshot(
            Request::builder()
                .method("GET")
                .uri("/api/cron/expiry-alerts")
                .header(AUTHORIZATION, format!("Bearer {CRON_SECRET}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::OK);
    let json = read_json(resp).await;
    assert!(json["inFlight"].as_u64().unwrap() >= 1);

    // Email send failure -> 500 RunSummary JSON with failed >= 1
    let (mut state_fail, _) = make_state(Some(CRON_SECRET));
    state_fail.email_sender_factory = Arc::new(FailingEmailFactory);
    let app_fail = build_router(state_fail);
    let resp = app_fail
        .oneshot(
            Request::builder()
                .method("GET")
                .uri("/api/cron/monthly-report")
                .header(AUTHORIZATION, format!("Bearer {CRON_SECRET}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::INTERNAL_SERVER_ERROR);
    assert_eq!(
        resp.headers().get(CACHE_CONTROL).unwrap(),
        "private, no-store"
    );
    let json = read_json(resp).await;
    assert!(json["failed"].as_u64().unwrap() >= 1);

    // Exceeding 50s budget -> 500 RunSummary JSON with truncated: true
    let (mut state_trunc, _) = make_state(Some(CRON_SECRET));
    state_trunc.clock = Arc::new(AdvancingClock {
        base: Utc.with_ymd_and_hms(2026, 4, 15, 3, 0, 0).unwrap(),
        step_ms: 60_000,
        calls: AtomicI64::new(0),
    });
    let app_trunc = build_router(state_trunc);
    let resp = app_trunc
        .oneshot(
            Request::builder()
                .method("GET")
                .uri("/api/cron/expiry-alerts")
                .header(AUTHORIZATION, format!("Bearer {CRON_SECRET}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::INTERNAL_SERVER_ERROR);
    let json = read_json(resp).await;
    assert_eq!(json["truncated"], true);

    // LiveEmailSenderFactory refuses EMAIL_TRANSPORT=console in production
    let prod_env = HashMap::from([
        (
            "NEXT_PUBLIC_SUPABASE_URL".to_string(),
            "https://example.supabase.co".to_string(),
        ),
        (
            "NEXT_PUBLIC_SUPABASE_ANON_KEY".to_string(),
            "anon-key".to_string(),
        ),
        ("APP_ENV".to_string(), "production".to_string()),
        ("EMAIL_TRANSPORT".to_string(), "console".to_string()),
    ]);
    let prod_cfg = Config::from_map(&prod_env).unwrap();
    let email_factory = LiveEmailSenderFactory::new(reqwest::Client::new());
    assert!(email_factory.create(&prod_cfg).is_err());

    // Production without a transport and without a Resend key must not fall back to console
    let mut prod_unset = prod_env.clone();
    prod_unset.remove("EMAIL_TRANSPORT");
    let prod_unset_cfg = Config::from_map(&prod_unset).unwrap();
    assert!(email_factory.create(&prod_unset_cfg).is_err());

    // GET alias parity (Vercel Cron invokes GET, while POST is also supported)
    for (path, expected_job) in [
        ("/api/cron/expiry-alerts?dryRun=1", "expiry-alert"),
        ("/api/cron/monthly-report?dryRun=1", "monthly-report"),
    ] {
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("GET")
                    .uri(path)
                    .header(AUTHORIZATION, format!("Bearer {CRON_SECRET}"))
                    .body(Body::empty())
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::OK);
        let json = read_json(resp).await;
        assert_eq!(json["job"], expected_job);
        assert_eq!(json["dryRun"], true);
    }

    // RefundStatus::NA serializes identically to Postgres enum `n_a`
    assert_eq!(serde_json::to_string(&RefundStatus::NA).unwrap(), "\"n_a\"");
    assert_eq!(
        serde_json::from_str::<RefundStatus>("\"n_a\"").unwrap(),
        RefundStatus::NA
    );
}

struct ErrorAiGateway(AiErrorCode);

#[async_trait]
impl AiGateway for ErrorAiGateway {
    fn transport(&self) -> &'static str {
        "fake-err"
    }

    async fn extract_certificate(
        &self,
        _request: &certtracker_backend::domain::ai::ExtractRequest,
    ) -> ExtractResponse {
        ExtractResponse::Err(self.0)
    }
}

struct ErrorAiFactory(AiErrorCode);

impl AiGatewayFactory for ErrorAiFactory {
    fn create(&self, _config: &Config) -> Result<Box<dyn AiGateway>, AiConfigError> {
        Ok(Box::new(ErrorAiGateway(self.0)))
    }
}

#[tokio::test]
async fn test_qa_cors_cron_boundaries_and_ai_gateway_error_finishes() {
    // 1. CORS allows configured origin (FE_PORT=5172) and omits header for unknown origin
    let (state, _) = make_state(Some("0123456789abcdef")); // exact 16-byte secret boundary
    let app = build_router(state);

    let allowed = app
        .clone()
        .oneshot(
            Request::builder()
                .method("OPTIONS")
                .uri("/api/health")
                .header("origin", "http://localhost:5172")
                .header("access-control-request-method", "GET")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(
        allowed
            .headers()
            .get("access-control-allow-origin")
            .and_then(|v| v.to_str().ok()),
        Some("http://localhost:5172")
    );

    let disallowed = app
        .clone()
        .oneshot(
            Request::builder()
                .method("OPTIONS")
                .uri("/api/health")
                .header("origin", "https://evil.example.com")
                .header("access-control-request-method", "GET")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert!(disallowed
        .headers()
        .get("access-control-allow-origin")
        .is_none());

    // 2. Exact 16-byte CRON_SECRET works with bare ?dryRun (empty value), rejects empty Bearer and unknown param on monthly-report
    let resp_empty_bearer = app
        .clone()
        .oneshot(
            Request::builder()
                .method("GET")
                .uri("/api/cron/monthly-report")
                .header(AUTHORIZATION, "Bearer ")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp_empty_bearer.status(), StatusCode::UNAUTHORIZED);

    let resp_unknown_monthly = app
        .clone()
        .oneshot(
            Request::builder()
                .method("GET")
                .uri("/api/cron/monthly-report?extra=1")
                .header(AUTHORIZATION, "Bearer 0123456789abcdef")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp_unknown_monthly.status(), StatusCode::BAD_REQUEST);
    assert_eq!(
        read_json(resp_unknown_monthly).await["error"],
        "unknown-parameter"
    );

    let resp_bare_dry_run = app
        .oneshot(
            Request::builder()
                .method("GET")
                .uri("/api/cron/monthly-report?dryRun")
                .header(AUTHORIZATION, "Bearer 0123456789abcdef")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp_bare_dry_run.status(), StatusCode::OK);
    let json = read_json(resp_bare_dry_run).await;
    assert_eq!(json["dryRun"], true);
    assert_eq!(json["job"], "monthly-report");

    // 3. AI gateway Timeout & ProviderError record matching finish_ai_call outcomes
    let boundary = "AIERRBOUNDARY";
    let png_bytes = [0x89u8, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00];
    for (err_code, expected_outcome) in [
        (AiErrorCode::Timeout, "timeout"),
        (AiErrorCode::ProviderError, "provider_error"),
    ] {
        let (mut ai_state, ai_supabase) = make_state(Some(CRON_SECRET));
        ai_state.ai_gateway_factory = Arc::new(ErrorAiFactory(err_code));
        let ai_app = build_router(ai_state);
        let body = build_multipart(boundary, "file", "cert.png", &png_bytes);
        let resp = ai_app
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri("/api/records/ai-read")
                    .header(AUTHORIZATION, "Bearer member-token")
                    .header(
                        CONTENT_TYPE,
                        format!("multipart/form-data; boundary={boundary}"),
                    )
                    .body(Body::from(body))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
        assert_eq!(
            resp.headers().get(CACHE_CONTROL).unwrap(),
            "private, no-store"
        );
        let last = ai_supabase
            .ai_finishes
            .lock()
            .unwrap()
            .last()
            .unwrap()
            .clone();
        assert_eq!(last.outcome, expected_outcome);
    }
}

#[tokio::test]
async fn test_qa_import_row_cap_and_notification_staff_merging() {
    // 1. Workbook exceeding MAX_IMPORT_ROWS (2001 data rows) -> 422 invalid_workbook
    let (state, _) = make_state(Some(CRON_SECRET));
    let app = build_router(state);
    let boundary = "ROWCAPBOUNDARY";
    let huge_rows_xlsx = sample_xlsx_with_rows(2001);
    let body = build_multipart(boundary, "file", "too-many-rows.xlsx", &huge_rows_xlsx);
    let resp = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/import/parse")
                .header(AUTHORIZATION, "Bearer admin-token")
                .header(
                    CONTENT_TYPE,
                    format!("multipart/form-data; boundary={boundary}"),
                )
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(
        resp.headers().get(CACHE_CONTROL).unwrap(),
        "private, no-store"
    );
    let json = read_json(resp).await;
    assert!(json["error"].is_string());

    // 2. Notification planner merges a manager's own expiring cert + team certs + recently expired + 60d bucket
    let snap = Snapshot {
        teams: vec![SnapshotTeam {
            id: "t1".into(),
            name: "Platform".into(),
        }],
        members: vec![
            SnapshotMember {
                id: "m-mgr".into(),
                code: "EMP010".into(),
                full_name: "Manager Self".into(),
                email: "old-member-email@example.com".into(),
                team_id: Some("t1".into()),
                is_active: true,
            },
            SnapshotMember {
                id: "m-dev".into(),
                code: "EMP011".into(),
                full_name: "Dev Member".into(),
                email: "dev@example.com".into(),
                team_id: Some("t1".into()),
                is_active: true,
            },
        ],
        staff: vec![StaffUser {
            user_id: "u-mgr".into(),
            email: "manager.staff@example.com".into(),
            role: UserRole::Manager,
            member_id: Some("m-mgr".into()),
            team_ids: vec!["t1".into()],
        }],
        records: vec![
            SnapshotRecord {
                id: "r-mgr-expired-recent".into(),
                member_id: "m-mgr".into(),
                status: RecordStatus::Done,
                approval: Some(ApprovalState::Approved),
                renewed: false,
                certificate_name: "CKA".into(),
                issued_date: Some("2023-01-01".into()),
                expiry_date: Some("2026-04-01".into()),
                days_to_expiry: Some(-14),
                expiry_status: "Expired".into(),
            },
            SnapshotRecord {
                id: "r-dev-in60".into(),
                member_id: "m-dev".into(),
                status: RecordStatus::Done,
                approval: Some(ApprovalState::Approved),
                renewed: false,
                certificate_name: "AWS SAP".into(),
                issued_date: Some("2023-06-01".into()),
                expiry_date: Some("2026-06-01".into()),
                days_to_expiry: Some(47),
                expiry_status: "Expiring in 60d".into(),
            },
        ],
    };

    let (alerts, undeliverable) =
        certtracker_backend::domain::notifications::plan_expiry_alerts(&snap);
    assert!(undeliverable.is_empty());
    assert_eq!(alerts.len(), 2);

    let mgr_alert = alerts
        .iter()
        .find(|a| a.email == "manager.staff@example.com")
        .expect("manager should receive merged alert at staff email");
    assert_eq!(mgr_alert.own.len(), 1);
    assert_eq!(mgr_alert.own[0].certificate_name, "CKA");
    assert_eq!(mgr_alert.teams.len(), 1);
    assert_eq!(mgr_alert.teams[0].items.len(), 1);
    assert_eq!(mgr_alert.teams[0].items[0].certificate_name, "AWS SAP");
}

#[tokio::test]
async fn test_panic_becomes_500_in_the_route_error_shape_without_leaking_payload() {
    let (state, supabase) = make_state(Some(CRON_SECRET));
    supabase.panic_on_auth.store(true, Ordering::SeqCst);
    let app = build_router(state);

    // Export -> plain text
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/export/records?format=csv")
                .header(AUTHORIZATION, "Bearer member-token")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::INTERNAL_SERVER_ERROR);
    let text = read_text(resp).await;
    assert_eq!(text, "Could not export the data. Try again.");

    // Import -> JSON { error: string }
    let body = build_multipart("B", "file", "a.xlsx", b"x");
    let resp = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/import/parse")
                .header(AUTHORIZATION, "Bearer admin-token")
                .header(CONTENT_TYPE, "multipart/form-data; boundary=B")
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::INTERNAL_SERVER_ERROR);
    let raw = read_text(resp).await;
    assert!(!raw.contains("alice@example.com"));
    let json: Value = serde_json::from_str(&raw).unwrap();
    assert!(json["error"].is_string());
}

#[tokio::test]
async fn test_json_routes_answer_bad_bodies_with_invalid_request_and_cron_is_get_only() {
    let (state, _) = make_state(Some(CRON_SECRET));
    let app = build_router(state);

    for uri in ["/api/records/ai-read", "/api/import/parse"] {
        let resp = app
            .clone()
            .oneshot(
                Request::builder()
                    .method("POST")
                    .uri(uri)
                    .header(AUTHORIZATION, "Bearer admin-token")
                    .header(CONTENT_TYPE, "text/plain")
                    .body(Body::from("nope"))
                    .unwrap(),
            )
            .await
            .unwrap();
        assert_eq!(resp.status(), StatusCode::BAD_REQUEST);
        assert_eq!(read_json(resp).await["error"], "Invalid request.");
    }

    // Non-admin import -> TS text
    let resp = app
        .clone()
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/import/parse")
                .header(AUTHORIZATION, "Bearer member-token")
                .header(CONTENT_TYPE, "multipart/form-data; boundary=B")
                .body(Body::from(build_multipart("B", "file", "a.xlsx", b"x")))
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::FORBIDDEN);
    assert_eq!(
        read_json(resp).await["error"],
        "Only admins can import data."
    );

    // Cron: GET only
    let resp = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/cron/expiry-alerts")
                .header(AUTHORIZATION, format!("Bearer {CRON_SECRET}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(resp.status(), StatusCode::METHOD_NOT_ALLOWED);
}
