//! Per-account and per-key limit for relayed delegates.
//!
//! The buckets live in this process only. Each relayer instance has its own window.
//! Key buckets and the access-key cache store a fixed SHA-256 fingerprint of the
//! public key. An `ml-dsa-65:` key string is about 2.7 KB; keeping that text in
//! every bucket would be tens of megabytes at the bucket cap and would make each
//! cache comparison scan the whole key.

use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;
use std::time::{Duration, Instant};

/// Hex length of [`public_key_fingerprint`]. SHA-256 is 32 bytes.
pub const PUBLIC_KEY_FINGERPRINT_LEN: usize = 64;

/// SHA-256 of the canonical public-key string (`ed25519:` / `ml-dsa-65:`), hex encoded.
///
/// The same key always maps to the same fingerprint. Two different keys map to
/// different fingerprints for every key this relayer will see.
pub fn public_key_fingerprint(public_key: &str) -> String {
    let digest = near_primitives::hash::CryptoHash::hash_bytes(public_key.as_bytes());
    hex_encode(digest.as_bytes())
}

/// Cache identity for one account and one public key. The account stays in the
/// clear (at most 64 bytes). The key is the fingerprint from [`public_key_fingerprint`].
pub fn access_key_cache_key(account: &str, public_key: &str) -> String {
    format!("{account}:{}", public_key_fingerprint(public_key))
}

fn hex_encode(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        out.push(HEX[usize::from(byte >> 4)] as char);
        out.push(HEX[usize::from(byte & 0x0f)] as char);
    }
    out
}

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
        let key_bucket = format!("key:{}", public_key_fingerprint(public_key));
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

    /// Longest map key currently stored. Key buckets are `key:` plus the fingerprint.
    #[cfg(test)]
    pub(crate) fn max_stored_key_len(&self) -> usize {
        self.hits
            .lock()
            .expect("rate limit lock")
            .keys()
            .map(String::len)
            .max()
            .unwrap_or(0)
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
        let key = public_key_fingerprint(key);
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
        let key = public_key_fingerprint(&key);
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

    /// Longest stored cache key. Entries keep the fingerprint, not the lookup string.
    #[cfg(test)]
    pub(crate) fn max_stored_key_len(&self) -> usize {
        self.entries
            .lock()
            .expect("access key cache")
            .iter()
            .map(|entry| entry.key.len())
            .max()
            .unwrap_or(0)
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

    fn ml_dsa_public_key(seed: &str) -> String {
        use near_crypto::{KeyType, SecretKey};
        let key = SecretKey::from_seed(KeyType::MLDSA65, seed)
            .public_key()
            .to_string();
        assert!(
            key.starts_with("ml-dsa-65:"),
            "expected an ml-dsa-65 public key, got {} bytes",
            key.len()
        );
        assert!(
            key.len() > 2_500,
            "ml-dsa-65 public key string should be ~2.7 KB, got {}",
            key.len()
        );
        key
    }

    #[test]
    fn ml_dsa_65_keys_stay_isolated_and_bounded() {
        let key_a = ml_dsa_public_key("limit-a");
        let key_b = ml_dsa_public_key("limit-b");
        assert_ne!(key_a, key_b);
        assert_eq!(
            public_key_fingerprint(&key_a).len(),
            PUBLIC_KEY_FINGERPRINT_LEN
        );
        assert_eq!(
            public_key_fingerprint(&key_a),
            public_key_fingerprint(&key_a)
        );
        assert_ne!(
            public_key_fingerprint(&key_a),
            public_key_fingerprint(&key_b)
        );
        assert!(public_key_fingerprint(&key_a)
            .chars()
            .all(|ch| ch.is_ascii_hexdigit()));

        let limit = DelegateRateLimit::with_cap(1, Duration::from_secs(60), 10);
        assert!(limit.try_acquire("alice.near", &key_a).is_ok());
        assert_eq!(
            limit.try_acquire("bob.near", &key_a),
            Err(RateLimitReason::Key),
            "the same ML-DSA key shares one key bucket across accounts"
        );
        assert!(limit.try_acquire("bob.near", &key_b).is_ok());
        assert_eq!(
            limit.try_acquire("alice.near", &key_b),
            Err(RateLimitReason::Account),
            "alice's account bucket is unchanged by fingerprinting"
        );

        let ed25519 = near_crypto::SecretKey::from_seed(near_crypto::KeyType::ED25519, "limit-a")
            .public_key()
            .to_string();
        assert!(
            limit.try_acquire("carol.near", &ed25519).is_ok(),
            "an ed25519 key does not share a bucket with an ML-DSA key"
        );
        assert_eq!(
            limit.max_stored_key_len(),
            "key:".len() + PUBLIC_KEY_FINGERPRINT_LEN
        );
        assert!(limit.max_stored_key_len() < key_a.len());
    }

    #[test]
    fn ml_dsa_65_cache_keeps_account_isolation_and_evicts() {
        let key_a = ml_dsa_public_key("cache-a");
        let key_b = ml_dsa_public_key("cache-b");
        let alice = access_key_cache_key("alice.near", &key_a);
        let bob_same = access_key_cache_key("bob.near", &key_a);
        let bob_other = access_key_cache_key("bob.near", &key_b);
        assert!(alice.len() < 200, "cache lookup must not embed the raw key");
        assert!(!alice.contains("ml-dsa-65:"));
        assert_ne!(alice, bob_same);

        let cache = AccessKeyCache::new(Duration::from_secs(30), 2);
        cache.insert(alice.clone(), true);
        cache.insert(bob_same.clone(), false);
        assert_eq!(cache.get(&alice), Some(true));
        assert_eq!(cache.get(&bob_same), Some(false));
        assert_eq!(cache.get(&bob_other), None);
        assert_eq!(cache.max_stored_key_len(), PUBLIC_KEY_FINGERPRINT_LEN);

        cache.insert(key_a.clone(), true);
        assert_eq!(
            cache.get(&key_a),
            Some(true),
            "a raw ML-DSA key string still hits after the cache fingerprints it"
        );
        assert_eq!(cache.max_stored_key_len(), PUBLIC_KEY_FINGERPRINT_LEN);

        let capped = AccessKeyCache::new(Duration::from_secs(30), 1);
        capped.insert(alice.clone(), true);
        capped.insert(bob_other.clone(), false);
        assert_eq!(capped.len(), 1);
        assert_eq!(capped.get(&alice), None);
        assert_eq!(capped.get(&bob_other), Some(false));
        assert_eq!(capped.max_stored_key_len(), PUBLIC_KEY_FINGERPRINT_LEN);
    }
}
