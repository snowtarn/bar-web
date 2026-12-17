// bar-relay: BAR's lobby and game servers and BAR's content for pages in a browser.
//
//   bar-relay [--config FILE]     run (settings: FILE or BAR_RELAY_CONFIG, then BAR_RELAY_* )
//   bar-relay --check [--config FILE]   print the effective settings (no secrets) and exit
//   bar-relay --backfill-minimaps [--config FILE]   write the minimap of every held map that has
//                                  none (maps stored before the relay wrote them), then exit
//   bar-relay --version

use std::sync::Arc;

use bar_relay::config::{self, Config};
use bar_relay::http::access::Peer;
use bar_relay::{app, http::server};

fn env(name: &str) -> Option<String> {
    std::env::var(name).ok()
}

fn config_path(args: &[String]) -> Option<String> {
    args.iter()
        .position(|a| a == "--config")
        .and_then(|i| args.get(i + 1).cloned())
        .or_else(|| env("BAR_RELAY_CONFIG"))
}

fn load(args: &[String]) -> Result<Config, String> {
    let text = match config_path(args) {
        Some(path) => Some(std::fs::read_to_string(&path).map_err(|e| format!("{path}: {e}"))?),
        None => None,
    };
    let config = Config::load(text.as_deref(), &env)?;
    match config.problem() {
        Some(problem) => Err(problem),
        None => Ok(config),
    }
}

async fn shutdown() {
    let mut term = tokio::signal::unix::signal(tokio::signal::unix::SignalKind::terminate())
        .expect("a SIGTERM handler");
    tokio::select! {
        _ = tokio::signal::ctrl_c() => {}
        _ = term.recv() => {}
    }
}

async fn run(config: Config) -> Result<(), String> {
    let credentials = config::credentials(&env);
    let state = Arc::new(app::state(&config, credentials.as_ref())?);
    if let Some(content) = &state.content {
        app::spawn_prefetch(Arc::clone(content), config.content.prefetch_minutes);
    }
    let content = state.content.is_some();
    let service = server::router(state).into_make_service_with_connect_info::<Peer>();
    let served = match &config.unix_socket {
        Some(path) => {
            let listener = app::bind_unix(path)?;
            tracing::info!(listen = %path.display(), content, "bar-relay started");
            axum::serve(listener, service)
                .with_graceful_shutdown(shutdown())
                .await
        }
        None => {
            let listener = tokio::net::TcpListener::bind(config.listen)
                .await
                .map_err(|e| format!("listen {}: {e}", config.listen))?;
            tracing::info!(listen = %config.listen, content, "bar-relay started");
            axum::serve(listener, service)
                .with_graceful_shutdown(shutdown())
                .await
        }
    };
    served.map_err(|e| e.to_string())
}

async fn backfill(config: Config) -> Result<(), String> {
    let credentials = config::credentials(&env);
    let state = app::state(&config, credentials.as_ref())?;
    let content = state
        .content
        .ok_or("no bucket: the backfill needs the R2 settings and credentials")?;
    let done = content
        .backfill_minimaps()
        .await
        .map_err(|e| e.to_string())?;
    println!(
        "{}",
        serde_json::to_string_pretty(&done).map_err(|e| e.to_string())?
    );
    Ok(())
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.iter().any(|a| a == "--version") {
        println!("bar-relay {}", env!("CARGO_PKG_VERSION"));
        return;
    }
    tracing_subscriber::fmt()
        .json()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()),
        )
        .init();
    let config = match load(&args) {
        Ok(config) => config,
        Err(problem) => {
            eprintln!("bar-relay: {problem}");
            std::process::exit(2);
        }
    };
    if args.iter().any(|a| a == "--check") {
        println!("{config:#?}");
        return;
    }
    let runtime = tokio::runtime::Runtime::new().expect("a tokio runtime");
    let result = if args.iter().any(|a| a == "--backfill-minimaps") {
        runtime.block_on(backfill(config))
    } else {
        runtime.block_on(run(config))
    };
    if let Err(problem) = result {
        eprintln!("bar-relay: {problem}");
        std::process::exit(1);
    }
}
