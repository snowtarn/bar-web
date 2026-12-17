// Where /game may send datagrams: a game server BAR's lobby announced (a battle's host address
// and port, seen on a relayed lobby connection, for a day after its last announcement) or an
// address in a configured range. Never an address in a denied range (the relay host's own
// addresses), nor one that is not on the public internet (this machine, its networks, multicast,
// documentation ranges, IPv6 that carries IPv4 through a translator), nor a port below 1024,
// unless `allow_private` (local development against a game server on this machine); the denied
// ranges hold even then.

use std::collections::HashMap;
use std::net::{IpAddr, Ipv4Addr, Ipv6Addr, SocketAddr};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use ipnet::IpNet;

#[derive(Debug)]
pub struct Endpoints {
    ttl: Duration,
    ranges: Vec<IpNet>,
    denied: Vec<IpNet>,
    allow_private: bool,
    announced: Mutex<HashMap<SocketAddr, Instant>>,
}

impl Endpoints {
    pub fn new(ttl: Duration, ranges: Vec<IpNet>, denied: Vec<IpNet>, allow_private: bool) -> Self {
        Self {
            ttl,
            ranges,
            denied,
            allow_private,
            announced: Mutex::new(HashMap::new()),
        }
    }

    fn reachable(&self, addr: SocketAddr) -> bool {
        let ip = addr.ip().to_canonical();
        !self.denied.iter().any(|r| r.contains(&ip)) && (self.allow_private || is_public(addr))
    }

    pub fn announce(&self, addr: SocketAddr, now: Instant) {
        if !self.reachable(addr) {
            return;
        }
        let mut announced = self.announced.lock().unwrap();
        announced.insert(addr, now);
        if announced.len() > 50_000 {
            let ttl = self.ttl;
            announced.retain(|_, at| now.saturating_duration_since(*at) < ttl);
        }
    }

    pub fn allowed(&self, addr: SocketAddr, now: Instant) -> bool {
        if !self.reachable(addr) {
            return false;
        }
        if self.ranges.iter().any(|r| r.contains(&addr.ip())) {
            return true;
        }
        let announced = self.announced.lock().unwrap();
        announced
            .get(&addr)
            .is_some_and(|at| now.saturating_duration_since(*at) < self.ttl)
    }

    /// How many announced servers are held (for /health).
    pub fn known(&self) -> usize {
        self.announced.lock().unwrap().len()
    }
}

/// Whether datagrams may go to `addr` at all: a public address and a port of 1024 or more.
pub fn is_public(addr: SocketAddr) -> bool {
    addr.port() >= 1024
        && match addr.ip() {
            IpAddr::V4(v4) => is_public_v4(v4),
            IpAddr::V6(v6) => match v6.to_ipv4_mapped() {
                Some(v4) => is_public_v4(v4),
                None => is_public_v6(v6),
            },
        }
}

fn is_public_v4(ip: Ipv4Addr) -> bool {
    let [a, b, ..] = ip.octets();
    !(ip.is_unspecified()
        || ip.is_loopback()
        || ip.is_private()
        || ip.is_link_local()
        || ip.is_multicast()
        || ip.is_broadcast()
        || ip.is_documentation()
        || a == 0
        || a >= 240
        || (a == 100 && (64..128).contains(&b)) // shared address space (CGNAT)
        || (a == 198 && (18..20).contains(&b)) // benchmarking
        || (a == 192 && b == 0 && ip.octets()[2] == 0)) // IETF protocol assignments
}

fn is_public_v6(ip: Ipv6Addr) -> bool {
    let s = ip.segments();
    !(ip.is_unspecified()
        || ip.is_loopback()
        || ip.is_multicast()
        || (s[0] & 0xfe00) == 0xfc00 // unique local
        || (s[0] & 0xffc0) == 0xfe80 // link local
        || (s[0] == 0x2001 && s[1] == 0x0db8) // documentation
        || s[..6] == [0; 6] // IPv4-compatible
        || (s[0] == 0x64 && s[1] == 0xff9b) // NAT64 (64:ff9b::/96, 64:ff9b:1::/48)
        || s[0] == 0x2002 // 6to4
        || (s[0] == 0x2001 && s[1] == 0) // Teredo
        || (s[0] == 0x100 && s[1..4] == [0; 3])) // discard only
}

#[cfg(test)]
mod tests {
    use super::*;

    fn addr(s: &str) -> SocketAddr {
        s.parse().unwrap()
    }

    #[test]
    fn announced_servers_for_a_while() {
        let t0 = Instant::now();
        let e = Endpoints::new(Duration::from_secs(60), vec![], vec![], false);
        assert!(!e.allowed(addr("185.175.59.176:53206"), t0));
        e.announce(addr("185.175.59.176:53206"), t0);
        assert!(e.allowed(addr("185.175.59.176:53206"), t0));
        assert!(!e.allowed(addr("185.175.59.176:53207"), t0));
        assert!(!e.allowed(addr("185.175.59.176:53206"), t0 + Duration::from_secs(61)));
    }

    #[test]
    fn configured_ranges() {
        let e = Endpoints::new(
            Duration::from_secs(60),
            vec!["45.45.216.0/24".parse().unwrap()],
            vec![],
            false,
        );
        assert!(e.allowed(addr("45.45.216.125:53201"), Instant::now()));
        assert!(!e.allowed(addr("45.45.217.1:53201"), Instant::now()));
    }

    #[test]
    fn never_private_or_low_ports() {
        let t0 = Instant::now();
        let e = Endpoints::new(
            Duration::from_secs(60),
            vec!["0.0.0.0/0".parse().unwrap()],
            vec![],
            false,
        );
        for bad in [
            "127.0.0.1:53200",
            "10.0.0.1:53200",
            "192.168.1.1:53200",
            "169.254.169.254:8080",
            "100.64.0.1:53200",
            "224.0.0.1:53200",
            "0.0.0.0:53200",
            "8.8.8.8:53",
            "[::1]:53200",
            "[fd00::1]:53200",
            "[::ffff:127.0.0.1]:53200",
            "[::127.0.0.1]:53200",
            "[::10.0.0.1]:53200",
            "[64:ff9b::7f00:1]:53200",
            "[64:ff9b:1::a00:1]:53200",
            "[2002:7f00:1::1]:53200",
            "[2001:0:4136:e378::1]:53200",
            "[100::1]:53200",
        ] {
            e.announce(addr(bad), t0);
            assert!(!e.allowed(addr(bad), t0), "{bad}");
        }
        assert!(e.allowed(addr("8.8.8.8:53200"), t0));
    }

    #[test]
    fn denied_ranges_hold_even_for_announced_or_private_servers() {
        let t0 = Instant::now();
        let denied = vec![
            "203.0.113.7/32".parse().unwrap(),
            "127.0.0.0/8".parse().unwrap(),
        ];
        let e = Endpoints::new(Duration::from_secs(60), vec![], denied, true);
        for bad in [
            "203.0.113.7:53200",
            "[::ffff:203.0.113.7]:53200",
            "127.0.0.1:53200",
        ] {
            e.announce(addr(bad), t0);
            assert!(!e.allowed(addr(bad), t0), "{bad}");
        }
        e.announce(addr("203.0.113.8:53200"), t0);
        assert!(e.allowed(addr("203.0.113.8:53200"), t0));
    }

    #[test]
    fn private_servers_for_local_development() {
        let t0 = Instant::now();
        let e = Endpoints::new(Duration::from_secs(60), vec![], vec![], true);
        e.announce(addr("127.0.0.1:53200"), t0);
        assert!(e.allowed(addr("127.0.0.1:53200"), t0));
    }
}
