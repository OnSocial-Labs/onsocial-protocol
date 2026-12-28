use crate::events::{EventBatch, EventBuilder};
use crate::state::models::{ContractStatus, DataEntry, SocialPlatform};
use crate::{
    config::GovernanceConfig,
    errors::*,
    invalid_input,
    storage::{
        PREFIX_GROUP_POOL_USAGE_BYTES, PREFIX_KEY_INDEX_BYTES,
        PREFIX_V1_GROUP_SPONSOR_DEFAULTS_BYTES, PREFIX_V1_GROUP_SPONSOR_QUOTAS_BYTES,
        PREFIX_V1_SHARED_STORAGE_POOLS_BYTES, PREFIX_V1_USER_STORAGE_BYTES,
    },
    unauthorized,
};
use near_sdk::store::TreeMap;
use near_sdk::{AccountId, NearToken, Promise, env, serde_json::Value, store::LookupMap};

pub struct UnusedDepositEventMeta<'a> {
    pub actor_id: &'a AccountId,
    pub payer_id: &'a AccountId,
    pub target_account: &'a AccountId,
}

impl SocialPlatform {
    #[inline(always)]
    pub fn current_caller() -> AccountId {
        env::predecessor_account_id()
    }

    #[inline(always)]
    pub fn platform_pool_account() -> AccountId {
        env::current_account_id()
    }

    #[inline(always)]
    pub fn new() -> Self {
        let manager = Self::current_caller();
        let config = GovernanceConfig::default();
        Self {
            version: env!("CARGO_PKG_VERSION").to_string(),
            status: ContractStatus::Genesis,
            manager,
            config: config.clone(),
            shared_storage_pools: LookupMap::new(PREFIX_V1_SHARED_STORAGE_POOLS_BYTES),
            user_storage: LookupMap::new(PREFIX_V1_USER_STORAGE_BYTES),
            group_pool_usage: LookupMap::new(PREFIX_GROUP_POOL_USAGE_BYTES),
            group_sponsor_quotas: LookupMap::new(PREFIX_V1_GROUP_SPONSOR_QUOTAS_BYTES),
            group_sponsor_defaults: LookupMap::new(PREFIX_V1_GROUP_SPONSOR_DEFAULTS_BYTES),
            key_index: TreeMap::new(PREFIX_KEY_INDEX_BYTES),
            execution_payer: None,
        }
    }

    pub fn storage_get(&self, key: &str) -> Option<Value> {
        if let Some(entry) = self.get_entry(key) {
            if let crate::state::models::DataValue::Value(data) = entry.value {
                serde_json::from_slice(&data).ok()
            } else {
                None
            }
        } else {
            None
        }
    }

    pub fn storage_set(&mut self, key: &str, value: &Value) -> Result<(), SocialError> {
        let serialized =
            serde_json::to_vec(value).map_err(|_| invalid_input!("Serialization failed"))?;

        if serialized.len() > self.config.max_value_bytes as usize {
            return Err(invalid_input!("Value payload too large"));
        }

        let entry = DataEntry {
            value: crate::state::models::DataValue::Value(serialized),
            block_height: near_sdk::env::block_height(),
        };

        self.insert_entry(key, entry).map(|_| ())
    }

    pub fn storage_get_string(&self, key: &str) -> Option<String> {
        if let Some(entry) = self.get_entry(key) {
            if let crate::state::models::DataValue::Value(data) = entry.value {
                String::from_utf8(data).ok()
            } else {
                None
            }
        } else {
            None
        }
    }

    pub fn storage_write_string(
        &mut self,
        key: &str,
        value: &str,
        attached_balance: Option<&mut u128>,
    ) -> Result<(), SocialError> {
        let data = value.as_bytes().to_vec();

        let entry = DataEntry {
            value: crate::state::models::DataValue::Value(data),
            block_height: near_sdk::env::block_height(),
        };

        self.insert_entry_with_fallback(key, entry, attached_balance)?;
        Ok(())
    }

    /// Write a string value and index the key inside the storage-tracker window.
    pub fn storage_write_string_indexed(
        &mut self,
        key: &str,
        value: &str,
        attached_balance: Option<&mut u128>,
    ) -> Result<(), SocialError> {
        let data = value.as_bytes().to_vec();

        let entry = DataEntry {
            value: crate::state::models::DataValue::Value(data),
            block_height: near_sdk::env::block_height(),
        };

        self.insert_indexed_entry_with_fallback(key, entry, attached_balance)?;
        Ok(())
    }
}

impl SocialPlatform {
    pub fn assert_storage_covered_with_platform(
        &self,
        storage: &crate::storage::Storage,
    ) -> Result<(), SocialError> {
        storage.assert_storage_covered()
    }

