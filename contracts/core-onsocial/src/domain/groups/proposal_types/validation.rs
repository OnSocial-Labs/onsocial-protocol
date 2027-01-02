use near_sdk::AccountId;

use crate::constants::{BPS_DENOMINATOR, MAX_VOTING_PERIOD, MIN_VOTING_PERIOD};
use crate::domain::groups::GroupStorage;
use crate::domain::groups::config::GroupConfig;
use crate::domain::groups::permissions::kv as kv_permissions;
use crate::state::models::SocialPlatform;
use crate::{SocialError, invalid_input};

use super::group_update_type::GroupUpdateType;
use super::types::ProposalType;

impl ProposalType {
    pub fn validate(
        &self,
        platform: &SocialPlatform,
        group_id: &str,
        proposer: &AccountId,
    ) -> Result<(), SocialError> {
        let config = GroupStorage::get_group_config(platform, group_id)
            .ok_or_else(|| invalid_input!("Group not found"))?;

        let is_member_driven = GroupConfig::try_from_value(&config)?.member_driven;

        if !is_member_driven {
            return Err(invalid_input!("Group is not member-driven"));
        }

        match self {
            Self::JoinRequest { requester, .. } => {
                if proposer != requester {
                    return Err(invalid_input!(
                        "Only the requester can create their own join request proposal"
                    ));
                }
                if GroupStorage::is_member(platform, group_id, proposer) {
                    return Err(invalid_input!("User is already a member"));
                }
                if GroupStorage::is_blacklisted(platform, group_id, proposer) {
                    return Err(invalid_input!("You are blacklisted from this group"));
                }
            }
            _ => {
                if !GroupStorage::is_member(platform, group_id, proposer) {
                    return Err(crate::permission_denied!(
                        "create_proposal",
                        &format!("groups/{}", group_id)
                    ));
                }
                if GroupStorage::is_blacklisted(platform, group_id, proposer) {
                    return Err(crate::permission_denied!(
                        "create_proposal",
                        "Blacklisted members cannot create proposals"
                    ));
                }
            }
        }

        match self {
            Self::GroupUpdate {
                update_type,
                changes,
                ..
            } => {
                let parsed_update_type = GroupUpdateType::parse(update_type)
                    .ok_or_else(|| invalid_input!("Unknown update_type"))?;
                match parsed_update_type {
                    GroupUpdateType::Metadata | GroupUpdateType::Permissions => {
                        // Check the nested "changes" field for emptiness
                        let nested_changes = changes.get("changes").unwrap_or(changes);
                        if nested_changes.is_null()
                            || nested_changes.as_object().is_none_or(|obj| obj.is_empty())
                        {
                            return Err(invalid_input!("Changes cannot be empty"));
                        }
                        crate::domain::groups::operations::metadata::reject_group_update_governance_keys(
                            changes,
                        )?;
                    }
                    GroupUpdateType::TransferOwnership => {
                        let new_owner_str = changes
                            .get("new_owner")
                            .and_then(|v| v.as_str())
                            .ok_or_else(|| invalid_input!("new_owner is required"))?;
                        let new_owner_account = crate::validation::parse_account_id_str(
                            new_owner_str,
                            invalid_input!("Invalid new_owner account ID"),
                        )?;
                        if !GroupStorage::is_member(platform, group_id, &new_owner_account) {
                            return Err(invalid_input!("New owner must be a member of the group"));
                        }
                        if GroupStorage::is_blacklisted(platform, group_id, &new_owner_account) {
                            return Err(invalid_input!(
                                "Cannot transfer ownership to blacklisted member"
                            ));
                        }
                    }
                    GroupUpdateType::GroupPoolWithdraw
                    | GroupUpdateType::GroupSponsorQuotaSet
                    | GroupUpdateType::GroupSponsorDefaultSet => {
                        if changes.get("changes").is_some() {
                            return Err(invalid_input!(
                                "nested changes are not allowed for this update_type"
                            ));
                        }
                        match parsed_update_type {
                            GroupUpdateType::GroupPoolWithdraw => {
                                if let Some(amount) = changes.get("amount") {
                                    let parsed = amount
                                        .as_str()
                                        .and_then(|s| s.parse::<u128>().ok())
                                        .ok_or_else(|| {
                                            invalid_input!("amount must be a decimal string")
                                        })?;
                                    if parsed == 0 {
                                        return Err(invalid_input!(
                                            "amount must be greater than zero"
                                        ));
                                    }
                                }
                            }
                            GroupUpdateType::GroupSponsorQuotaSet => {
                                if changes.get("target_id").and_then(|v| v.as_str()).is_none() {
                                    return Err(invalid_input!("target_id is required"));
                                }
                            }
                            GroupUpdateType::GroupSponsorDefaultSet => {}
                            _ => {}
                        }
                    }
                    GroupUpdateType::RemoveMember
                    | GroupUpdateType::Ban
                    | GroupUpdateType::Unban => {
                        let target_str = changes
                            .get("target_user")
                            .and_then(|v| v.as_str())
                            .ok_or_else(|| invalid_input!("target_user is required"))?;
                        crate::validation::parse_account_id_str(
                            target_str,
                            invalid_input!("Invalid target_user account ID"),
                        )?;
                    }
                }
            }
            Self::PermissionChange {
                target_user, level, ..
            } => {
                if !GroupStorage::is_member(platform, group_id, target_user) {
                    return Err(invalid_input!("Target user must be a member"));
                }
                if !kv_permissions::types::is_valid_permission_level(*level, true)
                    || *level == kv_permissions::types::CREATE
                {
                    return Err(invalid_input!("Invalid permission level"));
                }
                if let Some(member_data) =
                    GroupStorage::get_member_data(platform, group_id, target_user)
                {
                    let current_level = member_data
                        .get("level")
                        .and_then(|v| v.as_u64())
                        .unwrap_or(0) as u8;
                    if current_level == *level {
                        return Err(invalid_input!(
                            "Target user already has this permission level"
                        ));
                    }
                }
            }
            Self::PathPermissionGrant {
                path,
                level,
                expires_at,
                ..
            } => {
                if !crate::validation::is_safe_path(path) {
                    return Err(invalid_input!("Invalid group path format"));
                }
                let parsed = kv_permissions::types::parse_group_path(path)
                    .ok_or_else(|| invalid_input!("Invalid group path format"))?;
                if parsed.group_id != group_id {
                    return Err(invalid_input!("Path must be within this group"));
                }
                if !kv_permissions::types::is_valid_permission_level(*level, false)
                    || *level == kv_permissions::types::CREATE
                {
                    return Err(invalid_input!("Invalid permission level"));
                }
                if let Some(exp) = expires_at {
                    let at = exp.0;
                    if at != 0 && at <= near_sdk::env::block_timestamp() {
                        return Err(invalid_input!("expires_at must be a future timestamp"));
                    }
                }
            }
            Self::PathPermissionRevoke { path, .. } => {
                if !crate::validation::is_safe_path(path) {
                    return Err(invalid_input!("Invalid group path format"));
                }
                let parsed = kv_permissions::types::parse_group_path(path)
                    .ok_or_else(|| invalid_input!("Invalid group path format"))?;
                if parsed.group_id != group_id {
                    return Err(invalid_input!("Path must be within this group"));
                }
            }
            Self::MemberInvite { target_user, .. } => {
                if GroupStorage::is_member(platform, group_id, target_user) {
                    return Err(invalid_input!("User is already a member"));
                }
                if GroupStorage::is_blacklisted(platform, group_id, target_user) {
                    return Err(invalid_input!("Target user is blacklisted"));
                }
            }
            Self::JoinRequest { .. } => {}
            Self::VotingConfigChange {
                participation_quorum_bps,
                majority_threshold_bps,
                voting_period,
            } => {
                if participation_quorum_bps.is_none()
                    && majority_threshold_bps.is_none()
                    && voting_period.is_none()
                {
                    return Err(invalid_input!(
                        "At least one voting config parameter must be specified"
                    ));
                }

                if let Some(quorum_bps) = participation_quorum_bps
                    && (*quorum_bps < crate::constants::MIN_VOTING_PARTICIPATION_QUORUM_BPS
                        || *quorum_bps > BPS_DENOMINATOR)
                {
                    return Err(invalid_input!(
                        "Participation quorum bps must be between 100 and 10000"
                    ));
                }

                if let Some(threshold_bps) = majority_threshold_bps
                    && (*threshold_bps < crate::constants::MIN_VOTING_MAJORITY_THRESHOLD_BPS
                        || *threshold_bps > BPS_DENOMINATOR)
                {
                    return Err(invalid_input!(
                        "Majority threshold bps must be between 5001 and 10000"
                    ));
                }

                if let Some(period) = voting_period
                    && !(MIN_VOTING_PERIOD..=MAX_VOTING_PERIOD).contains(period)
                {
                    return Err(invalid_input!(
                        "Voting period must be between 1 hour and 365 days"
                    ));
                }
            }
            Self::CustomProposal {
                title, description, ..
            } => {
                if title.trim().is_empty() || description.trim().is_empty() {
                    return Err(invalid_input!("Title and description required"));
                }
            }
        }

        Ok(())
    }

