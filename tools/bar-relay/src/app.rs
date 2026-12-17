// The relay assembled from its settings: the access rules, the lobby and game forwards and, when
// the bucket and its credentials are given, content on demand with its hourly prefetch.

use std::os::unix::fs::{FileTypeExt, PermissionsExt};
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

use crate::config::{Config, Credentials};
use crate::content::service::{Content, Limits};
use crate::content::source::BarHttp;
use crate::content::store::R2;
use crate::content::tls;
use crate::http::access::Access;
use crate::http::refusals::Refusals;
use crate::http::server::{AppState, LiveContent};
use crate::net::endpoints::Endpoints;
use crate::net::game::GameLimits;
use crate::net::limits::{ConnectRate, RequestRate, Slots, TotalRate};
use crate::net::lobby::Lobby;

const MINUTE: Duration = Duration::from_secs(60);
const HOUR: Duration = Duration::from_secs(3600);
const REFUSALS_LOGGED_PER_SECOND: u32 = 10;

pub fn state(config: &Config, credentials: Option<&Credentials>) -> Result<AppState, String> {
    let lobby = &config.lobby;
    let game = &config.game;
    Ok(AppState {
        access: Access::new(config),
        refusals: Refusals::new(REFUSALS_LOGGED_PER_SECOND, Instant::now()),
        lobby: Lobby {
            host: lobby.host.clone(),
            port: lobby.port,
            up_bytes_per_second: lobby.up_bytes_per_second,
            up_burst_bytes: lobby.up_burst_bytes,
            up_lines_per_minute: lobby.up_lines_per_minute,
            up_burst_lines: lobby.up_burst_lines,
            idle: Duration::from_secs(lobby.idle_seconds),
        },
        lobby_slots: Slots::new(lobby.max_per_ip, lobby.max_total),
        lobby_connects: ConnectRate {
            per_ip: RequestRate::new(lobby.connects_per_ip_per_minute, MINUTE),
            total: TotalRate::new(lobby.connects_per_second, Instant::now()),
        },
        game_limits: GameLimits {
            max_datagram: game.max_datagram,
            datagrams_per_second: game.datagrams_per_second,
            bytes_per_second: game.bytes_per_second,
            idle: Duration::from_secs(game.idle_seconds),
        },
        game_slots: Slots::new(game.max_per_ip, game.max_total),
        endpoints: Arc::new(Endpoints::new(
            Duration::from_secs(game.announced_ttl_seconds),
            game.allow_cidrs.clone(),
            game.deny_cidrs.clone(),
            game.allow_private,
        )),
        content: content(config, credentials)?,
        content_rate: RequestRate::new(config.content.requests_per_ip_per_hour, HOUR),
    })
}

fn content(
    config: &Config,
    credentials: Option<&Credentials>,
) -> Result<Option<Arc<LiveContent>>, String> {
    let c = &config.content;
    let Some(credentials) = credentials else {
        return Ok(None);
    };
    if c.endpoint.is_empty() || c.bucket.is_empty() {
        return Ok(None);
    }
    let tls = tls::client_config();
    let store = R2::new(
        &c.endpoint,
        &c.bucket,
        &c.region,
        credentials,
        Arc::clone(&tls),
    )?;
    let source = BarHttp::new(tls, &c.rapid_repo, &c.file_finder, &c.mirror_hosts)?;
    let limits = Limits {
        games_per_day: c.games_per_day,
        maps_per_day: c.maps_per_day,
        games_per_ip_per_day: c.games_per_ip_per_day,
        maps_per_ip_per_day: c.maps_per_ip_per_day,
        finder_lookups_per_hour: c.finder_lookups_per_hour,
        max_game_bytes: c.max_game_bytes,
        max_map_bytes: c.max_map_bytes,
        keep_games: c.keep_games,
        keep_maps: c.keep_maps,
        downloads_at_once: c.downloads_at_once,
        recent_test_builds: c.recent_test_builds,
    };
    Ok(Some(Content::new(
        Arc::new(store),
        Arc::new(source),
        limits,
    )))
}

/// A Unix socket at `path`, for the relay's group only (mode 660); a socket an earlier run left
/// there is replaced, any other file is not.
pub fn bind_unix(path: &Path) -> Result<tokio::net::UnixListener, String> {
    let failed = |e: std::io::Error| format!("listen {}: {e}", path.display());
    if std::fs::symlink_metadata(path).is_ok_and(|m| m.file_type().is_socket()) {
        std::fs::remove_file(path).map_err(failed)?;
    }
    let listener = tokio::net::UnixListener::bind(path).map_err(failed)?;
    std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o660)).map_err(failed)?;
    Ok(listener)
}

/// Fetches BAR's current test version now and every `minutes`.
pub fn spawn_prefetch(content: Arc<LiveContent>, minutes: u64) {
    if minutes == 0 {
        return;
    }
    let every = Duration::from_secs(minutes * 60);
    tokio::spawn(async move {
        let mut ticks = tokio::time::interval(every);
        loop {
            ticks.tick().await;
            match content.prefetch().await {
                Ok(done) => tracing::info!(target: "content", %done, "prefetch"),
                Err(error) => tracing::warn!(target: "content", %error, "prefetch failed"),
            }
        }
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    fn scratch(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("bar-relay-app-{name}-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        dir
    }

    #[tokio::test]
    async fn a_unix_socket_for_the_group_only_replacing_a_stale_one() {
        let dir = scratch("socket");
        let path = dir.join("relay.sock");
        drop(bind_unix(&path).unwrap());
        let _listener = bind_unix(&path).unwrap();
        let mode = std::fs::metadata(&path).unwrap().permissions().mode();
        assert_eq!(mode & 0o777, 0o660);
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[tokio::test]
    async fn a_file_that_is_no_socket_is_left_alone() {
        let dir = scratch("file");
        let path = dir.join("relay.sock");
        std::fs::write(&path, "keep").unwrap();
        assert!(bind_unix(&path).is_err());
        assert_eq!(std::fs::read_to_string(&path).unwrap(), "keep");
        std::fs::remove_dir_all(dir).unwrap();
    }
}
