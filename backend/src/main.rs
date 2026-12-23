#![forbid(unsafe_code)]

use std::net::SocketAddr;

use certtracker_backend::build_router;
use certtracker_backend::config::Config;
use certtracker_backend::state::AppState;
use tokio::net::TcpListener;
use tracing_subscriber::EnvFilter;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let env_filter = EnvFilter::try_from_default_env()
        .unwrap_or_else(|_| EnvFilter::new("certtracker_backend=info,tower_http=info"));
    tracing_subscriber::fmt()
        .with_env_filter(env_filter)
        .json()
        .init();

    // The default hook prints the panic payload, which can contain user data: log the location only.
    std::panic::set_hook(Box::new(|info| {
        let location = info.location().map(|l| l.to_string()).unwrap_or_default();
        tracing::error!(%location, "panic");
    }));

    let config = Config::from_env()?;
    let addr = SocketAddr::new(config.be_host, config.be_port);
    let state = AppState::live(config)
        .await
        .map_err(|e| format!("startup failed: {}", e.code()))?;
    let router = build_router(state);

    let listener = TcpListener::bind(addr).await?;
    tracing::info!(%addr, "certtracker-backend listening");

    axum::serve(listener, router)
        .with_graceful_shutdown(shutdown_signal())
        .await?;

    Ok(())
}

async fn shutdown_signal() {
    let ctrl_c = async {
        let _ = tokio::signal::ctrl_c().await;
    };
    // `docker stop` sends SIGTERM; without this the container waits out the stop timeout and is killed.
    #[cfg(unix)]
    let terminate = async {
        match tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate()) {
            Ok(mut s) => {
                s.recv().await;
            }
            // Never shut down just because the handler could not be installed.
            Err(_) => std::future::pending::<()>().await,
        }
    };
    #[cfg(not(unix))]
    let terminate = std::future::pending::<()>();
    tokio::select! {
        _ = ctrl_c => {},
        _ = terminate => {},
    }
    tracing::info!("shutdown signal received");
}
