// Limits: a token bucket (bytes or messages per second with a burst), connection slots per
// client address and in total, a rate of events per client address, and a rate in total. A client
// address is limited by its key: an IPv4 address, or an IPv6 address's /64 (one network, which
// holds any number of addresses).

use std::collections::HashMap;
use std::net::{IpAddr, Ipv6Addr};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// The key a client address is limited by.
pub fn limit_key(ip: IpAddr) -> IpAddr {
    match ip.to_canonical() {
        IpAddr::V6(v6) => {
            let s = v6.segments();
            IpAddr::V6(Ipv6Addr::new(s[0], s[1], s[2], s[3], 0, 0, 0, 0))
        }
        v4 => v4,
    }
}

#[derive(Debug, Clone)]
pub struct TokenBucket {
    rate: f64,
    burst: f64,
    tokens: f64,
    last: Instant,
}

impl TokenBucket {
    /// Full at the start: a burst may pass at once.
    pub fn new(rate: f64, burst: f64, now: Instant) -> Self {
        Self {
            rate,
            burst,
            tokens: burst,
            last: now,
        }
    }

    /// Takes `n` tokens if there are that many.
    pub fn take(&mut self, n: f64, now: Instant) -> bool {
        self.refill(now);
        if self.tokens < n {
            return false;
        }
        self.tokens -= n;
        true
    }

    /// Whether `n` tokens are there now (takes none).
    pub fn has(&mut self, n: f64, now: Instant) -> bool {
        self.refill(now);
        self.tokens >= n
    }

    /// Takes `n` tokens, going into debt if needed; how long until the debt is paid.
    pub fn take_or_wait(&mut self, n: f64, now: Instant) -> Duration {
        self.refill(now);
        self.tokens -= n;
        if self.tokens >= 0.0 {
            return Duration::ZERO;
        }
        Duration::try_from_secs_f64(-self.tokens / self.rate).unwrap_or(Duration::MAX)
    }

    fn refill(&mut self, now: Instant) {
        let seconds = now.saturating_duration_since(self.last).as_secs_f64();
        self.last = now;
        self.tokens = (self.tokens + seconds * self.rate).min(self.burst);
    }
}

/// Connection slots: at most `per_ip` for one client address, `total` in all.
#[derive(Debug)]
pub struct Slots {
    per_ip: usize,
    total: usize,
    held: Mutex<HashMap<IpAddr, usize>>,
}

/// One held slot, given back when dropped.
#[derive(Debug)]
pub struct Slot {
    slots: Arc<Slots>,
    ip: IpAddr,
}

impl Slots {
    pub fn new(per_ip: usize, total: usize) -> Arc<Self> {
        Arc::new(Self {
            per_ip,
            total,
            held: Mutex::new(HashMap::new()),
        })
    }

    pub fn acquire(self: &Arc<Self>, ip: IpAddr) -> Option<Slot> {
        let ip = limit_key(ip);
        let mut held = self.held.lock().unwrap();
        let in_all: usize = held.values().sum();
        let mine = held.entry(ip).or_insert(0);
        if *mine >= self.per_ip || in_all >= self.total {
            if *mine == 0 {
                held.remove(&ip);
            }
            return None;
        }
        *mine += 1;
        Some(Slot {
            slots: Arc::clone(self),
            ip,
        })
    }

    pub fn in_use(&self) -> usize {
        self.held.lock().unwrap().values().sum()
    }
}

impl Drop for Slot {
    fn drop(&mut self) {
        let mut held = self.slots.held.lock().unwrap();
        if let Some(n) = held.get_mut(&self.ip) {
            *n -= 1;
            if *n == 0 {
                held.remove(&self.ip);
            }
        }
    }
}

/// Events per client address: `count` per `period`, as a bucket that refills over the period.
#[derive(Debug)]
pub struct RequestRate {
    rate: f64,
    burst: f64,
    buckets: Mutex<Buckets>,
}

/// The buckets by address, swept of full ones (a new one is full) when they reach `sweep_at`.
#[derive(Debug)]
struct Buckets {
    by_ip: HashMap<IpAddr, TokenBucket>,
    sweep_at: usize,
}

const SWEEP_FROM: usize = 10_000;

impl RequestRate {
    pub fn new(count: u32, period: Duration) -> Self {
        let burst = f64::from(count);
        Self {
            rate: burst / period.as_secs_f64(),
            burst,
            buckets: Mutex::new(Buckets {
                by_ip: HashMap::new(),
                sweep_at: SWEEP_FROM,
            }),
        }
    }

    pub fn allow(&self, ip: IpAddr, now: Instant) -> bool {
        let mut buckets = self.buckets.lock().unwrap();
        if buckets.by_ip.len() >= buckets.sweep_at {
            self.sweep(&mut buckets, now);
        }
        buckets
            .by_ip
            .entry(limit_key(ip))
            .or_insert_with(|| TokenBucket::new(self.rate, self.burst, now))
            .take(1.0, now)
    }

    // The next sweep waits until the map has doubled: a sweep costs a constant per request.
    fn sweep(&self, buckets: &mut Buckets, now: Instant) {
        buckets.by_ip.retain(|_, b| !b.has(self.burst, now));
        buckets.sweep_at = (buckets.by_ip.len() * 2).max(SWEEP_FROM);
    }

