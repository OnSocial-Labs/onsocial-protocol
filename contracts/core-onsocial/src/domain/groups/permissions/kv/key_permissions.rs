use near_sdk::{AccountId, CurveType, PublicKey, env};

use crate::errors::SocialError;
use crate::events::{EventBatch, EventBuilder};
use crate::state::models::SocialPlatform;

use super::types::{NONE, PermissionGrant, is_valid_permission_level, key_permission_level};

/// Storage-key prefix for an ML-DSA-65 handle.
///
/// The canonical key string is `ml-dsa-65:` plus base58. This prefix uses `-`
/// where that form uses `:`, and it is not `ed25519:` or `secp256k1:`, so a
/// handle cannot collide with a classical storage segment or with the full
/// ML-DSA-65 string.
const MLDSA65_STORAGE_HANDLE_PREFIX: &str = "ml-dsa-65-sha256:";

pub(crate) fn build_key_permission_key(owner: &str, public_key: &PublicKey, path: &str) -> String {
    let key_str = public_key_storage_segment(public_key);
    let subpath = path.strip_prefix(&format!("{}/", owner)).unwrap_or(path);

    if subpath.is_empty() || subpath == owner {
        format!("{}/key_permissions/{}", owner, key_str)
    } else {
        format!("{}/key_permissions/{}/{}", owner, key_str, subpath)
    }
}

/// Segment stored under `{owner}/key_permissions/{segment}`.
///
/// `ed25519` and `secp256k1` stay `String::from(public_key)`, byte for byte.
/// An ML-DSA-65 key string is about 2,676 bytes. NEAR rejects storage keys
/// longer than 2,048 bytes, so those keys use a fixed SHA-256 handle.
fn public_key_storage_segment(public_key: &PublicKey) -> String {
    match public_key.curve_type() {
        CurveType::ED25519 | CurveType::SECP256K1 => String::from(public_key),
        CurveType::MLDSA65 => mldsa65_storage_handle(public_key),
    }
}

/// `ml-dsa-65-sha256:` plus lowercase hex of SHA-256 over the canonical
/// public-key bytes (curve tag, then the 1,952 key bytes). 81 bytes, fixed.
fn mldsa65_storage_handle(public_key: &PublicKey) -> String {
    let digest = env::sha256(public_key.as_bytes());
    let mut handle = String::with_capacity(MLDSA65_STORAGE_HANDLE_PREFIX.len() + digest.len() * 2);
    handle.push_str(MLDSA65_STORAGE_HANDLE_PREFIX);
    handle.push_str(&encode_hex(&digest));
    handle
}

fn encode_hex(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        out.push(char::from(HEX[usize::from(byte >> 4)]));
        out.push(char::from(HEX[usize::from(byte & 0x0f)]));
    }
    out
}

pub fn grant_permissions_to_key(
    platform: &mut SocialPlatform,
    owner: &AccountId,
    public_key: &PublicKey,
    grant: &PermissionGrant,
    event_batch: &mut EventBatch,
    attached_balance: Option<&mut u128>,
) -> Result<(), SocialError> {
    if !is_valid_permission_level(grant.level, false) {
        return Err(crate::invalid_input!("Invalid permission level"));
    }
    if let Some(expires_at) = grant.expires_at
        && expires_at != 0
        && expires_at <= env::block_timestamp()
    {
        return Err(crate::invalid_input!(
            "expires_at must be a future timestamp"
        ));
    }
    let key = build_key_permission_key(owner.as_str(), public_key, grant.path);
    let value = format!("{}:{}", grant.level, grant.expires_at.unwrap_or(0));
    platform.storage_write_string(&key, &value, attached_balance)?;
    platform.key_index_insert(&key, env::block_height());

    let key_str = String::from(public_key);
    let expires_at_string = grant.expires_at.unwrap_or(0).to_string();

    EventBuilder::new(
        crate::constants::EVENT_TYPE_PERMISSION_UPDATE,
        "grant_key",
        owner.clone(),
    )
    .with_field("public_key", key_str)
    .with_path(grant.path)
    .with_field("level", grant.level)
    .with_field("expires_at", expires_at_string)
    .emit(event_batch);

    Ok(())
}

pub fn revoke_permissions_for_key(
    platform: &mut SocialPlatform,
    owner: &AccountId,
    public_key: &PublicKey,
    path: &str,
    event_batch: &mut EventBatch,
) -> Result<(), SocialError> {
    let key = build_key_permission_key(owner.as_str(), public_key, path);
    let mut deleted = false;

    if let Some(entry) = platform.get_entry(&key) {
        deleted = crate::storage::soft_delete_entry(platform, &key, entry)?;
        if deleted {
            platform.key_index_remove(&key);
            platform.clear_grant_quota(&key)?;
        }
    }

    let slash_path = if path.ends_with('/') {
        path.trim_end_matches('/').to_string()
    } else {
        format!("{path}/")
    };
    if !path.is_empty() && slash_path != path {
        let slash_key = build_key_permission_key(owner.as_str(), public_key, &slash_path);
        if let Some(entry) = platform.get_entry(&slash_key) {
            deleted |= crate::storage::soft_delete_entry(platform, &slash_key, entry)?;
            platform.key_index_remove(&slash_key);
            platform.clear_grant_quota(&slash_key)?;
        }
    }

    let key_str = String::from(public_key);
    let expires_at_string = "0".to_string();

    EventBuilder::new(
        crate::constants::EVENT_TYPE_PERMISSION_UPDATE,
        "revoke_key",
        owner.clone(),
    )
    .with_field("public_key", key_str)
    .with_path(path)
    .with_value(near_sdk::serde_json::Value::Null)
    .with_field("level", NONE)
    .with_field("expires_at", expires_at_string)
    .with_field("deleted", deleted)
    .emit(event_batch);

    Ok(())
}

pub fn has_permissions_for_key(
    platform: &SocialPlatform,
    owner: &str,
    public_key: &PublicKey,
    path: &str,
    required_level: u8,
) -> bool {
    key_permission_level(platform, owner, public_key, path)
        .is_some_and(|level| level.at_least(required_level))
}

pub fn get_key_permissions(
    platform: &SocialPlatform,
    owner: &str,
    public_key: &PublicKey,
    path: &str,
) -> u8 {
    key_permission_level(platform, owner, public_key, path)
        .map(|l| l.as_u8())
        .unwrap_or(0)
}

/// Main authorization check for account or session-key callers.
pub fn has_permissions_or_key_for_actor(
    platform: &SocialPlatform,
    owner: &str,
    path: &str,
    required_level: u8,
    actor_id: &str,
    actor_pk: &PublicKey,
) -> bool {
    if super::eval::has_permissions(platform, owner, actor_id, path, required_level) {
        return true;
    }
    // Key grants bind to the transaction signer key. A foreign predecessor
    // must not inherit that grant; account grants stay predecessor-trusted.
    if env::predecessor_account_id() != env::signer_account_id() {
        return false;
    }
    has_permissions_for_key(platform, owner, actor_pk, path, required_level)
}
