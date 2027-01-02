//! V1 LookupMap accessors. Step 2 reads and writes only the V1 prefixes.

use borsh::{BorshDeserialize, BorshSerialize};
use near_sdk::AccountId;
use near_sdk::env;

use crate::state::models::{
    DataEntry, DataEntryV1, GroupSponsorAccount, GroupSponsorAccountV1, GroupSponsorDefault,
    GroupSponsorDefaultV1, SharedStoragePool, SharedStoragePoolV1, SocialPlatform,
};
use crate::storage::key::V1_DISCRIMINANT;
use crate::storage::{
    PREFIX_V1_DATA_ENTRY, PREFIX_V1_GROUP_SPONSOR_DEFAULTS, PREFIX_V1_GROUP_SPONSOR_QUOTAS,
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

pub(crate) fn encode_v1<T: BorshSerialize>(value: &T, what: &str) -> Vec<u8> {
    let encoded = borsh::to_vec(value)
        .unwrap_or_else(|_| env::panic_str(&format!("Failed to encode {what}")));
    if encoded.first() != Some(&V1_DISCRIMINANT) {
        env::panic_str("V1 envelope discriminant mismatch");
    }
    encoded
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
        None
    }

    pub(crate) fn user_storage_insert(&mut self, account_id: AccountId, storage: Storage) {
        self.user_storage
            .insert(account_id, StorageV1::from(storage));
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
        None
    }

    pub(crate) fn shared_pool_insert(&mut self, pool_id: AccountId, pool: SharedStoragePool) {
        self.shared_storage_pools
            .insert(pool_id, SharedStoragePoolV1::from(pool));
    }

    pub(crate) fn shared_pool_remove(&mut self, pool_id: &AccountId) {
        self.shared_storage_pools.remove(pool_id);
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
        None
    }

    pub(crate) fn group_sponsor_quota_insert(
        &mut self,
        quota_key: String,
        quota: GroupSponsorAccount,
    ) {
        self.group_sponsor_quotas
            .insert(quota_key, GroupSponsorAccountV1::from(quota));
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
        None
    }

    pub(crate) fn group_sponsor_default_insert(
        &mut self,
        group_id: String,
        policy: GroupSponsorDefault,
    ) {
        self.group_sponsor_defaults
            .insert(group_id, GroupSponsorDefaultV1::from(policy));
    }

    /// Read a V1 `DataEntry`. Missing V1 keys are absent.
    pub(crate) fn read_data_entry_raw(&self, raw_key: &str) -> Option<DataEntry> {
        let v1_key = data_entry_v1_key(raw_key.as_bytes());
        if env::storage_has_key(&v1_key) {
            let bytes = env::storage_read(&v1_key)
                .unwrap_or_else(|| env::panic_str("V1 DataEntry key disappeared"));
            return Some(decode_v1_fail_loud::<DataEntryV1>(&bytes, "DataEntry V1").into_inner());
        }
        None
    }

    /// Write a V1 `DataEntry`. Call inside StorageTracker.
    pub(crate) fn write_data_entry_raw(&mut self, raw_key: &str, entry: &DataEntry) {
        let v1_key = data_entry_v1_key(raw_key.as_bytes());
        let encoded = encode_v1(&DataEntryV1::V1(entry.clone()), "DataEntry V1");
        env::storage_write(&v1_key, &encoded);
    }

    /// Remove a V1 `DataEntry` entirely. Call inside StorageTracker.
    pub(crate) fn remove_data_entry_raw(&mut self, raw_key: &str) -> bool {
        let v1_key = data_entry_v1_key(raw_key.as_bytes());
        env::storage_remove(&v1_key)
    }
}
