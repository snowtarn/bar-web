// Refusals are logged at most `per_second` a second (any client can cause any number of them),
// each logged one with how many went unlogged before it; what a client sent is logged cut short.

use std::sync::Mutex;
use std::time::Instant;

use crate::net::limits::TokenBucket;

/// The most characters of a client's text (an Origin, a path) a log line keeps.
const SHOWN: usize = 100;

#[derive(Debug)]
pub struct Refusals(Mutex<(TokenBucket, u64)>);

impl Refusals {
    pub fn new(per_second: u32, now: Instant) -> Self {
        let rate = f64::from(per_second);
        Self(Mutex::new((TokenBucket::new(rate, rate, now), 0)))
    }

    /// Whether to log a refusal now, with the count of those not logged since the last.
    pub fn log(&self, now: Instant) -> Option<u64> {
        let mut guard = self.0.lock().unwrap();
        let (bucket, unlogged) = &mut *guard;
        if !bucket.take(1.0, now) {
            *unlogged += 1;
            return None;
        }
        Some(std::mem::take(unlogged))
    }
}

/// A client's text as logged: at most `SHOWN` characters.
pub fn shown(text: &str) -> &str {
    text.char_indices()
        .nth(SHOWN)
        .map_or(text, |(end, _)| &text[..end])
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn refusals_beyond_the_rate_are_counted_not_logged() {
        let t0 = Instant::now();
        let refusals = Refusals::new(2, t0);
        assert_eq!(refusals.log(t0), Some(0));
        assert_eq!(refusals.log(t0), Some(0));
        assert_eq!(refusals.log(t0), None);
        assert_eq!(refusals.log(t0), None);
        assert_eq!(refusals.log(t0 + Duration::from_secs(1)), Some(2));
    }

    #[test]
    fn long_text_is_cut() {
        assert_eq!(shown("https://a.example"), "https://a.example");
        assert_eq!(shown(&"é".repeat(5000)).chars().count(), SHOWN);
    }
}
