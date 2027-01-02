use near_sdk::{AccountId, env, json_types::U64, serde_json::Value};

#[derive(serde::Serialize, serde::Deserialize, Clone)]
pub enum ProposalType {
    GroupUpdate {
        update_type: String,
        changes: Value,
    },
    PermissionChange {
        target_user: AccountId,
        level: u8,
        reason: Option<String>,
    },
    PathPermissionGrant {
        target_user: AccountId,
        path: String,
        level: u8,
        reason: String,
        /// Nanoseconds, decimal string on the wire. Absent means the grant does not expire.
        /// `0` is normalised away at parse time so a no-expiry proposal matches the old JSON.
        #[serde(default, skip_serializing_if = "Option::is_none")]
        expires_at: Option<U64>,
    },
    PathPermissionRevoke {
        target_user: AccountId,
        path: String,
        reason: String,
    },
    /// Invite a new member. Members always join with level=NONE; elevated roles granted separately.
    MemberInvite {
        target_user: AccountId,
        message: Option<String>,
    },
    /// Request to join. Members always join with level=NONE; elevated roles granted separately.
    JoinRequest {
        requester: AccountId,
        message: Option<String>,
    },
    VotingConfigChange {
        participation_quorum_bps: Option<u16>,
        majority_threshold_bps: Option<u16>,
        voting_period: Option<u64>,
    },
    CustomProposal {
        title: String,
        description: String,
        custom_data: Value,
    },
}

/// One recorded vote. `nonce` is the voter's membership epoch at vote time.
#[derive(serde::Serialize, serde::Deserialize, Clone)]
pub struct VoteRecord {
    pub voter: AccountId,
    pub approve: bool,
    #[serde(default)]
    pub nonce: u64,
}

/// Vote tally. `locked_member_count` is fixed at proposal creation for consistent quorum.
/// Eligible voters are members whose `joined_at` is at or before `created_at`.
#[derive(serde::Serialize, serde::Deserialize, Clone)]
pub struct VoteTally {
    pub yes_votes: u64,
    pub total_votes: u64,
    pub created_at: U64,
    pub locked_member_count: u64,
    /// Snapshot of votes used to recount still-members at execution.
    #[serde(default)]
    pub voters: Vec<VoteRecord>,
}

impl ProposalType {
    pub fn name(&self) -> String {
        match self {
            Self::GroupUpdate { update_type, .. } => format!("group_update_{}", update_type),
            Self::PermissionChange { .. } => "permission_change".to_string(),
            Self::PathPermissionGrant { .. } => "path_permission_grant".to_string(),
            Self::PathPermissionRevoke { .. } => "path_permission_revoke".to_string(),
            Self::MemberInvite { .. } => "member_invite".to_string(),
            Self::JoinRequest { .. } => "join_request".to_string(),
            Self::VotingConfigChange { .. } => "voting_config_change".to_string(),
            Self::CustomProposal { .. } => "custom_proposal".to_string(),
        }
    }

    /// Returns true if this proposal type can have "recoverable" execution errors
    /// (e.g., user already member, user blacklisted after proposal creation).
    /// These errors mark proposal as ExecutedSkipped rather than propagating the error.
    pub fn has_recoverable_execution_errors(&self) -> bool {
        matches!(self, Self::JoinRequest { .. } | Self::MemberInvite { .. })
    }

    /// Human-readable title auto-derived from proposal data for consistent UI display.
    pub fn title(&self) -> String {
        match self {
            Self::GroupUpdate { update_type, .. } => {
                let label = match update_type.as_str() {
                    "metadata" => "Metadata",
                    "permissions" => "Permissions",
                    "remove_member" => "Remove Member",
                    "ban" => "Ban Member",
                    "unban" => "Unban Member",
                    "transfer_ownership" => "Transfer Ownership",
                    "group_pool_withdraw" => "Withdraw Group Pool",
                    "group_sponsor_quota_set" => "Set Group Sponsor Quota",
                    "group_sponsor_default_set" => "Set Group Sponsor Default",
                    other => return format!("Update Group: {}", other),
                };
                format!("Update Group: {}", label)
            }
            Self::PermissionChange {
                target_user, level, ..
            } => format!("Change Permission for {} to level {}", target_user, level),
            Self::PathPermissionGrant {
                target_user, path, ..
            } => format!("Grant Path Permission on {} to {}", path, target_user),
            Self::PathPermissionRevoke {
                target_user, path, ..
            } => format!("Revoke Path Permission on {} from {}", path, target_user),
            Self::MemberInvite { target_user, .. } => {
                format!("Invite Member {}", target_user)
            }
            Self::JoinRequest { requester, .. } => {
                format!("Join Request from {}", requester)
            }
            Self::VotingConfigChange { .. } => "Change Voting Configuration".to_string(),
            Self::CustomProposal { title, .. } => title.clone(),
        }
    }

    /// Vote passed, but the grant's expiry is no longer in the future.
    /// Caller records `executed_skipped` and does not apply the grant.
    pub fn should_skip_execution(&self) -> bool {
        match self {
            Self::PathPermissionGrant {
                expires_at: Some(exp),
                ..
            } => {
                let at = exp.0;
                at != 0 && at <= env::block_timestamp()
            }
            _ => false,
        }
    }

    pub fn target(&self, proposer: &AccountId) -> AccountId {
        match self {
            Self::GroupUpdate { .. } => proposer.clone(),
            Self::PermissionChange { target_user, .. } => target_user.clone(),
            Self::PathPermissionGrant { target_user, .. } => target_user.clone(),
            Self::PathPermissionRevoke { target_user, .. } => target_user.clone(),
            Self::MemberInvite { target_user, .. } => target_user.clone(),
            Self::JoinRequest { requester, .. } => requester.clone(),
            Self::VotingConfigChange { .. } => proposer.clone(),
            Self::CustomProposal { .. } => proposer.clone(),
        }
    }
}
