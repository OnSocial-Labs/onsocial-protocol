//! Dual-read accessors for Step 1 V1 LookupMaps.
//!
//! Reads prefer the V1 destination key. If that key is absent, the legacy
//! prefix is loaded with raw `env::storage_read`. Writes store V1 and remove
//! the legacy source key. A present V1 key never falls back to legacy bytes.

use borsh::{BorshDeserialize, BorshSerialize};
use near_sdk::AccountId;
use near_sdk::env;
use near_sdk::store::LookupMap;

use crate::state::models::{
    DataEntry, DataEntryV1, GroupSponsorAccount, GroupSponsorAccountV1, GroupSponsorDefault,
    GroupSponsorDefaultV1, SharedStoragePool, SharedStoragePoolV1, SocialPlatform,
};
use crate::storage::key::V1_DISCRIMINANT;
use crate::storage::{
    PREFIX_LEGACY_GROUP_SPONSOR_DEFAULTS, PREFIX_LEGACY_GROUP_SPONSOR_QUOTAS,
    PREFIX_LEGACY_SHARED_STORAGE_POOLS, PREFIX_LEGACY_USER_STORAGE, PREFIX_V1_DATA_ENTRY,
    PREFIX_V1_GROUP_SPONSOR_DEFAULTS, PREFIX_V1_GROUP_SPONSOR_QUOTAS,
    PREFIX_V1_SHARED_STORAGE_POOLS, PREFIX_V1_USER_STORAGE, Storage, StorageV1,
};

pub(crate) fn map_storage_key<K: BorshSerialize>(prefix: u8, key: &K) -> Vec<u8> {
    let mut out = Vec::with_capacity(1 + 64);
    out.push(prefix);
    key.serialize(&mut out)
        .unwrap_or_else(|_| env::panic_str("Failed to serialize storage key"));
    out
}

pub(crate) fn data_entry_v1_key(raw_key: &[u8]) -> Vec<u8> {
    let mut out = Vec::with_capacity(1 + raw_key.len());
    out.push(PREFIX_V1_DATA_ENTRY);
    out.extend_from_slice(raw_key);
    out
}

pub(crate) fn decode_v1_fail_loud<T: BorshDeserialize>(bytes: &[u8], what: &str) -> T {
    borsh::from_slice::<T>(bytes)
        .unwrap_or_else(|_| env::panic_str(&format!("Failed to decode {what}")))
}

pub(crate) fn decode_legacy_fail_loud<T: BorshDeserialize>(bytes: &[u8], what: &str) -> T {
    borsh::from_slice::<T>(bytes)
        .unwrap_or_else(|_| env::panic_str(&format!("Failed to decode legacy {what}")))
}

pub(crate) fn encode_v1<T: BorshSerialize>(value: &T, what: &str) -> Vec<u8> {
    let encoded = borsh::to_vec(value)
        .unwrap_or_else(|_| env::panic_str(&format!("Failed to encode {what}")));
    if encoded.first() != Some(&V1_DISCRIMINANT) {
        env::panic_str("V1 envelope discriminant mismatch");
    }
    encoded
}

fn read_legacy_or_none<T: BorshDeserialize>(legacy_key: &[u8], what: &str) -> Option<T> {
    env::storage_read(legacy_key).map(|bytes| decode_legacy_fail_loud::<T>(&bytes, what))
}

fn write_v1_and_drop_legacy<K, V>(map: &mut LookupMap<K, V>, key: K, value: V, legacy_key: &[u8])
where
    K: BorshSerialize + Ord + Clone,
    V: BorshSerialize + BorshDeserialize,
{
    let had_legacy = env::storage_has_key(legacy_key);
    map.insert(key, value);
    if had_legacy {
        // Callers that measure storage must migrate the legacy record to V1
        // and flush it before opening a StorageTracker window. This write
        // path still drops the legacy key so a later read cannot revive it.
        env::storage_remove(legacy_key);
    }
}

fn v1_user_storage_present(map: &LookupMap<AccountId, StorageV1>, account_id: &AccountId) -> bool {
    map.get(account_id).is_some()
        || env::storage_has_key(&map_storage_key(PREFIX_V1_USER_STORAGE, account_id))
}

fn v1_shared_pool_present(
    map: &LookupMap<AccountId, SharedStoragePoolV1>,
    pool_id: &AccountId,
) -> bool {
    map.get(pool_id).is_some()
        || env::storage_has_key(&map_storage_key(PREFIX_V1_SHARED_STORAGE_POOLS, pool_id))
}

