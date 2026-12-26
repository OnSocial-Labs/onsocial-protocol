use crate::*;
use near_sdk::json_types::U128;
use near_sdk::test_utils::{VMContextBuilder, get_logs};
use near_sdk::testing_env;

fn account(id: &str) -> AccountId {
    id.parse().unwrap()
}

fn owner() -> AccountId {
    account("owner.testnet")
}

fn token() -> AccountId {
    account("token.testnet")
}

fn beneficiary() -> AccountId {
    account("beneficiary.testnet")
}

fn context(predecessor: &AccountId, timestamp: u64) -> VMContextBuilder {
    let mut builder = VMContextBuilder::new();
    builder.predecessor_account_id(predecessor.clone());
    builder.current_account_id(account("vesting.testnet"));
    builder.block_timestamp(timestamp);
    builder
}

fn init_config(
    total_amount: u128,
    start_at_ns: u64,
    cliff_at_ns: u64,
    end_at_ns: u64,
) -> VestingInitConfig {
    VestingInitConfig {
        owner_id: owner(),
        token_id: token(),
        beneficiary_id: beneficiary(),
        total_amount: U128(total_amount),
        start_at_ns,
        cliff_at_ns,
        end_at_ns,
    }
}

fn new_contract() -> VestingContract {
    let owner = owner();
    testing_env!(context(&owner, 1).build());
    VestingContract::new(init_config(100, 10, 20, 110))
}

#[test]
#[should_panic(expected = "Invalid vesting schedule")]
fn init_rejects_zero_total_amount() {
    let owner = owner();
    testing_env!(context(&owner, 1).build());
    let _ = VestingContract::new(init_config(0, 10, 20, 110));
}

#[test]
#[should_panic(expected = "Cliff must be >= start")]
fn init_rejects_cliff_before_start() {
    let owner = owner();
    testing_env!(context(&owner, 1).build());
    let _ = VestingContract::new(init_config(100, 20, 10, 110));
}

#[test]
#[should_panic(expected = "End must be > cliff")]
fn init_rejects_end_not_after_cliff() {
    let owner = owner();
    testing_env!(context(&owner, 1).build());
    let _ = VestingContract::new(init_config(100, 10, 20, 20));
}

#[test]
fn emits_funded_event() {
    let mut contract = new_contract();
    testing_env!(context(&token(), 1).build());
    let _ = get_logs();

    contract
        .ft_on_transfer(owner(), U128(100), String::new())
        .unwrap();
    let logs = get_logs();

    assert_eq!(logs.len(), 1);
    assert!(logs[0].starts_with("EVENT_JSON:"));
    assert!(logs[0].contains("\"event\":\"VESTING_FUNDED\""));
    assert!(logs[0].contains("\"amount\":\"100\""));
}

#[test]
fn computes_zero_before_cliff() {
    let owner = owner();
    let contract = new_contract();
    testing_env!(context(&owner, 15).build());
    assert_eq!(contract.get_vested_amount().0, 0);
}

#[test]
fn computes_zero_at_cliff() {
    let owner = owner();
    let contract = new_contract();
    testing_env!(context(&owner, 20).build());
    assert_eq!(contract.get_vested_amount().0, 0);
}

#[test]
fn computes_full_amount_after_end() {
    let owner = owner();
    let contract = new_contract();
    testing_env!(context(&owner, 111).build());
    assert_eq!(contract.get_vested_amount().0, 100);
}

#[test]
fn ft_on_transfer_rejects_wrong_amount() {
    let mut contract = new_contract();
    testing_env!(context(&token(), 1).build());

    let result = contract.ft_on_transfer(owner(), U128(99), String::new());

    assert!(
        matches!(result, Err(VestingError::InvalidInput(message)) if message == "Funding amount mismatch")
    );
}

#[test]
fn ft_on_transfer_rejects_wrong_token() {
    let mut contract = new_contract();
    testing_env!(context(&owner(), 1).build());

    let result = contract.ft_on_transfer(owner(), U128(100), String::new());

    assert!(matches!(result, Err(VestingError::InvalidInput(message)) if message == "Wrong token"));
}

#[test]
fn ft_on_transfer_rejects_non_owner_sender() {
    let mut contract = new_contract();
    testing_env!(context(&token(), 1).build());

    let result = contract.ft_on_transfer(beneficiary(), U128(100), String::new());

    assert!(
        matches!(result, Err(VestingError::Unauthorized(message)) if message == "Only owner can fund")
    );
}

