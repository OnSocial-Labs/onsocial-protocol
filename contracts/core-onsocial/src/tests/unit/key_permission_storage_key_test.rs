#[cfg(test)]
mod key_permission_storage_key_tests {
    use crate::domain::groups::permissions::kv::key_permissions::build_key_permission_key;
    use crate::domain::groups::permissions::kv::types::WRITE;
    use crate::tests::test_utils::{
        TEST_BASE_TIMESTAMP, get_context, init_live_contract, set_request_for,
    };
    use crate::{Action, Options, PublicKey, Request};
    use near_sdk::json_types::U64;
    use near_sdk::test_utils::VMContextBuilder;
    use near_sdk::{CurveType, NearToken, testing_env};
    use std::str::FromStr;

    /// NEAR `max_length_storage_key`.
    const MAX_STORAGE_KEY_LEN: usize = 2048;

    const ED25519_KEY: &str = "ed25519:DcA2MzgpJbrUATQLLceocVckhhAqrkingax4oJ9kZ847";
    const SECP256K1_KEY: &str = "secp256k1:4S55ApgNWn8YKQL5J2uuxtfZrYXQZqBs8BUJTqGv3us4cAefggxxMLavbor7u47x4BfUhDRkfFBpW2rJTU6YMxux";

    /// SHA-256 of curve tag `2` followed by 1,952 bytes of `0x11`.
    const MLDSA65_FILL: u8 = 0x11;
    const MLDSA65_HANDLE: &str =
        "ml-dsa-65-sha256:e22895817f3bc5891b7ef557be4285b4506cdec1a1445ffd2f482849932464a1";

    fn vm() {
        let mut builder = VMContextBuilder::new();
        builder
            .current_account_id("contract.near".parse().unwrap())
            .signer_account_id("alice.near".parse().unwrap())
            .predecessor_account_id("alice.near".parse().unwrap())
            .block_timestamp(TEST_BASE_TIMESTAMP);
        testing_env!(builder.build());
    }

    fn mldsa_key(fill: u8) -> PublicKey {
        PublicKey::from_parts(CurveType::MLDSA65, vec![fill; 1952]).expect("ml-dsa-65 key")
    }

    #[test]
    fn ed25519_storage_key_is_byte_for_byte_unchanged() {
        let pk = PublicKey::from_str(ED25519_KEY).expect("ed25519 key");
        assert_eq!(pk.to_string(), ED25519_KEY);

        assert_eq!(
            build_key_permission_key("alice.near", &pk, "alice.near/profile/name"),
            "alice.near/key_permissions/ed25519:DcA2MzgpJbrUATQLLceocVckhhAqrkingax4oJ9kZ847/profile/name"
        );
        assert_eq!(
            build_key_permission_key("alice.near", &pk, "alice.near"),
            "alice.near/key_permissions/ed25519:DcA2MzgpJbrUATQLLceocVckhhAqrkingax4oJ9kZ847"
        );
        assert_eq!(
            build_key_permission_key("alice.near", &pk, ""),
            "alice.near/key_permissions/ed25519:DcA2MzgpJbrUATQLLceocVckhhAqrkingax4oJ9kZ847"
        );
        assert_eq!(
            build_key_permission_key("alice.near", &pk, "profile/name"),
            "alice.near/key_permissions/ed25519:DcA2MzgpJbrUATQLLceocVckhhAqrkingax4oJ9kZ847/profile/name"
        );
    }

    #[test]
    fn secp256k1_storage_key_is_byte_for_byte_unchanged() {
        let pk = PublicKey::from_parts(CurveType::SECP256K1, vec![0xAB; 64]).expect("secp256k1");
        assert_eq!(pk.to_string(), SECP256K1_KEY);
        assert_eq!(
            PublicKey::from_str(SECP256K1_KEY).unwrap().to_string(),
            SECP256K1_KEY
        );

        assert_eq!(
            build_key_permission_key("alice.near", &pk, "alice.near/profile/name"),
            "alice.near/key_permissions/secp256k1:4S55ApgNWn8YKQL5J2uuxtfZrYXQZqBs8BUJTqGv3us4cAefggxxMLavbor7u47x4BfUhDRkfFBpW2rJTU6YMxux/profile/name"
        );
        assert_eq!(
            build_key_permission_key("alice.near", &pk, "alice.near"),
            "alice.near/key_permissions/secp256k1:4S55ApgNWn8YKQL5J2uuxtfZrYXQZqBs8BUJTqGv3us4cAefggxxMLavbor7u47x4BfUhDRkfFBpW2rJTU6YMxux"
        );
        assert_eq!(
            build_key_permission_key("alice.near", &pk, ""),
            "alice.near/key_permissions/secp256k1:4S55ApgNWn8YKQL5J2uuxtfZrYXQZqBs8BUJTqGv3us4cAefggxxMLavbor7u47x4BfUhDRkfFBpW2rJTU6YMxux"
        );
    }

