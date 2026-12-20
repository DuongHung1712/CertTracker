use std::fmt;
use std::time::Duration;

use sqlx::postgres::PgPoolOptions;
use sqlx::{PgPool, Postgres, Transaction};

use crate::error::AppError;

pub const DEFAULT_DB_POOL_SIZE: u32 = 10;
pub const DEFAULT_DB_STATEMENT_TIMEOUT_MS: u64 = 10_000;

#[derive(Clone)]
pub struct DbConfig {
    pub url: String,
    pub pool_size: u32,
    pub statement_timeout_ms: u64,
}

impl fmt::Debug for DbConfig {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.debug_struct("DbConfig")
            .field("url", &redact_url_password(&self.url))
            .field("pool_size", &self.pool_size)
            .field("statement_timeout_ms", &self.statement_timeout_ms)
            .finish()
    }
}

fn redact_url_password(raw: &str) -> String {
    match url::Url::parse(raw) {
        Ok(mut u) => {
            if u.password().is_some() {
                let _ = u.set_password(Some("[REDACTED]"));
            }
            u.to_string()
        }
        Err(_) => "[INVALID URL]".to_string(),
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum DbRole {
    Anon,
    Authenticated,
    ServiceRole,
}

impl DbRole {
    /// `set local role` takes no bind parameter, so the name comes from this closed set only.
    fn set_role_sql(self) -> &'static str {
        match self {
            DbRole::Anon => "set local role anon",
            DbRole::Authenticated => "set local role authenticated",
            DbRole::ServiceRole => "set local role service_role",
        }
    }
}

#[derive(Clone)]
pub struct Db {
    pool: PgPool,
    statement_timeout_ms: u64,
}

pub(crate) fn db_err(code: &'static str, e: &sqlx::Error) -> AppError {
    // Code only: sqlx messages can echo SQL or values.
    let detail = match e {
        sqlx::Error::Database(d) => d.code().map(|c| format!("sqlstate {c}")),
        _ => None,
    };
    AppError::internal(code, "Database error.", detail)
}

impl Db {
    pub async fn connect(cfg: &DbConfig) -> Result<Db, AppError> {
        let pool = PgPoolOptions::new()
            .max_connections(cfg.pool_size)
            .acquire_timeout(Duration::from_secs(10))
            .connect(&cfg.url)
            .await
            .map_err(|e| db_err("db_connect_failed", &e))?;
        let (bypass, inherits): (bool, bool) = sqlx::query_as(
            "select rolsuper or rolbypassrls, \
                    rolinherit or exists (select 1 from pg_auth_members \
                        where member = current_user::regrole and inherit_option) \
             from pg_roles where rolname = current_user",
        )
        .fetch_one(&pool)
        .await
        .map_err(|e| db_err("db_role_check_failed", &e))?;
        if bypass {
            return Err(AppError::internal(
                "db_role_bypasses_rls",
                "The API database role must not be superuser or BYPASSRLS.",
                None,
            ));
        }
        if inherits {
            return Err(AppError::internal(
                "db_role_inherits",
                "The API database role must be NOINHERIT so it fails closed without SET ROLE.",
                None,
            ));
        }
        Ok(Db {
            pool,
            statement_timeout_ms: cfg.statement_timeout_ms,
        })
    }

    #[cfg(feature = "db-tests")]
    pub fn pool(&self) -> &PgPool {
        &self.pool
    }

    /// Everything is `set local`, so role and claims vanish at commit/rollback and cannot reach
    /// the next request on the same pooled connection.
    pub async fn begin_as(
        &self,
        role: DbRole,
        claims: Option<&serde_json::Value>,
    ) -> Result<Transaction<'static, Postgres>, AppError> {
        let map = |e: sqlx::Error| db_err("db_begin_failed", &e);
        let mut tx = self.pool.begin().await.map_err(map)?;
        sqlx::query(role.set_role_sql())
            .execute(&mut *tx)
            .await
            .map_err(map)?;
        let claims_text = claims.map(|c| c.to_string()).unwrap_or_default();
        sqlx::query("select set_config('request.jwt.claims', $1, true)")
            .bind(claims_text)
            .execute(&mut *tx)
            .await
            .map_err(map)?;
        sqlx::query("select set_config('statement_timeout', $1, true)")
            .bind(self.statement_timeout_ms.to_string())
            .execute(&mut *tx)
            .await
            .map_err(map)?;
        Ok(tx)
    }
}
