#[cfg(test)]
mod wnear_tests {
    use crate::Contract;
    use crate::api::wnear::{read_wnear_account, write_wnear_account};
    use crate::tests::test_utils::*;
    use near_sdk::AccountId;
    use near_sdk::json_types::U128;
    use near_sdk::test_utils::accounts;
    use near_sdk::testing_env;

    fn wnear() -> AccountId {
        "wrap.near".parse().unwrap()
    }

    fn user_a() -> AccountId {
        test_account(1)
    }

    fn user_b() -> AccountId {
        test_account(2)
    }

    fn setup_with_wnear() -> Contract {
        let manager = accounts(0);
        let ctx = get_context(manager.clone());
        testing_env!(ctx.build());
        let mut contract = Contract::new();
        contract.platform.status = crate::state::models::ContractStatus::Live;

        let ctx = get_context_with_deposit(manager, 1);
        testing_env!(ctx.build());
        contract.set_wnear_account(Some(wnear())).unwrap();
        contract
    }

    #[test]
    fn set_wnear_account_stores_value() {
        let manager = accounts(0);
        let ctx = get_context(manager.clone());
        testing_env!(ctx.build());
        let mut contract = Contract::new();

        assert!(contract.get_wnear_account().is_none());

        let ctx = get_context_with_deposit(manager, 1);
        testing_env!(ctx.build());
        contract.set_wnear_account(Some(wnear())).unwrap();
        assert_eq!(contract.get_wnear_account(), Some(wnear()));
    }

    #[test]
    fn clear_wnear_account() {
        let mut contract = setup_with_wnear();
        assert!(contract.get_wnear_account().is_some());

        let manager = accounts(0);
        let ctx = get_context_with_deposit(manager, 1);
        testing_env!(ctx.build());
        contract.set_wnear_account(None).unwrap();
        assert!(contract.get_wnear_account().is_none());
    }

    #[test]
    fn set_wnear_non_manager_rejected() {
        let manager = accounts(0);
        let ctx = get_context(manager);
        testing_env!(ctx.build());
        let mut contract = Contract::new();

        let ctx = get_context_with_deposit(user_a(), 1);
        testing_env!(ctx.build());
        let result = contract.set_wnear_account(Some(wnear()));
        assert!(result.is_err());
    }

    #[test]
    fn set_wnear_requires_one_yocto() {
        let manager = accounts(0);
        let ctx = get_context(manager.clone());
        testing_env!(ctx.build());
        let mut contract = Contract::new();

        let mut ctx = get_context(manager);
        ctx.attached_deposit(near_sdk::NearToken::from_yoctonear(0));
        testing_env!(ctx.build());
        let result = contract.set_wnear_account(Some(wnear()));
        assert!(result.is_err());
    }

    #[test]
    fn raw_read_write_roundtrip() {
        let ctx = get_context(accounts(0));
        testing_env!(ctx.build());
        let _ = Contract::new();

        assert!(read_wnear_account().is_none());

        write_wnear_account(Some(&wnear()));
        assert_eq!(read_wnear_account(), Some(wnear()));

        write_wnear_account(None);
        assert!(read_wnear_account().is_none());
    }

    // Unit tests only exercise the failure branch because
    // `promise_results_count() == 0` in the VM test harness.

    #[test]
    fn on_wnear_unwrapped_returns_refund_on_failure() {
        let mut contract = setup_with_wnear();
        let amount = 5_000_000_000_000_000_000_000_000u128;

        let current = near_sdk::env::current_account_id();
        let ctx = get_context(current);
        testing_env!(ctx.build());

        let refund =
            contract.on_wnear_unwrapped(format!("user:{}", user_a()), U128(amount), Some(user_a()));
        assert_eq!(refund.0, amount);
    }

    #[test]
    fn on_wnear_unwrapped_does_not_credit_on_failure() {
        let mut contract = setup_with_wnear();
        let amount = 1_000_000_000_000_000_000_000_000u128;

        let current = near_sdk::env::current_account_id();
        let ctx = get_context(current);
        testing_env!(ctx.build());

        contract.on_wnear_unwrapped(format!("user:{}", user_a()), U128(amount), Some(user_a()));

        let storage = contract.platform.user_storage_get(&user_a());
        assert!(storage.is_none() || storage.unwrap().balance.0 == 0);
    }

    #[test]
    fn ft_on_transfer_refunds_when_not_live() {
        let mut contract = setup_with_wnear();
        contract.platform.status = crate::state::models::ContractStatus::ReadOnly;
        let amount = 5_000_000_000_000_000_000_000_000u128;

        let ctx = get_context(wnear());
        testing_env!(ctx.build());
        let result = contract.ft_on_transfer(user_a(), U128(amount), String::new());
        match result {
            near_sdk::PromiseOrValue::Value(refund) => assert_eq!(refund.0, amount),
            near_sdk::PromiseOrValue::Promise(_) => {
                panic!("ReadOnly must refund wNEAR, not unwrap")
            }
        }
    }

