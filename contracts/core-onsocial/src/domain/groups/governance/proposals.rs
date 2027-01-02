use near_sdk::{
    AccountId, env,
    serde_json::{self, json},
};

use crate::domain::groups::GroupStorage;
use crate::domain::groups::proposal_types::{ProposalType, VoteTally};
use crate::state::models::SocialPlatform;
use crate::{SocialError, invalid_input, permission_denied};

use super::events;
use super::status::ProposalStatus;

pub struct GroupGovernance;

impl GroupGovernance {
    pub fn create_proposal(
        platform: &mut SocialPlatform,
        group_id: &str,
        proposer: &AccountId,
        proposal_type: ProposalType,
        auto_vote: Option<bool>,
        description: Option<String>,
    ) -> Result<String, SocialError> {
        proposal_type.validate(platform, group_id, proposer)?;

        Self::assert_active_proposal_capacity(platform, group_id)?;

        let locked_amount = crate::constants::PROPOSAL_EXECUTION_LOCK;
        platform.lock_storage_balance(proposer, locked_amount)?;

        let proposer_can_vote = GroupStorage::is_member(platform, group_id, proposer);
        let should_auto_vote = auto_vote.unwrap_or(true) && proposer_can_vote;
        let member_count = Self::get_member_count(platform, group_id)?;
        let (sequence_number, counter_path) =
            Self::get_and_increment_proposal_counter(platform, group_id)?;

        let seed = env::random_seed();
        let nonce = u32::from_le_bytes([seed[0], seed[1], seed[2], seed[3]]);
        let proposal_id = format!(
            "{}_{}_{}_{}_{}",
            group_id,
            sequence_number,
            env::block_height(),
            proposer,
            nonce
        );

        let proposal_path = format!("groups/{}/proposals/{}", group_id, proposal_id);
        let tally_path = format!("groups/{}/votes/{}", group_id, proposal_id);

        let voting_config = Self::get_voting_config(platform, group_id);

        let proposal_data = json!({
            "id": proposal_id.clone(),
            "sequence_number": sequence_number,
            "title": proposal_type.title(),
            "description": description.unwrap_or_default(),
            "type": proposal_type.name(),
            "proposer": proposer,
            "target": proposal_type.target(proposer),
            "data": proposal_type,
            "created_at": env::block_timestamp().to_string(),
            "status": ProposalStatus::Active.as_str(),
            "voting_config": voting_config,
            "locked_deposit": locked_amount.to_string(),
            "voter_snapshot_at": env::block_timestamp().to_string()
        });

        let mut tally = VoteTally::new(member_count);

        let mut auto_vote_data: Option<(String, near_sdk::serde_json::Value)> = None;

        if should_auto_vote {
            let nonce = crate::domain::groups::permissions::kv::membership::get_group_member_nonce(
                platform,
                group_id,
                proposer.as_str(),
            )
            .unwrap_or(0);
            tally.record_vote(true, None);
            let proposer_vote_path =
                format!("groups/{}/votes/{}/{}", group_id, proposal_id, proposer);
            let proposer_vote_data = json!({
                "voter": proposer,
                "approve": true,
                "timestamp": env::block_timestamp().to_string(),
                "nonce": nonce
            });

            platform.storage_set(&proposer_vote_path, &proposer_vote_data)?;
            auto_vote_data = Some((proposer_vote_path, proposer_vote_data));
        }

        platform.storage_set(&proposal_path, &proposal_data)?;
        let tally_value = json!(tally);
        platform.storage_set(&tally_path, &tally_value)?;
        Self::index_active_proposal(platform, group_id, proposer, &proposal_id)?;
        Self::index_group_active_proposal(platform, group_id, &proposal_id)?;

        let index_path = format!("groups/{}/proposal_index/{}", group_id, sequence_number);
        platform.storage_set(&index_path, &json!(proposal_id))?;

        let should_execute = tally.meets_thresholds(
            voting_config.participation_quorum_bps,
            voting_config.majority_threshold_bps,
        );

        if should_execute {
            let status = if proposal_type.should_skip_execution() {
                ProposalStatus::ExecutedSkipped
            } else {
                let executor = {
                    let config = GroupStorage::get_group_config(platform, group_id)
                        .ok_or_else(|| invalid_input!("Group not found"))?;
                    crate::domain::groups::config::GroupConfig::try_from_value(&config)?.owner
                };
                let prev_payer = platform.execution_payer.clone();
                platform.set_execution_payer(proposer.clone());
                let exec_result =
                    proposal_type.execute(platform, group_id, &proposal_id, &executor);
                platform.execution_payer = prev_payer;
                if exec_result.is_err() {
                    ProposalStatus::Failed
                } else {
                    ProposalStatus::Executed
                }
            };

            Self::update_proposal_status(platform, group_id, &proposal_id, status)?;
        }

        let created_at: u64 = proposal_data
            .get("created_at")
            .and_then(|v| v.as_str())
            .and_then(|s| s.parse::<u64>().ok())
            .unwrap_or(0);

        events::ProposalCreated {
            proposer,
            group_id,
            proposal_id: &proposal_id,
            sequence_number,
            proposal_type: proposal_data["type"].as_str().unwrap_or(""),
            target: proposal_data["target"].as_str().unwrap_or(""),
            auto_vote: should_auto_vote,
            created_at,
            voting_period: voting_config.voting_period.0,
            locked_member_count: member_count,
            participation_quorum_bps: voting_config.participation_quorum_bps,
            majority_threshold_bps: voting_config.majority_threshold_bps,
            locked_deposit: locked_amount,
            proposal_data: proposal_data.clone(),
            proposal_path: &proposal_path,
            tally_path: &tally_path,
            tally_value: tally_value.clone(),
            counter_path: &counter_path,
            counter_value: sequence_number,
        }
        .emit()?;

        if let Some((vote_path, vote_value)) = auto_vote_data {
            events::VoteCast {
                voter: proposer,
                group_id,
                proposal_id: &proposal_id,
                approve: true,
                tally: &tally,
                should_execute,
                should_reject: false,
                vote_path: &vote_path,
                vote_value,
                tally_path: &tally_path,
                tally_value,
            }
            .emit()?;
        }

        Ok(proposal_id)
    }

