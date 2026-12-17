// The relay's settings: a TOML file (every key optional, defaults below) with a few overrides
// from the environment, which also carries the R2 credentials (never the file).

use std::net::{IpAddr, SocketAddr};
use std::path::PathBuf;

use ipnet::IpNet;
use serde::Deserialize;

#[derive(Debug, Clone, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct Config {
    /// Where the relay listens (behind a TLS reverse proxy when hosted).
    pub listen: SocketAddr,
    /// A Unix socket to listen on instead of `listen`, made readable and writable by the
    /// relay's group only (the reverse proxy's): the client's address is X-Forwarded-For's.
    pub unix_socket: Option<PathBuf>,
    /// Page origins allowed to use the relay ("https://bar-dev.snowtarn.dev").
    pub origins: Vec<String>,
    /// Host names a request may name (the relay's public name).
    pub hosts: Vec<String>,
    /// Local development: pages on loopback origins, and loopback Host names.
    pub allow_loopback: bool,
    /// Proxies whose X-Forwarded-For names the client (the reverse proxy on this machine).
    pub trusted_proxies: Vec<IpAddr>,
    pub lobby: LobbyConfig,
    pub game: GameConfig,
    pub content: ContentConfig,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct LobbyConfig {
    /// BAR's lobby server: the only place /lobby connects to.
    pub host: String,
    pub port: u16,
    pub max_per_ip: usize,
    pub max_total: usize,
    /// New connections per client address per minute, and in all per second.
    pub connects_per_ip_per_minute: u32,
    pub connects_per_second: u32,
    /// What one connection may send to the lobby: bytes per second and lines per minute, each
    /// with a burst.
    pub up_bytes_per_second: u32,
    pub up_burst_bytes: u32,
    pub up_lines_per_minute: u32,
    pub up_burst_lines: u32,
    /// A lobby connection whose client sends no message for this long is closed.
    pub idle_seconds: u64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct GameConfig {
    /// Game servers allowed besides those BAR's lobby announced.
    pub allow_cidrs: Vec<IpNet>,
    /// Never game servers, whatever announces or allows them: the relay host's own addresses.
    pub deny_cidrs: Vec<IpNet>,
    /// How long an announced game server stays allowed after its last announcement.
    pub announced_ttl_seconds: u64,
    /// Local development only: game servers on this machine or its networks.
    pub allow_private: bool,
    pub max_per_ip: usize,
    pub max_total: usize,
    pub max_datagram: usize,
    pub datagrams_per_second: u32,
    pub bytes_per_second: u32,
    /// A game connection with no datagram either way for this long is closed.
    pub idle_seconds: u64,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(default, deny_unknown_fields)]
pub struct ContentConfig {
    /// The S3 endpoint of the R2 account; content is off when it or the bucket is empty.
    pub endpoint: String,
    pub bucket: String,
    pub region: String,
    /// BAR's rapid repository of the game and its file finder (maps).
    pub rapid_repo: String,
    pub file_finder: String,
    /// Hosts a map may be downloaded from (the finder's mirrors).
    pub mirror_hosts: Vec<String>,
    pub games_per_day: usize,
    pub maps_per_day: usize,
    /// Each client address's share of the day's game and map fetches.
    pub games_per_ip_per_day: usize,
    pub maps_per_ip_per_day: usize,
    /// Lookups of map names in BAR's file finder, in all.
    pub finder_lookups_per_hour: u32,
    /// Content requests (POST) per client address per hour.
    pub requests_per_ip_per_hour: u32,
    /// The most unpacked bytes a game version may add, and the largest map archive.
    pub max_game_bytes: u64,
    pub max_map_bytes: u64,
    /// Game versions kept (the least recently asked for go first).
    pub keep_games: usize,
    /// Maps kept (the least recently asked for go first).
    pub keep_maps: usize,
    /// Fetch BAR's current test version (`byar:test`) every `prefetch_minutes`; 0: never.
    pub prefetch_minutes: u64,
    pub downloads_at_once: usize,
    /// Game versions: BAR's test versions at most this many builds older than its current one.
    pub recent_test_builds: u32,
}

impl Default for Config {
    fn default() -> Self {
        Self {
            listen: SocketAddr::from(([127, 0, 0, 1], 8095)),
            unix_socket: None,
            origins: Vec::new(),
            hosts: Vec::new(),
            allow_loopback: false,
            trusted_proxies: Vec::new(),
            lobby: LobbyConfig::default(),
            game: GameConfig::default(),
            content: ContentConfig::default(),
        }
    }
}

impl Default for LobbyConfig {
    fn default() -> Self {
        Self {
            host: "server4.beyondallreason.info".into(),
            port: 8200,
            max_per_ip: 3,
            max_total: 200,
            connects_per_ip_per_minute: 10,
            connects_per_second: 5,
            up_bytes_per_second: 512,
            up_burst_bytes: 8192,
            up_lines_per_minute: 30,
            up_burst_lines: 10,
            idle_seconds: 300,
        }
    }
}

impl Default for GameConfig {
    fn default() -> Self {
        Self {
            allow_cidrs: Vec::new(),
            deny_cidrs: Vec::new(),
            announced_ttl_seconds: 24 * 3600,
            allow_private: false,
            max_per_ip: 2,
            max_total: 100,
            max_datagram: 2048,
            datagrams_per_second: 400,
            bytes_per_second: 256 * 1024,
            idle_seconds: 120,
        }
    }
}

impl Default for ContentConfig {
    fn default() -> Self {
        Self {
            endpoint: String::new(),
            bucket: String::new(),
            region: "auto".into(),
            rapid_repo: "https://repos-cdn.beyondallreason.dev/byar".into(),
            file_finder: "https://files-cdn.beyondallreason.dev/find".into(),
            mirror_hosts: vec!["files-cdn.beyondallreason.dev".into()],
            games_per_day: 8,
            maps_per_day: 40,
            games_per_ip_per_day: 2,
            maps_per_ip_per_day: 8,
            finder_lookups_per_hour: 120,
            requests_per_ip_per_hour: 10,
            max_game_bytes: 8 << 30,
            max_map_bytes: 512 << 20,
            keep_games: 4,
            keep_maps: 300,
            prefetch_minutes: 60,
            downloads_at_once: 4,
            recent_test_builds: 300,
        }
    }
}

/// R2 credentials, from the environment only.
#[derive(Clone)]
pub struct Credentials {
    pub key_id: String,
    pub secret: String,
}

impl std::fmt::Debug for Credentials {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Credentials(..)")
    }
}