    #[test]
    fn on_wnear_unwrapped_platform_pool_returns_refund_on_failure() {
        let mut contract = setup_with_wnear();
        let amount = 2_000_000_000_000_000_000_000_000u128;

        let current = near_sdk::env::current_account_id();
        let ctx = get_context(current);
        testing_env!(ctx.build());

        let refund = contract.on_wnear_unwrapped(
            format!("platform_pool:{}", user_a()),
            U128(amount),
            Some(user_a()),
        );
        assert_eq!(refund.0, amount);
    }

    #[test]
    fn on_wnear_unwrapped_accepts_pre_upgrade_callback_without_refund_account() {
        let mut contract = setup_with_wnear();
        let amount = 5_000_000_000_000_000_000_000_000u128;

        let current = near_sdk::env::current_account_id();
        let ctx = get_context(current);
        testing_env!(ctx.build());

        let refund = contract.on_wnear_unwrapped(format!("user:{}", user_a()), U128(amount), None);
        assert_eq!(refund.0, amount);
    }

    fn readonly_unwrap_refund(refund_account: Option<AccountId>) {
        let mut contract = setup_with_wnear();
        contract.platform.status = crate::state::models::ContractStatus::ReadOnly;
        let amount = 5_000_000_000_000_000_000_000_000u128;
        let current = near_sdk::env::current_account_id();
        let ctx = get_context(current).build();
        testing_env!(
            ctx,
            near_sdk::test_vm_config(),
            near_sdk::RuntimeFeesConfig::test(),
            Default::default(),
            vec![near_sdk::PromiseResult::Successful(vec![])]
        );

        let refund =
            contract.on_wnear_unwrapped(format!("user:{}", user_a()), U128(amount), refund_account);
        assert_eq!(
            refund.0, 0,
            "ReadOnly unwrap must return 0 after native refund"
        );
        let storage = contract.platform.user_storage_get(&user_a());
        assert!(storage.is_none() || storage.unwrap().balance.0 == 0);
        let logs = near_sdk::test_utils::get_logs();
        assert!(
            logs.iter()
                .any(|log| log.contains("wnear_refunded_not_live")),
            "non-Live refund must emit wnear_refunded_not_live, logs={logs:?}"
        );
        assert!(
            logs.iter().any(|log| log.contains(&amount.to_string())),
            "non-Live refund event must include amount, logs={logs:?}"
        );
    }

    #[test]
    fn on_wnear_unwrapped_readonly_refunds_without_refund_account() {
        readonly_unwrap_refund(None);
    }

    #[test]
    fn on_wnear_unwrapped_readonly_refunds_with_refund_account() {
        readonly_unwrap_refund(Some(user_a()));
    }

    // ══════════════════════════════════════════════════════════════════════
    //  credit_storage_balance (simulates success path)
    // ══════════════════════════════════════════════════════════════════════

    #[test]
    fn credit_storage_creates_new_entry() {
        let mut contract = setup_with_wnear();
        let amount = 3_000_000_000_000_000_000_000_000u128;

        assert!(contract.platform.user_storage_get(&user_a()).is_none());

        contract.platform.credit_storage_balance(&user_a(), amount);

        let storage = contract.platform.user_storage_get(&user_a()).unwrap();
        assert_eq!(storage.balance.0, amount);
        assert_eq!(storage.used_bytes, 0);
        assert_eq!(storage.locked_balance.0, 0);
    }

    #[test]
    fn credit_storage_adds_to_existing() {
        let mut contract = setup_with_wnear();
        let initial = 2_000_000_000_000_000_000_000_000u128;
        let additional = 3_000_000_000_000_000_000_000_000u128;

        contract.platform.credit_storage_balance(&user_a(), initial);
        contract
            .platform
            .credit_storage_balance(&user_a(), additional);

        let storage = contract.platform.user_storage_get(&user_a()).unwrap();
        assert_eq!(storage.balance.0, initial + additional);
    }

    #[test]
    fn credit_storage_zero_is_noop() {
        let mut contract = setup_with_wnear();

        contract.platform.credit_storage_balance(&user_a(), 0);

        assert!(contract.platform.user_storage_get(&user_a()).is_none());
    }

    #[test]
    fn credit_storage_different_accounts_independent() {
        let mut contract = setup_with_wnear();
        let amount_a = 1_000_000_000_000_000_000_000_000u128;
        let amount_b = 5_000_000_000_000_000_000_000_000u128;

        contract
            .platform
            .credit_storage_balance(&user_a(), amount_a);
        contract
            .platform
            .credit_storage_balance(&user_b(), amount_b);

        assert_eq!(
            contract
                .platform
                .user_storage_get(&user_a())
                .unwrap()
                .balance
                .0,
            amount_a
        );
        assert_eq!(
            contract
                .platform
                .user_storage_get(&user_b())
                .unwrap()
                .balance
                .0,
            amount_b
        );
    }

    // ══════════════════════════════════════════════════════════════════════
    //  ft_on_transfer validation
    // ══════════════════════════════════════════════════════════════════════

