use crate::tests::test_utils::*;
use crate::*;
use near_sdk::json_types::U128;
use near_sdk::testing_env;

fn setup_contract() -> Contract {
    new_contract()
}

fn default_options() -> scarce::types::ScarceOptions {
    scarce::types::ScarceOptions {
        royalty: None,
        app_id: None,
        transferable: true,
        burnable: true,
    }
}

fn create_refundable_collection(contract: &mut Contract) {
    testing_env!(context(creator()).build());
    let config = CollectionConfig {
        collection_id: "refcol".to_string(),
        total_supply: 10,
        metadata_template: r#"{"title":"R"}"#.to_string(),
        price_near: U128(1_000_000),
        start_time: None,
        end_time: None,
        options: default_options(),
        renewable: false,
        revocation_mode: RevocationMode::None,
        max_redeems: Some(1),
        mint_mode: MintMode::Open,
        metadata: None,
        max_per_wallet: None,
        start_price: None,
        allowlist_price: None,
        max_per_purchase: None,
        random_assignment: false,
        uncancellable: false,
    };
    contract.create_collection(&creator(), config).unwrap();
}

fn mint_and_get_token(contract: &mut Contract) -> String {
    testing_env!(context_with_deposit(buyer(), 1_000_000).build());
    let action = Action::PurchaseFromCollection {
        collection_id: "refcol".into(),
        quantity: 1,
        max_price_per_token: U128(u128::MAX),
    };
    contract.execute(make_request(action)).unwrap();
    let col = contract.collections.get("refcol").unwrap();
    format!("refcol:{}", col.minted_count)
}

#[test]
fn cancel_collection_happy() {
    let mut contract = setup_contract();
    create_refundable_collection(&mut contract);
    let _token_id = mint_and_get_token(&mut contract);

    testing_env!(context_with_deposit(creator(), 500_000).build());
    contract
        .cancel_collection(&creator(), "refcol", U128(500_000), None, 500_000)
        .unwrap();

    let col = contract.get_collection("refcol".into()).unwrap();
    assert!(col.cancelled);
    assert_eq!(col.refund_pool.0, 500_000);
    assert_eq!(col.refund_per_token.0, 500_000);
}

#[test]
fn cancel_collection_not_found_fails() {
    let mut contract = setup_contract();
    testing_env!(context_with_deposit(creator(), 1_000).build());

    let err = contract
        .cancel_collection(&creator(), "nope", U128(100), None, 1_000)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::NotFound(_)));
}

#[test]
fn cancel_collection_already_cancelled_fails() {
    let mut contract = setup_contract();
    create_refundable_collection(&mut contract);
    let _token_id = mint_and_get_token(&mut contract);

    testing_env!(context_with_deposit(creator(), 500_000).build());
    contract
        .cancel_collection(&creator(), "refcol", U128(500_000), None, 500_000)
        .unwrap();

    let err = contract
        .cancel_collection(&creator(), "refcol", U128(500_000), None, 500_000)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidState(_)));
}

#[test]
fn cancel_collection_insufficient_deposit_fails() {
    let mut contract = setup_contract();
    create_refundable_collection(&mut contract);
    let _token_id = mint_and_get_token(&mut contract);

    let err = contract
        .cancel_collection(&creator(), "refcol", U128(500_000), None, 1)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InsufficientDeposit(_)));
}

#[test]
fn cancel_collection_short_deadline_fails() {
    let mut contract = setup_contract();
    create_refundable_collection(&mut contract);
    let _token_id = mint_and_get_token(&mut contract);

    let err = contract
        .cancel_collection(&creator(), "refcol", U128(500_000), Some(1_000), 500_000)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidInput(_)));
}

#[test]
fn claim_refund_happy() {
    let mut contract = setup_contract();
    create_refundable_collection(&mut contract);
    let token_id = mint_and_get_token(&mut contract);

    testing_env!(context_with_deposit(creator(), 500_000).build());
    contract
        .cancel_collection(&creator(), "refcol", U128(500_000), None, 500_000)
        .unwrap();

    contract
        .claim_refund(&buyer(), &token_id, "refcol")
        .unwrap();

    let token = contract.scarces_by_id.get(&token_id).unwrap();
    assert!(token.refunded);

    let col = contract.get_collection("refcol".into()).unwrap();
    assert_eq!(col.refund_pool.0, 0);
}

#[test]
fn claim_refund_not_cancelled_fails() {
    let mut contract = setup_contract();
    create_refundable_collection(&mut contract);
    let token_id = mint_and_get_token(&mut contract);

    let err = contract
        .claim_refund(&buyer(), &token_id, "refcol")
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidState(_)));
}

#[test]
fn claim_refund_not_token_owner_fails() {
    let mut contract = setup_contract();
    create_refundable_collection(&mut contract);
    let token_id = mint_and_get_token(&mut contract);

    testing_env!(context_with_deposit(creator(), 500_000).build());
    contract
        .cancel_collection(&creator(), "refcol", U128(500_000), None, 500_000)
        .unwrap();

    let err = contract
        .claim_refund(&creator(), &token_id, "refcol")
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::Unauthorized(_)));
}

#[test]
fn claim_refund_twice_fails() {
    let mut contract = setup_contract();
    create_refundable_collection(&mut contract);
    let token_id = mint_and_get_token(&mut contract);

    testing_env!(context_with_deposit(creator(), 500_000).build());
    contract
        .cancel_collection(&creator(), "refcol", U128(500_000), None, 500_000)
        .unwrap();

    contract
        .claim_refund(&buyer(), &token_id, "refcol")
        .unwrap();

    let err = contract
        .claim_refund(&buyer(), &token_id, "refcol")
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidState(_)));
}

