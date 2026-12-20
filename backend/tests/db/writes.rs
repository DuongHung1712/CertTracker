use std::collections::{BTreeMap, BTreeSet};

use certtracker_backend::clients::data::{
    AiClaimRefusal, AiClaimResult, AiUsageFinish, DataGateway, NewImportBatch, NewImportRow,
};
use certtracker_backend::domain::import::{PlannedAction, RawImportRow};
use certtracker_backend::domain::notifications::NotificationClaim;

use crate::support::*;

fn batch(name: &str) -> NewImportBatch {
    NewImportBatch {
        file_name: name.into(),
        sheet_name: "Sheet1".into(),
        notes: vec!["note".into()],
        expected_rows: 3,
    }
}

fn row(batch_id: &str, row_no: usize) -> NewImportRow {
    NewImportRow {
        batch_id: batch_id.into(),
        row_no,
        raw: RawImportRow {
            cells: BTreeMap::new(),
            email: Some("x@example.test".into()),
            course: None,
        },
        normalized: None,
        action: PlannedAction::Skip,
        errors: vec!["bad row".into()],
        warnings: vec![],
    }
}

#[tokio::test]
async fn import_batch_round_trip() {
    let _lock = db_write_lock().await;
    let pool = admin_pool().await;
    let gw = test_gateway().await;
    let admin = user_for(&gw, ADMIN_USER).await;

    let id = gw
        .create_import_batch(&admin, batch("writes-test.xlsx"))
        .await
        .unwrap();
    let rows: Vec<NewImportRow> = (1..=3).map(|n| row(&id, n)).collect();
    let inserted = gw.insert_import_rows(&admin, &rows).await;
    let seen = sqlx::query_scalar::<_, i64>(
        "select count(*) from public.import_rows where batch_id = $1::uuid",
    )
    .bind(&id)
    .fetch_one(&pool)
    .await;
    // Cleanup is the method under test; it deletes the batch (rows cascade), or discards it.
    let cleaned = gw.cleanup_import_batch(&admin, &id).await;
    let status = sqlx::query_scalar::<_, String>(
        "select status::text from public.import_batches where id = $1::uuid",
    )
    .bind(&id)
    .fetch_optional(&pool)
    .await;
    // Ground-truth cleanup runs before any unwrap or assert, so a failure cannot leak the batch.
    let removed = sqlx::query("delete from public.import_batches where id = $1::uuid")
        .bind(&id)
        .execute(&pool)
        .await;

    removed.unwrap();
    inserted.unwrap();
    cleaned.unwrap();
    assert_eq!(seen.unwrap(), 3);
    assert!(matches!(
        status.unwrap().as_deref(),
        None | Some("discarded")
    ));
}

#[tokio::test]
async fn member_cannot_create_import_batch() {
    let _lock = db_write_lock().await;
    let gw = test_gateway().await;
    let member = user_for(&gw, MEMBER_USER).await;
    let err = gw
        .create_import_batch(&member, batch("denied.xlsx"))
        .await
        .unwrap_err();
    // Same code and status the PostgREST gateway returns for an RLS denial.
    assert_eq!(err.code(), "import_batch_create_failed");
    assert_eq!(err.status_code().as_u16(), 500);
}

