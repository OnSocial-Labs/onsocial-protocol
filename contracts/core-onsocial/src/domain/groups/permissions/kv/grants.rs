use near_sdk::AccountId;

use crate::errors::SocialError;
use crate::events::{EventBatch, EventBuilder};
use crate::state::models::SocialPlatform;

use super::keys::{build_group_permission_key, build_permission_key};
use super::membership::{get_active_group_member_nonce, get_group_member_nonce, is_group_member};
use super::types::{NONE, PermissionGrant, is_valid_permission_level, parse_group_path};

fn require_expected_group_id(
    path: &str,
    expected_group_id: Option<&str>,
) -> Result<Option<super::types::GroupPathInfo>, SocialError> {
    match (parse_group_path(path), expected_group_id) {
        (Some(info), Some(expected)) => {
            if info.group_id != expected {
                return Err(crate::invalid_input!("Path must be within this group"));
            }
            Ok(Some(info))
        }
        (Some(_), None) => Err(crate::invalid_input!(
            "Group path requires an expected group id"
        )),
        (None, Some(_)) => Err(crate::invalid_input!("Path must be within this group")),
        (None, None) => Ok(None),
    }
}

fn authorize_group_path_actor(
    platform: &SocialPlatform,
    group_id: &str,
    actor: &AccountId,
) -> Result<(), SocialError> {
    let config_path = format!("groups/{}/config", group_id);
    if platform.storage_get(&config_path).is_none() {
        return Err(crate::invalid_input!("Group not found"));
    }
    if super::types::is_group_owner(platform, group_id, actor.as_str()) {
        return Ok(());
    }
    if is_group_member(platform, group_id, actor.as_str()) {
        return Ok(());
    }
    Err(crate::permission_denied!(
        "permissions",
        &format!("groups/{group_id}")
    ))
}

pub fn grant_permissions(
    platform: &mut SocialPlatform,
    granter: &AccountId,
    grantee: &AccountId,
    grant: &PermissionGrant,
    event_batch: &mut EventBatch,
    attached_balance: Option<&mut u128>,
    expected_group_id: Option<&str>,
) -> Result<(), SocialError> {
    if !is_valid_permission_level(grant.level, false) {
        return Err(crate::invalid_input!("Invalid permission level"));
    }

    if let Some(expires_at) = grant.expires_at
        && expires_at != 0
        && expires_at <= near_sdk::env::block_timestamp()
    {
        return Err(crate::invalid_input!(
            "expires_at must be a future timestamp"
        ));
    }

    let mut permission_nonce_for_event: Option<u64> = None;

    let key = if let Some(info) = require_expected_group_id(grant.path, expected_group_id)? {
        authorize_group_path_actor(platform, &info.group_id, granter)?;

        // Group-scoped permissions are only meaningful for members.
        if !is_group_member(platform, &info.group_id, grantee.as_str()) {
            return Err(crate::invalid_input!(
                "Cannot grant group permissions to non-member"
            ));
        }

        let nonce = get_group_member_nonce(platform, &info.group_id, grantee.as_str())
            .ok_or_else(|| crate::invalid_input!("Member nonce missing"))?;
        if nonce == 0 {
            return Err(crate::invalid_input!("Member nonce invalid"));
        }
        permission_nonce_for_event = Some(nonce);
        build_group_permission_key(&info.group_id, grantee.as_str(), &info.normalized, nonce)
    } else {
        let path_identifier = super::eval::extract_path_owner(platform, grant.path)
            .unwrap_or_else(|| granter.as_str().to_string());
        build_permission_key(&path_identifier, grantee.as_str(), grant.path)
    };

    let expires_at = grant.expires_at.unwrap_or(0);
    let value = if let Some(info) = parse_group_path(grant.path) {
        if super::types::is_group_owner(platform, &info.group_id, granter.as_str()) {
            format!("{}:{}", grant.level, expires_at)
        } else {
            format!("{}:{}:{}", grant.level, expires_at, granter.as_str())
        }
    } else {
        format!("{}:{}", grant.level, expires_at)
    };
    platform.storage_write_string_indexed(&key, &value, attached_balance)?;

    let expires_at_string = grant.expires_at.unwrap_or(0).to_string();

    let mut builder = EventBuilder::new(
        crate::constants::EVENT_TYPE_PERMISSION_UPDATE,
        "grant",
        granter.clone(),
    )
    .with_target(grantee)
    .with_path(grant.path)
    .with_field("level", grant.level)
    .with_field("expires_at", expires_at_string);
    if let Some(nonce) = permission_nonce_for_event {
        builder = builder.with_field("permission_nonce", nonce);
    }
    builder.emit(event_batch);

    Ok(())
}

fn hard_delete_permission_key(
    platform: &mut SocialPlatform,
    key: &str,
) -> Result<bool, SocialError> {
    if let Some(entry) = platform.get_entry(key) {
        let deleted = platform.hard_delete_indexed_entry(key, entry)?;
        if deleted {
            platform.clear_grant_quota(key)?;
        }
        Ok(deleted)
    } else {
        Ok(false)
    }
}

pub fn revoke_permissions(
    platform: &mut SocialPlatform,
    revoker: &AccountId,
    grantee: &AccountId,
    path: &str,
    event_batch: &mut EventBatch,
    expected_group_id: Option<&str>,
) -> Result<(), SocialError> {
    let mut permission_nonce_for_event: Option<u64> = None;
    let expires_at_string = "0".to_string();
    let mut deleted = false;

    if let Some(info) = require_expected_group_id(path, expected_group_id)? {
        authorize_group_path_actor(platform, &info.group_id, revoker)?;

        if let Some(nonce) =
            get_active_group_member_nonce(platform, &info.group_id, grantee.as_str())
        {
            permission_nonce_for_event = Some(nonce);
            let key = build_group_permission_key(
                &info.group_id,
                grantee.as_str(),
                &info.normalized,
                nonce,
            );
            deleted = hard_delete_permission_key(platform, &key)?;

            // Clear a legacy trailing-slash key so `post` and `post/` revoke together.
            if !super::eval::is_group_root_path(&info.normalized, &info.group_id) {
                let slash_path = format!("{}/", info.normalized);
                let slash_key = build_group_permission_key(
                    &info.group_id,
                    grantee.as_str(),
                    &slash_path,
                    nonce,
                );
                deleted |= hard_delete_permission_key(platform, &slash_key)?;
            }
        }
    } else {
        let path_identifier = super::eval::extract_path_owner(platform, path)
            .unwrap_or_else(|| revoker.as_str().to_string());
        let key = build_permission_key(&path_identifier, grantee.as_str(), path);
        deleted = hard_delete_permission_key(platform, &key)?;

        // Account revoke parity: `notes` and `notes/` clear together.
        let slash_path = if path.ends_with('/') {
            path.trim_end_matches('/').to_string()
        } else {
            format!("{path}/")
        };
        if slash_path != path {
            let slash_key = build_permission_key(&path_identifier, grantee.as_str(), &slash_path);
            deleted |= hard_delete_permission_key(platform, &slash_key)?;
        }
    }

    let mut builder = EventBuilder::new(
        crate::constants::EVENT_TYPE_PERMISSION_UPDATE,
        "revoke",
        revoker.clone(),
    )
    .with_target(grantee)
    .with_path(path)
    .with_value(near_sdk::serde_json::Value::Null)
    .with_field("level", NONE)
    .with_field("expires_at", expires_at_string)
    .with_field("deleted", deleted);
    if let Some(nonce) = permission_nonce_for_event {
        builder = builder.with_field("permission_nonce", nonce);
    }
    builder.emit(event_batch);

    Ok(())
}
