use certtracker_backend::db::{Db, DbConfig};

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