#[tokio::test]
async fn ai_claim_and_finish() {
    let _lock = db_write_lock().await;
    let pool = admin_pool().await;
    let gw = test_gateway().await;
    let (orig_enabled, orig_limit): (bool, i32) = sqlx::query_as(
        "select enabled, daily_limit from public.ai_feature_flags where feature = 'certificate-reader'",
    )
    .fetch_one(&pool)
    .await
    .unwrap();
    let code = format!("writes-test-{}", unique());
    let set = |enabled: bool, limit: i32| {
        let pool = pool.clone();
        async move {
            sqlx::query("update public.ai_feature_flags set enabled = $1, daily_limit = $2 where feature = 'certificate-reader'")
                .bind(enabled)
                .bind(limit)
                .execute(&pool)
                .await
                .map(|_| ())
        }
    };

    // Every step keeps its Result: the flag is restored below before anything can panic.
    let enabled = set(true, 1).await;
    let claimed = gw.claim_ai_call("certificate-reader", &code).await;
    let limited = gw.claim_ai_call("certificate-reader", &code).await;
    let usage_id = match &claimed {
        Ok(AiClaimResult::Claimed { usage_id }) => Some(usage_id.clone()),
        _ => None,
    };
    let finished = match &usage_id {
        Some(id) => Some(
            gw.finish_ai_call(
                id,
                AiUsageFinish {
                    input_tokens: 11,
                    output_tokens: 22,
                    cost_micro_usd: 33,
                    outcome: "ok".into(),
                },
            )
            .await,
        ),
        None => None,
    };
    type UsageRow = (String, Option<i32>, Option<i32>, Option<i64>);
    let usage: Result<Vec<UsageRow>, sqlx::Error> = sqlx::query_as(
        "select outcome, input_tokens, output_tokens, cost_micro_usd from public.ai_usage where member_code = $1",
    )
    .bind(&code)
    .fetch_all(&pool)
    .await;
    let disabled_set = set(false, 1).await;
    let disabled = gw.claim_ai_call("certificate-reader", &code).await;
    let restored = set(orig_enabled, orig_limit).await;
    let cleaned = sqlx::query("delete from public.ai_usage where member_code = $1")
        .bind(&code)
        .execute(&pool)
        .await;

    restored.unwrap();
    cleaned.unwrap();
    enabled.unwrap();
    disabled_set.unwrap();
    assert!(usage_id.is_some(), "claim failed: {claimed:?}");
    finished.unwrap().unwrap();
    assert_eq!(
        limited.unwrap(),
        AiClaimResult::Refused {
            reason: AiClaimRefusal::DailyLimit
        }
    );
    assert_eq!(
        usage.unwrap(),
        vec![("ok".into(), Some(11), Some(22), Some(33))]
    );
    assert_eq!(
        disabled.unwrap(),
        AiClaimResult::Refused {
            reason: AiClaimRefusal::Disabled
        }
    );
}

#[tokio::test]
async fn cron_snapshot_and_claim_use_service_role() {
    let _lock = db_write_lock().await;
    let pool = admin_pool().await;
    let gw = test_gateway().await;
    let email = format!("writes-test-{}@example.test", unique());

    let snapshot = gw.load_notification_snapshot().await;
    let first = gw
        .claim_notification("expiry-alert", "2099-W01", &email)
        .await;
    let second = gw
        .claim_notification("expiry-alert", "2099-W01", &email)
        .await;
    let marked = match &first {
        Ok(NotificationClaim::Claimed { id, attempt }) => Some(
            gw.mark_notification_sent(id, *attempt, Some("prov-1"))
                .await,
        ),
        _ => None,
    };
    let row: Option<(String, Option<String>)> = sqlx::query_as(
        "select status, provider_message_id from public.notification_log where recipient_email = $1::citext",
    )
    .bind(&email)
    .fetch_optional(&pool)
    .await
    .unwrap();
    let members: i64 = sqlx::query_scalar("select count(*) from public.members")
        .fetch_one(&pool)
        .await
        .unwrap();
    sqlx::query("delete from public.notification_log where recipient_email = $1::citext")
        .bind(&email)
        .execute(&pool)
        .await
        .unwrap();

    // No user claims at all: RLS would hide every member from this path.
    assert_eq!(snapshot.unwrap().members.len() as i64, members);
    assert!(matches!(
        first,
        Ok(NotificationClaim::Claimed { attempt: 1, .. })
    ));
    assert_eq!(second.unwrap(), NotificationClaim::InFlight);
    assert!(marked.unwrap().unwrap());
    assert_eq!(row, Some(("sent".into(), Some("prov-1".into()))));
}

#[test]
fn service_role_not_reachable_from_user_path() {
    // Exactly the methods that send the service-role key in the PostgREST gateway today.
    let allowed: BTreeSet<&str> = [
        "claim_ai_call",
        "finish_ai_call",
        "load_notification_snapshot",
        "claim_notification",
        "mark_notification_sent",
        "mark_notification_failed",
        // Private helper shared by the two mark_* methods above; nothing else calls it.
        "update_notification_log",
    ]
    .into();
    let src = include_str!("../../src/clients/postgres.rs");
    let mut found = BTreeSet::new();
    for (at, _) in src.match_indices("DbRole::ServiceRole") {
        let head = &src[..at];
        let start = head.rfind("fn ").expect("enclosing fn") + 3;
        let name = head[start..].split('(').next().unwrap();
        found.insert(name.to_string());
    }
    let found: BTreeSet<&str> = found.iter().map(String::as_str).collect();
    assert!(
        found.is_subset(&allowed),
        "ServiceRole used outside {allowed:?}: {found:?}"
    );
}
