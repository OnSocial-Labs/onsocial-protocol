//! API operation classification for the Set action.

use near_sdk::serde_json::{Map, Value};

use crate::{SocialError, invalid_input};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum ApiOperationKey<'a> {
    StorageDeposit,
    StorageWithdraw,
    StorageSharedPoolDeposit,
    StorageSharedPoolWithdraw,
    StoragePlatformPoolDeposit,
    StorageGroupPoolDeposit,
    StorageGroupPoolWithdraw,
    StorageGroupSponsorQuotaSet,
    StorageGroupSponsorDefaultSet,
    StorageShareStorage,
    StorageAcceptSharedStorage,
    StorageDeclineSharedStorage,
    StorageWithdrawSharedStorageOffer,
    StorageReturnSharedStorage,
    StorageTip,

    PermissionGrant,
    PermissionRevoke,

    DataPath(&'a str),
}

impl ApiOperationKey<'_> {
    /// Returns true if this operation requires target_account == actor.
    #[inline]
    pub(crate) fn requires_target_owner(self) -> bool {
        matches!(
            self,
            Self::PermissionGrant
                | Self::PermissionRevoke
                | Self::StorageDeposit
                | Self::StorageWithdraw
                | Self::StorageSharedPoolDeposit
                | Self::StorageSharedPoolWithdraw
                | Self::StoragePlatformPoolDeposit
                | Self::StorageGroupPoolDeposit
                | Self::StorageGroupPoolWithdraw
                | Self::StorageGroupSponsorQuotaSet
                | Self::StorageGroupSponsorDefaultSet
                | Self::StorageShareStorage
                | Self::StorageAcceptSharedStorage
                | Self::StorageDeclineSharedStorage
                | Self::StorageWithdrawSharedStorageOffer
                | Self::StorageReturnSharedStorage
                | Self::StorageTip
        )
    }
}

#[inline]
pub(crate) fn classify_api_operation_key(key: &str) -> Result<ApiOperationKey<'_>, SocialError> {
    Ok(match key {
        "manager" => return Err(invalid_input!("Use update_manager()")),
        "config" => return Err(invalid_input!("Use update_config()")),

        "status/read_only" => {
            return Err(invalid_input!(
                "Status transitions must use enter_read_only()"
            ));
        }
        "status/live" => return Err(invalid_input!("Status transitions must use resume_live()")),
        "status/activate" => {
            return Err(invalid_input!(
                "Status transitions must use activate_contract()"
            ));
        }

        "storage/deposit" => ApiOperationKey::StorageDeposit,
        "storage/withdraw" => ApiOperationKey::StorageWithdraw,
        "storage/shared_pool_deposit" => ApiOperationKey::StorageSharedPoolDeposit,
        "storage/shared_pool_withdraw" => ApiOperationKey::StorageSharedPoolWithdraw,
        "storage/platform_pool_deposit" => ApiOperationKey::StoragePlatformPoolDeposit,
        "storage/group_pool_deposit" => ApiOperationKey::StorageGroupPoolDeposit,
        "storage/group_pool_withdraw" => ApiOperationKey::StorageGroupPoolWithdraw,
        "storage/group_sponsor_quota_set" => ApiOperationKey::StorageGroupSponsorQuotaSet,
        "storage/group_sponsor_default_set" => ApiOperationKey::StorageGroupSponsorDefaultSet,
        "storage/share_storage" => ApiOperationKey::StorageShareStorage,
        "storage/accept_shared_storage" => ApiOperationKey::StorageAcceptSharedStorage,
        "storage/decline_shared_storage" => ApiOperationKey::StorageDeclineSharedStorage,
        "storage/withdraw_shared_storage_offer" => {
            ApiOperationKey::StorageWithdrawSharedStorageOffer
        }
        "storage/return_shared_storage" => ApiOperationKey::StorageReturnSharedStorage,
        "storage/tip" => ApiOperationKey::StorageTip,

        "permission/grant" => ApiOperationKey::PermissionGrant,
        "permission/revoke" => ApiOperationKey::PermissionRevoke,

        // Account grant partition. A DataPath write here tombstones or
        // corrupts `permissions/` and `key_permissions/` for every caller,
        // including own-account `execute`. Case-insensitive, trailing slash
        // included. `permissions_extra/` is a different path.
        path if is_account_grant_storage_root(path) => {
            return Err(invalid_input!("Invalid operation key"));
        }

        // Reject unknown keys under reserved namespaces.
        path if path.starts_with("storage/") => {
            return Err(invalid_input!("Invalid operation key"));
        }
        path if path.starts_with("permission/") => {
            return Err(invalid_input!("Invalid operation key"));
        }
        path if path.starts_with("status/") => return Err(invalid_input!("Invalid operation key")),
        path if is_app_auth_nonce_root(path) => {
            return Err(invalid_input!("Invalid operation key"));
        }

        path if path.contains('/') => ApiOperationKey::DataPath(path),

        _ => return Err(invalid_input!("Invalid operation key")),
    })
}

/// `permissions/` and `key_permissions/` account roots, case-insensitive.
///
/// `permissions_extra/…` and `key_permissions_extra/…` do not match.
pub(crate) fn is_account_grant_storage_root(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    is_grant_root(&lower, "permissions") || is_grant_root(&lower, "key_permissions")
}

fn is_grant_root(lower: &str, root: &str) -> bool {
    lower == root || lower.starts_with(&format!("{root}/"))
}

/// Nonce records for `execute_app`. Not writable through `set`.
pub(crate) fn is_app_auth_nonce_root(path: &str) -> bool {
    let lower = path.to_ascii_lowercase();
    is_grant_root(&lower, "app_auth_nonce")
}

pub(crate) fn require_non_empty_object(value: &Value) -> Result<&Map<String, Value>, SocialError> {
    let obj = value
        .as_object()
        .ok_or_else(|| invalid_input!("Data must be a JSON object"))?;

    if obj.is_empty() {
        return Err(invalid_input!("Data object cannot be empty"));
    }

    Ok(obj)
}