    pub fn cancel_proposal(
        platform: &mut SocialPlatform,
        group_id: &str,
        proposal_id: &str,
        caller: &AccountId,
    ) -> Result<(), SocialError> {
        let proposal_path = format!("groups/{}/proposals/{}", group_id, proposal_id);
        let tally_path = format!("groups/{}/votes/{}", group_id, proposal_id);

        let proposal_data = platform
            .storage_get(&proposal_path)
            .ok_or_else(|| invalid_input!("Proposal not found"))?;

        let proposer = proposal_data
            .get("proposer")
            .and_then(|v| v.as_str())
            .ok_or_else(|| invalid_input!("Proposal missing proposer"))?;

        if proposer != caller.as_str() {
            return Err(permission_denied!(
                "cancel_proposal",
                "Only the proposer can cancel their proposal"
            ));
        }

        let status =
            ProposalStatus::from_json_status(proposal_data.get("status").and_then(|v| v.as_str()))?;

        if status != ProposalStatus::Active {
            return Err(invalid_input!("Only active proposals can be cancelled"));
        }

        let tally_data = platform.storage_get(&tally_path);
        if let Some(tally_val) = tally_data {
            let total_votes = tally_val
                .get("total_votes")
                .and_then(|v| v.as_u64())
                .unwrap_or(0);
            if total_votes > 1 {
                return Err(invalid_input!(
                    "Cannot cancel: other members have already voted"
                ));
            }
            if total_votes == 1 {
                let proposer_vote_path =
                    format!("groups/{}/votes/{}/{}", group_id, proposal_id, caller);
                if platform.storage_get(&proposer_vote_path).is_none() {
                    return Err(invalid_input!(
                        "Cannot cancel: another member has already voted"
                    ));
                }
            }
        }

        Self::update_proposal_status(platform, group_id, proposal_id, ProposalStatus::Cancelled)?;

        Ok(())
    }

