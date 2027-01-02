use crate::tests::test_utils::*;
use crate::*;
use near_sdk::testing_env;

#[test]
fn fee_split_no_app_id() {
    let contract = new_contract();
    let price: u128 = 1_000_000_000_000_000_000_000_000;
    let (total, app, platform, revenue) = contract.calculate_fee_split(price, None).unwrap();

    assert_eq!(total, price * 200 / 10_000);
    assert_eq!(app, 0, "no app → no app split");
    assert_eq!(platform, price * 50 / 10_000);
    assert_eq!(revenue, total - platform);
}

#[test]
fn fee_split_with_app_pool() {
    let mut contract = new_contract();
    let app = "app".to_string();
    contract.app_pools.insert(
        app.clone(),
        (AppPool {
            owner_id: owner(),
            balance: U128(0),
            used_bytes: 0,
            max_user_bytes: 50_000,
            default_royalty: None,
            primary_sale_bps: 0,
            moderators: vec![],
            curated: false,
            metadata: None,
            creator_access: CreatorAccess::Open,
            approved_creators: vec![],
        })
        .into(),
    );

    let price: u128 = 10_000_000_000_000_000_000_000_000;
    let (total, app_amt, platform, revenue) = contract
        .calculate_fee_split(price, Some(app.as_str()))
        .unwrap();

    assert_eq!(total, price * 200 / 10_000);
    assert_eq!(app_amt, price * 50 / 10_000);
    assert_eq!(platform, 0, "app present → no platform split");
    assert_eq!(revenue, total - app_amt);
}

#[test]
fn fee_split_missing_app_pool_falls_to_platform() {
    let contract = new_contract();
    let app = "app".to_string();
    let (total, app_amt, platform, revenue) = contract
        .calculate_fee_split(1_000_000, Some(app.as_str()))
        .unwrap();

    assert_eq!(app_amt, 0, "pool not found → no app share");
    assert!(platform > 0, "falls back to platform");
    assert_eq!(total, revenue + platform);
}

#[test]
fn fee_split_zero_price() {
    let contract = new_contract();
    let (total, app, platform, revenue) = contract.calculate_fee_split(0, None).unwrap();
    assert_eq!((total, app, platform, revenue), (0, 0, 0, 0));
}

#[test]
fn route_fee_no_app_funds_platform() {
    let mut contract = new_contract();
    testing_env!(context(owner()).build());

    let before = contract.platform_storage_balance;
    let price: u128 = 1_000_000_000_000_000_000_000_000;
    let (revenue, app_amt) = contract.route_fee(price, None).unwrap();

    assert!(revenue > 0);
    assert_eq!(app_amt, 0);
    let expected_platform = price * 50 / 10_000;
    assert_eq!(
        contract.platform_storage_balance,
        before + expected_platform
    );
}

#[test]
fn transfer_marketplace_revenue_splits_when_secondary_set() {
    let mut contract = new_contract();
    testing_env!(context_with_deposit(owner(), 1).build());
    contract.set_fee_recipient_secondary(Some(buyer())).unwrap();

    // Odd amount: primary gets rest (ceil), secondary gets floor half.
    let revenue = 101u128;
    contract.transfer_marketplace_revenue(revenue);
    // Promise side effects aren't asserted in unit VM; this covers the branch.
    assert_eq!(contract.fee_recipient_secondary.as_ref(), Some(&buyer()));
}

#[test]
fn transfer_marketplace_revenue_odd_yocto_math() {
    let half = 101u128 / 2;
    let primary = 101u128.saturating_sub(half);
    assert_eq!(half, 50);
    assert_eq!(primary, 51);
}

