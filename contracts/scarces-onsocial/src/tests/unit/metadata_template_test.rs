use crate::tests::test_utils::*;
use crate::*;
use near_sdk::json_types::U128;

const HASH_32: &str = "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";

fn setup_contract_with_collection(template: &str) -> Contract {
    let mut contract = new_contract();

    let config = CollectionConfig {
        collection_id: "col-1".to_string(),
        total_supply: 100,
        metadata_template: template.to_string(),
        price_near: U128(0),
        start_time: None,
        end_time: None,
        options: scarce::types::ScarceOptions {
            royalty: None,
            app_id: None,
            transferable: true,
            burnable: true,
        },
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
    };
    contract.create_collection(&creator(), config).unwrap();
    contract
}

#[test]
fn template_title_token_id() {
    let contract = setup_contract_with_collection(r#"{"title":"Token {token_id}"}"#);
    let meta = contract
        .generate_metadata_from_template(
            r#"{"title":"Token {token_id}"}"#,
            "col-1:1",
            0,
            &buyer(),
            "col-1",
        )
        .unwrap();
    assert_eq!(meta.title.unwrap(), "Token col-1:1");
}

#[test]
fn template_title_seat_number() {
    let contract = setup_contract_with_collection(r#"{"title":"Seat #{seat_number}"}"#);
    let meta = contract
        .generate_metadata_from_template(
            r#"{"title":"Seat #{seat_number}"}"#,
            "col-1:5",
            4,
            &buyer(),
            "col-1",
        )
        .unwrap();
    assert_eq!(meta.title.unwrap(), "Seat #5");
}

#[test]
fn template_title_index() {
    let contract = setup_contract_with_collection(r#"{"title":"Item {index}"}"#);
    let meta = contract
        .generate_metadata_from_template(
            r#"{"title":"Item {index}"}"#,
            "col-1:1",
            42,
            &buyer(),
            "col-1",
        )
        .unwrap();
    assert_eq!(meta.title.unwrap(), "Item 42");
}

#[test]
fn template_title_collection_id() {
    let contract = setup_contract_with_collection(r#"{"title":"{collection_id} pass"}"#);
    let meta = contract
        .generate_metadata_from_template(
            r#"{"title":"{collection_id} pass"}"#,
            "col-1:1",
            0,
            &buyer(),
            "col-1",
        )
        .unwrap();
    assert_eq!(meta.title.unwrap(), "col-1 pass");
}

#[test]
fn template_description_owner() {
    let contract = setup_contract_with_collection(r#"{"description":"Owned by {owner}"}"#);
    let meta = contract
        .generate_metadata_from_template(
            r#"{"description":"Owned by {owner}"}"#,
            "col-1:1",
            0,
            &buyer(),
            "col-1",
        )
        .unwrap();
    assert_eq!(meta.description.unwrap(), format!("Owned by {}", buyer()));
}

#[test]
fn template_media_substitution() {
    let template = format!(
        r#"{{"media":"https://img.io/{{collection_id}}/{{seat_number}}.png","media_hash":"{}"}}"#,
        HASH_32
    );
    let contract = setup_contract_with_collection(&template);
    let meta = contract
        .generate_metadata_from_template(&template, "col-1:3", 2, &buyer(), "col-1")
        .unwrap();
    assert_eq!(meta.media.unwrap(), "https://img.io/col-1/3.png");
}

#[test]
fn template_reference_substitution() {
    let template = format!(
        r#"{{"reference":"https://api.io/{{token_id}}","reference_hash":"{}"}}"#,
        HASH_32
    );
    let contract = setup_contract_with_collection(&template);
    let meta = contract
        .generate_metadata_from_template(&template, "col-1:7", 6, &buyer(), "col-1")
        .unwrap();
    assert_eq!(meta.reference.unwrap(), "https://api.io/col-1:7");
}

#[test]
fn template_extra_minted_at() {
    let contract = setup_contract_with_collection(r#"{"extra":"{\"minted_at\":\"{minted_at}\"}"}"#);
    let meta = contract
        .generate_metadata_from_template(
            r#"{"extra":"{\"minted_at\":\"{minted_at}\"}"}"#,
            "col-1:1",
            0,
            &buyer(),
            "col-1",
        )
        .unwrap();
    let extra = meta.extra.unwrap();
    assert!(!extra.contains("{minted_at}"));
    assert!(extra.contains("1700000000000"));
}

#[test]
fn template_issued_at_set() {
    let contract = setup_contract_with_collection(r#"{"title":"t"}"#);
    let meta = contract
        .generate_metadata_from_template(r#"{"title":"t"}"#, "col-1:1", 0, &buyer(), "col-1")
        .unwrap();
    assert_eq!(meta.issued_at, Some(1_700_000_000_000));
}

#[test]
fn template_copies_auto_filled() {
    let contract = setup_contract_with_collection(r#"{"title":"t"}"#);
    let meta = contract
        .generate_metadata_from_template(r#"{"title":"t"}"#, "col-1:1", 0, &buyer(), "col-1")
        .unwrap();
    assert_eq!(meta.copies, Some(100));
}

#[test]
fn template_copies_not_overridden_when_set() {
    let contract = setup_contract_with_collection(r#"{"title":"t","copies":5}"#);
    let meta = contract
        .generate_metadata_from_template(
            r#"{"title":"t","copies":5}"#,
            "col-1:1",
            0,
            &buyer(),
            "col-1",
        )
        .unwrap();
    assert_eq!(meta.copies, Some(5));
}

#[test]
fn template_invalid_json_fails() {
    let contract = setup_contract_with_collection(r#"{"title":"t"}"#);
    let result =
        contract.generate_metadata_from_template("not json", "col-1:1", 0, &buyer(), "col-1");
    assert!(matches!(result, Err(MarketplaceError::InvalidInput(_))));
}

#[test]
fn template_multiple_placeholders_in_title() {
    let contract = setup_contract_with_collection(
        r#"{"title":"{collection_id} #{seat_number} ({token_id})"}"#,
    );
    let meta = contract
        .generate_metadata_from_template(
            r#"{"title":"{collection_id} #{seat_number} ({token_id})"}"#,
            "col-1:2",
            1,
            &buyer(),
            "col-1",
        )
        .unwrap();
    assert_eq!(meta.title.unwrap(), "col-1 #2 (col-1:2)");
}