    /// Permissionless: marks an Active proposal Expired once its voting
    /// period has elapsed. Releases the proposer's locked bond.
    pub fn expire_proposal(
        platform: &mut SocialPlatform,
        group_id: &str,
        proposal_id: &str,
    ) -> Result<(), SocialError> {
        let proposal_path = format!("groups/{}/proposals/{}", group_id, proposal_id);

        let proposal_data = platform
            .storage_get(&proposal_path)
            .ok_or_else(|| invalid_input!("Proposal not found"))?;

        let status =
            ProposalStatus::from_json_status(proposal_data.get("status").and_then(|v| v.as_str()))?;

        if status != ProposalStatus::Active {
            return Err(invalid_input!("Only active proposals can be expired"));
        }

        let created_at: u64 = proposal_data
            .get("created_at")
            .and_then(|v| v.as_str())
            .and_then(|s| s.parse::<u64>().ok())
            .ok_or_else(|| invalid_input!("Proposal missing created_at"))?;

        let voting_config = Self::parse_proposal_voting_config(&proposal_data)?;
        let voting_period = voting_config.voting_period.0;
        let expires_at = created_at.saturating_add(voting_period);

        if env::block_timestamp() <= expires_at {
            return Err(invalid_input!("Voting period has not elapsed"));
        }

        Self::update_proposal_status(platform, group_id, proposal_id, ProposalStatus::Expired)?;

        Ok(())
    }

    /// Same state transition as [`Self::expire_proposal`], without the status
    /// event. Create-time prune can expire a full index; 64 status events would
    /// exceed the receipt log limit and abort the new proposal.
    fn expire_proposal_for_prune(
        platform: &mut SocialPlatform,
        group_id: &str,
        proposal_id: &str,
    ) -> Result<(), SocialError> {
        Self::update_proposal_status_inner(
            platform,
            group_id,
            proposal_id,
            ProposalStatus::Expired,
            false,
        )
    }

    fn get_member_count(platform: &SocialPlatform, group_id: &str) -> Result<u64, SocialError> {
        let stats = GroupStorage::get_group_stats(platform, group_id)
            .ok_or_else(|| invalid_input!("Group stats not found"))?;

        stats
            .get("total_members")
            .and_then(|v| v.as_u64())
            .ok_or_else(|| invalid_input!("Member count not found in group stats"))
    }

    fn get_and_increment_proposal_counter(
        platform: &mut SocialPlatform,
        group_id: &str,
    ) -> Result<(u64, String), SocialError> {
        let counter_path = format!("groups/{}/proposal_counter", group_id);
        let current_counter = platform
            .storage_get(&counter_path)
            .and_then(|v| v.as_u64())
            .unwrap_or(0);

        let next_counter = current_counter.saturating_add(1);
        platform.storage_set(&counter_path, &json!(next_counter))?;

        Ok((next_counter, counter_path))
    }

    pub(super) fn update_proposal_status(
        platform: &mut SocialPlatform,
        group_id: &str,
        proposal_id: &str,
        status: ProposalStatus,
    ) -> Result<(), SocialError> {
        Self::update_proposal_status_inner(platform, group_id, proposal_id, status, true)
    }

