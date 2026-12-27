use near_sdk::AccountId;
use serde_json::Value;

use crate::SocialError;
use crate::events::EventBuilder;
use crate::state::models::SocialPlatform;
use crate::state::set_context::ApiOperationContext;

impl SocialPlatform {
    pub(crate) fn handle_api_shared_pool_deposit(
        &mut self,
        value: &Value,
        account_id: &AccountId,
        ctx: &mut ApiOperationContext,
    ) -> Result<(), SocialError> {
        let pool_id_str = value
            .get("pool_id")
            .and_then(|v| v.as_str())
            .ok_or_else(|| crate::invalid_input!("pool_id required for shared_pool_deposit"))?;

        let pool_id: AccountId = crate::validation::parse_account_id_str(
            pool_id_str,
            crate::invalid_input!("Invalid pool_id account ID"),
        )?;

        let amount: u128 = value
            .get("amount")
            .and_then(|v| v.as_str())
            .and_then(|s| s.parse::<u128>().ok())
            .ok_or_else(|| crate::invalid_input!("amount required for shared_pool_deposit"))?;

        Self::require_minimum_pool_deposit(amount)?;

        if account_id != &pool_id {
            return Err(crate::unauthorized!(
                "shared_pool_deposit",
                account_id.as_str()
            ));
        }

        // Use shared `attached_balance` for batch accounting.
        if *ctx.attached_balance < amount {
            return Err(crate::invalid_input!(
                "Insufficient deposit for shared pool"
            ));
        }

        *ctx.attached_balance = ctx.attached_balance.saturating_sub(amount);

        self.flush_accounting_maps();
        let mut storage = self.user_storage.get(&pool_id).cloned().unwrap_or_default();

        storage.storage_tracker.start_tracking();

        let mut pool = self
            .shared_storage_pools
            .get(&pool_id)
            .cloned()
            .unwrap_or_default();
        let previous_pool_balance = pool.storage_balance;
        pool.storage_balance = pool.storage_balance.saturating_add(amount);
        let new_pool_balance = pool.storage_balance;
        self.shared_storage_pools.insert(pool_id.clone(), pool);

        storage.storage_tracker.stop_tracking();
        let delta = storage.storage_tracker.delta();
        storage.storage_tracker.reset();

        match delta.cmp(&0) {
            std::cmp::Ordering::Greater => {
                storage.used_bytes = storage.used_bytes.saturating_add(delta as u64);
                storage.assert_storage_covered()?;
            }
            std::cmp::Ordering::Less => {
                storage.used_bytes = storage
                    .used_bytes
                    .saturating_sub(delta.unsigned_abs() as u64);
            }
            std::cmp::Ordering::Equal => {}
        }

        // Bounded subsidy: a first shared-pool deposit does not require a personal
        // storage balance on `pool_id`, and `assert_storage_covered` would reject
        // billing that account's user_storage record. Persist the 1 record per
        // pool after the tracker window.
        self.persist_user_storage(pool_id.clone(), &storage);

        EventBuilder::new(
            crate::constants::EVENT_TYPE_STORAGE_UPDATE,
            "pool_deposit",
            account_id.clone(),
        )
        .with_field("pool_id", pool_id.to_string())
        .with_field("amount", amount.to_string())
        .with_field("previous_pool_balance", previous_pool_balance.to_string())
        .with_field("new_pool_balance", new_pool_balance.to_string())
        .emit(ctx.event_batch);

        Ok(())
    }
}