#[test]
fn route_fee_with_app_funds_pool() {
    let mut contract = new_contract();
    testing_env!(context(owner()).build());

    let app = "app".to_string();
    contract.app_pools.insert(
        app.clone(),
        (AppPool {
            owner_id: owner(),
            balance: U128(0),
            used_bytes: 0,
            max_user_bytes: 50_000,
            default_royalty: None,
            primary_sale_bps: 0,
            moderators: vec![],
            curated: false,
            metadata: None,
            creator_access: CreatorAccess::Open,
            approved_creators: vec![],
        })
        .into(),
    );

    let price: u128 = 2_000_000_000_000_000_000_000_000;
    let (_revenue, app_amt) = contract.route_fee(price, Some(app.as_str())).unwrap();

    assert!(app_amt > 0);
    let pool = contract.app_pools.get(&app).unwrap();
    assert_eq!(pool.balance.0, app_amt, "pool credited with app share");
}

#[test]
fn route_fee_missing_pool_falls_to_platform() {
    let mut contract = new_contract();
    testing_env!(context(owner()).build());

    let app = "ghost".to_string();
    let before = contract.platform_storage_balance;

    let (_revenue, app_amt) = contract.route_fee(1_000_000, Some(app.as_str())).unwrap();
    assert_eq!(app_amt, 0, "pool missing → 0 returned for app_amt");
    assert!(contract.platform_storage_balance > before);
}

#[test]
fn update_fee_config_happy() {
    let mut contract = new_contract();
    testing_env!(context(owner()).build());

    let patch = FeeConfigUpdate {
        total_fee_bps: Some(300),
        app_pool_fee_bps: Some(80),
        platform_storage_fee_bps: Some(80),
    };
    contract.fee_config.validate_patch(&patch).unwrap();
    contract.fee_config.apply_patch(&patch);
    assert_eq!(contract.fee_config.total_fee_bps, 300);
    assert_eq!(contract.fee_config.app_pool_fee_bps, 80);
    assert_eq!(contract.fee_config.platform_storage_fee_bps, 80);
}

#[test]
fn update_fee_config_total_above_max_fails() {
    let contract = new_contract();
    testing_env!(context(owner()).build());

    let err = contract
        .fee_config
        .validate_patch(&FeeConfigUpdate {
            total_fee_bps: Some(301),
            ..Default::default()
        })
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidInput(_)));
}

#[test]
fn update_fee_config_app_exceeds_total_fails() {
    let contract = new_contract();
    testing_env!(context(owner()).build());

    let err = contract
        .fee_config
        .validate_patch(&FeeConfigUpdate {
            total_fee_bps: Some(200),
            app_pool_fee_bps: Some(100),
            platform_storage_fee_bps: Some(101),
        })
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidInput(_)));
}

#[test]
fn update_fee_config_platform_exceeds_total_fails() {
    let contract = new_contract();
    testing_env!(context(owner()).build());

    let err = contract
        .fee_config
        .validate_patch(&FeeConfigUpdate {
            total_fee_bps: Some(150),
            app_pool_fee_bps: Some(100),
            platform_storage_fee_bps: Some(51),
        })
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidInput(_)));
}

#[test]
fn update_fee_config_sum_exceeds_total_fails() {
    let contract = new_contract();
    testing_env!(context(owner()).build());

    let err = contract
        .fee_config
        .validate_patch(&FeeConfigUpdate {
            total_fee_bps: Some(150),
            app_pool_fee_bps: Some(80),
            platform_storage_fee_bps: Some(80),
        })
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidInput(_)));
}

#[test]
fn update_fee_config_partial_update() {
    let mut contract = new_contract();
    testing_env!(context(owner()).build());

    let patch = FeeConfigUpdate {
        total_fee_bps: Some(300),
        ..Default::default()
    };
    contract.fee_config.validate_patch(&patch).unwrap();
    contract.fee_config.apply_patch(&patch);
    assert_eq!(contract.fee_config.total_fee_bps, 300);
    assert_eq!(
        contract.fee_config.app_pool_fee_bps,
        DEFAULT_APP_POOL_FEE_BPS
    );
    assert_eq!(
        contract.fee_config.platform_storage_fee_bps,
        DEFAULT_PLATFORM_STORAGE_FEE_BPS
    );
}

#[test]
fn update_fee_config_boundary_max_bps() {
    let mut contract = new_contract();
    testing_env!(context(owner()).build());

    let patch = FeeConfigUpdate {
        total_fee_bps: Some(300),
        app_pool_fee_bps: Some(100),
        platform_storage_fee_bps: Some(100),
    };
    contract.fee_config.validate_patch(&patch).unwrap();
    contract.fee_config.apply_patch(&patch);
    assert_eq!(contract.fee_config.total_fee_bps, 300);
}

