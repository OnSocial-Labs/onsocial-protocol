//! Temporary Step 1 batch migrator. Uses raw storage only so LookupMap caches
//! stay untouched. Destination-wins: a present V1 key is kept and the legacy
//! source is removed.

use near_sdk::env;
use near_sdk_macros::NearSchema;

use crate::constants::{MIGRATE_LEGACY_KEYS_MAX_BATCH, STATE_STORAGE_KEY, WNEAR_STORAGE_KEY};
use crate::state::maps::{
    data_entry_v1_key, decode_legacy_fail_loud, decode_v1_fail_loud, encode_v1,
};
use crate::state::models::{
    DataEntry, DataEntryV1, GroupSponsorAccount, GroupSponsorAccountV1, GroupSponsorDefault,
    GroupSponsorDefaultV1, SharedStoragePool, SharedStoragePoolV1,
};
use crate::storage::{
    PREFIX_GROUP_POOL_USAGE, PREFIX_KEY_INDEX, PREFIX_LEGACY_GROUP_SPONSOR_DEFAULTS,
    PREFIX_LEGACY_GROUP_SPONSOR_QUOTAS, PREFIX_LEGACY_SHARED_STORAGE_POOLS,
    PREFIX_LEGACY_USER_STORAGE, PREFIX_V1_DATA_ENTRY, PREFIX_V1_GROUP_SPONSOR_DEFAULTS,
    PREFIX_V1_GROUP_SPONSOR_QUOTAS, PREFIX_V1_SHARED_STORAGE_POOLS, PREFIX_V1_USER_STORAGE,
    Storage, StorageV1,
};

/// JSON args for the temporary batch migrator.
#[derive(NearSchema, near_sdk::serde::Serialize, near_sdk::serde::Deserialize, Clone, Debug)]
#[serde(crate = "near_sdk::serde")]
#[abi(json)]
pub struct MigrateLegacyKeysArgs {
    /// Raw storage keys encoded as standard base64.
    pub keys: Vec<near_sdk::json_types::Base64VecU8>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum LegacyKeyClass {
    SharedStoragePool,
    UserStorage,
    GroupSponsorQuota,
    GroupSponsorDefault,
    DataEntry,
}

pub(crate) fn classify_legacy_key(key: &[u8]) -> Result<LegacyKeyClass, &'static str> {
    if key == STATE_STORAGE_KEY {
        return Err("STATE is not migratable");
    }
    if key == WNEAR_STORAGE_KEY {
        return Err("wNEAR key is not migratable");
    }
    if key.is_empty() {
        return Err("empty key is not migratable");
    }

    match key[0] {
        PREFIX_GROUP_POOL_USAGE => return Err("group_pool_usage is not migratable"),
        PREFIX_KEY_INDEX => return Err("key_index is not migratable"),
        PREFIX_V1_SHARED_STORAGE_POOLS
        | PREFIX_V1_USER_STORAGE
        | PREFIX_V1_GROUP_SPONSOR_QUOTAS
        | PREFIX_V1_GROUP_SPONSOR_DEFAULTS
        | PREFIX_V1_DATA_ENTRY => return Err("V1 destination prefix is not a migratable source"),
        PREFIX_LEGACY_SHARED_STORAGE_POOLS => return Ok(LegacyKeyClass::SharedStoragePool),
        PREFIX_LEGACY_USER_STORAGE => return Ok(LegacyKeyClass::UserStorage),
        PREFIX_LEGACY_GROUP_SPONSOR_QUOTAS => return Ok(LegacyKeyClass::GroupSponsorQuota),
        PREFIX_LEGACY_GROUP_SPONSOR_DEFAULTS => return Ok(LegacyKeyClass::GroupSponsorDefault),
        _ => {}
    }

    match std::str::from_utf8(key) {
        Ok(text) if text.contains('/') => Ok(LegacyKeyClass::DataEntry),
        _ => Err("key is not on the Step 1 migrator allowlist"),
    }
}

fn destination_key(class: LegacyKeyClass, source: &[u8]) -> Vec<u8> {
    match class {
        LegacyKeyClass::SharedStoragePool => {
            let mut dest = source.to_vec();
            dest[0] = PREFIX_V1_SHARED_STORAGE_POOLS;
            dest
        }
        LegacyKeyClass::UserStorage => {
            let mut dest = source.to_vec();
            dest[0] = PREFIX_V1_USER_STORAGE;
            dest
        }
        LegacyKeyClass::GroupSponsorQuota => {
            let mut dest = source.to_vec();
            dest[0] = PREFIX_V1_GROUP_SPONSOR_QUOTAS;
            dest
        }
        LegacyKeyClass::GroupSponsorDefault => {
            let mut dest = source.to_vec();
            dest[0] = PREFIX_V1_GROUP_SPONSOR_DEFAULTS;
            dest
        }
        LegacyKeyClass::DataEntry => data_entry_v1_key(source),
    }
}