    #[test]
    fn mldsa65_storage_key_is_a_fixed_handle_under_the_near_limit() {
        vm();
        let pk = mldsa_key(MLDSA65_FILL);
        let rendered = pk.to_string();
        assert_eq!(rendered.len(), 2676, "canonical ml-dsa-65 string length");
        assert!(rendered.starts_with("ml-dsa-65:"));
        assert!(rendered.len() > MAX_STORAGE_KEY_LEN);

        let legacy = format!("alice.near/key_permissions/{rendered}");
        assert_eq!(
            legacy.len(),
            2703,
            "unfixed storage key for alice.near is past 2,048"
        );
        assert!(legacy.len() > MAX_STORAGE_KEY_LEN);

        let stored = build_key_permission_key("alice.near", &pk, "alice.near/profile/name");
        let expected = format!("alice.near/key_permissions/{MLDSA65_HANDLE}/profile/name");
        assert_eq!(stored, expected);
        assert_eq!(stored.len(), 121);
        assert!(stored.len() < MAX_STORAGE_KEY_LEN);
        assert!(stored.len() < 512);

        let root = build_key_permission_key("alice.near", &pk, "alice.near");
        assert_eq!(root, format!("alice.near/key_permissions/{MLDSA65_HANDLE}"));
        assert_eq!(MLDSA65_HANDLE.len(), 81);

        let body = rendered.strip_prefix("ml-dsa-65:").unwrap();
        assert!(!stored.contains(body));
        assert!(!stored.contains("ed25519:"));
        assert!(!stored.contains("secp256k1:"));
        assert!(stored.contains("ml-dsa-65-sha256:"));
        assert!(!stored.contains("ml-dsa-65:"));

        let again = PublicKey::from_str(&rendered).unwrap();
        assert_eq!(
            build_key_permission_key("alice.near", &again, "alice.near/profile/name"),
            stored
        );

        let other = mldsa_key(0x22);
        assert_ne!(
            build_key_permission_key("alice.near", &other, "alice.near/profile/name"),
            stored
        );
    }

    #[test]
    fn mldsa65_grant_and_lookup_use_the_compact_key() {
        vm();
        let owner: near_sdk::AccountId = "alice.near".parse().unwrap();
        testing_env!(get_context(owner.clone()).build());
        let mut contract = init_live_contract();
        fund_platform_pool(&mut contract, &owner);

        let pk = mldsa_key(MLDSA65_FILL);
        let full_path = format!("{owner}/profile/");
        testing_env!(get_context(owner.clone()).build());
        contract
            .execute_admin(Request {
                target_account: None,
                action: Action::SetKeyPermission {
                    public_key: pk.clone(),
                    path: "profile/".to_string(),
                    level: WRITE,
                    expires_at: Some(U64(TEST_BASE_TIMESTAMP + 1_000_000_000)),
                    byte_cap: None,
                },
                options: Some(Options::default()),
            })
            .expect("grant ml-dsa-65 key permission");

        let storage_key = build_key_permission_key(owner.as_str(), &pk, &full_path);
        assert!(storage_key.len() < MAX_STORAGE_KEY_LEN);
        assert!(
            contract.platform.storage_get_string(&storage_key).is_some(),
            "grant must write the compact key"
        );
        let legacy = format!("{owner}/key_permissions/{pk}");
        assert!(
            legacy.len() > MAX_STORAGE_KEY_LEN,
            "unfixed key is {} bytes",
            legacy.len()
        );

        assert!(contract.has_key_permission(owner.clone(), pk.clone(), full_path.clone(), WRITE));
        assert_eq!(
            contract.get_key_permissions(owner.clone(), pk.clone(), full_path.clone()),
            WRITE
        );
        assert!(
            crate::domain::groups::permissions::kv::has_permissions_or_key_for_actor(
                &contract.platform,
                owner.as_str(),
                &full_path,
                WRITE,
                "bob.near",
                &pk,
            )
        );

        let mut bob_ctx = get_context_with_pk("bob.near".parse().unwrap(), pk.clone());
        bob_ctx.attached_deposit(NearToken::from_near(1));
        testing_env!(bob_ctx.build());
        contract
            .execute(set_request_for(
                owner.clone(),
                near_sdk::serde_json::json!({ "profile/name": "via ml-dsa-65" }),
            ))
            .expect("wallet-signed cross-account set");
    }

    fn fund_platform_pool(contract: &mut crate::Contract, donor: &near_sdk::AccountId) {
        let mut event_batch = crate::events::EventBatch::new();
        contract
            .platform
            .platform_pool_deposit_internal(
                NearToken::from_near(1).as_yoctonear(),
                donor,
                &mut event_batch,
            )
            .unwrap();
    }

    fn get_context_with_pk(
        predecessor: near_sdk::AccountId,
        public_key: PublicKey,
    ) -> VMContextBuilder {
        let mut builder = VMContextBuilder::new();
        builder
            .current_account_id("contract.near".parse().unwrap())
            .signer_account_id(predecessor.clone())
            .signer_account_pk(public_key)
            .predecessor_account_id(predecessor)
            .block_timestamp(TEST_BASE_TIMESTAMP);
        builder
    }
}
