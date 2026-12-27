use crate::state::models::SocialPlatform;
use near_sdk::json_types::U64;
use near_sdk::serde_json::Value;

#[derive(
    near_sdk_macros::NearSchema, near_sdk::serde::Serialize, near_sdk::serde::Deserialize, Clone,
)]
#[serde(crate = "near_sdk::serde")]
pub struct KeyEntry {
    pub key: String,
    pub block_height: U64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub value: Option<Value>,
}

impl SocialPlatform {
    #[inline(always)]
    pub fn key_index_insert(&mut self, full_path: &str, block_height: u64) {
        self.key_index.insert(full_path.to_string(), block_height);
    }

    #[inline(always)]
    pub fn key_index_remove(&mut self, full_path: &str) {
        self.key_index.remove(&full_path.to_string());
    }

    /// Prefix scan with cursor-based pagination. Returns keys in lexicographic order.
    /// When `with_values` is true, resolves stored values via the data layer.
    pub fn list_keys(
        &self,
        prefix: &str,
        from_key: Option<&str>,
        limit: u32,
        with_values: bool,
    ) -> Vec<KeyEntry> {
        let limit = limit.min(50) as usize;
        if limit == 0 {
            return vec![];
        }

        let end = prefix_upper_bound(prefix);

        let pairs: Vec<(String, u64)> = match from_key {
            Some(cursor) => {
                let start = cursor.to_string();
                match &end {
                    Some(end) => self
                        .key_index
                        .range(start..end.clone())
                        .filter(|(k, _)| k.as_str() != cursor)
                        .take(limit)
                        .map(|(k, v)| (k.clone(), *v))
                        .collect(),
                    None => self
                        .key_index
                        .range(start..)
                        .filter(|(k, _)| k.starts_with(prefix) && k.as_str() != cursor)
                        .take(limit)
                        .map(|(k, v)| (k.clone(), *v))
                        .collect(),
                }
            }
            None => {
                let start = prefix.to_string();
                match &end {
                    Some(end) => self
                        .key_index
                        .range(start..end.clone())
                        .take(limit)
                        .map(|(k, v)| (k.clone(), *v))
                        .collect(),
                    None => self
                        .key_index
                        .range(start..)
                        .take_while(|(k, _)| k.starts_with(prefix))
                        .take(limit)
                        .map(|(k, v)| (k.clone(), *v))
                        .collect(),
                }
            }
        };

        pairs
            .into_iter()
            .map(|(key, bh)| {
                let value = if with_values {
                    self.resolve_value(&key)
                } else {
                    None
                };
                KeyEntry {
                    key,
                    block_height: U64(bh),
                    value,
                }
            })
            .collect()
    }

    /// Resolve the stored JSON value for a full key path.
    fn resolve_value(&self, full_path: &str) -> Option<Value> {
        let entry = self.get_entry(full_path)?;
        match entry.value {
            crate::state::models::DataValue::Value(bytes) => {
                near_sdk::serde_json::from_slice(&bytes).ok()
            }
            crate::state::models::DataValue::Deleted(_) => None,
        }
    }

    /// Live account and key grants for `owner`. Expired grants are omitted.
    pub fn list_grants(
        &self,
        owner: &str,
        from_key: Option<&str>,
        limit: u32,
    ) -> Vec<crate::GrantView> {
        let limit = limit.min(50) as usize;
        if limit == 0 {
            return vec![];
        }

        let now = near_sdk::env::block_timestamp();
        // Lexicographic prefix order so `from_key` pagination is stable.
        let prefixes = [
            format!("{owner}/key_permissions/"),
            format!("{owner}/permissions/"),
        ];
        let mut out = Vec::new();

        for prefix in prefixes {
            if let Some(cursor) = from_key
                && !cursor.starts_with(&prefix)
                && prefix.as_str() < cursor
            {
                continue;
            }
            let start = from_key
                .filter(|cursor| cursor.starts_with(&prefix))
                .unwrap_or(prefix.as_str())
                .to_string();
            for (key, _) in self.key_index.range(start..) {
                if !key.starts_with(&prefix) {
                    break;
                }
                if key.ends_with("#quota") {
                    continue;
                }
                if Some(key.as_str()) == from_key {
                    continue;
                }
                if let Some(view) = self.grant_view_from_key(owner, key, now) {
                    out.push(view);
                    if out.len() >= limit {
                        return out;
                    }
                }
            }
        }
        out
    }

    fn grant_view_from_key(&self, owner: &str, key: &str, now: u64) -> Option<crate::GrantView> {
        let value = self.storage_get_string(key)?;
        let (level, expires_at) =
            crate::domain::groups::permissions::kv::types::parse_permission_value(&value)?;
        if expires_at != 0 && expires_at <= now {
            return None;
        }

        let account_prefix = format!("{owner}/permissions/");
        let key_prefix = format!("{owner}/key_permissions/");
        let (grantee, public_key, path) = if let Some(rest) = key.strip_prefix(&account_prefix) {
            let (grantee, sub) = rest.split_once('/').unwrap_or((rest, ""));
            let path = if sub.is_empty() {
                owner.to_string()
            } else {
                format!("{owner}/{sub}")
            };
            (grantee.parse().ok(), None, path)
        } else if let Some(rest) = key.strip_prefix(&key_prefix) {
            let (pk, sub) = rest.split_once('/').unwrap_or((rest, ""));
            let path = if sub.is_empty() {
                owner.to_string()
            } else {
                format!("{owner}/{sub}")
            };
            (None, Some(pk.to_string()), path)
        } else {
            return None;
        };

        let quota = self.read_grant_quota(key);
        Some(crate::GrantView {
            key: key.to_string(),
            grantee,
            public_key,
            path,
            level: level.as_u8(),
            expires_at: near_sdk::json_types::U64(expires_at),
            byte_cap: quota.map(|(cap, _)| near_sdk::json_types::U64(cap)),
            bytes_used: quota.map(|(_, used)| near_sdk::json_types::U64(used)),
        })
    }

    /// Count keys matching prefix. Scans up to 1000 keys to bound gas.
    pub fn count_keys(&self, prefix: &str) -> u32 {
        let end = prefix_upper_bound(prefix);
        let start = prefix.to_string();
        let max_scan = 1000;

        let count = match &end {
            Some(end) => self
                .key_index
                .range(start..end.clone())
                .take(max_scan)
                .count(),
            None => self
                .key_index
                .range(start..)
                .take_while(|(k, _)| k.starts_with(prefix))
                .take(max_scan)
                .count(),
        };
        count as u32
    }
}

/// Increment last byte of prefix to create exclusive upper bound for range scan.
fn prefix_upper_bound(prefix: &str) -> Option<String> {
    if prefix.is_empty() {
        return None;
    }
    let mut bytes = prefix.as_bytes().to_vec();
    while let Some(last) = bytes.last_mut() {
        if *last < 0xFF {
            *last += 1;
            return String::from_utf8(bytes).ok();
        }
        bytes.pop();
    }
    None
}
