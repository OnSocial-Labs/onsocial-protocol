//! Per-account and per-key limit for relayed delegates.

use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RateLimitReason {
    Account,
    Key,
}

pub struct DelegateRateLimit {
    max_per_window: u32,
    window: Duration,
    hits: Mutex<HashMap<String, VecDeque<Instant>>>,
}

impl DelegateRateLimit {
    pub fn new(max_per_window: u32, window: Duration) -> Self {
        Self {
            max_per_window: max_per_window.max(1),
            window,
            hits: Mutex::new(HashMap::new()),
        }
    }

    /// Record one relay for this account and this public key.
    /// Either bucket over the window refuses the call.
    pub fn try_acquire(&self, account: &str, public_key: &str) -> Result<(), RateLimitReason> {
        let mut hits = self.hits.lock().expect("rate limit lock");
        let now = Instant::now();
        if !Self::within_limit(&mut hits, &format!("account:{account}"), now, self) {
            return Err(RateLimitReason::Account);
        }
        if !Self::within_limit(&mut hits, &format!("key:{public_key}"), now, self) {
            return Err(RateLimitReason::Key);
        }
        Self::record(&mut hits, &format!("account:{account}"), now);
        Self::record(&mut hits, &format!("key:{public_key}"), now);
        Ok(())
    }

    fn within_limit(
        hits: &mut HashMap<String, VecDeque<Instant>>,
        bucket: &str,
        now: Instant,
        limit: &Self,
    ) -> bool {
        let queue = hits.entry(bucket.to_string()).or_default();
        while queue
            .front()
            .is_some_and(|at| now.duration_since(*at) >= limit.window)
        {
            queue.pop_front();
        }
        queue.len() < limit.max_per_window as usize
    }

    fn record(hits: &mut HashMap<String, VecDeque<Instant>>, bucket: &str, now: Instant) {
        hits.entry(bucket.to_string()).or_default().push_back(now);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn limits_each_account_and_each_key() {
        let limit = DelegateRateLimit::new(2, Duration::from_secs(60));
        assert!(limit.try_acquire("alice.near", "ed25519:a").is_ok());
        assert!(limit.try_acquire("alice.near", "ed25519:a").is_ok());
        assert_eq!(
            limit.try_acquire("alice.near", "ed25519:b"),
            Err(RateLimitReason::Account)
        );
        assert!(limit.try_acquire("bob.near", "ed25519:c").is_ok());
        assert_eq!(
            limit.try_acquire("carol.near", "ed25519:a"),
            Err(RateLimitReason::Key)
        );
    }
}