#[test]
fn update_fee_config_pool_above_max_fails() {
    let contract = new_contract();
    testing_env!(context(owner()).build());

    let err = contract
        .fee_config
        .validate_patch(&FeeConfigUpdate {
            total_fee_bps: Some(300),
            app_pool_fee_bps: Some(101),
            ..Default::default()
        })
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidInput(_)));
}

#[test]
fn update_fee_config_total_below_min_fails() {
    let contract = new_contract();
    testing_env!(context(owner()).build());

    let err = contract
        .fee_config
        .validate_patch(&FeeConfigUpdate {
            total_fee_bps: Some(99),
            ..Default::default()
        })
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidInput(_)));
}

#[test]
fn app_commission_no_app() {
    let contract = new_contract();
    assert_eq!(
        contract
            .calculate_app_commission(1_000_000, None, None)
            .unwrap(),
        0
    );
}

#[test]
fn app_commission_pool_zero_bps() {
    let mut contract = new_contract();
    let app = "app".to_string();
    contract.app_pools.insert(
        app.clone(),
        (AppPool {
            owner_id: owner(),
            balance: U128(0),
            used_bytes: 0,
            max_user_bytes: 50_000,
            default_royalty: None,
            primary_sale_bps: 0,
            moderators: vec![],
            curated: false,
            metadata: None,
            creator_access: CreatorAccess::Open,
            approved_creators: vec![],
        })
        .into(),
    );
    assert_eq!(
        contract
            .calculate_app_commission(1_000_000, Some("app"), None)
            .unwrap(),
        0
    );
}

#[test]
fn app_commission_computed() {
    let mut contract = new_contract();
    let app = "app".to_string();
    contract.app_pools.insert(
        app.clone(),
        (AppPool {
            owner_id: owner(),
            balance: U128(0),
            used_bytes: 0,
            max_user_bytes: 50_000,
            default_royalty: None,
            primary_sale_bps: 500,
            moderators: vec![],
            curated: false,
            metadata: None,
            creator_access: CreatorAccess::Open,
            approved_creators: vec![],
        })
        .into(),
    );

    let price: u128 = 10_000;
    let commission = contract
        .calculate_app_commission(price, Some(app.as_str()), None)
        .unwrap();
    assert_eq!(commission, price * 500 / 10_000);
}

#[test]
fn app_commission_snapshot_overrides_live_pool() {
    let mut contract = new_contract();
    let app = "app".to_string();
    contract.app_pools.insert(
        app.clone(),
        (AppPool {
            owner_id: owner(),
            balance: U128(0),
            used_bytes: 0,
            max_user_bytes: 50_000,
            default_royalty: None,
            primary_sale_bps: 900,
            moderators: vec![],
            curated: false,
            metadata: None,
            creator_access: CreatorAccess::Open,
            approved_creators: vec![],
        })
        .into(),
    );

    let price: u128 = 10_000;
    assert_eq!(
        contract
            .calculate_app_commission(price, Some(app.as_str()), Some(250))
            .unwrap(),
        price * 250 / 10_000
    );
}

#[test]
fn app_commission_sentinel_falls_back_to_live_pool() {
    let mut contract = new_contract();
    let app = "app".to_string();
    contract.app_pools.insert(
        app.clone(),
        (AppPool {
            owner_id: owner(),
            balance: U128(0),
            used_bytes: 0,
            max_user_bytes: 50_000,
            default_royalty: None,
            primary_sale_bps: 400,
            moderators: vec![],
            curated: false,
            metadata: None,
            creator_access: CreatorAccess::Open,
            approved_creators: vec![],
        })
        .into(),
    );

    let price: u128 = 10_000;
    assert_eq!(
        contract
            .calculate_app_commission(price, Some(app.as_str()), Some(u16::MAX))
            .unwrap(),
        price * 400 / 10_000
    );
}
