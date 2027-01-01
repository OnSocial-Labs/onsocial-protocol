use crate::tests::test_utils::*;
use crate::*;
use near_sdk::json_types::U128;
use near_sdk::testing_env;

fn mint_token(contract: &mut Contract, owner: &AccountId, token_id: &str) {
    let ctx = MintContext {
        owner_id: owner.clone(),
        creator_id: owner.clone(),
        minter_id: owner.clone(),
    };
    let metadata = TokenMetadata {
        title: Some("Test Token".to_string()),
        description: None,
        media: None,
        media_hash: None,
        copies: None,
        issued_at: None,
        expires_at: None,
        starts_at: None,
        updated_at: None,
        extra: None,
        reference: None,
        reference_hash: None,
    };
    contract
        .mint(token_id.to_string(), ctx, metadata, None)
        .unwrap();
}

#[test]
fn mint_creates_token_and_tracks_owner() {
    let mut contract = new_contract();
    mint_token(&mut contract, &owner(), "t1");

    assert!(contract.scarces_by_id.contains_key("t1"));
    let token = contract.scarces_by_id.get("t1").unwrap();
    assert_eq!(token.owner_id, owner());
    assert_eq!(token.creator_id, owner());
    assert_eq!(token.metadata.issued_at, Some(1_700_000_000_000));

    let owner_tokens = contract.scarces_per_owner.get(&owner()).unwrap();
    assert!(owner_tokens.contains("t1"));
}

#[test]
fn mint_duplicate_id_fails() {
    let mut contract = new_contract();
    mint_token(&mut contract, &owner(), "t1");

    let ctx = MintContext {
        owner_id: owner(),
        creator_id: owner(),
        minter_id: owner(),
    };
    let metadata = TokenMetadata {
        title: Some("Dup".to_string()),
        description: None,
        media: None,
        media_hash: None,
        copies: None,
        issued_at: None,
        expires_at: None,
        starts_at: None,
        updated_at: None,
        extra: None,
        reference: None,
        reference_hash: None,
    };
    let err = contract
        .mint("t1".to_string(), ctx, metadata, None)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidState(_)));
}

#[test]
fn mint_token_id_too_long() {
    let mut contract = new_contract();
    let long_id = "x".repeat(MAX_TOKEN_ID_LEN + 1);
    let ctx = MintContext {
        owner_id: owner(),
        creator_id: owner(),
        minter_id: owner(),
    };
    let metadata = TokenMetadata {
        title: Some("T".to_string()),
        description: None,
        media: None,
        media_hash: None,
        copies: None,
        issued_at: None,
        expires_at: None,
        starts_at: None,
        updated_at: None,
        extra: None,
        reference: None,
        reference_hash: None,
    };
    let err = contract.mint(long_id, ctx, metadata, None).unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidInput(_)));
}

#[test]
fn transfer_changes_owner() {
    let mut contract = new_contract();
    mint_token(&mut contract, &owner(), "t1");

    contract
        .transfer(&owner(), &buyer(), "t1", None, None)
        .unwrap();

    let token = contract.scarces_by_id.get("t1").unwrap();
    assert_eq!(token.owner_id, buyer());
    assert!(contract.scarces_per_owner.get(&owner()).is_none());
    assert!(
        contract
            .scarces_per_owner
            .get(&buyer())
            .unwrap()
            .contains("t1")
    );
}

#[test]
fn transfer_wrong_sender_fails() {
    let mut contract = new_contract();
    mint_token(&mut contract, &owner(), "t1");

    let err = contract
        .transfer(&buyer(), &creator(), "t1", None, None)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::Unauthorized(_)));
}

#[test]
fn transfer_nonexistent_token_fails() {
    let mut contract = new_contract();
    let err = contract
        .transfer(&owner(), &buyer(), "nope", None, None)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::NotFound(_)));
}