#[test]
fn ft_on_transfer_rejects_second_funding() {
    let mut contract = new_contract();
    testing_env!(context(&token(), 1).build());
    contract
        .ft_on_transfer(owner(), U128(100), String::new())
        .unwrap();

    let result = contract.ft_on_transfer(owner(), U128(100), String::new());

    assert!(
        matches!(result, Err(VestingError::InvalidInput(message)) if message == "Already funded")
    );
}

#[test]
fn claim_before_funding_fails() {
    let mut contract = new_contract();
    testing_env!(context(&beneficiary(), 65).build());

    let result = contract.claim();

    assert!(matches!(result, Err(VestingError::NotFunded)));
}

#[test]
fn claim_before_cliff_fails() {
    let mut contract = new_contract();
    testing_env!(context(&token(), 1).build());
    contract
        .ft_on_transfer(owner(), U128(100), String::new())
        .unwrap();

    testing_env!(context(&beneficiary(), 15).build());
    let result = contract.claim();

    assert!(matches!(result, Err(VestingError::NothingToClaim)));
}

#[test]
fn non_beneficiary_cannot_claim() {
    let mut contract = new_contract();
    testing_env!(context(&token(), 1).build());
    contract
        .ft_on_transfer(owner(), U128(100), String::new())
        .unwrap();

    testing_env!(context(&owner(), 65).build());
    let result = contract.claim();

    assert!(matches!(result, Err(VestingError::Unauthorized(_))));
}

#[test]
fn second_claim_while_pending_fails() {
    let mut contract = new_contract();
    testing_env!(context(&token(), 1).build());
    contract
        .ft_on_transfer(owner(), U128(100), String::new())
        .unwrap();

    testing_env!(context(&beneficiary(), 65).build());
    let _ = contract.claim().unwrap();
    let result = contract.claim();

    assert!(matches!(result, Err(VestingError::ClaimPending)));
}

#[test]
fn repeated_claims_only_release_delta() {
    let mut contract = new_contract();
    testing_env!(context(&token(), 1).build());
    contract
        .ft_on_transfer(owner(), U128(100), String::new())
        .unwrap();

    testing_env!(context(&beneficiary(), 65).build());
    let _ = contract.claim().unwrap();
    testing_env!(context(&account("vesting.testnet"), 65).build());
    contract.on_claim_callback(Ok(()), beneficiary(), U128(50));

    testing_env!(context(&beneficiary(), 92).build());
    let _ = contract.claim().unwrap();

    assert_eq!(contract.claimed_amount, 80);
    assert!(contract.pending_claims.contains_key(&beneficiary()));
}

#[test]
fn computes_partial_amount_after_cliff() {
    let owner = owner();
    let contract = new_contract();
    testing_env!(context(&owner, 65).build());
    assert_eq!(contract.get_vested_amount().0, 50);
}

#[test]
fn get_config_returns_expected_values() {
    let contract = new_contract();
    let config = contract.get_config();

    assert_eq!(config.owner_id, owner());
    assert_eq!(config.token_id, token());
    assert_eq!(config.beneficiary_id, beneficiary());
    assert_eq!(config.total_amount.0, 100);
    assert_eq!(config.claimed_amount.0, 0);
    assert_eq!(config.start_at_ns, 10);
    assert_eq!(config.cliff_at_ns, 20);
    assert_eq!(config.end_at_ns, 110);
    assert!(!config.funded);
}

#[test]
fn get_status_returns_expected_values_after_funding() {
    let mut contract = new_contract();
    testing_env!(context(&token(), 1).build());
    contract
        .ft_on_transfer(owner(), U128(100), String::new())
        .unwrap();

    testing_env!(context(&beneficiary(), 65).build());
    let status = contract.get_status();

    assert_eq!(status.total_amount.0, 100);
    assert_eq!(status.claimed_amount.0, 0);
    assert_eq!(status.vested_amount.0, 50);
    assert_eq!(status.claimable_amount.0, 50);
    assert_eq!(status.unvested_amount.0, 50);
    assert!(status.funded);
    assert_eq!(status.now_ns, 65);
}

#[test]
fn get_status_reflects_claimed_amount_after_successful_claim() {
    let mut contract = new_contract();
    testing_env!(context(&token(), 1).build());
    contract
        .ft_on_transfer(owner(), U128(100), String::new())
        .unwrap();

    testing_env!(context(&beneficiary(), 65).build());
    let _ = contract.claim().unwrap();
    testing_env!(context(&account("vesting.testnet"), 65).build());
    contract.on_claim_callback(Ok(()), beneficiary(), U128(50));

    testing_env!(context(&beneficiary(), 65).build());
    let status = contract.get_status();

    assert_eq!(status.claimed_amount.0, 50);
    assert_eq!(status.vested_amount.0, 50);
    assert_eq!(status.claimable_amount.0, 0);
    assert_eq!(status.unvested_amount.0, 50);
}