impl SocialPlatform {
    pub(crate) fn user_storage_get(&self, account_id: &AccountId) -> Option<Storage> {
        if let Some(v1) = self.user_storage.get(account_id) {
            return Some(v1.clone().into_inner());
        }
        let v1_key = map_storage_key(PREFIX_V1_USER_STORAGE, account_id);
        if env::storage_has_key(&v1_key) {
            let bytes = env::storage_read(&v1_key)
                .unwrap_or_else(|| env::panic_str("V1 user_storage key disappeared"));
            return Some(decode_v1_fail_loud::<StorageV1>(&bytes, "user_storage V1").into_inner());
        }
        let legacy_key = map_storage_key(PREFIX_LEGACY_USER_STORAGE, account_id);
        read_legacy_or_none::<Storage>(&legacy_key, "user_storage")
    }

    pub(crate) fn user_storage_insert(&mut self, account_id: AccountId, storage: Storage) {
        let legacy_key = map_storage_key(PREFIX_LEGACY_USER_STORAGE, &account_id);
        write_v1_and_drop_legacy(
            &mut self.user_storage,
            account_id,
            StorageV1::from(storage),
            &legacy_key,
        );
    }

    pub(crate) fn shared_pool_get(&self, pool_id: &AccountId) -> Option<SharedStoragePool> {
        if let Some(v1) = self.shared_storage_pools.get(pool_id) {
            return Some(v1.clone().into_inner());
        }
        let v1_key = map_storage_key(PREFIX_V1_SHARED_STORAGE_POOLS, pool_id);
        if env::storage_has_key(&v1_key) {
            let bytes = env::storage_read(&v1_key)
                .unwrap_or_else(|| env::panic_str("V1 shared_storage_pools key disappeared"));
            return Some(
                decode_v1_fail_loud::<SharedStoragePoolV1>(&bytes, "shared_storage_pools V1")
                    .into_inner(),
            );
        }
        let legacy_key = map_storage_key(PREFIX_LEGACY_SHARED_STORAGE_POOLS, pool_id);
        read_legacy_or_none::<SharedStoragePool>(&legacy_key, "shared_storage_pools")
    }

    pub(crate) fn shared_pool_insert(&mut self, pool_id: AccountId, pool: SharedStoragePool) {
        let legacy_key = map_storage_key(PREFIX_LEGACY_SHARED_STORAGE_POOLS, &pool_id);
        write_v1_and_drop_legacy(
            &mut self.shared_storage_pools,
            pool_id,
            SharedStoragePoolV1::from(pool),
            &legacy_key,
        );
    }

    pub(crate) fn group_sponsor_quota_get(&self, quota_key: &str) -> Option<GroupSponsorAccount> {
        let key = quota_key.to_string();
        if let Some(v1) = self.group_sponsor_quotas.get(&key) {
            return Some(v1.clone().into_inner());
        }
        let v1_storage_key = map_storage_key(PREFIX_V1_GROUP_SPONSOR_QUOTAS, &key);
        if env::storage_has_key(&v1_storage_key) {
            let bytes = env::storage_read(&v1_storage_key)
                .unwrap_or_else(|| env::panic_str("V1 group_sponsor_quotas key disappeared"));
            return Some(
                decode_v1_fail_loud::<GroupSponsorAccountV1>(&bytes, "group_sponsor_quotas V1")
                    .into_inner(),
            );
        }
        let legacy_key = map_storage_key(PREFIX_LEGACY_GROUP_SPONSOR_QUOTAS, &key);
        read_legacy_or_none::<GroupSponsorAccount>(&legacy_key, "group_sponsor_quotas")
    }

    pub(crate) fn group_sponsor_quota_insert(
        &mut self,
        quota_key: String,
        quota: GroupSponsorAccount,
    ) {
        let legacy_key = map_storage_key(PREFIX_LEGACY_GROUP_SPONSOR_QUOTAS, &quota_key);
        write_v1_and_drop_legacy(
            &mut self.group_sponsor_quotas,
            quota_key,
            GroupSponsorAccountV1::from(quota),
            &legacy_key,
        );
    }

    pub(crate) fn group_sponsor_default_get(&self, group_id: &str) -> Option<GroupSponsorDefault> {
        let key = group_id.to_string();
        if let Some(v1) = self.group_sponsor_defaults.get(&key) {
            return Some(v1.clone().into_inner());
        }
        let v1_storage_key = map_storage_key(PREFIX_V1_GROUP_SPONSOR_DEFAULTS, &key);
        if env::storage_has_key(&v1_storage_key) {
            let bytes = env::storage_read(&v1_storage_key)
                .unwrap_or_else(|| env::panic_str("V1 group_sponsor_defaults key disappeared"));
            return Some(
                decode_v1_fail_loud::<GroupSponsorDefaultV1>(&bytes, "group_sponsor_defaults V1")
                    .into_inner(),
            );
        }
        let legacy_key = map_storage_key(PREFIX_LEGACY_GROUP_SPONSOR_DEFAULTS, &key);
        read_legacy_or_none::<GroupSponsorDefault>(&legacy_key, "group_sponsor_defaults")
    }

