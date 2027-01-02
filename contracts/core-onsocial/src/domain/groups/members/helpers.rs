use near_sdk::AccountId;

use crate::domain::groups::config::GroupConfig;
use crate::state::models::SocialPlatform;
use crate::{SocialError, invalid_input, permission_denied};

impl crate::domain::groups::core::GroupStorage {
    #[inline]
    pub(in crate::domain::groups::members) fn is_member_driven_group(
        platform: &SocialPlatform,
        group_id: &str,
    ) -> bool {
        let Some(config) = Self::get_group_config(platform, group_id) else {
            return false;
        };
        match GroupConfig::try_from_value(&config) {
            Ok(cfg) => cfg.member_driven,
            Err(_) => false,
        }
    }

    #[inline]
    pub(in crate::domain::groups::members) fn is_private_group(
        platform: &SocialPlatform,
        group_id: &str,
    ) -> bool {
        let Some(config) = Self::get_group_config(platform, group_id) else {
            return false;
        };
        match GroupConfig::try_from_value(&config) {
            Ok(cfg) => cfg.is_private.unwrap_or(false),
            Err(_) => false,
        }
    }

    #[inline]
    pub(in crate::domain::groups::members) fn assert_not_member_driven_unless_governance(
        platform: &SocialPlatform,
        group_id: &str,
        from_governance: bool,
        action: &str,
        path: &str,
    ) -> Result<(), SocialError> {
        if !from_governance && Self::is_member_driven_group(platform, group_id) {
            return Err(permission_denied!(action, path));
        }
        Ok(())
    }

    #[inline]
    pub(in crate::domain::groups::members) fn assert_join_requests_not_member_driven(
        platform: &SocialPlatform,
        group_id: &str,
    ) -> Result<(), SocialError> {
        if Self::is_member_driven_group(platform, group_id) {
            return Err(invalid_input!(
                "Member-driven groups handle join requests through proposals only"
            ));
        }
        Ok(())
    }

    pub(in crate::domain::groups::members) fn group_join_requests_path(group_id: &str) -> String {
        format!("groups/{}/join_requests", group_id)
    }

    pub fn member_permission_rank(
        platform: &SocialPlatform,
        group_id: &str,
        account: &AccountId,
    ) -> u8 {
        if Self::is_owner(platform, group_id, account) {
            return crate::domain::groups::permissions::kv::types::PermissionLevel::FullAccess
                .rank();
        }
        let root = crate::domain::groups::permissions::kv::get_user_permissions(
            platform,
            group_id,
            account.as_str(),
            &format!("groups/{group_id}"),
        );
        let config = crate::domain::groups::permissions::kv::get_user_permissions(
            platform,
            group_id,
            account.as_str(),
            &format!("groups/{group_id}/config"),
        );
        let root_rank =
            crate::domain::groups::permissions::kv::types::PermissionLevel::from_stored(root)
                .map(|l| l.rank())
                .unwrap_or(0);
        let config_rank =
            crate::domain::groups::permissions::kv::types::PermissionLevel::from_stored(config)
                .map(|l| l.rank())
                .unwrap_or(0);
        root_rank.max(config_rank)
    }

    pub fn assert_strictly_lower_target(
        platform: &SocialPlatform,
        group_id: &str,
        actor: &AccountId,
        target: &AccountId,
    ) -> Result<(), SocialError> {
        if Self::is_owner(platform, group_id, actor) || actor == target {
            return Ok(());
        }
        let actor_rank = Self::member_permission_rank(platform, group_id, actor);
        let target_rank = Self::member_permission_rank(platform, group_id, target);
        if actor_rank > target_rank {
            Ok(())
        } else {
            Err(permission_denied!(
                "permission_rank",
                &format!("groups/{group_id}/members/{target}")
            ))
        }
    }

    pub(in crate::domain::groups::members) fn group_member_nonce_path(
        group_id: &str,
        member_id: &str,
    ) -> String {
        format!("groups/{}/member_nonces/{}", group_id, member_id)
    }
}
