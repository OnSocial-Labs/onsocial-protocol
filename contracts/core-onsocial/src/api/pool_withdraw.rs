use crate::events::{EventBatch, EventBuilder};
use crate::{Contract, ContractExt};
use near_sdk::json_types::U128;
use near_sdk::{AccountId, env, near};

#[near]
impl Contract {
    /// Restores a pool debit when the withdraw transfer receipt fails.
    #[private]
    pub fn resolve_pool_withdraw(
        &mut self,
        pool_key: AccountId,
        amount: U128,
        event_name: String,
        extra_key: String,
        extra_value: String,
        recipient: AccountId,
    ) {
        if env::promise_results_count() == 1 && env::promise_result_checked(0, 0).is_ok() {
            return;
        }

        let restored = self
            .platform
            .restore_pool_withdraw(&pool_key, amount.0)
            .unwrap_or_else(|err| env::panic_str(&err.to_string()));

        let mut batch = EventBatch::new();
        EventBuilder::new(
            crate::constants::EVENT_TYPE_STORAGE_UPDATE,
            "pool_withdraw_transfer_failed",
            recipient.clone(),
        )
        .with_field("pool_key", pool_key.to_string())
        .with_field("amount", amount.0.to_string())
        .with_field("recipient", recipient.to_string())
        .with_field("withdraw_operation", event_name)
        .with_field(extra_key, extra_value)
        .with_field("restored_pool_balance", restored.to_string())
        .emit(&mut batch);
        let _ = batch.emit();
    }
}