    fn update_proposal_status_inner(
        platform: &mut SocialPlatform,
        group_id: &str,
        proposal_id: &str,
        status: ProposalStatus,
        emit_event: bool,
    ) -> Result<(), SocialError> {
        let proposal_path = format!("groups/{}/proposals/{}", group_id, proposal_id);

        let mut proposal_data = platform
            .storage_get(&proposal_path)
            .ok_or_else(|| invalid_input!("Proposal not found"))?;

        let proposer = proposal_data
            .get("proposer")
            .and_then(|v| v.as_str())
            .and_then(|s| s.parse::<AccountId>().ok());

        let locked_amount = proposal_data
            .get("locked_deposit")
            .and_then(|v| v.as_str())
            .and_then(|s| s.parse::<u128>().ok())
            .unwrap_or(crate::constants::PROPOSAL_EXECUTION_LOCK);

        let unlocked_deposit = if status != ProposalStatus::Active {
            if let Some(ref proposer_id) = proposer {
                platform.unlock_storage_balance(proposer_id, locked_amount);
            }
            locked_amount
        } else {
            0
        };

        if let Some(obj) = proposal_data.as_object_mut() {
            obj.insert("status".to_string(), json!(status.as_str()));
            obj.insert(
                "updated_at".to_string(),
                json!(env::block_timestamp().to_string()),
            );
        }
        platform.storage_set(&proposal_path, &proposal_data)?;
        if status != ProposalStatus::Active {
            if let Some(ref proposer_id) = proposer {
                Self::unindex_active_proposal(platform, group_id, proposer_id, proposal_id)?;
            }
            Self::unindex_group_active_proposal(platform, group_id, proposal_id)?;
        }

        let tally_data =
            platform.storage_get(&format!("groups/{}/votes/{}", group_id, proposal_id));
        let (total_votes, yes_votes, locked_member_count) = if let Some(tally_val) = tally_data {
            let total = tally_val
                .get("total_votes")
                .and_then(|v| v.as_u64())
                .unwrap_or(0);
            let yes = tally_val
                .get("yes_votes")
                .and_then(|v| v.as_u64())
                .unwrap_or(0);
            let locked = tally_val
                .get("locked_member_count")
                .and_then(|v| v.as_u64())
                .unwrap_or(0);
            (total, yes, locked)
        } else {
            (0, 0, 0)
        };

        if emit_event {
            let event_initiator = proposer.unwrap_or_else(env::predecessor_account_id);

            events::ProposalStatusUpdated {
                group_id,
                proposal_id,
                proposer: &event_initiator,
                status: status.as_str(),
                final_total_votes: total_votes,
                final_yes_votes: yes_votes,
                locked_member_count,
                unlocked_deposit,
                proposal_path: &proposal_path,
                proposal_value: proposal_data.clone(),
            }
            .emit()?;
        }

        Ok(())
    }

    fn active_proposal_index_path(group_id: &str, proposer: &AccountId) -> String {
        format!("groups/{group_id}/proposer_active/{proposer}")
    }

    fn group_active_proposals_path(group_id: &str) -> String {
        format!("groups/{group_id}/active_proposals")
    }

    fn group_active_proposal_ids(platform: &SocialPlatform, group_id: &str) -> Vec<String> {
        platform
            .storage_get(&Self::group_active_proposals_path(group_id))
            .and_then(|v| serde_json::from_value::<Vec<String>>(v).ok())
            .unwrap_or_default()
    }

    fn assert_active_proposal_capacity(
        platform: &mut SocialPlatform,
        group_id: &str,
    ) -> Result<(), SocialError> {
        let ids = Self::group_active_proposal_ids(platform, group_id);
        if ids.len() >= crate::constants::MAX_ACTIVE_PROPOSALS_PER_GROUP {
            Self::prune_expired_active_proposals(platform, group_id)?;
        }
        let ids = Self::group_active_proposal_ids(platform, group_id);
        if ids.len() >= crate::constants::MAX_ACTIVE_PROPOSALS_PER_GROUP {
            return Err(invalid_input!(
                "Group has reached the active proposal limit"
            ));
        }
        Ok(())
    }