#[test]
fn emits_created_event() {
    let owner = owner();
    testing_env!(context(&owner, 1).build());
    let _ = get_logs();

    let _ = VestingContract::new(init_config(100, 10, 20, 110));
    let logs = get_logs();

    assert_eq!(logs.len(), 1);
    assert!(logs[0].starts_with("EVENT_JSON:"));
    assert!(logs[0].contains("\"standard\":\"onsocial\""));
    assert!(logs[0].contains("\"event\":\"VESTING_CREATED\""));
}

#[test]
fn owner_can_change_beneficiary() {
    let mut contract = new_contract();
    let new_beneficiary = account("new-beneficiary.testnet");
    testing_env!(context(&owner(), 1).build());

    let result = contract.set_beneficiary(new_beneficiary.clone());

    assert!(result.is_ok());
    assert_eq!(contract.beneficiary_id, new_beneficiary);
}

#[test]
fn non_owner_cannot_change_beneficiary() {
    let mut contract = new_contract();
    let new_beneficiary = account("new-beneficiary.testnet");
    testing_env!(context(&beneficiary(), 1).build());

    let result = contract.set_beneficiary(new_beneficiary);

    assert!(matches!(result, Err(VestingError::Unauthorized(_))));
}

#[test]
fn old_beneficiary_loses_access_after_rotation() {
    let mut contract = new_contract();
    let new_beneficiary = account("new-beneficiary.testnet");
    testing_env!(context(&owner(), 1).build());
    contract.set_beneficiary(new_beneficiary.clone()).unwrap();

    testing_env!(context(&token(), 1).build());
    contract
        .ft_on_transfer(owner(), U128(100), String::new())
        .unwrap();

    testing_env!(context(&beneficiary(), 65).build());
    let old_result = contract.claim();
    assert!(matches!(old_result, Err(VestingError::Unauthorized(_))));

    testing_env!(context(&new_beneficiary, 65).build());
    let new_result = contract.claim();
    assert!(new_result.is_ok());
}

#[test]
fn claim_sets_pending_and_claimed_amount() {
    let mut contract = new_contract();
    testing_env!(context(&token(), 1).build());
    contract
        .ft_on_transfer(owner(), U128(100), String::new())
        .unwrap();

    testing_env!(context(&beneficiary(), 65).build());
    let result = contract.claim();

    assert!(result.is_ok());
    assert_eq!(contract.claimed_amount, 50);
    assert!(contract.pending_claims.contains_key(&beneficiary()));
}

#[test]
fn claim_callback_failure_rolls_back_state() {
    let mut contract = new_contract();
    testing_env!(context(&token(), 1).build());
    contract
        .ft_on_transfer(owner(), U128(100), String::new())
        .unwrap();

    testing_env!(context(&beneficiary(), 65).build());
    let _ = contract.claim().unwrap();
    assert_eq!(contract.claimed_amount, 50);

    testing_env!(context(&account("vesting.testnet"), 65).build());
    contract.on_claim_callback(Err(near_sdk::PromiseError::Failed), beneficiary(), U128(50));

    assert_eq!(contract.claimed_amount, 0);
    assert!(!contract.pending_claims.contains_key(&beneficiary()));
    assert_eq!(contract.get_claimable_amount().0, 50);
}

#[test]
fn claim_callback_success_clears_pending() {
    let mut contract = new_contract();
    testing_env!(context(&token(), 1).build());
    contract
        .ft_on_transfer(owner(), U128(100), String::new())
        .unwrap();

    testing_env!(context(&beneficiary(), 65).build());
    let _ = contract.claim().unwrap();

    testing_env!(context(&account("vesting.testnet"), 65).build());
    contract.on_claim_callback(Ok(()), beneficiary(), U128(50));

    assert_eq!(contract.claimed_amount, 50);
    assert!(!contract.pending_claims.contains_key(&beneficiary()));
    assert_eq!(contract.get_claimable_amount().0, 0);
}

const SOCIAL_UNIT: u128 = 1_000_000_000_000_000_000;
const FOUNDER_ALLOCATION: u128 = 125_000_000 * SOCIAL_UNIT;
const THIRTY_SIX_MONTHS_NS: u64 = 94_694_400_000_000_000;
const ONE_HOUR_NS: u64 = 3_600_000_000_000;
const FOUNDER_CLIFF_NS: u64 = 20;
const FOUNDER_END_NS: u64 = FOUNDER_CLIFF_NS + THIRTY_SIX_MONTHS_NS;

