//! Explicit storage prefixes. Step 1 uses disjoint V1 prefixes so legacy keys
//! remain readable until the batch migrator (or a V1 write) removes them.

/// Legacy `shared_storage_pools` prefix (`BorshStorageKey` discriminant 0).
pub const PREFIX_LEGACY_SHARED_STORAGE_POOLS: u8 = 0x00;
/// Legacy `user_storage` prefix (`BorshStorageKey` discriminant 1).
pub const PREFIX_LEGACY_USER_STORAGE: u8 = 0x01;
/// `group_pool_usage` prefix. Unchanged in Step 1.
pub const PREFIX_GROUP_POOL_USAGE: u8 = 0x02;
/// Legacy `group_sponsor_quotas` prefix (`BorshStorageKey` discriminant 3).
pub const PREFIX_LEGACY_GROUP_SPONSOR_QUOTAS: u8 = 0x03;
/// Legacy `group_sponsor_defaults` prefix (`BorshStorageKey` discriminant 4).
pub const PREFIX_LEGACY_GROUP_SPONSOR_DEFAULTS: u8 = 0x04;
/// `key_index` prefix. Unchanged in Step 1.
pub const PREFIX_KEY_INDEX: u8 = 0x05;

/// V1 `shared_storage_pools` prefix.
pub const PREFIX_V1_SHARED_STORAGE_POOLS: u8 = 0x10;
/// V1 `user_storage` prefix.
pub const PREFIX_V1_USER_STORAGE: u8 = 0x11;
/// V1 `group_sponsor_quotas` prefix.
pub const PREFIX_V1_GROUP_SPONSOR_QUOTAS: u8 = 0x13;
/// V1 `group_sponsor_defaults` prefix.
pub const PREFIX_V1_GROUP_SPONSOR_DEFAULTS: u8 = 0x14;
/// V1 `DataEntry` prefix. Full key is `0x20` + original raw key.
pub const PREFIX_V1_DATA_ENTRY: u8 = 0x20;

pub const PREFIX_V1_SHARED_STORAGE_POOLS_BYTES: &[u8] = &[PREFIX_V1_SHARED_STORAGE_POOLS];
pub const PREFIX_V1_USER_STORAGE_BYTES: &[u8] = &[PREFIX_V1_USER_STORAGE];
pub const PREFIX_GROUP_POOL_USAGE_BYTES: &[u8] = &[PREFIX_GROUP_POOL_USAGE];
pub const PREFIX_V1_GROUP_SPONSOR_QUOTAS_BYTES: &[u8] = &[PREFIX_V1_GROUP_SPONSOR_QUOTAS];
pub const PREFIX_V1_GROUP_SPONSOR_DEFAULTS_BYTES: &[u8] = &[PREFIX_V1_GROUP_SPONSOR_DEFAULTS];
pub const PREFIX_KEY_INDEX_BYTES: &[u8] = &[PREFIX_KEY_INDEX];

/// Borsh V1 discriminant for the single-variant envelopes.
pub const V1_DISCRIMINANT: u8 = 0x00;