#[test]
fn transfer_clears_approvals() {
    let mut contract = new_contract();
    mint_token(&mut contract, &owner(), "t1");

    testing_env!(context_with_deposit(owner(), 5_000_000_000_000_000_000_000_000).build());
    contract
        .storage_deposit(&owner(), 5_000_000_000_000_000_000_000_000)
        .unwrap();
    contract.approve(&owner(), "t1", &buyer(), None).unwrap();
    let token = contract.scarces_by_id.get("t1").unwrap();
    assert!(!token.approved_account_ids.is_empty());

    contract
        .transfer(&owner(), &creator(), "t1", None, None)
        .unwrap();
    let token = contract.scarces_by_id.get("t1").unwrap();
    assert!(token.approved_account_ids.is_empty());
}

#[test]
fn soulbound_token_cannot_transfer() {
    let mut contract = new_contract();
    let ctx = MintContext {
        owner_id: owner(),
        creator_id: owner(),
        minter_id: owner(),
    };
    let metadata = TokenMetadata {
        title: Some("Soulbound".to_string()),
        description: None,
        media: None,
        media_hash: None,
        copies: None,
        issued_at: None,
        expires_at: None,
        starts_at: None,
        updated_at: None,
        extra: None,
        reference: None,
        reference_hash: None,
    };
    let ovr = ScarceOverrides {
        transferable: Some(false),
        ..Default::default()
    };
    contract
        .mint("soul1".to_string(), ctx, metadata, Some(ovr))
        .unwrap();

    let err = contract
        .transfer(&owner(), &buyer(), "soul1", None, None)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidState(_)));
}

#[test]
fn approved_account_can_transfer() {
    let mut contract = new_contract();
    mint_token(&mut contract, &owner(), "t1");

    testing_env!(context_with_deposit(owner(), 5_000_000_000_000_000_000_000_000).build());
    contract
        .storage_deposit(&owner(), 5_000_000_000_000_000_000_000_000)
        .unwrap();
    contract.approve(&owner(), "t1", &buyer(), None).unwrap();
    let approval_id = *contract
        .scarces_by_id
        .get("t1")
        .unwrap()
        .approved_account_ids
        .get(&buyer())
        .unwrap();

    contract
        .transfer(&buyer(), &creator(), "t1", Some(approval_id), None)
        .unwrap();
    let token = contract.scarces_by_id.get("t1").unwrap();
    assert_eq!(token.owner_id, creator());
}

#[test]
fn invalid_approval_id_fails() {
    let mut contract = new_contract();
    mint_token(&mut contract, &owner(), "t1");

    testing_env!(context_with_deposit(owner(), 5_000_000_000_000_000_000_000_000).build());
    contract
        .storage_deposit(&owner(), 5_000_000_000_000_000_000_000_000)
        .unwrap();
    contract.approve(&owner(), "t1", &buyer(), None).unwrap();

    let err = contract
        .transfer(&buyer(), &creator(), "t1", Some(999), None)
        .unwrap_err();
    assert!(matches!(err, MarketplaceError::Unauthorized(_)));
}

#[test]
fn batch_transfer_moves_all() {
    let mut contract = new_contract();
    mint_token(&mut contract, &owner(), "t1");
    mint_token(&mut contract, &owner(), "t2");

    let transfers = vec![
        crate::protocol::TransferItem {
            receiver_id: buyer(),
            token_id: "t1".to_string(),
            memo: None,
        },
        crate::protocol::TransferItem {
            receiver_id: buyer(),
            token_id: "t2".to_string(),
            memo: None,
        },
    ];
    contract.batch_transfer(&owner(), transfers).unwrap();

    assert_eq!(contract.scarces_by_id.get("t1").unwrap().owner_id, buyer());
    assert_eq!(contract.scarces_by_id.get("t2").unwrap().owner_id, buyer());
}

#[test]
fn batch_transfer_empty_fails() {
    let mut contract = new_contract();
    let err = contract.batch_transfer(&owner(), vec![]).unwrap_err();
    assert!(matches!(err, MarketplaceError::InvalidInput(_)));
}

