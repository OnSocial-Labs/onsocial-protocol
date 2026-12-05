//! Per-account and per-key limit for relayed delegates.
//!
//! The buckets live in this process only. Each relayer instance has its own window.

use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum RateLimitReason {
    Account,
    Key,
}

struct Bucket {
    hits: VecDeque<Instant>,
    touched: Instant,
}

pub struct DelegateRateLimit {
    max_per_window: u32,
    window: Duration,
    /// Hard cap on live buckets so the map cannot grow without bound.
    max_buckets: usize,
    hits: Mutex<HashMap<String, Bucket>>,
}

impl DelegateRateLimit {
    pub fn new(max_per_window: u32, window: Duration) -> Self {
        Self::with_cap(max_per_window, window, 10_000)
    }

    pub fn with_cap(max_per_window: u32, window: Duration, max_buckets: usize) -> Self {
        Self {
            max_per_window: max_per_window.max(1),
            window,
            max_buckets: max_buckets.max(1),
            hits: Mutex::new(HashMap::new()),
        }
    }

    /// Record one relay for this account and this public key.
    /// Either bucket over the window refuses the call.
    pub fn try_acquire(&self, account: &str, public_key: &str) -> Result<(), RateLimitReason> {
        let mut hits = self.hits.lock().expect("rate limit lock");
        let now = Instant::now();
        let account_bucket = format!("account:{account}");
        let key_bucket = format!("key:{public_key}");
        if !Self::within_limit(&mut hits, &account_bucket, now, self) {
            return Err(RateLimitReason::Account);
        }
        if !Self::within_limit(&mut hits, &key_bucket, now, self) {
            return Err(RateLimitReason::Key);
        }
        Self::record(&mut hits, &account_bucket, now, self.max_buckets);
        Self::record(&mut hits, &key_bucket, now, self.max_buckets);
        Ok(())
    }

    pub fn bucket_count(&self) -> usize {
        self.hits.lock().expect("rate limit lock").len()
    }

    fn within_limit(
        hits: &mut HashMap<String, Bucket>,
        bucket: &str,
        now: Instant,
        limit: &Self,
    ) -> bool {
        let Some(entry) = hits.get_mut(bucket) else {
            return true;
        };
        while entry
            .hits
            .front()
            .is_some_and(|at| now.duration_since(*at) >= limit.window)
        {
            entry.hits.pop_front();
        }
        if entry.hits.is_empty() {
            hits.remove(bucket);
            return true;
        }
        entry.touched = now;
        entry.hits.len() < limit.max_per_window as usize
    }

    fn record(hits: &mut HashMap<String, Bucket>, bucket: &str, now: Instant, max_buckets: usize) {
        if !hits.contains_key(bucket) {
            while hits.len() >= max_buckets {
                let victim = hits
                    .iter()
                    .min_by_key(|(_, entry)| entry.touched)
                    .map(|(key, _)| key.clone());
                let Some(victim) = victim else {
                    break;
                };
                if victim == bucket {
                    break;
                }
                hits.remove(&victim);
            }
        }
        let entry = hits.entry(bucket.to_string()).or_insert_with(|| Bucket {
            hits: VecDeque::new(),
            touched: now,
        });
        entry.hits.push_back(now);
        entry.touched = now;
    }
}

/// Short-lived cache of `view_access_key` results. Per process, capped.
pub struct AccessKeyCache {
    ttl: Duration,
    max_entries: usize,
    entries: Mutex<VecDeque<AccessKeyEntry>>,
}

struct AccessKeyEntry {
    key: String,
    present: bool,
    at: Instant,
}

impl AccessKeyCache {
    pub fn new(ttl: Duration, max_entries: usize) -> Self {
        Self {
            ttl,
            max_entries: max_entries.max(1),
            entries: Mutex::new(VecDeque::new()),
        }
    }

    pub fn get(&self, key: &str) -> Option<bool> {
        let mut entries = self.entries.lock().expect("access key cache");
        let now = Instant::now();
        entries.retain(|entry| now.duration_since(entry.at) < self.ttl);
        if let Some(index) = entries.iter().position(|entry| entry.key == key) {
            let entry = entries.remove(index).expect("index exists");
            let present = entry.present;
            entries.push_back(entry);
            return Some(present);
        }
        None
    }

    pub fn insert(&self, key: String, present: bool) {
        let mut entries = self.entries.lock().expect("access key cache");
        if let Some(index) = entries.iter().position(|entry| entry.key == key) {
            entries.remove(index);
        }
        while entries.len() >= self.max_entries {
            entries.pop_front();
        }
        entries.push_back(AccessKeyEntry {
            key,
            present,
            at: Instant::now(),
        });
    }

    pub fn len(&self) -> usize {
        self.entries.lock().expect("access key cache").len()
    }

    pub fn is_empty(&self) -> bool {
        self.len() == 0
    }
}

pub fn access_key_is_missing(message: &str) -> bool {
    let lower = message.to_ascii_lowercase();
    lower.contains("does not exist")
        || lower.contains("unknown access key")
        || lower.contains("access key not found")
        || lower.contains("keynotfound")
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

    #[test]
    fn drops_empty_buckets_after_the_window() {
        let limit = DelegateRateLimit::with_cap(2, Duration::from_millis(0), 10);
        assert!(limit.try_acquire("alice.near", "ed25519:a").is_ok());
        assert!(limit.try_acquire("alice.near", "ed25519:a").is_ok());
        assert!(
            limit.try_acquire("alice.near", "ed25519:a").is_ok(),
            "expired hits are dropped instead of counting toward the cap"
        );
    }

    #[test]
    fn caps_buckets_by_evicting_the_least_recent() {
        let limit = DelegateRateLimit::with_cap(1, Duration::from_secs(60), 2);
        assert!(limit.try_acquire("alice.near", "ed25519:a").is_ok());
        assert_eq!(limit.bucket_count(), 2);
        assert!(limit.try_acquire("bob.near", "ed25519:b").is_ok());
        assert!(limit.bucket_count() <= 2);
        assert!(limit.try_acquire("alice.near", "ed25519:a").is_ok());
    }

    #[test]
    fn access_key_cache_evicts_and_rejects_a_missing_key() {
        let cache = AccessKeyCache::new(Duration::from_secs(30), 1);
        cache.insert("alice:ed25519:a".into(), true);
        cache.insert("bob:ed25519:b".into(), false);
        assert_eq!(cache.len(), 1);
        assert_eq!(cache.get("alice:ed25519:a"), None);
        assert_eq!(cache.get("bob:ed25519:b"), Some(false));
        assert!(access_key_is_missing(
            "Access key ed25519:missing does not exist while viewing"
        ));
        assert!(!access_key_is_missing("timeout talking to rpc"));
    }
}