fn founder_contract(total_amount: u128) -> VestingContract {
    let owner = owner();
    testing_env!(context(&owner, 1).build());
    VestingContract::new(init_config(
        total_amount,
        10,
        FOUNDER_CLIFF_NS,
        FOUNDER_END_NS,
    ))
}

fn vested_at(contract: &VestingContract, timestamp: u64) -> u128 {
    testing_env!(context(&owner(), timestamp).build());
    contract.get_vested_amount().0
}

#[test]
fn computes_founder_allocation_one_hour_after_cliff() {
    let contract = founder_contract(FOUNDER_ALLOCATION);
    // floor(125_000_000e18 * 1h / 36 months). The old u128 product overflows here
    // and saturates near 3,593.48 SOCIAL.
    assert_eq!(
        vested_at(&contract, FOUNDER_CLIFF_NS + ONE_HOUR_NS),
        4_752_128_953_771_289_537_712
    );
}

#[test]
fn computes_founder_allocation_at_midpoint() {
    let contract = founder_contract(FOUNDER_ALLOCATION);
    assert_eq!(
        vested_at(&contract, FOUNDER_CLIFF_NS + THIRTY_SIX_MONTHS_NS / 2),
        62_500_000_000_000_000_000_000_000
    );
}

#[test]
fn computes_founder_allocation_near_end() {
    let contract = founder_contract(FOUNDER_ALLOCATION);
    assert_eq!(
        vested_at(&contract, FOUNDER_END_NS - 1),
        124_999_999_999_999_998_679_964_179
    );
}

#[test]
fn computes_1e26_allocation_at_midpoint() {
    let contract = founder_contract(100_000_000_000_000_000_000_000_000);
    assert_eq!(
        vested_at(&contract, FOUNDER_CLIFF_NS + THIRTY_SIX_MONTHS_NS / 2),
        50_000_000_000_000_000_000_000_000
    );
}

#[test]
fn computes_u128_max_one_ns_after_cliff() {
    let contract = founder_contract(u128::MAX);
    assert_eq!(
        vested_at(&contract, FOUNDER_CLIFF_NS + 1),
        3_593_479_307_339_594_141_399
    );
}

#[test]
fn computes_u128_max_near_end_when_elapsed_less_than_duration() {
    let contract = founder_contract(u128::MAX);
    assert_eq!(
        vested_at(&contract, FOUNDER_END_NS - 1),
        340_282_366_920_938_459_869_895_300_092_174_070_055
    );
}

#[test]
fn computes_u128_max_half_duration_exact() {
    let owner = owner();
    testing_env!(context(&owner, 1).build());
    let contract = VestingContract::new(init_config(u128::MAX, 0, 0, 2));
    // elapsed = 1, duration = 2: floor(u128::MAX / 2)
    assert_eq!(
        vested_at(&contract, 1),
        170_141_183_460_469_231_731_687_303_715_884_105_727
    );
}

#[test]
fn computes_exact_linear_amount_when_product_fits_u128() {
    let total = 1_000_000 * SOCIAL_UNIT;
    let duration = 1_000_000u64;
    let elapsed = 250_000u64;
    let owner = owner();
    testing_env!(context(&owner, 1).build());
    let contract = VestingContract::new(init_config(total, 0, 10, 10 + duration));
    assert_eq!(
        vested_at(&contract, 10 + elapsed),
        total * elapsed as u128 / duration as u128
    );
}

#[test]
fn mul_div_matches_native_division_when_product_fits() {
    assert_eq!(mul_div(100, 50, 90), 55);
    assert_eq!(mul_div(1, 1, 1), 1);
    assert_eq!(mul_div(u128::MAX, 1, 2), u128::MAX / 2);
}

#[test]
fn mul_div_is_exact_when_product_exceeds_u128() {
    let total = FOUNDER_ALLOCATION;
    let duration = THIRTY_SIX_MONTHS_NS as u128;
    let elapsed = ONE_HOUR_NS as u128;
    assert!(total.checked_mul(elapsed).is_none());
    assert_eq!(
        mul_div(total, elapsed, duration),
        4_752_128_953_771_289_537_712
    );
    assert_eq!(
        mul_div(u128::MAX, duration - 1, duration),
        340_282_366_920_938_459_869_895_300_092_174_070_055
    );
}

#[test]
fn widening_mul_matches_known_256_bit_products() {
    assert_eq!(widening_mul(0, u128::MAX), (0, 0));
    assert_eq!(widening_mul(1, u128::MAX), (0, u128::MAX));
    assert_eq!(widening_mul(2, 1u128 << 127), (1, 0));
    assert_eq!(widening_mul(u128::MAX, u128::MAX), (u128::MAX - 1, 1));
}