#[test]
fn quick_mint_increments_counter() {
    let mut contract = new_contract();
    assert_eq!(contract.next_token_id, 0);

    let id1 = contract
        .quick_mint(
            &owner(),
            TokenMetadata {
                title: Some("QM1".to_string()),
                description: None,
                media: None,
                media_hash: None,
                copies: None,
                issued_at: None,
                expires_at: None,
                starts_at: None,
                updated_at: None,
                extra: None,
                reference: None,
                reference_hash: None,
            },
            ScarceOptions {
                royalty: None,
                app_id: None,
                transferable: true,
                burnable: true,
            },
        )
        .unwrap();

    assert_eq!(id1, "s:0");
    assert_eq!(contract.next_token_id, 1);
    assert!(contract.scarces_by_id.contains_key("s:0"));
}

#[test]
fn nft_token_returns_correct_data() {
    let mut contract = new_contract();
    mint_token(&mut contract, &owner(), "view-test");

    let result = contract.nft_token("view-test".to_string());
    assert!(result.is_some());
    let token = result.unwrap();
    assert_eq!(token.token_id, "view-test");
    assert_eq!(token.owner_id, owner());
    assert!(token.metadata.is_some());
}

#[test]
fn nft_token_nonexistent_returns_none() {
    let contract = new_contract();
    assert!(contract.nft_token("nope".to_string()).is_none());
}

fn metadata_with_extra(extra: Option<&str>) -> TokenMetadata {
    TokenMetadata {
        title: Some("From post".to_string()),
        description: None,
        media: None,
        media_hash: None,
        copies: None,
        issued_at: None,
        expires_at: None,
        starts_at: None,
        updated_at: None,
        extra: extra.map(str::to_string),
        reference: None,
        reference_hash: None,
    }
}

fn quick_mint_options() -> ScarceOptions {
    ScarceOptions {
        royalty: None,
        app_id: None,
        transferable: true,
        burnable: true,
    }
}

fn event_logs() -> Vec<(String, near_sdk::serde_json::Value)> {
    near_sdk::test_utils::get_logs()
        .into_iter()
        .filter_map(|line| {
            let json = line.strip_prefix("EVENT_JSON:")?.to_string();
            let value = near_sdk::serde_json::from_str(&json).ok()?;
            Some((format!("EVENT_JSON:{json}"), value))
        })
        .collect()
}

fn assert_nep171_mint_untouched(event: &near_sdk::serde_json::Value, token_id: &str) {
    assert_eq!(event["standard"], "nep171");
    assert_eq!(event["version"], "1.2.0");
    assert_eq!(event["event"], "nft_mint");
    assert!(event["data"][0].get("memo").is_none());
    assert!(event["data"][0].get("metadata").is_none());
    assert!(event["data"][0].get("extra").is_none());
    assert_eq!(event["data"][0]["token_ids"][0], token_id);
}

#[test]
fn quick_mint_event_carries_metadata_json() {
    let mut contract = new_contract();
    let extra = r#"{"sourcePost":{"author":"alice.near","postId":"9","path":"alice.near/post/9"},"postPath":"alice.near/post/9","kind":"art"}"#;
    let token_id = contract
        .quick_mint(
            &owner(),
            metadata_with_extra(Some(extra)),
            quick_mint_options(),
        )
        .unwrap();

    let logs = event_logs();
    assert_eq!(
        logs.len(),
        2,
        "quick_mint emits nft_mint then SCARCE_UPDATE"
    );
    let total: usize = logs.iter().map(|(raw, _)| raw.len()).sum();
    assert!(
        total <= crate::events::MAX_TOTAL_LOG_LENGTH,
        "logs {total} exceed {}",
        crate::events::MAX_TOTAL_LOG_LENGTH
    );

    assert_nep171_mint_untouched(&logs[0].1, &token_id);

    let onsocial = &logs[1].1;
    assert_eq!(onsocial["standard"], "onsocial");
    assert_eq!(onsocial["event"], "SCARCE_UPDATE");
    assert_eq!(onsocial["data"][0]["operation"], "quick_mint");
    assert_eq!(onsocial["data"][0]["token_id"], token_id);
    assert_eq!(onsocial["data"][0]["owner_id"], owner().as_str());
    assert!(onsocial["data"][0].get("extra").is_none());

    let metadata_json = onsocial["data"][0]["metadata"]
        .as_str()
        .expect("metadata string");
    let parsed: TokenMetadata = near_sdk::serde_json::from_str(metadata_json).unwrap();
    let stored = contract
        .scarces_by_id
        .get(&token_id)
        .unwrap()
        .metadata
        .clone();
    assert_eq!(
        metadata_json,
        near_sdk::serde_json::to_string(&stored).unwrap()
    );
    assert_eq!(parsed.extra.as_deref(), Some(extra));
    assert_eq!(parsed.issued_at, stored.issued_at);
}