/// The variables that override the file.
pub type Env = dyn Fn(&str) -> Option<String>;

impl Config {
    /// The file's settings (none: the defaults), then the environment's overrides.
    pub fn load(text: Option<&str>, env: &Env) -> Result<Self, String> {
        let mut config: Config = match text {
            Some(text) => toml::from_str(text).map_err(|e| format!("config: {e}"))?,
            None => Config::default(),
        };
        config.apply_env(env)?;
        Ok(config)
    }

    fn apply_env(&mut self, env: &Env) -> Result<(), String> {
        if let Some(v) = env("BAR_RELAY_LISTEN") {
            self.listen = v.parse().map_err(|_| format!("BAR_RELAY_LISTEN: {v}"))?;
        }
        if let Some(v) = env("BAR_RELAY_ORIGINS") {
            self.origins = list(&v);
        }
        if let Some(v) = env("BAR_RELAY_HOSTS") {
            self.hosts = list(&v);
        }
        if let Some(v) = env("BAR_RELAY_TRUSTED_PROXIES") {
            self.trusted_proxies = list(&v)
                .iter()
                .map(|p| {
                    p.parse()
                        .map_err(|_| format!("BAR_RELAY_TRUSTED_PROXIES: {p}"))
                })
                .collect::<Result<_, _>>()?;
        }
        if let Some(v) = env("BAR_RELAY_R2_ENDPOINT") {
            self.content.endpoint = v;
        }
        if let Some(v) = env("BAR_RELAY_R2_BUCKET") {
            self.content.bucket = v;
        }
        Ok(())
    }

    /// Why the settings cannot run, if they cannot.
    pub fn problem(&self) -> Option<String> {
        if self.origins.is_empty() && !self.allow_loopback {
            return Some("no origins: no page could use the relay".into());
        }
        if self.hosts.is_empty() && !self.allow_loopback {
            return Some("no hosts: every request would be refused".into());
        }
        self.origins
            .iter()
            .find(|o| !is_origin(o))
            .map(|o| format!("not an origin (scheme://host[:port]): {o}"))
    }
}

/// The R2 credentials in the environment, if both are there.
pub fn credentials(env: &Env) -> Option<Credentials> {
    Some(Credentials {
        key_id: env("R2_ACCESS_KEY_ID").filter(|v| !v.is_empty())?,
        secret: env("R2_SECRET_ACCESS_KEY").filter(|v| !v.is_empty())?,
    })
}

fn list(value: &str) -> Vec<String> {
    value
        .split(',')
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(String::from)
        .collect()
}

fn is_origin(value: &str) -> bool {
    url::Url::parse(value).is_ok_and(|u| {
        matches!(u.scheme(), "http" | "https")
            && u.host().is_some()
            && u.path() == "/"
            && !value.ends_with('/')
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    fn env(vars: &[(&str, &str)]) -> impl Fn(&str) -> Option<String> {
        let map: HashMap<String, String> = vars
            .iter()
            .map(|(k, v)| (k.to_string(), v.to_string()))
            .collect();
        move |k| map.get(k).cloned()
    }

    #[test]
    fn defaults_without_a_file() {
        let config = Config::load(None, &env(&[])).unwrap();
        assert_eq!(config.lobby.port, 8200);
        assert_eq!(config.listen.to_string(), "127.0.0.1:8095");
    }

    #[test]
    fn file_then_environment() {
        let text = "origins = [\"https://a.example\"]\n[game]\nmax_per_ip = 5\n";
        let config = Config::load(
            Some(text),
            &env(&[("BAR_RELAY_HOSTS", "relay.example, other.example")]),
        )
        .unwrap();
        assert_eq!(config.origins, ["https://a.example"]);
        assert_eq!(config.hosts, ["relay.example", "other.example"]);
        assert_eq!(config.game.max_per_ip, 5);
    }

    #[test]
    fn unknown_keys_are_refused() {
        assert!(Config::load(Some("orgins = []"), &env(&[])).is_err());
    }

    #[test]
    fn a_relay_nobody_may_use_is_a_problem() {
        let config = Config::load(None, &env(&[])).unwrap();
        assert!(config.problem().is_some());
    }

    #[test]
    fn origins_have_no_path() {
        let text = "origins = [\"https://a.example/\"]\nhosts = [\"r\"]";
        let config = Config::load(Some(text), &env(&[])).unwrap();
        assert!(config.problem().unwrap().contains("not an origin"));
    }

    #[test]
    fn credentials_need_both_values() {
        assert!(credentials(&env(&[("R2_ACCESS_KEY_ID", "k")])).is_none());
        let both = env(&[("R2_ACCESS_KEY_ID", "k"), ("R2_SECRET_ACCESS_KEY", "s")]);
        assert_eq!(
            format!("{:?}", credentials(&both).unwrap()),
            "Credentials(..)"
        );
    }
}
