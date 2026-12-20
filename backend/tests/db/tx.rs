use certtracker_backend::db::{Db, DbRole};
use serde_json::json;
use sqlx::Row;

use crate::support::*;

async fn scalar(tx: &mut sqlx::Transaction<'static, sqlx::Postgres>, sql: &str) -> Option<String> {
    sqlx::query(sql)
        .fetch_one(&mut **tx)
        .await
        .unwrap()
        .get::<Option<String>, _>(0)
}

#[tokio::test]
async fn authenticated_sees_own_uid() {
    let db = test_db().await;
    let claims = json!({"sub": MEMBER_USER, "role": "authenticated"});
    let mut tx = db
        .begin_as(DbRole::Authenticated, Some(&claims))
        .await
        .unwrap();
    assert_eq!(
        scalar(&mut tx, "select auth.uid()::text").await.as_deref(),
        Some(MEMBER_USER)
    );
    assert_eq!(
        scalar(&mut tx, "select current_user::text")
            .await
            .as_deref(),
        Some("authenticated")
    );
}

#[tokio::test]
async fn anon_has_no_uid() {
    let db = test_db().await;
    let mut tx = db.begin_as(DbRole::Anon, None).await.unwrap();
    assert_eq!(scalar(&mut tx, "select auth.uid()::text").await, None);
    assert_eq!(
        scalar(&mut tx, "select current_user::text")
            .await
            .as_deref(),
        Some("anon")
    );
}

#[tokio::test]
async fn claims_do_not_leak_across_pooled_connections() {
    let db = test_db_with(1, 10_000).await;
    let claims = json!({"sub": ADMIN_USER, "role": "authenticated"});
    let mut tx = db
        .begin_as(DbRole::Authenticated, Some(&claims))
        .await
        .unwrap();
    assert_eq!(
        scalar(&mut tx, "select auth.uid()::text").await.as_deref(),
        Some(ADMIN_USER)
    );
    tx.commit().await.unwrap();

    // Raw pool, no begin_as: only the connection's own state can show a leak.
    let (user, claims): (String, Option<String>) =
        sqlx::query_as("select current_user::text, current_setting('request.jwt.claims', true)")
            .fetch_one(db.pool())
            .await
            .unwrap();
    assert_eq!(user, "certtracker_api");
    assert!(matches!(claims.as_deref(), None | Some("")), "{claims:?}");
}

#[tokio::test]
async fn claims_are_bound_not_interpolated() {
    let db = test_db().await;
    let claims = json!({"sub": "x'); drop table public.members; --"});
    let mut tx = db
        .begin_as(DbRole::Authenticated, Some(&claims))
        .await
        .unwrap();
    scalar(&mut tx, "select 1::text").await;
    tx.rollback().await.unwrap();
    let mut tx = db.begin_as(DbRole::ServiceRole, None).await.unwrap();
    assert_eq!(
        scalar(&mut tx, "select to_regclass('public.members')::text")
            .await
            .as_deref(),
        Some("members")
    );
}

#[tokio::test]
async fn refuses_role_that_bypasses_rls() {
    let url = admin_url();
    let err = Db::connect(&config(url, 1, 1000))
        .await
        .err()
        .expect("must refuse");
    assert_eq!(err.code(), "db_role_bypasses_rls");
}

#[tokio::test]
async fn refuses_role_that_inherits() {
    let admin = sqlx::PgPool::connect(&admin_url()).await.unwrap();
    let _ = sqlx::query("drop role if exists tmp_inheriting_api")
        .execute(&admin)
        .await;
    sqlx::query("create role tmp_inheriting_api login password 'x' inherit nobypassrls")
        .execute(&admin)
        .await
        .unwrap();
    let url = database_url().replace("certtracker_api:certtracker_api", "tmp_inheriting_api:x");
    let res = Db::connect(&config(url, 1, 1000)).await;
    sqlx::query("drop role tmp_inheriting_api")
        .execute(&admin)
        .await
        .unwrap();
    assert_eq!(res.err().expect("must refuse").code(), "db_role_inherits");
}

#[tokio::test]
async fn refuses_role_with_inheriting_grant() {
    let admin = sqlx::PgPool::connect(&admin_url()).await.unwrap();
    let _ = sqlx::query("drop role if exists tmp_grant_inheriting_api")
        .execute(&admin)
        .await;
    for sql in [
        "create role tmp_grant_inheriting_api login password 'x' noinherit nobypassrls",
        "grant authenticated to tmp_grant_inheriting_api with inherit true",
    ] {
        sqlx::query(sql).execute(&admin).await.unwrap();
    }
    let url = database_url().replace(
        "certtracker_api:certtracker_api",
        "tmp_grant_inheriting_api:x",
    );
    let res = Db::connect(&config(url, 1, 1000)).await;
    sqlx::query("drop role tmp_grant_inheriting_api")
        .execute(&admin)
        .await
        .unwrap();
    assert_eq!(res.err().expect("must refuse").code(), "db_role_inherits");
}

#[tokio::test]
async fn statement_timeout_applies() {
    let db = test_db_with(2, 100).await;
    let mut tx = db.begin_as(DbRole::Anon, None).await.unwrap();
    assert!(sqlx::query("select pg_sleep(1)")
        .execute(&mut *tx)
        .await
        .is_err());
}
