// A day's budget of fetches of one kind: so many in all, and a share of them per client address
// (an IPv6 address counts as its /64), so that one address cannot spend the day's budget.

use std::collections::{HashMap, VecDeque};
use std::net::IpAddr;
use std::time::{Duration, Instant};

use crate::net::limits::limit_key;

const DAY: Duration = Duration::from_secs(86_400);

#[derive(Debug)]
pub struct DayBudget {
    per_day: usize,
    per_client: usize,
    all: VecDeque<Instant>,
    by_client: HashMap<IpAddr, VecDeque<Instant>>,
}

impl DayBudget {
    pub fn new(per_day: usize, per_client: usize) -> Self {
        Self {
            per_day,
            per_client,
            all: VecDeque::new(),
            by_client: HashMap::new(),
        }
    }

    /// Counts one fetch for `client` if the last day's allow it; else why not.
    pub fn spend(&mut self, client: IpAddr, now: Instant) -> Result<(), &'static str> {
        self.forget_before(now);
        let client = limit_key(client);
        let mine = self.by_client.get(&client).map_or(0, VecDeque::len);
        if self.all.len() >= self.per_day {
            return Err("the day's budget of fetches is spent");
        }
        if mine >= self.per_client {
            return Err("this address's share of the day's fetches is spent");
        }
        self.all.push_back(now);
        self.by_client.entry(client).or_default().push_back(now);
        Ok(())
    }

    // Forgets fetches older than a day; an address with none left goes (at most `per_day` stay).
    fn forget_before(&mut self, now: Instant) {
        let old = |t: &Instant| now.saturating_duration_since(*t) > DAY;
        while self.all.front().is_some_and(old) {
            self.all.pop_front();
        }
        self.by_client.retain(|_, times| {
            while times.front().is_some_and(old) {
                times.pop_front();
            }
            !times.is_empty()
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ip(last: u8) -> IpAddr {
        IpAddr::from([192, 0, 2, last])
    }

    #[test]
    fn a_share_per_address_within_the_days_budget() {
        let t0 = Instant::now();
        let mut budget = DayBudget::new(3, 2);
        assert!(budget.spend(ip(1), t0).is_ok() && budget.spend(ip(1), t0).is_ok());
        assert!(budget.spend(ip(1), t0).unwrap_err().contains("share"));
        assert!(budget.spend(ip(2), t0).is_ok());
        assert!(
            budget
                .spend(ip(3), t0)
                .unwrap_err()
                .contains("day's budget")
        );
    }

    #[test]
    fn fetches_count_for_a_day() {
        let t0 = Instant::now();
        let mut budget = DayBudget::new(1, 1);
        budget.spend(ip(1), t0).unwrap();
        assert!(budget.spend(ip(1), t0 + DAY).is_err());
        assert!(
            budget
                .spend(ip(1), t0 + DAY + Duration::from_secs(1))
                .is_ok()
        );
        assert_eq!(budget.by_client.len(), 1);
    }
}
