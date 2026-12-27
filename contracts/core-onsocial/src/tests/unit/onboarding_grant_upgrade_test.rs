//! After a code upgrade, stored 6,000 B platform grant fields stay in state.
//! Raising the minima does not rewrite them. A single `update_config` patch
//! must set both `platform_onboarding_bytes` and `platform_allowance_max_bytes`
//! to 8,000, because the first-write grant is the min of those two fields.

#[cfg(test)]
mod onboarding_grant_upgrade_tests {
    use crate::Contract;
    use crate::config::ConfigUpdate;
    use crate::constants::{
        MIN_PLATFORM_ALLOWANCE_MAX_BYTES, MIN_PLATFORM_DAILY_REFILL_BYTES,
        MIN_PLATFORM_ONBOARDING_BYTES,
    };
    use crate::tests::test_utils::*;
    use near_sdk::AccountId;

    fn live_contract(manager: &AccountId) -> Contract {
        near_sdk::testing_env!(get_context(manager.clone()).build());
        let mut contract = Contract::new();
        contract.platform.status = crate::state::models::ContractStatus::Live;
        contract
    }

    #[test]
    fn default_config_uses_eight_thousand_byte_grant() {
        assert_eq!(MIN_PLATFORM_ONBOARDING_BYTES, 8_000);
        assert_eq!(MIN_PLATFORM_ALLOWANCE_MAX_BYTES, 8_000);
        assert_eq!(MIN_PLATFORM_DAILY_REFILL_BYTES, 3_000);

        let manager = test_account(0);
        let contract = live_contract(&manager);
        let config = contract.get_config();
        assert_eq!(config.platform_onboarding_bytes, 8_000);
        assert_eq!(config.platform_allowance_max_bytes, 8_000);
        assert_eq!(config.platform_daily_refill_bytes, 3_000);
    }

    #[test]
    fn update_config_rejects_six_thousand_after_minimum_raise() {
        let manager = test_account(0);
        let contract = live_contract(&manager);
        let current = contract.get_config();

        let below_onboarding = ConfigUpdate {
            platform_onboarding_bytes: Some(6_000),
            ..Default::default()
        };
        assert!(
            current.validate_patch(&below_onboarding).is_err(),
            "platform_onboarding_bytes below 8,000 must be rejected"
        );

        let below_max = ConfigUpdate {
            platform_allowance_max_bytes: Some(6_000),
            ..Default::default()
        };
        assert!(
            current.validate_patch(&below_max).is_err(),
            "platform_allowance_max_bytes below 8,000 must be rejected"
        );
    }

    #[test]
    fn upgrade_from_six_thousand_needs_dual_field_update_config() {
        let manager = test_account(0);
        let mut contract = live_contract(&manager);

        // Simulate stored testnet state after a code upgrade: migrate keeps
        // the previous 6,000 B values even though the new minima are 8,000.
        contract.platform.config.platform_onboarding_bytes = 6_000;
        contract.platform.config.platform_allowance_max_bytes = 6_000;
        assert_eq!(contract.get_config().platform_onboarding_bytes, 6_000);
        assert_eq!(contract.get_config().platform_allowance_max_bytes, 6_000);

        near_sdk::testing_env!(get_context(manager.clone()).build());
        contract
            .update_config(ConfigUpdate {
                platform_onboarding_bytes: Some(8_000),
                platform_allowance_max_bytes: Some(8_000),
                ..Default::default()
            })
            .expect("single-patch update_config must raise both grant fields");

        let config = contract.get_config();
        assert_eq!(
            config.platform_onboarding_bytes, 8_000,
            "stored platform_onboarding_bytes must be 8000 after update_config"
        );
        assert_eq!(
            config.platform_allowance_max_bytes, 8_000,
            "stored platform_allowance_max_bytes must be 8000 after update_config"
        );
        assert_eq!(config.platform_daily_refill_bytes, 3_000);
        assert_eq!(
            config
                .platform_onboarding_bytes
                .min(config.platform_allowance_max_bytes),
            8_000,
            "first-write grant is min(onboarding, allowance_max)"
        );
    }

    #[test]
    fn raising_only_onboarding_leaves_grant_capped_at_old_max() {
        let manager = test_account(0);
        let mut contract = live_contract(&manager);
        contract.platform.config.platform_onboarding_bytes = 6_000;
        contract.platform.config.platform_allowance_max_bytes = 6_000;

        near_sdk::testing_env!(get_context(manager).build());
        contract
            .update_config(ConfigUpdate {
                platform_onboarding_bytes: Some(8_000),
                ..Default::default()
            })
            .expect("raising onboarding alone is a valid patch");

        let config = contract.get_config();
        assert_eq!(config.platform_onboarding_bytes, 8_000);
        assert_eq!(config.platform_allowance_max_bytes, 6_000);
        assert_eq!(
            config
                .platform_onboarding_bytes
                .min(config.platform_allowance_max_bytes),
            6_000,
            "grant stays 6,000 until platform_allowance_max_bytes is also raised"
        );
    }
}