    /// Checks that can fail at execution time, before any executor write.
    pub fn validate_for_execution(
        &self,
        platform: &SocialPlatform,
        group_id: &str,
        proposer: &AccountId,
    ) -> Result<(), SocialError> {
        match self {
            Self::GroupUpdate {
                update_type,
                changes,
            } => {
                let update_type = GroupUpdateType::parse(update_type)
                    .ok_or_else(|| invalid_input!("Unknown update type"))?;
                match update_type {
                    GroupUpdateType::Permissions | GroupUpdateType::Metadata => {
                        crate::domain::groups::operations::metadata::reject_group_update_governance_keys(
                            changes,
                        )?;
                    }
                    GroupUpdateType::RemoveMember
                    | GroupUpdateType::Ban
                    | GroupUpdateType::Unban => {
                        if let Some(target) = changes.get("target_user").and_then(|v| v.as_str()) {
                            let target_account = crate::validation::parse_account_id_str(
                                target,
                                invalid_input!("Invalid account ID"),
                            )?;
                            if matches!(
                                update_type,
                                GroupUpdateType::RemoveMember | GroupUpdateType::Ban
                            ) && GroupStorage::is_owner(platform, group_id, &target_account)
                            {
                                return Err(invalid_input!("Cannot remove or ban the group owner"));
                            }
                        }
                    }
                    GroupUpdateType::TransferOwnership => {
                        if let Some(new_owner) = changes.get("new_owner").and_then(|v| v.as_str()) {
                            let new_owner_account = crate::validation::parse_account_id_str(
                                new_owner,
                                invalid_input!("Invalid account ID"),
                            )?;
                            if !GroupStorage::is_member(platform, group_id, &new_owner_account) {
                                return Err(invalid_input!(
                                    "New owner is no longer a member of the group"
                                ));
                            }
                            if GroupStorage::is_blacklisted(platform, group_id, &new_owner_account)
                            {
                                return Err(invalid_input!("New owner has been blacklisted"));
                            }
                        }
                    }
                    GroupUpdateType::GroupPoolWithdraw
                    | GroupUpdateType::GroupSponsorQuotaSet
                    | GroupUpdateType::GroupSponsorDefaultSet => {
                        if changes.get("changes").is_some() {
                            return Err(invalid_input!(
                                "nested changes are not allowed for this update_type"
                            ));
                        }
                    }
                }
            }
            Self::PermissionChange {
                target_user, level, ..
            } => {
                if platform
                    .storage_get(&GroupStorage::group_member_path(
                        group_id,
                        target_user.as_str(),
                    ))
                    .is_none()
                {
                    return Err(invalid_input!("Member not found"));
                }
                if *level != 0
                    && kv_permissions::membership::get_group_member_nonce(
                        platform,
                        group_id,
                        target_user.as_str(),
                    )
                    .filter(|nonce| *nonce != 0)
                    .is_none()
                {
                    return Err(invalid_input!("Member nonce missing"));
                }
            }
            Self::PathPermissionGrant {
                target_user,
                path,
                level,
                expires_at,
                ..
            } => {
                let parsed = kv_permissions::types::parse_group_path(path)
                    .ok_or_else(|| invalid_input!("Invalid group path format"))?;
                if parsed.group_id != group_id {
                    return Err(invalid_input!("Path must be within this group"));
                }
                if !kv_permissions::types::is_valid_permission_level(*level, false) {
                    return Err(invalid_input!("Invalid permission level"));
                }
                if let Some(exp) = expires_at.as_ref().map(|v| v.0).filter(|v| *v != 0)
                    && exp <= near_sdk::env::block_timestamp()
                {
                    return Err(invalid_input!("expires_at must be a future timestamp"));
                }
                if !GroupStorage::is_member(platform, group_id, target_user) {
                    return Err(invalid_input!(
                        "Cannot grant group permissions to non-member"
                    ));
                }
                if kv_permissions::membership::get_group_member_nonce(
                    platform,
                    group_id,
                    target_user.as_str(),
                )
                .filter(|nonce| *nonce != 0)
                .is_none()
                {
                    return Err(invalid_input!("Member nonce missing"));
                }
            }
            Self::PathPermissionRevoke { path, .. } => {
                let parsed = kv_permissions::types::parse_group_path(path)
                    .ok_or_else(|| invalid_input!("Invalid group path format"))?;
                if parsed.group_id != group_id {
                    return Err(invalid_input!("Path must be within this group"));
                }
            }
            Self::MemberInvite { target_user, .. } => {
                if GroupStorage::is_blacklisted(platform, group_id, proposer) {
                    return Err(crate::permission_denied!(
                        "execute_member_invite",
                        "Proposer was blacklisted"
                    ));
                }
                if GroupStorage::is_blacklisted(platform, group_id, target_user) {
                    return Err(crate::permission_denied!(
                        "execute_member_invite",
                        "Target user was blacklisted"
                    ));
                }
            }
            Self::JoinRequest { requester, .. } => {
                if GroupStorage::is_blacklisted(platform, group_id, requester) {
                    return Err(crate::permission_denied!(
                        "execute_join_request",
                        "Requester was blacklisted"
                    ));
                }
            }
            Self::VotingConfigChange { .. } | Self::CustomProposal { .. } => {}
        }
        Ok(())
    }
}
