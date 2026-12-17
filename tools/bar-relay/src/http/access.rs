// Who may use the relay, checked on every request and WebSocket upgrade (bar-net's rules for the
// local bridge, kept): the Origin must be on the allow-list (a request without one is refused),
// and the Host must be one of the relay's names (DNS rebinding). Origin is what a browser
// guarantees; a program can send any Origin, which the per-address limits bound (the relay holds
// no account: such a program reaches only BAR's lobby, BAR's game servers and BAR's content).
// The client's address is the socket's, or, behind a trusted proxy, the last address that proxy
// appended to X-Forwarded-For. On a Unix socket the peer is always the proxy (only it may open the
// socket), so the client's address is X-Forwarded-For's, and a request without one has none.

use std::collections::HashSet;
use std::net::IpAddr;

use axum::extract::connect_info::Connected;
use axum::serve::IncomingStream;
use tokio::net::{TcpListener, UnixListener};

use crate::config::Config;

const LOOPBACK: [&str; 3] = ["localhost", "127.0.0.1", "[::1]"];

/// The other end of a connection: a TCP peer's address, or the reverse proxy on the Unix socket.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Peer {
    Tcp(IpAddr),
    Proxy,
}

impl Connected<IncomingStream<'_, TcpListener>> for Peer {
    fn connect_info(stream: IncomingStream<'_, TcpListener>) -> Self {
        Peer::Tcp(stream.remote_addr().ip())
    }
}

impl Connected<IncomingStream<'_, UnixListener>> for Peer {
    fn connect_info(_: IncomingStream<'_, UnixListener>) -> Self {
        Peer::Proxy
    }
}

#[derive(Debug, Clone)]
pub struct Access {
    origins: HashSet<String>,
    hosts: HashSet<String>,
    loopback: bool,
    trusted_proxies: Vec<IpAddr>,
}

impl Access {
    pub fn new(config: &Config) -> Self {
        Self {
            origins: config.origins.iter().cloned().collect(),
            hosts: config
                .hosts
                .iter()
                .map(|h| h.to_ascii_lowercase())
                .collect(),
            loopback: config.allow_loopback,
            trusted_proxies: config.trusted_proxies.clone(),
        }
    }

    pub fn origin_allowed(&self, origin: Option<&str>) -> bool {
        match origin {
            Some(origin) => {
                self.origins.contains(origin) || (self.loopback && is_loopback_origin(origin))
            }
            None => false,
        }
    }

    pub fn host_allowed(&self, host: Option<&str>) -> bool {
        let Some(name) = host.and_then(host_name) else {
            return false;
        };
        self.hosts.contains(&name) || (self.loopback && LOOPBACK.contains(&name.as_str()))
    }

    /// The client's address: the peer's, or behind a trusted proxy the forwarded one.
    pub fn client_ip(&self, peer: Peer, forwarded_for: Option<&str>) -> Option<IpAddr> {
        match peer {
            Peer::Tcp(ip) if self.trusted_proxies.contains(&ip) => {
                Some(last_forwarded(forwarded_for).unwrap_or(ip))
            }
            Peer::Tcp(ip) => Some(ip),
            Peer::Proxy => last_forwarded(forwarded_for),
        }
    }
}

// The address a proxy appended last to X-Forwarded-For.
fn last_forwarded(forwarded_for: Option<&str>) -> Option<IpAddr> {
    forwarded_for
        .and_then(|list| list.rsplit(',').next())
        .and_then(|last| last.trim().parse().ok())
}

/// The host name of a Host header, lower case, without its port ("[::1]" keeps its brackets).
pub fn host_name(host: &str) -> Option<String> {
    let host = host.trim().to_ascii_lowercase();
    if host.starts_with('[') {
        let end = host.find(']')?;
        let rest = &host[end + 1..];
        return (rest.is_empty() || is_port(rest)).then(|| host[..=end].to_string());
    }
    let name = match host.rsplit_once(':') {
        Some((name, port)) if is_port(&format!(":{port}")) => name,
        Some(_) => return None,
        None => &host,
    };
    (!name.is_empty()).then(|| name.to_string())
}

