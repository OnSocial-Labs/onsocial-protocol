use near_sdk::AccountId;
use serde_json::Value;

use crate::SocialError;
use crate::events::EventBuilder;
use crate::state::models::{SharedStoragePool, SocialPlatform};
use crate::state::set_context::ApiOperationContext;

impl SocialPlatform {
    fn pool_unused_balance(pool: &SharedStoragePool) -> u128 {
        let reserved_bytes = pool.used_bytes.max(pool.shared_bytes);
        let reserved = crate::storage::utils::calculate_storage_balance_needed(reserved_bytes);
        pool.storage_balance.saturating_sub(reserved)
    }

    fn parse_optional_withdraw_amount(value: &Value) -> Result<Option<u128>, SocialError> {
        match value.get("amount") {
            None => Ok(None),
            Some(raw) => {
                let amount = raw
                    .as_str()
                    .and_then(|s| s.parse::<u128>().ok())
                    .ok_or_else(|| crate::invalid_input!("amount must be a decimal string"))?;
                Self::require_positive_amount(amount)?;
                Ok(Some(amount))
            }
        }
    }

    fn withdraw_pool_unused(
        &mut self,
        pool_key: &AccountId,
        requested: Option<u128>,
        recipient: &AccountId,
        event_batch: &mut crate::events::EventBatch,
        event_name: &str,
        extra_field: (&str, String),
    ) -> Result<u128, SocialError> {
        let mut pool = self
            .shared_pool_get(pool_key)
            .ok_or_else(|| crate::invalid_input!("Pool not found"))?;
        let unused = Self::pool_unused_balance(&pool);
        let amount = requested.unwrap_or(unused);
        if amount == 0 {
            return Err(crate::invalid_input!("Nothing to withdraw"));
        }
        if amount > unused {
            return Err(crate::invalid_input!(
                "Withdrawal amount exceeds unused pool balance"
            ));
        }

        let previous = pool.storage_balance;
        pool.storage_balance = pool.storage_balance.saturating_sub(amount);
        let new_balance = pool.storage_balance;
        self.shared_pool_insert(pool_key.clone(), pool);

        near_sdk::Promise::new(recipient.clone())
            .transfer(near_sdk::NearToken::from_yoctonear(amount))
            .then(
                crate::Contract::ext(near_sdk::env::current_account_id())
                    .with_unused_gas_weight(1)
                    .resolve_pool_withdraw(
                        pool_key.clone(),
                        near_sdk::json_types::U128(amount),
                        event_name.to_string(),
                        extra_field.0.to_string(),
                        extra_field.1.clone(),
                        recipient.clone(),
                    ),
            )
            .detach();

        EventBuilder::new(
            crate::constants::EVENT_TYPE_STORAGE_UPDATE,
            event_name,
            recipient.clone(),
        )
        .with_field(extra_field.0, extra_field.1)
        .with_field("amount", amount.to_string())
        .with_field("previous_pool_balance", previous.to_string())
        .with_field("new_pool_balance", new_balance.to_string())
        .emit(event_batch);

        Ok(amount)
    }

    pub(crate) fn handle_api_group_pool_withdraw(
        &mut self,
        value: &Value,
        account_id: &AccountId,
        ctx: &mut ApiOperationContext,
    ) -> Result<(), SocialError> {
        let group_id: String = value
            .get("group_id")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .ok_or_else(|| crate::invalid_input!("group_id required for group_pool_withdraw"))?;

        if self.group_is_member_driven(&group_id)? {
            return Err(crate::invalid_input!(
                "Member-driven groups require governance proposals for this action"
            ));
        }
        let owner = self.group_owner_account(&group_id)?;
        if account_id != &owner {
            return Err(crate::unauthorized!(
                "group_pool_withdraw",
                account_id.as_str()
            ));
        }
        self.apply_group_pool_withdraw(value, &owner, ctx.event_batch)
    }

    /// Governance executes as the group owner, not the proposer.
    pub(crate) fn apply_group_pool_withdraw(
        &mut self,
        value: &Value,
        owner: &AccountId,
        event_batch: &mut crate::events::EventBatch,
    ) -> Result<(), SocialError> {
        let group_id: String = value
            .get("group_id")
            .and_then(|v| v.as_str())
            .map(|s| s.to_string())
            .ok_or_else(|| crate::invalid_input!("group_id required for group_pool_withdraw"))?;
        let amount = Self::parse_optional_withdraw_amount(value)?;
        let pool_key = SharedStoragePool::group_pool_key(&group_id)?;
        self.withdraw_pool_unused(
            &pool_key,
            amount,
            owner,
            event_batch,
            "group_pool_withdraw",
            ("group_id", group_id),
        )?;
        Ok(())
    }

    pub(crate) fn handle_api_shared_pool_withdraw(
        &mut self,
        value: &Value,
        account_id: &AccountId,
        ctx: &mut ApiOperationContext,
    ) -> Result<(), SocialError> {
        let pool_id_str = value
            .get("pool_id")
            .and_then(|v| v.as_str())
            .ok_or_else(|| crate::invalid_input!("pool_id required for shared_pool_withdraw"))?;
        let pool_id: AccountId = crate::validation::parse_account_id_str(
            pool_id_str,
            crate::invalid_input!("Invalid pool_id account ID"),
        )?;
        if account_id != &pool_id {
            return Err(crate::unauthorized!(
                "shared_pool_withdraw",
                account_id.as_str()
            ));
        }
        let amount = Self::parse_optional_withdraw_amount(value)?;
        self.withdraw_pool_unused(
            &pool_id,
            amount,
            account_id,
            ctx.event_batch,
            "pool_withdraw",
            ("pool_id", pool_id.to_string()),
        )?;
        Ok(())
    }

    pub(crate) fn restore_pool_withdraw(
        &mut self,
        pool_key: &AccountId,
        amount: u128,
    ) -> Result<u128, SocialError> {
        let mut pool = self
            .shared_pool_get(pool_key)
            .ok_or_else(|| crate::invalid_input!("Pool not found"))?;
        pool.storage_balance = pool.storage_balance.saturating_add(amount);
        let restored = pool.storage_balance;
        self.shared_pool_insert(pool_key.clone(), pool);
        Ok(restored)
    }

    fn group_owner_account(&self, group_id: &str) -> Result<AccountId, SocialError> {
        let config = crate::domain::groups::GroupStorage::get_group_config(self, group_id)
            .ok_or_else(|| crate::invalid_input!("Group not found"))?;
        Ok(crate::domain::groups::config::GroupConfig::try_from_value(&config)?.owner)
    }
}
