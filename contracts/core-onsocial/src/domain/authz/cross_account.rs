use near_sdk::serde_json::Value;
use near_sdk::{AccountId, PublicKey};

use crate::validation::Path;
use crate::{SocialError, permission_denied, state::SocialPlatform};

/// Validates write permissions for cross-account operations.
/// - DataPath: Requires write permission (account-based or key-based).
/// - Reserved ops (permission/storage): Requires actor == target_account.
pub fn validate_cross_account_permissions_simple(
    platform: &SocialPlatform,
    data: &Value,
    target_account: &AccountId,
    actor_id: &AccountId,
    actor_pk: &PublicKey,
    key_gate: &crate::domain::authz::session_gate::KeyGate,
) -> Result<(), SocialError> {
    let data_obj = crate::protocol::operation::require_non_empty_object(data)?;

    for (key, value) in data_obj {
        use crate::protocol::operation::{ApiOperationKey, classify_api_operation_key};
        let kind = classify_api_operation_key(key.as_str())?;

        match kind {
            ApiOperationKey::DataPath(path) => {
                let path_obj = Path::new(target_account, path, platform)?;
                let full_path = path_obj.full_path();
                let relative = match crate::storage::utils::parse_path(full_path) {
                    Some((_, rel)) => rel,
                    None => return Err(crate::invalid_input!("Invalid operation key")),
                };

                // Account-prefixed keys (`{account}/permissions/…`) skip the raw
                // key check in `classify_api_operation_key`. Match the relative
                // path, never `full_path()`.
                if crate::protocol::operation::is_account_grant_storage_root(relative) {
                    return Err(crate::invalid_input!("Invalid operation key"));
                }

                let is_group_path =
                    crate::storage::utils::extract_group_id_from_path(full_path).is_some();

                let path_owner =
                    crate::domain::groups::permissions::kv::extract_path_owner(platform, full_path)
                        .unwrap_or_else(|| target_account.as_str().to_string());

                use crate::domain::authz::session_gate::KeyGate;
                let can_write = match key_gate {
                    KeyGate::Session => {
                        if crate::domain::authz::session_gate::session_relative_path_denied(
                            relative,
                        ) {
                            return Err(permission_denied!("write", full_path));
                        }
                        if is_group_path {
                            crate::domain::groups::permissions::kv::can_write(
                                platform,
                                &path_owner,
                                actor_id.as_str(),
                                full_path,
                            )
                        } else {
                            actor_id.as_str() == path_owner.as_str()
                        }
                    }
                    KeyGate::App { public_key, app_id } => {
                        if is_group_path
                            || !crate::domain::authz::session_gate::is_app_scoped_relative(relative)
                            || crate::domain::authz::session_gate::app_scope_id(relative)
                                != Some(app_id.as_str())
                        {
                            return Err(permission_denied!("write", full_path));
                        }
                        crate::domain::groups::permissions::kv::types::exact_app_key_grant_allows_write(
                            platform,
                            &path_owner,
                            public_key,
                            relative,
                        )
                    }
                    KeyGate::Wallet => {
                        if is_group_path {
                            crate::domain::groups::permissions::kv::can_write(
                                platform,
                                &path_owner,
                                actor_id.as_str(),
                                full_path,
                            )
                        } else {
                            crate::domain::groups::permissions::kv::has_permissions_or_key_for_actor(
                                platform,
                                &path_owner,
                                full_path,
                                crate::domain::groups::permissions::kv::types::WRITE,
                                actor_id.as_str(),
                                actor_pk,
                            ) || crate::domain::groups::permissions::kv::has_permissions_or_key_for_actor(
                                platform,
                                &path_owner,
                                full_path,
                                crate::domain::groups::permissions::kv::types::CREATE,
                                actor_id.as_str(),
                                actor_pk,
                            )
                        }
                    }
                };

                if !can_write {
                    let own_or_moderator_delete = value.is_null()
                        && is_group_path
                        && group_content_delete_allowed(platform, full_path, actor_id);
                    if !own_or_moderator_delete {
                        return Err(permission_denied!("write", full_path));
                    }
                }
            }
            op @ (ApiOperationKey::PermissionGrant
            | ApiOperationKey::PermissionRevoke
            | ApiOperationKey::StorageDeposit
            | ApiOperationKey::StorageWithdraw
            | ApiOperationKey::StorageSharedPoolDeposit
            | ApiOperationKey::StorageSharedPoolWithdraw
            | ApiOperationKey::StoragePlatformPoolDeposit
            | ApiOperationKey::StorageGroupPoolDeposit
            | ApiOperationKey::StorageGroupPoolWithdraw
            | ApiOperationKey::StorageGroupSponsorQuotaSet
            | ApiOperationKey::StorageGroupSponsorDefaultSet
            | ApiOperationKey::StorageShareStorage
            | ApiOperationKey::StorageAcceptSharedStorage
            | ApiOperationKey::StorageDeclineSharedStorage
            | ApiOperationKey::StorageWithdrawSharedStorageOffer
            | ApiOperationKey::StorageReturnSharedStorage
            | ApiOperationKey::StorageTip) => {
                debug_assert!(op.requires_target_owner());

                let action = match op {
                    ApiOperationKey::PermissionGrant | ApiOperationKey::PermissionRevoke => {
                        "manage permissions"
                    }
                    _ => "manage storage",
                };

                if actor_id != target_account {
                    return Err(permission_denied!(action, target_account.as_str()));
                }
            }
        }
    }
    Ok(())
}

fn group_content_delete_allowed(
    platform: &SocialPlatform,
    full_path: &str,
    actor_id: &AccountId,
) -> bool {
    let Some(group_id) = crate::storage::utils::extract_group_id_from_path(full_path) else {
        return false;
    };
    if let Some(idx) = full_path.find("/groups/")
        && idx > 0
        && &full_path[..idx] == actor_id.as_str()
    {
        return platform.get_entry(full_path).is_some();
    }
    let author_path = format!(
        "{}/{}",
        actor_id.as_str(),
        full_path
            .find("groups/")
            .map(|i| &full_path[i..])
            .unwrap_or(full_path)
    );
    if platform.get_entry(&author_path).is_some() {
        return true;
    }
    crate::domain::groups::permissions::kv::has_group_moderate_permission(
        platform, group_id, actor_id,
    )
}
