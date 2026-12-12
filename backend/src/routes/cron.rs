use std::collections::BTreeMap;
use std::sync::Arc;

use async_trait::async_trait;
use axum::extract::{RawQuery, State};
use axum::http::StatusCode;
use axum::response::{IntoResponse, Response};
use axum::Json;
use url::form_urlencoded;

use crate::clients::supabase::SupabaseGateway;
use crate::domain::dates::{iso_week_key, previous_month_key};
use crate::domain::notifications::{
    deliver_notifications, plan_expiry_alerts, plan_monthly_reports, render_expiry_email,
    render_monthly_email, DeliveryOptions, NotificationClaim, NotificationKind,
    NotificationLedgerPort, OutboundEmail, RunSummary, Snapshot, CRON_BUDGET_MS,
};
use crate::error::AppError;
use crate::middleware::auth::CronGuard;
use crate::routes::with_private_no_store;
use crate::state::AppState;

struct SupabaseLedgerAdapter {
    supabase: Arc<dyn SupabaseGateway>,
}

#[async_trait]
impl NotificationLedgerPort for SupabaseLedgerAdapter {
    async fn claim(
        &self,
        kind: NotificationKind,
        period: &str,
        email: &str,
    ) -> Result<NotificationClaim, String> {
        self.supabase
            .claim_notification(kind.as_str(), period, email)
            .await
            .map_err(|e| e.to_string())
    }

    async fn mark_sent(
        &self,
        id: &str,
        attempt: i32,
        provider_id: Option<&str>,
    ) -> Result<bool, String> {
        self.supabase
            .mark_notification_sent(id, attempt, provider_id)
            .await
            .map_err(|e| e.to_string())
    }

    async fn mark_failed(&self, id: &str, attempt: i32, error: &str) -> Result<bool, String> {
        self.supabase
            .mark_notification_failed(id, attempt, error)
            .await
            .map_err(|e| e.to_string())
    }
}

fn parse_dry_run_query(raw: Option<&str>) -> Result<bool, AppError> {
    let Some(query) = raw.filter(|q| !q.is_empty()) else {
        return Ok(false);
    };
    let mut dry_run = false;
    for (key, _) in form_urlencoded::parse(query.as_bytes()) {
        if key != "dryRun" {
            return Err(AppError::bad_request(
                "unknown_parameter",
                format!("Unknown query parameter: {key}."),
            ));
        }
        dry_run = true;
    }
    Ok(dry_run)
}

pub async fn cron_expiry_alerts(
    _guard: CronGuard,
    RawQuery(query): RawQuery,
    State(state): State<AppState>,
) -> Result<Response, AppError> {
    run_cron_job(NotificationKind::ExpiryAlert, query.as_deref(), state).await
}

pub async fn cron_monthly_report(
    _guard: CronGuard,
    RawQuery(query): RawQuery,
    State(state): State<AppState>,
) -> Result<Response, AppError> {
    run_cron_job(NotificationKind::MonthlyReport, query.as_deref(), state).await
}

struct PlannedJob {
    period: String,
    outbound: Vec<OutboundEmail>,
    undeliverable: Vec<String>,
}

fn plan_and_render_job(
    kind: NotificationKind,
    snapshot: &Snapshot,
    today: &str,
    app_url: Option<&str>,
) -> Result<PlannedJob, AppError> {
    let invalid_period = || {
        AppError::internal(
            "invalid_period",
            "Could not compute notification period.",
            Some(format!("invalid date {today}")),
        )
    };

    match kind {
        NotificationKind::ExpiryAlert => {
            let period = iso_week_key(today).ok_or_else(invalid_period)?;
            let (alerts, undeliverable) = plan_expiry_alerts(snapshot);
            let outbound = alerts
                .into_iter()
                .map(|alert| {
                    let team_items: usize = alert.teams.iter().map(|t| t.items.len()).sum();
                    let detail = BTreeMap::from([
                        ("own".to_string(), alert.own.len()),
                        ("teams".to_string(), alert.teams.len()),
                        ("teamItems".to_string(), team_items),
                    ]);
                    let rendered = render_expiry_email(&alert, &period, app_url);
                    OutboundEmail {
                        email: alert.email,
                        detail,
                        rendered,
                    }
                })
                .collect();
            Ok(PlannedJob {
                period,
                outbound,
                undeliverable,
            })
        }
        NotificationKind::MonthlyReport => {
            let period = previous_month_key(today).ok_or_else(invalid_period)?;
            let (reports, undeliverable) = plan_monthly_reports(snapshot, &period);
            let outbound = reports
                .into_iter()
                .map(|report| {
                    let detail = BTreeMap::from([
                        ("members".to_string(), report.overall.members),
                        ("teams".to_string(), report.teams.len()),
                        ("upcoming".to_string(), report.upcoming.len()),
                    ]);
                    let rendered = render_monthly_email(&report, app_url, today);
                    OutboundEmail {
                        email: report.email,
                        detail,
                        rendered,
                    }
                })
                .collect();
            Ok(PlannedJob {
                period,
                outbound,
                undeliverable,
            })
        }
    }
}

async fn run_cron_job(
    kind: NotificationKind,
    raw_query: Option<&str>,
    state: AppState,
) -> Result<Response, AppError> {
    let deadline_ms = state.clock.now_ms() + CRON_BUDGET_MS;
    let dry_run = parse_dry_run_query(raw_query)?;

    let sender = state
        .email_sender_factory
        .create(&state.config)
        .map_err(|e| {
            AppError::internal(
                "email_not_configured",
                "Email sender is not configured.",
                Some(e.to_string()),
            )
        })?;

    let snapshot = state.supabase.load_notification_snapshot().await?;
    let today = state.clock.today_vn();
    let planned = plan_and_render_job(kind, &snapshot, &today, state.config.app_url.as_deref())?;

    let ledger = SupabaseLedgerAdapter {
        supabase: Arc::clone(&state.supabase),
    };
    let clock = Arc::clone(&state.clock);
    let delivery = deliver_notifications(
        DeliveryOptions {
            kind,
            period: &planned.period,
            dry_run,
            deadline_ms,
        },
        planned.outbound,
        &ledger,
        sender.as_ref(),
        || clock.now_ms(),
    )
    .await;

    let summary = RunSummary::from_delivery(
        kind,
        planned.period,
        sender.transport().to_string(),
        dry_run,
        planned.undeliverable,
        delivery,
    );

    // PII-free structured tracing log: counts only, never email addresses or error payloads.
    tracing::info!(
        event = "cron-run",
        job = summary.job.as_str(),
        period = %summary.period,
        transport = %summary.transport,
        dry_run = summary.dry_run,
        planned = summary.planned,
        sent = summary.sent,
        skipped = summary.skipped,
        in_flight = summary.in_flight,
        failed = summary.failed,
        truncated = summary.truncated,
        warnings = summary.warnings.len(),
        undeliverable = summary.undeliverable.len(),
        "cron run finished"
    );

    let status = if summary.failed > 0 || summary.truncated {
        StatusCode::INTERNAL_SERVER_ERROR
    } else {
        StatusCode::OK
    };

    Ok(with_private_no_store((status, Json(summary)).into_response()))
}