    // ══════════════════════════════════════════════════════════════════════
    //  platform_pool_deposit_internal (simulates success path)
    // ══════════════════════════════════════════════════════════════════════

    #[test]
    fn platform_pool_deposit_credits_pool() {
        let mut contract = setup_with_wnear();
        let amount = 5_000_000_000_000_000_000_000_000u128;

        let mut batch = crate::events::EventBatch::new();
        contract
            .platform
            .platform_pool_deposit_internal(amount, &user_a(), &mut batch)
            .unwrap();

        let platform_account = crate::state::models::SocialPlatform::platform_pool_account();
        let pool = contract
            .platform
            .shared_pool_get(&platform_account)
            .unwrap();
        assert_eq!(pool.storage_balance, amount);
    }

    #[test]
    fn platform_pool_deposit_accumulates() {
        let mut contract = setup_with_wnear();
        let first = 2_000_000_000_000_000_000_000_000u128;
        let second = 3_000_000_000_000_000_000_000_000u128;

        let mut batch = crate::events::EventBatch::new();
        contract
            .platform
            .platform_pool_deposit_internal(first, &user_a(), &mut batch)
            .unwrap();
        contract
            .platform
            .platform_pool_deposit_internal(second, &user_b(), &mut batch)
            .unwrap();

        let platform_account = crate::state::models::SocialPlatform::platform_pool_account();
        let pool = contract
            .platform
            .shared_pool_get(&platform_account)
            .unwrap();
        assert_eq!(pool.storage_balance, first + second);
    }

    fn seed_uncovered_platform_storage(contract: &mut Contract) -> u128 {
        let platform = crate::state::models::SocialPlatform::platform_pool_account();
        let pool_before = 1_000u128;
        contract.platform.shared_pool_insert(
            platform.clone(),
            crate::state::models::SharedStoragePool {
                storage_balance: pool_before,
                used_bytes: 0,
                shared_bytes: 0,
            },
        );
        contract.platform.shared_storage_pools.flush();
        contract.platform.user_storage_insert(
            platform.clone(),
            crate::storage::Storage {
                used_bytes: 1_000_000,
                ..Default::default()
            },
        );
        contract.platform.user_storage.flush();
        pool_before
    }

    #[test]
    fn platform_pool_deposit_error_does_not_credit_pool() {
        let mut contract = setup_with_wnear();
        let pool_before = seed_uncovered_platform_storage(&mut contract);
        let platform = crate::state::models::SocialPlatform::platform_pool_account();
        let amount = 5_000_000_000_000_000_000_000_000u128;

        let mut batch = crate::events::EventBatch::new();
        let result =
            contract
                .platform
                .platform_pool_deposit_internal(amount, &user_a(), &mut batch);
        assert!(
            result.is_err(),
            "uncovered platform storage must reject the deposit, got {result:?}"
        );
        let pool_after = contract
            .platform
            .shared_pool_get(&platform)
            .map(|p| p.storage_balance)
            .unwrap_or(0);
        assert_eq!(
            pool_after, pool_before,
            "failed deposit must leave pool.storage_balance unchanged"
        );
        let logs = near_sdk::test_utils::get_logs();
        assert!(
            !logs.iter().any(|log| log.contains("platform_pool_deposit")),
            "failed deposit must not emit platform_pool_deposit, logs={logs:?}"
        );
    }

    #[test]
    fn on_wnear_unwrapped_platform_pool_error_refunds_once_without_credit() {
        let mut contract = setup_with_wnear();
        let pool_before = seed_uncovered_platform_storage(&mut contract);
        let platform = crate::state::models::SocialPlatform::platform_pool_account();
        let amount = 5_000_000_000_000_000_000_000_000u128;
        let current = near_sdk::env::current_account_id();
        testing_env!(
            get_context(current).build(),
            near_sdk::test_vm_config(),
            near_sdk::RuntimeFeesConfig::test(),
            Default::default(),
            vec![near_sdk::PromiseResult::Successful(vec![])]
        );

        let refund = contract.on_wnear_unwrapped(
            format!("platform_pool:{}", user_a()),
            U128(amount),
            Some(user_b()),
        );
        assert_eq!(refund.0, 0, "native refund path must return 0 to wNEAR");
        let pool_after = contract
            .platform
            .shared_pool_get(&platform)
            .map(|p| p.storage_balance)
            .unwrap_or(0);
        assert_eq!(
            pool_after, pool_before,
            "failed unwrap deposit must not credit the platform pool"
        );
        let logs = near_sdk::test_utils::get_logs();
        assert!(
            logs.iter()
                .any(|log| log.contains("wnear_platform_pool_deposit_failed")
                    || log.contains("platform_pool_deposit_failed")),
            "failure event must be emitted, logs={logs:?}"
        );
        assert!(
            !logs
                .iter()
                .any(|log| log.contains("\"operation\":\"platform_pool_deposit\"")),
            "deposit event must not fire on failure, logs={logs:?}"
        );
    }
}