const LEFTOVER_DEPOSIT: u128 = 100_000_000_000_000_000_000_000;

fn execute_quick_mint(contract: &mut Contract, metadata: TokenMetadata) -> Vec<String> {
    testing_env!(context_with_deposit(owner(), LEFTOVER_DEPOSIT).build());
    contract
        .execute(Request {
            action: Action::QuickMint {
                metadata,
                options: quick_mint_options(),
            },
            options: None,
        })
        .unwrap();
    near_sdk::test_utils::get_logs()
}

fn assert_call_logs_within_budget(logs: &[String]) {
    let total: usize = logs.iter().map(String::len).sum();
    assert!(
        total <= crate::events::MAX_TOTAL_LOG_LENGTH,
        "all logs in the call total {total}, budget {}",
        crate::events::MAX_TOTAL_LOG_LENGTH
    );
    assert!(
        logs.iter()
            .any(|line| line.contains("credit_unused_deposit")),
        "leftover deposit must credit storage"
    );
}

fn quick_mint_data(logs: &[String]) -> near_sdk::serde_json::Value {
    logs.iter()
        .find_map(|line| {
            let json = line.strip_prefix("EVENT_JSON:")?;
            let value: near_sdk::serde_json::Value = near_sdk::serde_json::from_str(json).ok()?;
            (value["data"][0]["operation"] == "quick_mint").then_some(value)
        })
        .expect("quick_mint event")
}

fn padded_extra(pad: usize) -> String {
    format!(
        r#"{{"postPath":"alice.near/post/1","pad":"{}"}}"#,
        "a".repeat(pad)
    )
}

fn extra_for_log_kind(want: crate::events::QuickMintLogKind) -> String {
    let mut found = None;
    for pad in (0..=16_200).rev().step_by(25) {
        let extra = padded_extra(pad);
        let mut metadata = metadata_with_extra(Some(&extra));
        // `mint` stamps issued_at before the event is rendered.
        metadata.issued_at = Some(1_700_000_000_000);
        if near_sdk::serde_json::to_string(&metadata).unwrap().len() > MAX_METADATA_LEN {
            continue;
        }
        let (kind, _, _) = crate::events::plan_quick_mint_log(&owner(), "s:0", &metadata);
        let matches = matches!(
            (want, kind),
            (
                crate::events::QuickMintLogKind::Extra,
                crate::events::QuickMintLogKind::Extra
            ) | (
                crate::events::QuickMintLogKind::Ids,
                crate::events::QuickMintLogKind::Ids
            )
        );
        if matches {
            found = Some(extra);
            break;
        }
    }
    found.expect("no metadata size produced the requested quick_mint log shape")
}

#[test]
fn execute_quick_mint_full_metadata_stays_within_log_budget() {
    let mut contract = new_contract();
    let extra = r#"{"sourcePost":{"path":"alice.near/post/9"},"kind":"art"}"#;
    let logs = execute_quick_mint(&mut contract, metadata_with_extra(Some(extra)));
    assert_call_logs_within_budget(&logs);
    let data = &quick_mint_data(&logs)["data"][0];
    let metadata_json = data["metadata"].as_str().expect("full metadata");
    let parsed: near_sdk::serde_json::Value =
        near_sdk::serde_json::from_str(metadata_json).unwrap();
    assert_eq!(parsed["extra"], extra);
    assert!(data.get("extra").is_none());
}

#[test]
fn execute_quick_mint_extra_only_stays_within_log_budget() {
    let mut contract = new_contract();
    let extra = extra_for_log_kind(crate::events::QuickMintLogKind::Extra);
    let logs = execute_quick_mint(&mut contract, metadata_with_extra(Some(&extra)));
    assert_call_logs_within_budget(&logs);
    let data = &quick_mint_data(&logs)["data"][0];
    assert!(data.get("metadata").is_none());
    assert_eq!(data["extra"], extra);
}

