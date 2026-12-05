use near_sdk::AccountId;
use near_sdk::serde_json::Value;

use crate::SocialError;
use crate::state::execute::ExecuteContext;
use crate::state::models::SocialPlatform;

impl SocialPlatform {
    fn prepare_group_storage(&mut self, ctx: &mut ExecuteContext) {
        if ctx.attached_balance > 0 {
            self.credit_storage_balance(&ctx.actor_id, ctx.attached_balance);
            ctx.attached_balance = 0;
        }
        self.set_execution_payer(ctx.actor_id.clone());
    }

    fn cleanup_group_storage(&mut self) {
        self.clear_execution_payer();
    }

    fn require_proposal_storage_deposit(&self, actor_id: &AccountId) -> Result<(), SocialError> {
        let available = self
            .user_storage
            .get(actor_id)
            .map(|s| s.available_balance())
            .unwrap_or(0);

        if available < crate::constants::MIN_PROPOSAL_DEPOSIT {
            return Err(crate::invalid_input!(
                "Minimum 0.1 NEAR in storage balance required to create a proposal"
            ));
        }

        Ok(())
    }

    fn join_group_requires_proposal_deposit(&self, group_id: &str) -> Result<bool, SocialError> {
        let config = crate::domain::groups::routing::validate_group_operation(self, group_id)?;
        crate::domain::groups::routing::is_group_member_driven(&config)
    }

    pub(super) fn execute_action_create_group(
        &mut self,
        group_id: &str,
        config: Value,
        ctx: &mut ExecuteContext,
    ) -> Result<(), SocialError> {
        self.prepare_group_storage(ctx);
        let result = self.create_group(group_id.to_string(), config, &ctx.actor_id);
        self.cleanup_group_storage();
        result
    }

    fn refuse_session_member_driven_proposal(
        &self,
        group_id: &str,
        ctx: &ExecuteContext,
    ) -> Result<(), SocialError> {
        if ctx.key_gate != crate::domain::authz::session_gate::KeyGate::Session {
            return Ok(());
        }
        let config = crate::domain::groups::routing::validate_group_operation(self, group_id)?;
        if crate::domain::groups::routing::is_group_member_driven(&config)? {
            return Err(crate::permission_denied!("session_action", group_id));
        }
        Ok(())
    }

    pub(super) fn execute_action_join_group(
        &mut self,
        group_id: &str,
        ctx: &mut ExecuteContext,
    ) -> Result<(), SocialError> {
        self.prepare_group_storage(ctx);
        let result = (|| {
            self.refuse_session_member_driven_proposal(group_id, ctx)?;
            if self.join_group_requires_proposal_deposit(group_id)? {
                self.require_proposal_storage_deposit(&ctx.actor_id)?;
            }
            self.join_group(group_id.to_string(), &ctx.actor_id)
        })();
        self.cleanup_group_storage();
        result
    }

    pub(super) fn execute_action_leave_group(
        &mut self,
        group_id: &str,
        ctx: &mut ExecuteContext,
    ) -> Result<(), SocialError> {
        self.prepare_group_storage(ctx);
        let result = self.leave_group(group_id.to_string(), &ctx.actor_id);
        self.cleanup_group_storage();
        result
    }

    pub(super) fn execute_action_add_member(
        &mut self,
        group_id: &str,
        member_id: &AccountId,
        ctx: &mut ExecuteContext,
    ) -> Result<(), SocialError> {
        self.prepare_group_storage(ctx);
        let result = (|| {
            self.refuse_session_member_driven_proposal(group_id, ctx)?;
            self.add_group_member(group_id.to_string(), member_id.clone(), &ctx.actor_id)
        })();
        self.cleanup_group_storage();
        result
    }

    pub(super) fn execute_action_remove_member(
        &mut self,
        group_id: &str,
        member_id: &AccountId,
        ctx: &mut ExecuteContext,
    ) -> Result<(), SocialError> {
        self.prepare_group_storage(ctx);
        let result = (|| {
            self.refuse_session_member_driven_proposal(group_id, ctx)?;
            self.remove_group_member(group_id.to_string(), member_id.clone(), &ctx.actor_id)
        })();
        self.cleanup_group_storage();
        result
    }

    pub(super) fn execute_action_approve_join(
        &mut self,
        group_id: &str,
        requester_id: &AccountId,
        ctx: &mut ExecuteContext,
    ) -> Result<(), SocialError> {
        self.prepare_group_storage(ctx);
        let result =
            self.approve_join_request(group_id.to_string(), requester_id.clone(), &ctx.actor_id);
        self.cleanup_group_storage();
        result
    }

    pub(super) fn execute_action_reject_join(
        &mut self,
        group_id: &str,
        requester_id: &AccountId,
        reason: Option<&str>,
        ctx: &mut ExecuteContext,
    ) -> Result<(), SocialError> {
        self.prepare_group_storage(ctx);
        let result = self.reject_join_request(
            group_id.to_string(),
            requester_id.clone(),
            &ctx.actor_id,
            reason.map(|s| s.to_string()),
        );
        self.cleanup_group_storage();
        result
    }