#[test]
fn withdraw_unclaimed_before_deadline_fails() {
    let mut contract = setup_contract();
    create_refundable_collection(&mut contract);
    let _token_id = mint_and_get_token(&mut contract);

    testing_env!(context_with_deposit(creator(), 500_000).build());
    contract
        .cancel_collection(&creator(), "refcol", U128(500_000), None, 500_000)
        .unwrap();

    let err = contract
        .withdraw_unclaimed_refunds(&creator(), "refcol")
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidState(_)));
}

#[test]
fn withdraw_unclaimed_not_cancelled_fails() {
    let mut contract = setup_contract();
    create_refundable_collection(&mut contract);

    let err = contract
        .withdraw_unclaimed_refunds(&creator(), "refcol")
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidState(_)));
}

#[test]
fn withdraw_unclaimed_not_found_fails() {
    let mut contract = setup_contract();

    let err = contract
        .withdraw_unclaimed_refunds(&creator(), "nope")
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::NotFound(_)));
}

fn create_collection_with_cancel_flag(contract: &mut Contract, id: &str, uncancellable: bool) {
    testing_env!(context(creator()).build());
    let mut config = CollectionConfig {
        collection_id: id.to_string(),
        total_supply: 10,
        metadata_template: r#"{"title":"R"}"#.to_string(),
        price_near: U128(1_000_000),
        start_time: None,
        end_time: None,
        options: default_options(),
        renewable: false,
        revocation_mode: RevocationMode::None,
        max_redeems: Some(1),
        mint_mode: MintMode::Open,
        metadata: None,
        max_per_wallet: None,
        start_price: None,
        allowlist_price: None,
        max_per_purchase: None,
        random_assignment: false,
        uncancellable: false,
    };
    config.uncancellable = uncancellable;
    contract.create_collection(&creator(), config).unwrap();
}

#[test]
fn omitted_uncancellable_defaults_false() {
    let config: CollectionConfig = near_sdk::serde_json::from_str(
        r#"{
            "collection_id": "open-cancel",
            "total_supply": 10,
            "metadata_template": "{\"title\":\"T\"}",
            "price_near": "0"
        }"#,
    )
    .unwrap();
    assert!(!config.uncancellable);
}

#[test]
fn create_stores_uncancellable_flag() {
    let mut contract = setup_contract();
    create_collection_with_cancel_flag(&mut contract, "locked", true);
    let col = contract.get_collection("locked".into()).unwrap();
    assert!(col.uncancellable);
    let stats = contract.get_collection_stats("locked".into()).unwrap();
    assert!(stats.uncancellable);
}

#[test]
fn uncancellable_collection_rejects_cancel() {
    let mut contract = setup_contract();
    create_collection_with_cancel_flag(&mut contract, "locked", true);

    testing_env!(context_with_deposit(creator(), 500_000).build());
    let err = contract
        .cancel_collection(&creator(), "locked", U128(500_000), None, 500_000)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidState(_)));
    let col = contract.get_collection("locked".into()).unwrap();
    assert!(!col.cancelled);
    assert_eq!(col.refund_pool.0, 0);
}

#[test]
fn cancellable_collection_still_cancels_with_refund() {
    let mut contract = setup_contract();
    create_collection_with_cancel_flag(&mut contract, "open", false);
    testing_env!(context_with_deposit(buyer(), 1_000_000).build());
    contract
        .execute(make_request(Action::PurchaseFromCollection {
            collection_id: "open".into(),
            quantity: 1,
            max_price_per_token: U128(u128::MAX),
        }))
        .unwrap();

    testing_env!(context_with_deposit(creator(), 500_000).build());
    contract
        .cancel_collection(&creator(), "open", U128(500_000), None, 500_000)
        .unwrap();
    let col = contract.get_collection("open".into()).unwrap();
    assert!(col.cancelled);
    assert!(!col.uncancellable);
    assert_eq!(col.refund_per_token.0, 500_000);
}

#[test]
fn cancellable_collection_still_cancels_with_zero_refund() {
    let mut contract = setup_contract();
    create_collection_with_cancel_flag(&mut contract, "zero", false);
    testing_env!(context_with_deposit(buyer(), 1_000_000).build());
    contract
        .execute(make_request(Action::PurchaseFromCollection {
            collection_id: "zero".into(),
            quantity: 1,
            max_price_per_token: U128(u128::MAX),
        }))
        .unwrap();

    testing_env!(context(creator()).build());
    contract
        .cancel_collection(&creator(), "zero", U128(0), None, 0)
        .unwrap();
    let col = contract.get_collection("zero".into()).unwrap();
    assert!(col.cancelled);
    assert_eq!(col.refund_per_token.0, 0);
}

#[test]
fn uncancellable_collection_can_still_pause_resume_and_delete() {
    let mut contract = setup_contract();
    create_collection_with_cancel_flag(&mut contract, "locked-life", true);

    testing_env!(context(creator()).build());
    contract
        .pause_collection(&creator(), "locked-life")
        .unwrap();
    assert!(
        contract
            .get_collection("locked-life".into())
            .unwrap()
            .paused
    );
    contract
        .resume_collection(&creator(), "locked-life")
        .unwrap();
    assert!(
        !contract
            .get_collection("locked-life".into())
            .unwrap()
            .paused
    );

    contract
        .delete_collection(&creator(), "locked-life")
        .unwrap();
    assert!(contract.get_collection("locked-life".into()).is_none());
}