#[test]
fn execute_quick_mint_ids_only_stays_within_log_budget() {
    let mut contract = new_contract();
    let extra = extra_for_log_kind(crate::events::QuickMintLogKind::Ids);
    let logs = execute_quick_mint(&mut contract, metadata_with_extra(Some(&extra)));
    assert_call_logs_within_budget(&logs);
    let data = &quick_mint_data(&logs)["data"][0];
    assert!(data.get("metadata").is_none());
    assert!(data.get("extra").is_none());
}

fn collection_params(id: &str, template: String) -> CollectionConfig {
    CollectionConfig {
        collection_id: id.to_string(),
        total_supply: 1,
        metadata_template: template,
        price_near: U128(0),
        start_time: None,
        end_time: None,
        options: quick_mint_options(),
        renewable: false,
        revocation_mode: RevocationMode::None,
        max_redeems: None,
        mint_mode: MintMode::Open,
        metadata: None,
        max_per_wallet: None,
        start_price: None,
        allowlist_price: None,
        max_per_purchase: None,
        random_assignment: false,
        uncancellable: false,
    }
}

fn max_legal_template() -> String {
    let mut pad = 16_200;
    loop {
        let template = format!(r#"{{"title":"Drop","extra":"{}"}}"#, "b".repeat(pad));
        if template.len() <= MAX_METADATA_LEN {
            return template;
        }
        pad = pad.saturating_sub(20);
    }
}

fn collection_event(logs: &[String], operation: &str) -> near_sdk::serde_json::Value {
    logs.iter()
        .find_map(|line| {
            let json = line.strip_prefix("EVENT_JSON:")?;
            let value: near_sdk::serde_json::Value = near_sdk::serde_json::from_str(json).ok()?;
            (value["event"] == "COLLECTION_UPDATE" && value["data"][0]["operation"] == operation)
                .then_some(value)
        })
        .unwrap_or_else(|| panic!("missing {operation} event"))
}

#[test]
fn execute_collection_create_keeps_small_template_within_log_budget() {
    let mut contract = new_contract();
    testing_env!(context_with_deposit(owner(), LEFTOVER_DEPOSIT).build());
    contract
        .execute(Request {
            action: Action::CreateCollection {
                params: collection_params("small", r#"{"title":"Shell"}"#.to_string()),
            },
            options: None,
        })
        .unwrap();
    let logs = near_sdk::test_utils::get_logs();
    assert_call_logs_within_budget(&logs);
    let created = collection_event(&logs, "create");
    assert_eq!(
        created["data"][0]["metadata_template"],
        r#"{"title":"Shell"}"#
    );
}

#[test]
fn execute_collection_create_and_metadata_update_drop_oversized_template() {
    let mut contract = new_contract();
    let template = max_legal_template();
    testing_env!(context_with_deposit(owner(), LEFTOVER_DEPOSIT).build());
    contract
        .execute(Request {
            action: Action::CreateCollection {
                params: collection_params("huge", template.clone()),
            },
            options: None,
        })
        .unwrap();
    let create_logs = near_sdk::test_utils::get_logs();
    assert_call_logs_within_budget(&create_logs);
    let created = collection_event(&create_logs, "create");
    assert!(
        created["data"][0].get("metadata_template").is_none(),
        "16 KiB template must be omitted once the deposit log is reserved"
    );

    testing_env!(context_with_deposit(owner(), LEFTOVER_DEPOSIT).build());
    contract
        .execute(Request {
            action: Action::SetCollectionMetadata {
                collection_id: "huge".to_string(),
                metadata: Some(r#"{"name":"shell"}"#.to_string()),
            },
            options: None,
        })
        .unwrap();
    let update_logs = near_sdk::test_utils::get_logs();
    assert_call_logs_within_budget(&update_logs);
    let updated = collection_event(&update_logs, "metadata_update");
    assert!(updated["data"][0].get("metadata_template").is_none());
}
