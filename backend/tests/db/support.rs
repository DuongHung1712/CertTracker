use certtracker_backend::auth::jwt::JwksVerifier;
use certtracker_backend::clients::postgres::PgGateway;
use certtracker_backend::clients::supabase::DataGateway;
use certtracker_backend::config::JwtConfig;
use certtracker_backend::db::{Db, DbConfig};
use certtracker_backend::domain::models::CurrentUser;
use jsonwebtoken::jwk::JwkSet;
use jsonwebtoken::{encode, Algorithm, EncodingKey, Header};
use serde_json::json;

pub const MEMBER_USER: &str = "5eed0000-0000-0000-0000-00000000f00c";
pub const ADMIN_USER: &str = "5eed0000-0000-0000-0000-00000000f00a";

fn env_or_panic(name: &str) -> String {
    std::env::var(name).unwrap_or_else(|_| {
        panic!("{name} is not set: start the database and run backend/db/reset.sh, then export {name} (see backend/db/README)")
    })
}

pub fn database_url() -> String {
    env_or_panic("TEST_DATABASE_URL")
}

/// Superuser URL, used only to set up throwaway roles.
pub fn admin_url() -> String {
    env_or_panic("TEST_DATABASE_ADMIN_URL")
}

pub fn config(url: String, pool_size: u32, statement_timeout_ms: u64) -> DbConfig {
    DbConfig {
        url,
        pool_size,
        statement_timeout_ms,
    }
}

pub async fn test_db() -> Db {
    test_db_with(10, 10_000).await
}

pub async fn test_db_with(pool_size: u32, statement_timeout_ms: u64) -> Db {
    Db::connect(&config(database_url(), pool_size, statement_timeout_ms))
        .await
        .expect("connect as the API role")
}

pub const MANAGER_USER: &str = "5eed0000-0000-0000-0000-00000000f00b";
pub const TEAM_CLOUD: &str = "5eed0000-0000-0000-0000-00000000a001";
pub const MEMBER_ID: &str = "5eed0000-0000-0000-0000-00000000b003";
pub const OTHER_MEMBER_ID: &str = "5eed0000-0000-0000-0000-00000000b001";

// Test-only P-256 key (tests/fixtures); x/y are its public coordinates.
const PRIV_DER: &[u8] = include_bytes!("../fixtures/es256_test_private.der");
const X: &str = "TgbcCC8DnAU6JMrk9VXzqGxmvCi7nvmYqk74pioHow4";
const Y: &str = "XDIKDPVaH0IulWp5INIqsg2TC8-yBlT0zVHF5R4MHls";

fn jwt_config() -> JwtConfig {
    JwtConfig {
        jwks_url: "http://127.0.0.1:1/jwks".into(),
        audience: "authenticated".into(),
        issuer: None,
    }
}

pub fn sign_for(user_id: &str) -> String {
    let exp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs()
        + 600;
    let claims = json!({
        "sub": user_id, "role": "authenticated", "aud": "authenticated", "exp": exp,
        "email": format!("{user_id}@example.test"),
    });
    let mut h = Header::new(Algorithm::ES256);
    h.kid = Some("k1".into());
    encode(&h, &claims, &EncodingKey::from_ec_der(PRIV_DER)).unwrap()
}

pub async fn test_gateway() -> PgGateway {
    let keys: JwkSet = serde_json::from_value(json!({"keys": [
        {"kty": "EC", "crv": "P-256", "alg": "ES256", "use": "sig", "kid": "k1", "x": X, "y": Y}
    ]}))
    .unwrap();
    PgGateway::new(
        test_db().await,
        JwksVerifier::with_static_keys(keys, &jwt_config()),
    )
}

/// Authenticates through the gateway, as a request would.
pub async fn user_for(gw: &PgGateway, user_id: &str) -> CurrentUser {
    gw.authenticate_user(&sign_for(user_id))
        .await
        .unwrap()
        .expect("seeded user authenticates")
}

/// Superuser pool (bypasses RLS) for ground-truth counts.
/// One per test: a pool is tied to its test's runtime, so it cannot be shared across tests.
pub async fn admin_pool() -> sqlx::PgPool {
    sqlx::PgPool::connect(&admin_url()).await.unwrap()
}

/// Serialises tests that write to shared tables against tests that compare gateway counts with
/// postgres counts. A tokio mutex is not bound to a runtime, so one static serves every test.
pub async fn db_write_lock() -> tokio::sync::MutexGuard<'static, ()> {
    static LOCK: std::sync::OnceLock<tokio::sync::Mutex<()>> = std::sync::OnceLock::new();
    LOCK.get_or_init(|| tokio::sync::Mutex::new(()))
        .lock()
        .await
}

/// Unique suffix for test-owned rows (the uuid crate has no v4 feature here).
pub fn unique() -> u128 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos()
}
