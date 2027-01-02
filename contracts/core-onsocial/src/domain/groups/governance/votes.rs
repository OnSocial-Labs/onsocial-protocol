use near_sdk::{
    AccountId, env,
    serde_json::{self, json},
};

use crate::domain::groups::GroupStorage;
use crate::domain::groups::proposal_types::{ProposalType, VoteTally};
use crate::state::models::{DataValue, SocialPlatform};
use crate::{SocialError, invalid_input, permission_denied};

use super::events;
use super::proposals::GroupGovernance;
use super::status::ProposalStatus;

impl GroupGovernance {
    pub fn vote_on_proposal(
        platform: &mut SocialPlatform,
        group_id: &str,
        proposal_id: &str,
        voter: &AccountId,
        approve: bool,
    ) -> Result<(), SocialError> {
        let proposal_path = format!("groups/{}/proposals/{}", group_id, proposal_id);
        let tally_path = format!("groups/{}/votes/{}", group_id, proposal_id);
        let vote_path = format!("groups/{}/votes/{}/{}", group_id, proposal_id, voter);
        let member_path = format!("groups/{}/members/{}", group_id, voter);

        let proposal_data = platform
            .storage_get(&proposal_path)
            .ok_or_else(|| invalid_input!("Proposal not found"))?;

        let mut tally: VoteTally = platform
            .storage_get(&tally_path)
            .and_then(|v| serde_json::from_value(v).ok())
            .ok_or_else(|| invalid_input!("Vote tally not found"))?;

        let member_entry = platform.get_entry(&member_path);
        let (is_member, member_info) = if let Some(entry) = &member_entry {
            let is_active = matches!(entry.value, DataValue::Value(_));
            let info = if is_active {
                if let DataValue::Value(data) = &entry.value {
                    serde_json::from_slice::<serde_json::Value>(data).ok()
                } else {
                    None
                }
            } else {
                None
            };
            (is_active, info)
        } else {
            (false, None)
        };
        if !is_member {
            return Err(permission_denied!(
                "vote",
                &format!("groups/{}/proposals/{}", group_id, proposal_id)
            ));
        }

        if GroupStorage::is_blacklisted(platform, group_id, voter) {
            return Err(permission_denied!(
                "vote",
                "Blacklisted members cannot vote on proposals"
            ));
        }

        if let Some(ref member_info) = member_info {
            let joined_at = member_info
                .get("joined_at")
                .and_then(|v| v.as_str())
                .and_then(|s| s.parse::<u64>().ok())
                .unwrap_or(0);

            if joined_at > tally.created_at.0 {
                return Err(invalid_input!(
                    "Cannot vote: you joined the group after this proposal was created"
                ));
            }
        }

        let proposer_id = proposal_data
            .get("proposer")
            .and_then(|v| v.as_str())
            .unwrap_or("");
        if !proposer_id.is_empty()
            && !crate::domain::groups::permissions::kv::membership::is_group_member(
                platform,
                group_id,
                proposer_id,
            )
            && proposal_data.get("type").and_then(|v| v.as_str()) != Some("join_request")
        {
            Self::update_proposal_status(
                platform,
                group_id,
                proposal_id,
                ProposalStatus::Cancelled,
            )?;
            return Err(invalid_input!(
                "Proposal cancelled because the proposer is no longer a member"
            ));
        }

        let status =
            ProposalStatus::from_json_status(proposal_data.get("status").and_then(|v| v.as_str()))?;

        if status != ProposalStatus::Active {
            return Err(invalid_input!("Proposal is not active"));
        }

        let previous_vote = platform
            .storage_get(&vote_path)
            .as_ref()
            .and_then(|v| v.get("approve"))
            .and_then(|v| v.as_bool());

        if previous_vote.is_some() {
            return Err(invalid_input!(
                "You have already voted on this proposal. Vote changes are not allowed."
            ));
        }

        let voting_config = Self::parse_proposal_voting_config(&proposal_data)?;

        if tally.is_expired(voting_config.voting_period.0) {
            return Err(invalid_input!("Voting period has expired"));
        }

        let voter_nonce =
            crate::domain::groups::permissions::kv::membership::get_group_member_nonce(
                platform,
                group_id,
                voter.as_str(),
            )
            .unwrap_or(0);
        tally
            .voters
            .push(crate::domain::groups::proposal_types::VoteRecord {
                voter: voter.clone(),
                approve,
                nonce: voter_nonce,
            });
        Self::recount_eligible_votes(platform, group_id, &mut tally);

        let vote_data = json!({
            "voter": voter,
            "approve": approve,
            "timestamp": env::block_timestamp().to_string(),
            "nonce": voter_nonce
        });

        platform.storage_set(&vote_path, &vote_data)?;
        let tally_value = json!(tally);
        platform.storage_set(&tally_path, &tally_value)?;

        let should_execute = tally.meets_thresholds(
            voting_config.participation_quorum_bps,
            voting_config.majority_threshold_bps,
        );
        let should_reject = tally.is_defeat_inevitable(
            voting_config.participation_quorum_bps,
            voting_config.majority_threshold_bps,
        );

        if should_execute {
            if let Some(proposal_type_val) = proposal_data.get("data") {
                let proposal_type =
                    serde_json::from_value::<ProposalType>(proposal_type_val.clone())
                        .map_err(|_| invalid_input!("Failed to parse proposal type"))?;

                let proposer = proposal_data
                    .get("proposer")
                    .and_then(|v| v.as_str())
                    .and_then(|s| s.parse::<near_sdk::AccountId>().ok())
                    .ok_or_else(|| invalid_input!("Proposal missing proposer"))?;
                let executor = Self::group_owner_account(platform, group_id)?;

                if proposal_type.should_skip_execution() {
                    Self::update_proposal_status(
                        platform,
                        group_id,
                        proposal_id,
                        ProposalStatus::ExecutedSkipped,
                    )?;
                } else {
                    let prev_payer = platform.execution_payer.clone();
                    platform.set_execution_payer(proposer.clone());
                    let exec_result =
                        proposal_type.execute(platform, group_id, proposal_id, &executor);
                    platform.execution_payer = prev_payer;

                    match exec_result {
                        Ok(()) => {
                            Self::update_proposal_status(
                                platform,
                                group_id,
                                proposal_id,
                                ProposalStatus::Executed,
                            )?;
                        }
                        Err(_) => {
                            let status = if proposal_type.has_recoverable_execution_errors() {
                                ProposalStatus::ExecutedSkipped
                            } else {
                                ProposalStatus::Failed
                            };
                            Self::update_proposal_status(platform, group_id, proposal_id, status)?;
                        }
                    }
                }
            }
        } else if should_reject {
            Self::update_proposal_status(
                platform,
                group_id,
                proposal_id,
                ProposalStatus::Rejected,
            )?;
        }

        events::VoteCast {
            voter,
            group_id,
            proposal_id,
            approve,
            tally: &tally,
            should_execute,
            should_reject,
            vote_path: &vote_path,
            vote_value: vote_data,
            tally_path: &tally_path,
            tally_value,
        }
        .emit()?;

        Ok(())
    }