    #[cfg(test)]
    fn tracked(&self) -> usize {
        self.buckets.lock().unwrap().by_ip.len()
    }
}

/// Events in all: `per_second`, with a second's burst.
#[derive(Debug)]
pub struct TotalRate(Mutex<TokenBucket>);

impl TotalRate {
    pub fn new(per_second: u32, now: Instant) -> Self {
        let rate = f64::from(per_second);
        Self(Mutex::new(TokenBucket::new(rate, rate, now)))
    }

    pub fn allow(&self, now: Instant) -> bool {
        self.0.lock().unwrap().take(1.0, now)
    }
}

/// New connections: a rate per client address and one in all.
#[derive(Debug)]
pub struct ConnectRate {
    pub per_ip: RequestRate,
    pub total: TotalRate,
}

impl ConnectRate {
    pub fn allow(&self, ip: IpAddr, now: Instant) -> bool {
        self.per_ip.allow(ip, now) && self.total.allow(now)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ip(last: u8) -> IpAddr {
        IpAddr::from([192, 0, 2, last])
    }

    #[test]
    fn bucket_allows_its_burst_then_its_rate() {
        let t0 = Instant::now();
        let mut b = TokenBucket::new(10.0, 3.0, t0);
        assert!(b.take(1.0, t0) && b.take(1.0, t0) && b.take(1.0, t0));
        assert!(!b.take(1.0, t0));
        assert!(b.take(1.0, t0 + Duration::from_millis(100)));
    }

    #[test]
    fn bucket_debt_is_a_wait() {
        let t0 = Instant::now();
        let mut b = TokenBucket::new(100.0, 100.0, t0);
        assert_eq!(b.take_or_wait(100.0, t0), Duration::ZERO);
        assert_eq!(b.take_or_wait(50.0, t0), Duration::from_millis(500));
    }

    #[test]
    fn slots_per_address_and_in_total() {
        let slots = Slots::new(2, 3);
        let a1 = slots.acquire(ip(1)).unwrap();
        let _a2 = slots.acquire(ip(1)).unwrap();
        assert!(slots.acquire(ip(1)).is_none());
        let _b1 = slots.acquire(ip(2)).unwrap();
        assert!(slots.acquire(ip(3)).is_none());
        drop(a1);
        assert!(slots.acquire(ip(3)).is_some());
    }

    #[test]
    fn slots_come_back_when_dropped() {
        let slots = Slots::new(1, 10);
        drop(slots.acquire(ip(1)));
        assert_eq!(slots.in_use(), 0);
        assert!(slots.acquire(ip(1)).is_some());
    }

    #[test]
    fn bucket_without_a_rate_waits_forever() {
        let t0 = Instant::now();
        let mut b = TokenBucket::new(0.0, 1.0, t0);
        assert_eq!(b.take_or_wait(2.0, t0), Duration::MAX);
    }

    #[test]
    fn connects_per_address_and_in_all() {
        let t0 = Instant::now();
        let rate = ConnectRate {
            per_ip: RequestRate::new(2, Duration::from_secs(60)),
            total: TotalRate::new(3, t0),
        };
        assert!(rate.allow(ip(1), t0) && rate.allow(ip(1), t0));
        assert!(!rate.allow(ip(1), t0));
        assert!(rate.allow(ip(2), t0));
        assert!(!rate.allow(ip(3), t0));
        assert!(rate.allow(ip(3), t0 + Duration::from_secs(1)));
        assert!(rate.allow(ip(1), t0 + Duration::from_secs(30)));
    }

    fn v6(s: &str) -> IpAddr {
        s.parse().unwrap()
    }

    #[test]
    fn ipv6_is_limited_by_its_64() {
        assert_eq!(limit_key(v6("2001:db8:1:2::9")), v6("2001:db8:1:2::"));
        assert_eq!(limit_key(v6("::ffff:192.0.2.7")), ip(7));
        let slots = Slots::new(1, 10);
        let _a = slots.acquire(v6("2001:db8:1:2::9")).unwrap();
        assert!(slots.acquire(v6("2001:db8:1:2:ffff::1")).is_none());
        assert!(slots.acquire(v6("2001:db8:1:3::1")).is_some());
        let rate = RequestRate::new(1, Duration::from_secs(60));
        let t0 = Instant::now();
        assert!(rate.allow(v6("2001:db8:1:2::9"), t0));
        assert!(!rate.allow(v6("2001:db8:1:2::a"), t0));
    }

    #[test]
    fn full_buckets_are_swept_once_the_map_is_large() {
        let t0 = Instant::now();
        let rate = RequestRate::new(1, Duration::from_secs(60));
        for i in 0..SWEEP_FROM as u32 {
            rate.allow(IpAddr::from(i.to_be_bytes()), t0);
        }
        assert_eq!(rate.tracked(), SWEEP_FROM);
        rate.allow(ip(1), t0 + Duration::from_secs(60));
        assert_eq!(rate.tracked(), 1);
    }

    #[test]
    fn request_rate_per_address() {
        let t0 = Instant::now();
        let rate = RequestRate::new(2, Duration::from_secs(3600));
        assert!(rate.allow(ip(1), t0) && rate.allow(ip(1), t0));
        assert!(!rate.allow(ip(1), t0));
        assert!(rate.allow(ip(2), t0));
        assert!(rate.allow(ip(1), t0 + Duration::from_secs(1800)));
    }
}
