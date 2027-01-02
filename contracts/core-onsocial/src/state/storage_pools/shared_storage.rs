use near_sdk::AccountId;
use serde_json::Value;

use crate::SocialError;
use crate::state::models::SocialPlatform;
use crate::state::set_context::ApiOperationContext;

impl SocialPlatform {
    pub(crate) fn handle_api_share_storage(
        &mut self,
        value: &Value,
        account_id: &AccountId,
        actor_id: &AccountId,
        ctx: &mut ApiOperationContext,
    ) -> Result<(), SocialError> {
        if actor_id != account_id {
            return Err(crate::unauthorized!("share_storage", actor_id.as_str()));
        }

        let target_id_str = value
            .get("target_id")
            .and_then(|v| v.as_str())
            .ok_or_else(|| crate::invalid_input!("target_id required for share_storage"))?;

        let target_id: AccountId = crate::validation::parse_account_id_str(
            target_id_str,
            crate::invalid_input!("Invalid target_id account ID"),
        )?;

        if account_id == &target_id {
            return Err(crate::invalid_input!("Cannot share storage with yourself"));
        }

        let max_bytes: u64 = value
            .get("max_bytes")
            .and_then(|v| v.as_u64())
            .ok_or_else(|| crate::invalid_input!("max_bytes required for share_storage"))?;

        self.handle_share_storage_atomic(account_id, &target_id, max_bytes, ctx.event_batch)
    }

    pub(crate) fn handle_api_return_shared_storage(
        &mut self,
        account_id: &AccountId,
        actor_id: &AccountId,
        ctx: &mut ApiOperationContext,
    ) -> Result<(), SocialError> {
        if actor_id != account_id {
            return Err(crate::unauthorized!(
                "return_shared_storage",
                actor_id.as_str()
            ));
        }
        self.handle_return_shared_storage_atomic(account_id, ctx.event_batch)
    }

    pub(crate) fn handle_api_accept_shared_storage(
        &mut self,
        value: &Value,
        account_id: &AccountId,
        actor_id: &AccountId,
        ctx: &mut ApiOperationContext,
    ) -> Result<(), SocialError> {
        if actor_id != account_id {
            return Err(crate::unauthorized!(
                "accept_shared_storage",
                actor_id.as_str()
            ));
        }
        let pool_id_str = value
            .get("pool_id")
            .and_then(|v| v.as_str())
            .ok_or_else(|| crate::invalid_input!("pool_id required for accept_shared_storage"))?;
        let pool_id: AccountId = crate::validation::parse_account_id_str(
            pool_id_str,
            crate::invalid_input!("Invalid pool_id account ID"),
        )?;
        self.handle_accept_shared_storage_atomic(account_id, &pool_id, ctx.event_batch)
    }

    pub(crate) fn handle_api_decline_shared_storage(
        &mut self,
        value: &Value,
        account_id: &AccountId,
        actor_id: &AccountId,
        ctx: &mut ApiOperationContext,
    ) -> Result<(), SocialError> {
        if actor_id != account_id {
            return Err(crate::unauthorized!(
                "decline_shared_storage",
                actor_id.as_str()
            ));
        }
        let pool_id_str = value
            .get("pool_id")
            .and_then(|v| v.as_str())
            .ok_or_else(|| crate::invalid_input!("pool_id required for decline_shared_storage"))?;
        let pool_id: AccountId = crate::validation::parse_account_id_str(
            pool_id_str,
            crate::invalid_input!("Invalid pool_id account ID"),
        )?;
        self.handle_decline_shared_storage_atomic(account_id, &pool_id, ctx.event_batch)
    }

    pub(crate) fn handle_api_withdraw_shared_storage_offer(
        &mut self,
        value: &Value,
        account_id: &AccountId,
        actor_id: &AccountId,
        ctx: &mut ApiOperationContext,
    ) -> Result<(), SocialError> {
        if actor_id != account_id {
            return Err(crate::unauthorized!(
                "withdraw_shared_storage_offer",
                actor_id.as_str()
            ));
        }
        let target_id_str = value
            .get("target_id")
            .and_then(|v| v.as_str())
            .ok_or_else(|| {
                crate::invalid_input!("target_id required for withdraw_shared_storage_offer")
            })?;
        let target_id: AccountId = crate::validation::parse_account_id_str(
            target_id_str,
            crate::invalid_input!("Invalid target_id account ID"),
        )?;
        self.handle_withdraw_shared_storage_offer_atomic(account_id, &target_id, ctx.event_batch)
    }
}