    pub(super) fn recount_eligible_votes(
        platform: &SocialPlatform,
        group_id: &str,
        tally: &mut VoteTally,
    ) {
        if tally.voters.is_empty() {
            return;
        }
        let mut yes = 0u64;
        let mut total = 0u64;
        for record in &tally.voters {
            if !Self::vote_still_counts(platform, group_id, tally.created_at.0, record) {
                continue;
            }
            total = total.saturating_add(1);
            if record.approve {
                yes = yes.saturating_add(1);
            }
        }
        tally.yes_votes = yes;
        tally.total_votes = total;
    }

    fn vote_still_counts(
        platform: &SocialPlatform,
        group_id: &str,
        created_at: u64,
        record: &crate::domain::groups::proposal_types::VoteRecord,
    ) -> bool {
        if !GroupStorage::is_member(platform, group_id, &record.voter) {
            return false;
        }
        let nonce = crate::domain::groups::permissions::kv::membership::get_group_member_nonce(
            platform,
            group_id,
            record.voter.as_str(),
        )
        .unwrap_or(0);
        if record.nonce != 0 && nonce != record.nonce {
            return false;
        }
        let member_path = format!("groups/{}/members/{}", group_id, record.voter);
        let joined_at = platform
            .storage_get(&member_path)
            .and_then(|v| {
                v.get("joined_at")
                    .and_then(|j| j.as_str())
                    .and_then(|s| s.parse::<u64>().ok())
            })
            .unwrap_or(0);
        joined_at <= created_at
    }

    pub(super) fn group_owner_account(
        platform: &SocialPlatform,
        group_id: &str,
    ) -> Result<AccountId, SocialError> {
        let config = GroupStorage::get_group_config(platform, group_id)
            .ok_or_else(|| invalid_input!("Group not found"))?;
        Ok(crate::domain::groups::config::GroupConfig::try_from_value(&config)?.owner)
    }
}