    pub(super) fn execute_action_cancel_join(
        &mut self,
        group_id: &str,
        ctx: &mut ExecuteContext,
    ) -> Result<(), SocialError> {
        self.prepare_group_storage(ctx);
        let result = self.cancel_join_request(group_id.to_string(), &ctx.actor_id);
        self.cleanup_group_storage();
        result
    }

    pub(super) fn execute_action_blacklist(
        &mut self,
        group_id: &str,
        member_id: &AccountId,
        ctx: &mut ExecuteContext,
    ) -> Result<(), SocialError> {
        self.prepare_group_storage(ctx);
        let result = (|| {
            self.refuse_session_member_driven_proposal(group_id, ctx)?;
            self.blacklist_group_member(group_id.to_string(), member_id.clone(), &ctx.actor_id)
        })();
        self.cleanup_group_storage();
        result
    }

    pub(super) fn execute_action_unblacklist(
        &mut self,
        group_id: &str,
        member_id: &AccountId,
        ctx: &mut ExecuteContext,
    ) -> Result<(), SocialError> {
        self.prepare_group_storage(ctx);
        let result = (|| {
            self.refuse_session_member_driven_proposal(group_id, ctx)?;
            self.unblacklist_group_member(group_id.to_string(), member_id.clone(), &ctx.actor_id)
        })();
        self.cleanup_group_storage();
        result
    }

    pub(super) fn execute_action_transfer_ownership(
        &mut self,
        group_id: &str,
        new_owner: &AccountId,
        remove_old_owner: Option<bool>,
        ctx: &mut ExecuteContext,
    ) -> Result<(), SocialError> {
        self.prepare_group_storage(ctx);
        let result = self.transfer_group_ownership(
            group_id.to_string(),
            new_owner.clone(),
            remove_old_owner,
            &ctx.actor_id,
        );
        self.cleanup_group_storage();
        result
    }

    pub(super) fn execute_action_set_privacy(
        &mut self,
        group_id: &str,
        is_private: bool,
        ctx: &mut ExecuteContext,
    ) -> Result<(), SocialError> {
        self.prepare_group_storage(ctx);
        let result = self.set_group_privacy(group_id.to_string(), is_private, &ctx.actor_id);
        self.cleanup_group_storage();
        result
    }

    pub(super) fn execute_action_update_metadata(
        &mut self,
        group_id: &str,
        changes: Value,
        ctx: &mut ExecuteContext,
    ) -> Result<(), SocialError> {
        self.prepare_group_storage(ctx);
        let result = self.update_group_metadata(group_id.to_string(), changes, &ctx.actor_id);
        self.cleanup_group_storage();
        result
    }

    pub(super) fn execute_action_create_proposal(
        &mut self,
        group_id: &str,
        proposal_type: &str,
        changes: Value,
        auto_vote: Option<bool>,
        description: Option<String>,
        ctx: &mut ExecuteContext,
    ) -> Result<String, SocialError> {
        self.prepare_group_storage(ctx);

        self.require_proposal_storage_deposit(&ctx.actor_id)?;

        let result = self.create_group_proposal(
            group_id.to_string(),
            proposal_type.to_string(),
            changes,
            &ctx.actor_id,
            auto_vote,
            description,
        );
        self.cleanup_group_storage();
        result
    }

    pub(super) fn execute_action_vote(
        &mut self,
        group_id: &str,
        proposal_id: &str,
        approve: bool,
        ctx: &mut ExecuteContext,
    ) -> Result<(), SocialError> {
        self.prepare_group_storage(ctx);
        let result = self.vote_on_proposal(
            group_id.to_string(),
            proposal_id.to_string(),
            approve,
            &ctx.actor_id,
        );
        self.cleanup_group_storage();
        result
    }

    pub(super) fn execute_action_cancel_proposal(
        &mut self,
        group_id: &str,
        proposal_id: &str,
        ctx: &mut ExecuteContext,
    ) -> Result<(), SocialError> {
        self.prepare_group_storage(ctx);
        let result =
            self.cancel_proposal(group_id.to_string(), proposal_id.to_string(), &ctx.actor_id);
        self.cleanup_group_storage();
        result
    }

    // Permissionless: status write is paid from the proposer's bond, which
    // `update_proposal_status` unlocks before re-charging the tiny status diff.
    pub(super) fn execute_action_expire_proposal(
        &mut self,
        group_id: &str,
        proposal_id: &str,
        ctx: &mut ExecuteContext,
    ) -> Result<(), SocialError> {
        self.prepare_group_storage(ctx);

        let proposal_path = format!("groups/{}/proposals/{}", group_id, proposal_id);
        if let Some(proposer) = self
            .storage_get(&proposal_path)
            .and_then(|v| v.get("proposer").and_then(|s| s.as_str()).map(String::from))
            .and_then(|s| s.parse::<AccountId>().ok())
        {
            self.set_execution_payer(proposer);
        }

        let result = self.expire_proposal(group_id.to_string(), proposal_id.to_string());
        self.cleanup_group_storage();
        result
    }
}