fn wrap_legacy_value(class: LegacyKeyClass, bytes: &[u8]) -> Vec<u8> {
    match class {
        LegacyKeyClass::SharedStoragePool => {
            let pool = decode_legacy_fail_loud::<SharedStoragePool>(bytes, "shared_storage_pools");
            encode_v1(&SharedStoragePoolV1::V1(pool), "shared_storage_pools V1")
        }
        LegacyKeyClass::UserStorage => {
            let storage = decode_legacy_fail_loud::<Storage>(bytes, "user_storage");
            encode_v1(&StorageV1::V1(storage), "user_storage V1")
        }
        LegacyKeyClass::GroupSponsorQuota => {
            let quota =
                decode_legacy_fail_loud::<GroupSponsorAccount>(bytes, "group_sponsor_quotas");
            encode_v1(&GroupSponsorAccountV1::V1(quota), "group_sponsor_quotas V1")
        }
        LegacyKeyClass::GroupSponsorDefault => {
            let policy =
                decode_legacy_fail_loud::<GroupSponsorDefault>(bytes, "group_sponsor_defaults");
            encode_v1(
                &GroupSponsorDefaultV1::V1(policy),
                "group_sponsor_defaults V1",
            )
        }
        LegacyKeyClass::DataEntry => {
            let entry = decode_legacy_fail_loud::<DataEntry>(bytes, "DataEntry");
            encode_v1(&DataEntryV1::V1(entry), "DataEntry V1")
        }
    }
}

fn assert_v1_destination(class: LegacyKeyClass, bytes: &[u8]) {
    match class {
        LegacyKeyClass::SharedStoragePool => {
            let _ = decode_v1_fail_loud::<SharedStoragePoolV1>(bytes, "shared_storage_pools V1");
        }
        LegacyKeyClass::UserStorage => {
            let _ = decode_v1_fail_loud::<StorageV1>(bytes, "user_storage V1");
        }
        LegacyKeyClass::GroupSponsorQuota => {
            let _ = decode_v1_fail_loud::<GroupSponsorAccountV1>(bytes, "group_sponsor_quotas V1");
        }
        LegacyKeyClass::GroupSponsorDefault => {
            let _ =
                decode_v1_fail_loud::<GroupSponsorDefaultV1>(bytes, "group_sponsor_defaults V1");
        }
        LegacyKeyClass::DataEntry => {
            let _ = decode_v1_fail_loud::<DataEntryV1>(bytes, "DataEntry V1");
        }
    }
}

/// Migrate one allowlisted source key. Returns true when a source key was removed
/// or a destination already existed (idempotent retry).
pub(crate) fn migrate_one_legacy_key(source: &[u8]) -> bool {
    let class = classify_legacy_key(source).unwrap_or_else(|msg| env::panic_str(msg));
    let dest = destination_key(class, source);

    if env::storage_has_key(&dest) {
        let dest_bytes = env::storage_read(&dest)
            .unwrap_or_else(|| env::panic_str("V1 destination key disappeared"));
        assert_v1_destination(class, &dest_bytes);
        if env::storage_has_key(source) {
            env::storage_remove(source);
        }
        return true;
    }

    let Some(legacy_bytes) = env::storage_read(source) else {
        // Already migrated on a previous retry.
        return false;
    };

    let encoded = wrap_legacy_value(class, &legacy_bytes);
    env::storage_write(&dest, &encoded);
    env::storage_remove(source);
    true
}

pub(crate) fn migrate_legacy_key_batch(keys: &[Vec<u8>]) -> u32 {
    if keys.len() as u32 > MIGRATE_LEGACY_KEYS_MAX_BATCH {
        env::panic_str("migrate_legacy_keys batch exceeds the 32-key limit");
    }
    let mut migrated = 0u32;
    for key in keys {
        if migrate_one_legacy_key(key) {
            migrated = migrated.saturating_add(1);
        }
    }
    migrated
}

pub(crate) fn decode_keys(keys: &[near_sdk::json_types::Base64VecU8]) -> Vec<Vec<u8>> {
    keys.iter().map(|item| item.0.clone()).collect()
}
