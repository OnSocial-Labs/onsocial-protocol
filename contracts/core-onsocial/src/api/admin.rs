use crate::{
    SocialError,
    config::{ContractInfo, GovernanceConfig},
    constants,
    events::{EventBatch, EventBuilder},
    state::{ContractStatus, models::SocialPlatform},
};
use near_sdk::json_types::Base58CryptoHash;
use near_sdk::{AccountId, Gas, NearToken, Promise, env, near, serde_json::Value};

use crate::api::guards::ContractGuards;

use crate::{Contract, ContractExt};

const GAS_MIGRATE: Gas = Gas::from_tgas(200);

#[near]
impl Contract {
    #[init]
    pub fn new() -> Self {
        Self {
            platform: SocialPlatform::new(),
        }
    }

    #[payable]
    #[handle_result]
    pub fn enter_read_only(&mut self) -> Result<bool, SocialError> {
        crate::status::enter_read_only(&mut self.platform)
    }

    #[payable]
    #[handle_result]
    pub fn resume_live(&mut self) -> Result<bool, SocialError> {
        crate::status::resume_live(&mut self.platform)
    }

    #[payable]
    #[handle_result]
    pub fn activate_contract(&mut self) -> Result<bool, SocialError> {
        crate::status::activate_contract(&mut self.platform)
    }

    pub fn get_contract_status(&self) -> ContractStatus {
        self.platform.status
    }

    pub fn get_version(&self) -> String {
        self.platform.version.clone()
    }

    pub fn get_config(&self) -> GovernanceConfig {
        self.platform.config.clone()
    }

    /// Returns full contract metadata: manager, version, status, and governance config.
    pub fn get_contract_info(&self) -> ContractInfo {
        ContractInfo {
            manager: self.platform.manager.clone(),
            version: self.get_version(),
            status: self.get_contract_status(),
            config: self.get_config(),
        }
    }

    #[payable]
    #[handle_result]
    pub fn update_config(
        &mut self,
        update: crate::config::ConfigUpdate,
    ) -> Result<(), SocialError> {
        ContractGuards::require_live_state(&self.platform)?;
        ContractGuards::require_manager_one_yocto(&self.platform)?;
        let caller = SocialPlatform::current_caller();

        if let Err(msg) = self.platform.config.validate_patch(&update) {
            return Err(crate::invalid_input!(msg));
        }

        let old_config = self.platform.config.clone();
        self.platform.config.apply_patch(&update);

        let mut batch = EventBatch::new();
        let path = format!(
            "{}/contract/config",
            SocialPlatform::platform_pool_account().as_str()
        );
        EventBuilder::new(
            constants::EVENT_TYPE_CONTRACT_UPDATE,
            "update_config",
            caller,
        )
        .with_path(&path)
        .with_field(
            "old_config",
            near_sdk::serde_json::to_value(old_config).unwrap_or(Value::Null),
        )
        .with_field(
            "new_config",
            near_sdk::serde_json::to_value(self.platform.config.clone()).unwrap_or(Value::Null),
        )
        .emit(&mut batch);
        batch.emit()?;

        Ok(())
    }

    #[payable]
    #[handle_result]
    pub fn update_manager(&mut self, new_manager: AccountId) -> Result<(), SocialError> {
        ContractGuards::require_live_state(&self.platform)?;
        ContractGuards::require_manager_one_yocto(&self.platform)?;
        let caller = SocialPlatform::current_caller();

        let old_manager = self.platform.manager.clone();
        self.platform.manager = new_manager.clone();

        let mut batch = EventBatch::new();
        let path = format!(
            "{}/contract/manager",
            SocialPlatform::platform_pool_account().as_str()
        );
        EventBuilder::new(
            constants::EVENT_TYPE_CONTRACT_UPDATE,
            "update_manager",
            caller,
        )
        .with_path(&path)
        .with_field("old_manager", old_manager.as_str())
        .with_field("new_manager", new_manager.as_str())
        .emit(&mut batch);
        batch.emit()?;

        Ok(())
    }

    #[payable]
    #[handle_result]
    pub fn update_contract(&mut self) -> Result<Promise, SocialError> {
        self.platform.require_manager_one_yocto()?;
        let code = env::input().expect("No input").to_vec();
        Ok(Promise::new(env::current_account_id())
            .deploy_contract(code)
            .function_call(
                "migrate".to_string(),
                vec![],
                NearToken::from_near(0),
                GAS_MIGRATE,
            )
            .as_return())
    }

    #[payable]
    #[handle_result]
    pub fn update_contract_from_hash(
        &mut self,
        code_hash: Base58CryptoHash,
    ) -> Result<Promise, SocialError> {
        self.platform.require_manager_one_yocto()?;
        Ok(Promise::new(env::current_account_id())
            .use_global_contract(code_hash)
            .function_call(
                "migrate".to_string(),
                vec![],
                NearToken::from_near(0),
                GAS_MIGRATE,
            )
            .as_return())
    }

    #[private]
    #[init(ignore_state)]
    pub fn migrate() -> Self {
        let mut contract: Self = env::state_read().expect("State read failed");
        let old_version = contract.platform.version.clone();
        contract.platform.version = env!("CARGO_PKG_VERSION").to_string();
        contract.platform.rewrite_step1_lookup_prefixes();

        let caller = SocialPlatform::current_caller();
        let path = format!(
            "{}/contract/upgrade",
            SocialPlatform::platform_pool_account().as_str()
        );

        let mut batch = EventBatch::new();
        EventBuilder::new(
            constants::EVENT_TYPE_CONTRACT_UPDATE,
            "contract_upgrade",
            caller,
        )
        .with_path(&path)
        .with_field("old_version", old_version.as_str())
        .with_field("new_version", contract.platform.version.as_str())
        .emit(&mut batch);
        let _ = batch.emit();

        contract
    }

    /// Temporary Step 1 batch migrator. Manager-only, `ReadOnly`, 1 yoctoNEAR.
    /// Accepts only legacy `0x00`/`0x01`/`0x03`/`0x04` map keys and UTF-8
    /// `DataEntry` keys that contain `/`. Destination-wins and retry-safe.
    #[payable]
    pub fn migrate_legacy_keys(
        &mut self,
        args: crate::state::migrate_legacy::MigrateLegacyKeysArgs,
    ) -> u32 {
        near_sdk::assert_one_yocto();
        if self.platform.status != ContractStatus::ReadOnly {
            env::panic_str("migrate_legacy_keys requires ReadOnly status");
        }
        self.platform
            .require_manager_one_yocto()
            .unwrap_or_else(|err| env::panic_str(&err.to_string()));
        let keys = crate::state::migrate_legacy::decode_keys(&args.keys);
        crate::state::migrate_legacy::migrate_legacy_key_batch(&keys)
    }
}