    /// Expire indexed proposals whose voting period has elapsed. Work is
    /// bounded by `MAX_ACTIVE_PROPOSALS_PER_GROUP`. Reuses `expire_proposal`
    /// so the bond release and index removal stay on the existing path.
    fn prune_expired_active_proposals(
        platform: &mut SocialPlatform,
        group_id: &str,
    ) -> Result<(), SocialError> {
        let ids = Self::group_active_proposal_ids(platform, group_id);
        for proposal_id in ids {
            let proposal_path = format!("groups/{group_id}/proposals/{proposal_id}");
            let Some(proposal_data) = platform.storage_get(&proposal_path) else {
                continue;
            };
            let status = ProposalStatus::from_json_status(
                proposal_data.get("status").and_then(|v| v.as_str()),
            )?;
            if status != ProposalStatus::Active {
                continue;
            }
            let created_at: u64 = proposal_data
                .get("created_at")
                .and_then(|v| v.as_str())
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(0);
            let voting_config = Self::parse_proposal_voting_config(&proposal_data)?;
            let expires_at = created_at.saturating_add(voting_config.voting_period.0);
            if env::block_timestamp() > expires_at {
                // Full Expired events for a whole 64-proposal index exceed the
                // 16 KiB receipt log limit, which would abort the new proposal.
                // Bond release, status, and index removal still use the expire path.
                Self::expire_proposal_for_prune(platform, group_id, &proposal_id)?;
            }
        }
        Ok(())
    }

    fn index_group_active_proposal(
        platform: &mut SocialPlatform,
        group_id: &str,
        proposal_id: &str,
    ) -> Result<(), SocialError> {
        let path = Self::group_active_proposals_path(group_id);
        let mut ids = Self::group_active_proposal_ids(platform, group_id);
        if !ids.iter().any(|id| id == proposal_id) {
            if ids.len() >= crate::constants::MAX_ACTIVE_PROPOSALS_PER_GROUP {
                return Err(invalid_input!(
                    "Group has reached the active proposal limit"
                ));
            }
            ids.push(proposal_id.to_string());
        }
        platform.storage_set(&path, &json!(ids))?;
        Ok(())
    }

    /// Index a pre-upgrade active proposal on the next vote so later removals
    /// can adjust its tally. If the group is already at the cap, the proposal
    /// stays on the stored counts (old rules).
    pub(super) fn ensure_group_active_proposal(
        platform: &mut SocialPlatform,
        group_id: &str,
        proposal_id: &str,
    ) -> Result<(), SocialError> {
        let ids = Self::group_active_proposal_ids(platform, group_id);
        if ids.iter().any(|id| id == proposal_id) {
            return Ok(());
        }
        if ids.len() >= crate::constants::MAX_ACTIVE_PROPOSALS_PER_GROUP {
            return Ok(());
        }
        Self::index_group_active_proposal(platform, group_id, proposal_id)
    }

    fn unindex_group_active_proposal(
        platform: &mut SocialPlatform,
        group_id: &str,
        proposal_id: &str,
    ) -> Result<(), SocialError> {
        let path = Self::group_active_proposals_path(group_id);
        let mut ids = Self::group_active_proposal_ids(platform, group_id);
        let before = ids.len();
        ids.retain(|id| id != proposal_id);
        if ids.len() != before {
            platform.storage_set(&path, &json!(ids))?;
        }
        Ok(())
    }