fn is_port(rest: &str) -> bool {
    rest.strip_prefix(':')
        .is_some_and(|p| !p.is_empty() && p.len() <= 5 && p.bytes().all(|b| b.is_ascii_digit()))
}

fn is_loopback_origin(origin: &str) -> bool {
    url::Url::parse(origin).is_ok_and(|u| {
        matches!(u.scheme(), "http" | "https")
            && u.host_str()
                .is_some_and(|h| LOOPBACK.contains(&h.to_ascii_lowercase().as_str()))
    })
}

/// A client address as the logs keep it: IPv4 to its /24, IPv6 to its /48.
pub fn log_ip(ip: IpAddr) -> String {
    match ip {
        IpAddr::V4(v4) => {
            let [a, b, c, _] = v4.octets();
            format!("{a}.{b}.{c}.0/24")
        }
        IpAddr::V6(v6) => {
            let s = v6.segments();
            format!("{:x}:{:x}:{:x}::/48", s[0], s[1], s[2])
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn access(loopback: bool) -> Access {
        Access::new(&Config {
            origins: vec!["https://bar-dev.example".into()],
            hosts: vec!["relay.example".into()],
            allow_loopback: loopback,
            trusted_proxies: vec!["127.0.0.1".parse().unwrap()],
            ..Config::default()
        })
    }

    #[test]
    fn named_origins_only() {
        let a = access(false);
        assert!(a.origin_allowed(Some("https://bar-dev.example")));
        assert!(!a.origin_allowed(Some("https://evil.example")));
        assert!(!a.origin_allowed(Some("http://bar-dev.example")));
        assert!(!a.origin_allowed(Some("null")));
        assert!(!a.origin_allowed(None));
    }

    #[test]
    fn loopback_origins_only_when_allowed() {
        assert!(!access(false).origin_allowed(Some("http://localhost:8141")));
        assert!(access(true).origin_allowed(Some("http://localhost:8141")));
        assert!(access(true).origin_allowed(Some("http://[::1]:8141")));
        assert!(!access(true).origin_allowed(Some("http://localhost.evil.example")));
    }

    #[test]
    fn host_names_with_or_without_port() {
        let a = access(false);
        assert!(a.host_allowed(Some("relay.example")));
        assert!(a.host_allowed(Some("Relay.Example:443")));
        assert!(!a.host_allowed(Some("rebound.example")));
        assert!(!a.host_allowed(Some("127.0.0.1:8095")));
        assert!(!a.host_allowed(None));
        assert!(access(true).host_allowed(Some("127.0.0.1:8095")));
        assert!(access(true).host_allowed(Some("[::1]:8095")));
    }

    #[test]
    fn malformed_hosts_are_refused() {
        assert_eq!(host_name("relay.example:x"), None);
        assert_eq!(host_name("[::1"), None);
        assert_eq!(host_name(":443"), None);
    }

    #[test]
    fn forwarded_address_only_from_a_trusted_proxy() {
        let a = access(false);
        let proxy: IpAddr = "127.0.0.1".parse().unwrap();
        let other: IpAddr = "203.0.113.9".parse().unwrap();
        let forwarded = Some("198.51.100.1, 192.0.2.7");
        let client: IpAddr = "192.0.2.7".parse().unwrap();
        assert_eq!(a.client_ip(Peer::Tcp(proxy), forwarded), Some(client));
        assert_eq!(a.client_ip(Peer::Tcp(other), forwarded), Some(other));
        assert_eq!(a.client_ip(Peer::Tcp(proxy), Some("garbage")), Some(proxy));
    }

    #[test]
    fn on_the_unix_socket_the_forwarded_address_is_the_client() {
        let a = access(false);
        let forwarded = Some("198.51.100.1, 192.0.2.7");
        let client: IpAddr = "192.0.2.7".parse().unwrap();
        assert_eq!(a.client_ip(Peer::Proxy, forwarded), Some(client));
        assert_eq!(a.client_ip(Peer::Proxy, None), None);
    }

    #[test]
    fn logged_addresses_are_truncated() {
        assert_eq!(log_ip("192.0.2.7".parse().unwrap()), "192.0.2.0/24");
        assert_eq!(
            log_ip("2001:db8:1:2::9".parse().unwrap()),
            "2001:db8:1::/48"
        );
    }
}