    /// Override storage payer for group paths during proposal execution.
    #[inline(always)]
    pub fn set_execution_payer(&mut self, payer: AccountId) {
        self.execution_payer = Some(payer);
    }

    #[inline(always)]
    pub fn clear_execution_payer(&mut self) {
        self.execution_payer = None;
    }

    #[inline(always)]
    pub fn validate_state(&self, require_manager: bool) -> Result<(), SocialError> {
        if self.status != ContractStatus::Live {
            return Err(SocialError::ContractReadOnly);
        }
        if require_manager {
            self.require_manager()?;
        }
        Ok(())
    }

    #[inline(always)]
    pub fn require_manager(&self) -> Result<(), SocialError> {
        let caller = Self::current_caller();
        if caller != self.manager {
            return Err(unauthorized!("manager_operation", caller.to_string()));
        }
        Ok(())
    }

    #[inline(always)]
    pub fn require_manager_one_yocto(&self) -> Result<(), SocialError> {
        if near_sdk::env::attached_deposit().as_yoctonear() != 1 {
            return Err(crate::invalid_input!(
                "Requires attached deposit of exactly 1 yoctoNEAR"
            ));
        }
        self.require_manager()
    }

    pub fn get_account_storage(&self, account_id: &str) -> Option<crate::storage::Storage> {
        let account_id_parsed: near_sdk::AccountId =
            crate::validation::parse_account_id_str_opt(account_id)?;
        self.user_storage_get(&account_id_parsed)
    }

    pub fn credit_storage_balance(&mut self, account_id: &near_sdk::AccountId, amount: u128) {
        if amount == 0 {
            return;
        }
        let mut storage = self.user_storage_get(account_id).unwrap_or_default();
        storage.balance.0 = storage.balance.0.saturating_add(amount);
        self.user_storage_insert(account_id.clone(), storage);
    }

    /// Locked balance is reserved and excluded from available balance.
    pub fn lock_storage_balance(
        &mut self,
        account_id: &AccountId,
        amount: u128,
    ) -> Result<(), SocialError> {
        let mut storage = self.user_storage_get(account_id).unwrap_or_default();
        storage.lock_balance(amount)?;
        self.user_storage_insert(account_id.clone(), storage);
        Ok(())
    }

    pub fn unlock_storage_balance(&mut self, account_id: &AccountId, amount: u128) {
        if let Some(mut storage) = self.user_storage_get(account_id) {
            storage.unlock_balance(amount);
            self.user_storage_insert(account_id.clone(), storage);
        }
    }

    pub fn finalize_unused_attached_deposit(
        &mut self,
        attached_balance: &mut u128,
        deposit_owner: &AccountId,
        refund_unused_deposit: bool,
        reason: &'static str,
        event_batch: &mut EventBatch,
        meta: Option<UnusedDepositEventMeta<'_>>,
    ) -> Result<(), SocialError> {
        let amount = *attached_balance;
        if amount == 0 {
            return Ok(());
        }

        if refund_unused_deposit {
            Promise::new(deposit_owner.clone())
                .transfer(NearToken::from_yoctonear(amount))
                .detach();

            let mut builder = EventBuilder::new(
                crate::constants::EVENT_TYPE_STORAGE_UPDATE,
                "refund_unused_deposit",
                deposit_owner.clone(),
            )
            .with_field("amount", amount.to_string());

            if let Some(meta) = meta {
                builder = builder
                    .with_field("actor_id", meta.actor_id.to_string())
                    .with_field("payer_id", meta.payer_id.to_string())
                    .with_target(meta.target_account);
            }

            builder.emit(event_batch);
        } else {
            let mut storage = self.user_storage_get(deposit_owner).unwrap_or_default();

            let previous_balance = storage.balance.0;
            storage.balance.0 = storage.balance.0.saturating_add(amount);
            let new_balance = storage.balance.0;

            self.user_storage_insert(deposit_owner.clone(), storage);

            let mut builder = EventBuilder::new(
                crate::constants::EVENT_TYPE_STORAGE_UPDATE,
                "auto_deposit",
                deposit_owner.clone(),
            )
            .with_field("amount", amount.to_string())
            .with_field("previous_balance", previous_balance.to_string())
            .with_field("new_balance", new_balance.to_string())
            .with_field("reason", reason);

            if let Some(meta) = meta {
                builder = builder
                    .with_field("actor_id", meta.actor_id.to_string())
                    .with_field("payer_id", meta.payer_id.to_string())
                    .with_target(meta.target_account);
            }

            builder.emit(event_batch);
        }

        *attached_balance = 0;
        Ok(())
    }
}

impl Default for SocialPlatform {
    fn default() -> Self {
        Self::new()
    }
}