    /// Drop a removed member's vote from every indexed active proposal.
    /// Work is bounded by `MAX_ACTIVE_PROPOSALS_PER_GROUP`.
    pub fn adjust_tallies_for_removed_voter(
        platform: &mut SocialPlatform,
        group_id: &str,
        voter: &AccountId,
    ) -> Result<(), SocialError> {
        let ids = Self::group_active_proposal_ids(platform, group_id);
        for proposal_id in ids {
            let proposal_path = format!("groups/{group_id}/proposals/{proposal_id}");
            let Some(proposal_data) = platform.storage_get(&proposal_path) else {
                continue;
            };
            let status = ProposalStatus::from_json_status(
                proposal_data.get("status").and_then(|v| v.as_str()),
            )?;
            if status != ProposalStatus::Active {
                continue;
            }
            let vote_path = format!("groups/{group_id}/votes/{proposal_id}/{voter}");
            let Some(vote) = platform.storage_get(&vote_path) else {
                continue;
            };
            if vote.get("discounted").and_then(|v| v.as_bool()) == Some(true) {
                continue;
            }
            let approve = vote
                .get("approve")
                .and_then(|v| v.as_bool())
                .unwrap_or(false);
            let tally_path = format!("groups/{group_id}/votes/{proposal_id}");
            let Some(mut tally_val) = platform.storage_get(&tally_path) else {
                continue;
            };
            if let Some(obj) = tally_val.as_object_mut() {
                let total = obj
                    .get("total_votes")
                    .and_then(|v| v.as_u64())
                    .unwrap_or(0)
                    .saturating_sub(1);
                obj.insert("total_votes".to_string(), json!(total));
                if approve {
                    let yes = obj
                        .get("yes_votes")
                        .and_then(|v| v.as_u64())
                        .unwrap_or(0)
                        .saturating_sub(1);
                    obj.insert("yes_votes".to_string(), json!(yes));
                }
            }
            platform.storage_set(&tally_path, &tally_val)?;
            if let Some(obj) = vote.as_object() {
                let mut discounted = obj.clone();
                discounted.insert("discounted".to_string(), json!(true));
                platform.storage_set(&vote_path, &json!(discounted))?;
            }
        }
        Ok(())
    }

    fn index_active_proposal(
        platform: &mut SocialPlatform,
        group_id: &str,
        proposer: &AccountId,
        proposal_id: &str,
    ) -> Result<(), SocialError> {
        let path = Self::active_proposal_index_path(group_id, proposer);
        let mut ids = platform
            .storage_get(&path)
            .and_then(|v| serde_json::from_value::<Vec<String>>(v).ok())
            .unwrap_or_default();
        if !ids.iter().any(|id| id == proposal_id) {
            ids.push(proposal_id.to_string());
        }
        platform.storage_set(&path, &json!(ids))?;
        Ok(())
    }

    fn unindex_active_proposal(
        platform: &mut SocialPlatform,
        group_id: &str,
        proposer: &AccountId,
        proposal_id: &str,
    ) -> Result<(), SocialError> {
        let path = Self::active_proposal_index_path(group_id, proposer);
        let mut ids = platform
            .storage_get(&path)
            .and_then(|v| serde_json::from_value::<Vec<String>>(v).ok())
            .unwrap_or_default();
        ids.retain(|id| id != proposal_id);
        platform.storage_set(&path, &json!(ids))?;
        Ok(())
    }

    pub fn cancel_proposals_for_removed_proposer(
        platform: &mut SocialPlatform,
        group_id: &str,
        proposer: &AccountId,
    ) -> Result<(), SocialError> {
        let path = Self::active_proposal_index_path(group_id, proposer);
        let ids = platform
            .storage_get(&path)
            .and_then(|v| serde_json::from_value::<Vec<String>>(v).ok())
            .unwrap_or_default();
        for proposal_id in ids {
            let proposal_path = format!("groups/{group_id}/proposals/{proposal_id}");
            let Some(proposal_data) = platform.storage_get(&proposal_path) else {
                continue;
            };
            let status = ProposalStatus::from_json_status(
                proposal_data.get("status").and_then(|v| v.as_str()),
            )?;
            if status == ProposalStatus::Active {
                Self::update_proposal_status(
                    platform,
                    group_id,
                    &proposal_id,
                    ProposalStatus::Cancelled,
                )?;
            }
        }
        Ok(())
    }
}
