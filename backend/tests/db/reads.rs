use certtracker_backend::clients::supabase::DataGateway;
use certtracker_backend::domain::models::UserRole;

use crate::support::*;

async fn count(pool: &sqlx::PgPool, sql: &str) -> usize {
    sqlx::query_scalar::<_, i64>(sql)
        .fetch_one(pool)
        .await
        .unwrap() as usize
}

#[tokio::test]
async fn authenticate_user_returns_role_and_member() {
    let gw = test_gateway().await;
    let member = user_for(&gw, MEMBER_USER).await;
    assert_eq!(member.role, UserRole::Member);
    assert_eq!(member.member_id.as_deref(), Some(MEMBER_ID));
    assert_eq!(member.claims["sub"], MEMBER_USER);
    assert_eq!(user_for(&gw, ADMIN_USER).await.role, UserRole::Admin);
    assert!(gw.authenticate_user("garbage").await.unwrap().is_none());
}

#[tokio::test]
async fn records_role_matrix() {
    let _lock = db_write_lock().await;
    let pool = admin_pool().await;
    let gw = test_gateway().await;
    let all = count(&pool, "select count(*) from public.training_records").await;
    assert!(all > 0);
    let admin = gw
        .list_records(&user_for(&gw, ADMIN_USER).await)
        .await
        .unwrap();
    assert_eq!(admin.len(), all);

    let manager = gw
        .list_records(&user_for(&gw, MANAGER_USER).await)
        .await
        .unwrap();
    assert!(!manager.is_empty() && manager.len() < all);
    assert!(manager
        .iter()
        .all(|r| r.team_id.as_deref() == Some(TEAM_CLOUD)));

    let member = gw
        .list_records(&user_for(&gw, MEMBER_USER).await)
        .await
        .unwrap();
    assert!(!member.is_empty() && member.len() < all);
    assert!(member.iter().all(|r| r.member_id == MEMBER_ID));
}

#[tokio::test]
async fn learning_items_are_scoped_to_member() {
    let pool = admin_pool().await;
    let gw = test_gateway().await;
    let all = count(&pool, "select count(*) from public.learning_items").await;
    let member = gw
        .list_learning_items(&user_for(&gw, MEMBER_USER).await)
        .await
        .unwrap();
    assert!(!member.is_empty() && member.len() < all);
    assert!(member.iter().all(|r| r.member_id == MEMBER_ID));
}

#[tokio::test]
async fn member_cannot_read_other_member_code() {
    let gw = test_gateway().await;
    let member = user_for(&gw, MEMBER_USER).await;
    assert_eq!(
        gw.get_member_code(&member, OTHER_MEMBER_ID).await.unwrap(),
        None
    );
    assert_eq!(
        gw.get_member_code(&member, "not-a-uuid").await.unwrap(),
        None
    );
    // Ground truth: the code exists, so the None above is RLS and not a missing row.
    let admin = user_for(&gw, ADMIN_USER).await;
    assert!(gw
        .get_member_code(&admin, OTHER_MEMBER_ID)
        .await
        .unwrap()
        .is_some());
}

#[tokio::test]
async fn evidence_ref_respects_rls() {
    let gw = test_gateway().await;
    let record_id: String = sqlx::query_scalar(
        "select id::text from public.training_records where member_id = $1::uuid limit 1",
    )
    .bind(OTHER_MEMBER_ID)
    .fetch_one(&admin_pool().await)
    .await
    .unwrap();
    let member = user_for(&gw, MEMBER_USER).await;
    assert!(gw
        .get_record_evidence_path(&member, &record_id)
        .await
        .unwrap()
        .is_none());
    let admin = user_for(&gw, ADMIN_USER).await;
    let seen = gw
        .get_record_evidence_path(&admin, &record_id)
        .await
        .unwrap()
        .unwrap();
    assert_eq!(seen.member_id, OTHER_MEMBER_ID);
}

#[tokio::test]
async fn lists_match_postgrest_shape() {
    let _lock = db_write_lock().await;
    let pool = admin_pool().await;
    let gw = test_gateway().await;
    let admin = user_for(&gw, ADMIN_USER).await;
    assert_eq!(
        gw.list_certificates(&admin).await.unwrap().len(),
        count(&pool, "select count(*) from public.certificates").await
    );
    assert_eq!(
        gw.list_courses(&admin).await.unwrap().len(),
        count(&pool, "select count(*) from public.courses").await
    );
    assert_eq!(
        gw.list_learning_items(&admin).await.unwrap().len(),
        count(&pool, "select count(*) from public.v_learning_items").await
    );
    assert_eq!(
        gw.list_member_careers(&admin).await.unwrap().len(),
        count(&pool, "select count(*) from public.v_member_profiles").await
    );
    let open = count(
        &pool,
        "select count(*) from public.learning_items where status <> 'done'",
    )
    .await;
    assert!(
        open > 0,
        "fixtures must not close the seed's open learning items"
    );
    let lk = gw.load_import_lookups(&admin).await.unwrap();
    assert_eq!(
        lk.members.len(),
        count(&pool, "select count(*) from public.members").await
    );
    assert_eq!(
        lk.teams.len(),
        count(&pool, "select count(*) from public.teams").await
    );
    assert_eq!(
        lk.providers.len(),
        count(&pool, "select count(*) from public.providers").await
    );
    assert_eq!(
        lk.cert_types.len(),
        count(&pool, "select count(*) from public.cert_types").await
    );
    assert_eq!(
        lk.certificates.len(),
        count(&pool, "select count(*) from public.certificates").await
    );
    assert_eq!(
        lk.study_courses.len(),
        count(&pool, "select count(*) from public.courses").await
    );
    assert_eq!(
        lk.records.len(),
        count(&pool, "select count(*) from public.training_records").await
    );
    assert_eq!(
        lk.learning_items.len(),
        count(
            &pool,
            "select count(*) from public.learning_items where status <> 'done'"
        )
        .await
    );
}