    pub(crate) fn group_sponsor_default_insert(
        &mut self,
        group_id: String,
        policy: GroupSponsorDefault,
    ) {
        let legacy_key = map_storage_key(PREFIX_LEGACY_GROUP_SPONSOR_DEFAULTS, &group_id);
        write_v1_and_drop_legacy(
            &mut self.group_sponsor_defaults,
            group_id,
            GroupSponsorDefaultV1::from(policy),
            &legacy_key,
        );
    }

    /// Dual-read a `DataEntry`. If the V1 destination exists, decode V1 only.
    pub(crate) fn read_data_entry_raw(&self, raw_key: &str) -> Option<DataEntry> {
        let v1_key = data_entry_v1_key(raw_key.as_bytes());
        if env::storage_has_key(&v1_key) {
            let bytes = env::storage_read(&v1_key)
                .unwrap_or_else(|| env::panic_str("V1 DataEntry key disappeared"));
            return Some(decode_v1_fail_loud::<DataEntryV1>(&bytes, "DataEntry V1").into_inner());
        }
        env::storage_read(raw_key.as_bytes())
            .map(|bytes| decode_legacy_fail_loud::<DataEntry>(&bytes, "DataEntry"))
    }

    /// Write a V1 `DataEntry` and remove the legacy raw key. Call inside StorageTracker.
    pub(crate) fn write_data_entry_raw(&mut self, raw_key: &str, entry: &DataEntry) {
        let v1_key = data_entry_v1_key(raw_key.as_bytes());
        let encoded = encode_v1(&DataEntryV1::V1(entry.clone()), "DataEntry V1");
        env::storage_write(&v1_key, &encoded);
        env::storage_remove(raw_key.as_bytes());
    }

    /// Move a legacy user-storage record to V1 and flush it before measurement.
    pub(crate) fn ensure_user_storage_v1(&mut self, account_id: &AccountId) {
        if v1_user_storage_present(&self.user_storage, account_id) {
            return;
        }
        let legacy_key = map_storage_key(PREFIX_LEGACY_USER_STORAGE, account_id);
        let Some(storage) = read_legacy_or_none::<Storage>(&legacy_key, "user_storage") else {
            return;
        };
        self.user_storage
            .insert(account_id.clone(), StorageV1::from(storage));
        self.user_storage.flush();
        env::storage_remove(&legacy_key);
    }

    /// Move a legacy shared-pool record to V1 and flush it before measurement.
    pub(crate) fn ensure_shared_pool_v1(&mut self, pool_id: &AccountId) {
        if v1_shared_pool_present(&self.shared_storage_pools, pool_id) {
            return;
        }
        let legacy_key = map_storage_key(PREFIX_LEGACY_SHARED_STORAGE_POOLS, pool_id);
        let Some(pool) = read_legacy_or_none::<SharedStoragePool>(&legacy_key, "shared_storage_pools")
        else {
            return;
        };
        self.shared_storage_pools
            .insert(pool_id.clone(), SharedStoragePoolV1::from(pool));
        self.shared_storage_pools.flush();
        env::storage_remove(&legacy_key);
    }

    /// Migrate every pool/user record a tracked write may touch.
    pub(crate) fn ensure_v1_before_track(
        &mut self,
        user_ids: &[&AccountId],
        pool_ids: &[&AccountId],
    ) {
        for account_id in user_ids {
            self.ensure_user_storage_v1(account_id);
        }
        for pool_id in pool_ids {
            self.ensure_shared_pool_v1(pool_id);
        }
    }

    /// Idempotently point the four versioned LookupMaps at the Step 1 prefixes.
    pub(crate) fn rewrite_step1_lookup_prefixes(&mut self) {
        self.shared_storage_pools = LookupMap::new(&[PREFIX_V1_SHARED_STORAGE_POOLS][..]);
        self.user_storage = LookupMap::new(&[PREFIX_V1_USER_STORAGE][..]);
        self.group_sponsor_quotas = LookupMap::new(&[PREFIX_V1_GROUP_SPONSOR_QUOTAS][..]);
        self.group_sponsor_defaults = LookupMap::new(&[PREFIX_V1_GROUP_SPONSOR_DEFAULTS][..]);
    }
}
