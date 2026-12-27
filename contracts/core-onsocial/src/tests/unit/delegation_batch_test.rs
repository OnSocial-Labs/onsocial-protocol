//! Phase 2A delegation-batch regressions (D1–D6).

#[cfg(test)]
mod delegation_batch_tests {
    use crate::constants::EVENT_JSON_PREFIX;
    use crate::domain::groups::permissions::kv::types::WRITE;
    use crate::tests::test_utils::*;
    use near_sdk::serde_json::{Value, json};
    use near_sdk::test_utils::{VMContextBuilder, accounts, get_logs};
    use near_sdk::{AccountId, NearToken, PublicKey, testing_env};

    const CREATE: u8 = 4;

    fn acct(i: usize) -> AccountId {
        accounts(i)
    }

    fn data_update_event() -> Option<Value> {
        get_logs().into_iter().find_map(|line| {
            let json = line.strip_prefix(EVENT_JSON_PREFIX)?;
            let event: Value = near_sdk::serde_json::from_str(json).ok()?;
            (event.get("event")?.as_str() == Some("DATA_UPDATE")).then(|| event["data"][0].clone())
        })
    }

    fn refund_event() -> Option<Value> {
        get_logs().into_iter().find_map(|line| {
            let json = line.strip_prefix(EVENT_JSON_PREFIX)?;
            let event: Value = near_sdk::serde_json::from_str(json).ok()?;
            let data = event.get("data")?.get(0)?;
            (data.get("operation")?.as_str() == Some("refund_unused_deposit")).then(|| data.clone())
        })
    }

    fn ed25519_pk(seed: u8) -> PublicKey {
        let mut bytes = [0u8; 32];
        bytes[0] = seed;
        bytes[31] = seed.wrapping_add(1);
        let encoded = format!("ed25519:{}", bs58::encode(bytes).into_string());
        encoded.parse().expect("ed25519 public key")
    }

    fn ctx_with_pk(
        predecessor: AccountId,
        signer: AccountId,
        public_key: PublicKey,
        deposit: u128,
    ) -> VMContextBuilder {
        let mut builder = VMContextBuilder::new();
        builder
            .current_account_id(accounts(0))
            .signer_account_id(signer)
            .signer_account_pk(public_key)
            .predecessor_account_id(predecessor)
            .block_timestamp(TEST_BASE_TIMESTAMP)
            .attached_deposit(NearToken::from_yoctonear(deposit));
        builder
    }

    #[test]
    fn d1_empty_target_refunds_unused_deposit_to_payer() {
        let mut contract = init_live_contract();
        let alice = acct(0);
        let attached = NearToken::from_near(2).as_yoctonear();

        testing_env!(get_context_with_deposit(alice.clone(), attached).build());
        let _ = get_logs();
        contract
            .execute(set_request_with_options(
                json!({ "profile/name": "Alice" }),
                Some(crate::Options {
                    refund_unused_deposit: true,
                }),
            ))
            .expect("first write on an empty account should succeed");

        let storage = contract
            .get_storage_balance(alice.clone())
            .expect("payer storage should exist after the write");
        assert!(
            storage.balance.0 < attached / 2,
            "empty-target write must keep only the storage shortfall, not the whole attached deposit; balance={}",
            storage.balance.0
        );
        assert!(
            refund_event().is_some(),
            "unused attached deposit must refund to the payer"
        );
    }

    #[test]
    fn d2_grant_byte_cap_is_enforced_on_delegated_write() {
        let mut contract = init_live_contract();
        let alice = acct(0);
        let bob = acct(1);

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(set_request(
                json!({"storage/deposit": {"amount": "1000000000000000000000000"}}),
            ))
            .unwrap();
        contract
            .execute_admin(set_request(json!({
                "permission/grant": {
                    "grantee": bob.to_string(),
                    "path": format!("{alice}/notes/"),
                    "level": WRITE,
                    "byte_cap": 80
                }
            })))
            .expect("grant with byte_cap should succeed");

        let grant_key = format!("{alice}/permissions/{bob}/notes/");
        assert_eq!(
            contract.platform.storage_get_string(&grant_key).as_deref(),
            Some("1:0"),
            "grant payload must stay UTF-8 level:expires_at"
        );

        testing_env!(get_context_with_deposit(bob.clone(), test_deposits::ten_near()).build());
        let first = contract.execute(set_request_for(
            alice.clone(),
            json!({ "notes/a": "short" }),
        ));
        assert!(
            first.is_ok(),
            "first delegated write under the cap should succeed: {first:?}"
        );

        testing_env!(get_context_with_deposit(bob.clone(), test_deposits::ten_near()).build());
        let second = contract.execute(set_request_for(
            alice.clone(),
            json!({ "notes/b": "this payload is deliberately much larger than the remaining grant byte cap so the delegated write must fail" }),
        ));
        assert!(
            second.is_err(),
            "delegated write that exhausts the grant byte cap must fail"
        );
    }

    #[test]
    fn d4_data_update_payer_id_is_storage_payer() {
        let mut contract = init_live_contract();
        let alice = acct(0);
        let bob = acct(1);

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(set_request(
                json!({"storage/deposit": {"amount": "1000000000000000000000000"}}),
            ))
            .unwrap();
        contract
            .execute_admin(set_permission_request(
                bob.clone(),
                format!("{alice}/profile/bio"),
                WRITE,
                None,
            ))
            .unwrap();

        testing_env!(get_context_with_deposit(bob.clone(), test_deposits::ten_near()).build());
        let _ = get_logs();
        contract
            .execute(set_request_for(
                alice.clone(),
                json!({ "profile/bio": "from bob" }),
            ))
            .expect("delegated write");

        let event = data_update_event().expect("DATA_UPDATE event");
        assert_eq!(event["actor_id"], json!(bob.to_string()));
        assert_eq!(
            event["payer_id"],
            json!(alice.to_string()),
            "DATA_UPDATE payer_id must be the storage payer, not the actor"
        );
    }

    #[test]
    fn d5_create_only_allows_create_and_rejects_overwrite_and_delete() {
        let mut contract = init_live_contract();
        let alice = acct(0);
        let bob = acct(1);

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(set_request(
                json!({"storage/deposit": {"amount": "1000000000000000000000000"}}),
            ))
            .unwrap();
        contract
            .execute_admin(set_permission_request(
                bob.clone(),
                format!("{alice}/inbox/"),
                CREATE,
                None,
            ))
            .expect("create-only grant should be accepted");

        testing_env!(get_context_with_deposit(bob.clone(), test_deposits::ten_near()).build());
        contract
            .execute(set_request_for(
                alice.clone(),
                json!({ "inbox/msg1": "hello" }),
            ))
            .expect("create-only grant must allow creating a new key");

        testing_env!(get_context_with_deposit(bob.clone(), test_deposits::ten_near()).build());
        let overwrite = contract.execute(set_request_for(
            alice.clone(),
            json!({ "inbox/msg1": "changed" }),
        ));
        assert!(
            overwrite.is_err(),
            "create-only grant must reject overwrite of a live key"
        );

        testing_env!(get_context_with_deposit(bob.clone(), test_deposits::ten_near()).build());
        let delete = contract.execute(set_request_for(
            alice.clone(),
            json!({ "inbox/msg1": null }),
        ));
        assert!(delete.is_err(), "create-only grant must reject null-delete");

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute(set_request(json!({ "inbox/msg1": null })))
            .expect("owner can delete");

        testing_env!(get_context_with_deposit(bob.clone(), test_deposits::ten_near()).build());
        contract
            .execute(set_request_for(
                alice.clone(),
                json!({ "inbox/msg1": "recreated" }),
            ))
            .expect("create-only grant must allow writing a deleted key");
    }

    #[test]
    fn d6_bare_account_path_is_not_rewritten_to_dead_path() {
        let mut contract = init_live_contract();
        let alice = acct(0);

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(set_request(
                json!({"storage/deposit": {"amount": "1000000000000000000000000"}}),
            ))
            .unwrap();

        let bob = acct(1);
        contract
            .execute_admin(set_permission_request(
                bob.clone(),
                alice.to_string(),
                WRITE,
                None,
            ))
            .expect("grant on the bare account path should succeed");

        let dead_key = format!("{alice}/permissions/{bob}/{alice}");
        let root_key = format!("{alice}/permissions/{bob}");
        assert!(
            contract.platform.storage_get_string(&dead_key).is_none(),
            "bare account path must not become the dead {alice}/{alice} grant"
        );
        assert_eq!(
            contract.platform.storage_get_string(&root_key).as_deref(),
            Some("1:0"),
            "bare account path must store the account-root grant"
        );
        assert!(
            contract.has_permission(alice.clone(), bob, alice.to_string(), WRITE),
            "bare account grant must authorize the account root"
        );
    }

    #[test]
    fn d6_grant_permissions_rejects_past_expiry() {
        let mut contract = init_live_contract();
        let alice = acct(0);
        let bob = acct(1);

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(set_request(
                json!({"storage/deposit": {"amount": "1000000000000000000000000"}}),
            ))
            .unwrap();

        let past = TEST_BASE_TIMESTAMP.saturating_sub(1);
        let result = contract.execute_admin(set_permission_request(
            bob.clone(),
            format!("{alice}/notes"),
            WRITE,
            Some(near_sdk::json_types::U64(past)),
        ));
        assert!(
            result.is_err(),
            "grant_permissions must reject an expiry that is already in the past"
        );
        assert!(
            !contract.has_permission(alice.clone(), bob.clone(), format!("{alice}/notes"), WRITE),
            "rejected past-expiry grant must not become active"
        );
    }

    #[test]
    fn d6_account_revoke_clears_trailing_slash_grant() {
        let mut contract = init_live_contract();
        let alice = acct(0);
        let bob = acct(1);

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(set_request(
                json!({"storage/deposit": {"amount": "1000000000000000000000000"}}),
            ))
            .unwrap();
        contract
            .execute_admin(set_permission_request(
                bob.clone(),
                format!("{alice}/notes/"),
                WRITE,
                None,
            ))
            .unwrap();
        assert!(contract.has_permission(
            alice.clone(),
            bob.clone(),
            format!("{alice}/notes"),
            WRITE
        ));

        testing_env!(
            get_context_with_deposit(alice.clone(), NearToken::from_yoctonear(1).as_yoctonear())
                .build()
        );
        contract
            .execute_admin(set_request(json!({
                "permission/revoke": {
                    "grantee": bob.to_string(),
                    "path": format!("{alice}/notes")
                }
            })))
            .expect("revoke without trailing slash");

        assert!(
            !contract.has_permission(alice.clone(), bob.clone(), format!("{alice}/notes"), WRITE),
            "account revoke must clear the trailing-slash grant as well"
        );
    }

    #[test]
    fn d6_new_grants_are_indexed_and_expired_grants_are_skipped() {
        let mut contract = init_live_contract();
        let alice = acct(0);
        let bob = acct(1);
        let carol = acct(2);

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(set_request(
                json!({"storage/deposit": {"amount": "1000000000000000000000000"}}),
            ))
            .unwrap();

        let live_expiry = TEST_BASE_TIMESTAMP + 60_000_000_000;
        contract
            .execute_admin(set_permission_request(
                bob.clone(),
                format!("{alice}/notes"),
                WRITE,
                Some(near_sdk::json_types::U64(live_expiry)),
            ))
            .unwrap();
        contract
            .execute_admin(set_permission_request(
                carol.clone(),
                format!("{alice}/drafts"),
                WRITE,
                Some(near_sdk::json_types::U64(live_expiry)),
            ))
            .unwrap();

        let grant_key = format!("{alice}/permissions/{bob}/notes");
        let indexed = contract.list_keys(format!("{alice}/permissions/"), None, Some(50), None);
        assert!(
            indexed.iter().any(|entry| entry.key == grant_key),
            "new grant writes must be indexed in key_index; got {:?}",
            indexed.iter().map(|e| e.key.clone()).collect::<Vec<_>>()
        );

        let listed = contract.list_grants(alice.clone(), None, Some(50));
        assert!(
            listed
                .iter()
                .any(|g| g.grantee.as_ref() == Some(&bob) && g.path.ends_with("/notes")),
            "list_grants must return the live grant: {listed:?}"
        );

        let mut later = get_context(alice.clone());
        later.block_timestamp(live_expiry + 1);
        testing_env!(later.build());
        let listed_later = contract.list_grants(alice, None, Some(50));
        assert!(
            listed_later.is_empty(),
            "list_grants must skip expired entries: {listed_later:?}"
        );
    }

    #[test]
    fn d3_cross_contract_key_grant_is_rejected() {
        let mut contract = init_live_contract();
        let alice = acct(0);
        let app = acct(5);
        let pk = ed25519_pk(7);

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(set_request(
                json!({"storage/deposit": {"amount": "1000000000000000000000000"}}),
            ))
            .unwrap();
        contract
            .execute_admin(crate::protocol::Request {
                target_account: None,
                action: crate::protocol::Action::SetKeyPermission {
                    public_key: pk.clone(),
                    path: format!("{alice}/profile/"),
                    level: WRITE,
                    expires_at: None,
                    byte_cap: None,
                },
                options: None,
            })
            .unwrap();

        testing_env!(
            ctx_with_pk(
                app.clone(),
                alice.clone(),
                pk,
                NearToken::from_near(1).as_yoctonear()
            )
            .build()
        );
        let result = contract.execute(set_request_for(
            alice.clone(),
            json!({ "profile/bio": "via foreign contract" }),
        ));
        assert!(
            result.is_err(),
            "key-grant fallback must require predecessor == signer"
        );
    }

    #[test]
    fn execute_set_permission_and_key_permission_accept_byte_cap() {
        let mut contract = init_live_contract();
        let alice = acct(0);
        let bob = acct(1);
        let pk = ed25519_pk(3);

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(set_request(
                json!({"storage/deposit": {"amount": "1000000000000000000000000"}}),
            ))
            .unwrap();

        contract
            .execute_admin(crate::protocol::Request {
                target_account: None,
                action: crate::protocol::Action::SetPermission {
                    grantee: bob.clone(),
                    path: format!("{alice}/notes/"),
                    level: WRITE,
                    expires_at: None,
                    byte_cap: Some(near_sdk::json_types::U64(80)),
                },
                options: None,
            })
            .expect("execute SetPermission with byte_cap");
        let account_key = format!("{alice}/permissions/{bob}/notes/");
        assert_eq!(
            contract
                .platform
                .storage_get_string(&format!("{account_key}#quota"))
                .as_deref(),
            Some("80:0")
        );

        contract
            .execute_admin(crate::protocol::Request {
                target_account: None,
                action: crate::protocol::Action::SetKeyPermission {
                    public_key: pk.clone(),
                    path: format!("{alice}/profile/"),
                    level: WRITE,
                    expires_at: None,
                    byte_cap: Some(near_sdk::json_types::U64(40)),
                },
                options: None,
            })
            .expect("execute SetKeyPermission with byte_cap");
        let key_grant =
            crate::domain::groups::permissions::kv::key_permissions::build_key_permission_key(
                alice.as_str(),
                &pk,
                &format!("{alice}/profile/"),
            );
        assert_eq!(
            contract
                .platform
                .storage_get_string(&format!("{key_grant}#quota"))
                .as_deref(),
            Some("40:0")
        );
    }

    #[test]
    fn regrant_without_byte_cap_clears_old_quota() {
        let mut contract = init_live_contract();
        let alice = acct(0);
        let bob = acct(1);

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(set_request(
                json!({"storage/deposit": {"amount": "1000000000000000000000000"}}),
            ))
            .unwrap();
        contract
            .execute_admin(set_request(json!({
                "permission/grant": {
                    "grantee": bob.to_string(),
                    "path": format!("{alice}/notes/"),
                    "level": WRITE,
                    "byte_cap": 10
                }
            })))
            .unwrap();
        let grant_key = format!("{alice}/permissions/{bob}/notes/");
        assert!(
            contract
                .platform
                .storage_get_string(&format!("{grant_key}#quota"))
                .is_some()
        );

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(set_request(json!({
                "permission/grant": {
                    "grantee": bob.to_string(),
                    "path": format!("{alice}/notes/"),
                    "level": WRITE
                }
            })))
            .expect("re-grant without byte_cap");
        assert!(
            contract
                .platform
                .storage_get_string(&format!("{grant_key}#quota"))
                .is_none(),
            "re-grant with byte_cap: None must clear the old #quota"
        );

        testing_env!(get_context_with_deposit(bob.clone(), test_deposits::ten_near()).build());
        contract
            .execute(set_request_for(
                alice.clone(),
                json!({ "notes/a": "this write is larger than the previous cap of ten bytes" }),
            ))
            .expect("uncapped re-grant must allow a write larger than the old cap");
    }

    #[test]
    fn expired_child_quota_does_not_block_live_parent_grant() {
        let mut contract = init_live_contract();
        let alice = acct(0);
        let bob = acct(1);

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(set_request(
                json!({"storage/deposit": {"amount": "1000000000000000000000000"}}),
            ))
            .unwrap();
        contract
            .execute_admin(set_permission_request(
                bob.clone(),
                format!("{alice}/notes/"),
                WRITE,
                None,
            ))
            .unwrap();
        let child_expiry = TEST_BASE_TIMESTAMP + 1_000;
        contract
            .execute_admin(set_request(json!({
                "permission/grant": {
                    "grantee": bob.to_string(),
                    "path": format!("{alice}/notes/a"),
                    "level": WRITE,
                    "expires_at": child_expiry,
                    "byte_cap": 5
                }
            })))
            .unwrap();

        testing_env!(get_context_with_deposit(bob.clone(), test_deposits::ten_near()).build());
        contract
            .execute(set_request_for(alice.clone(), json!({ "notes/a": "x" })))
            .expect("child grant write under cap");

        let mut later = get_context_with_deposit(bob.clone(), test_deposits::ten_near());
        later.block_timestamp(child_expiry + 1);
        testing_env!(later.build());
        contract
            .execute(set_request_for(
                alice.clone(),
                json!({ "notes/a": "parent grant still allows this longer write" }),
            ))
            .expect("expired child quota must not shadow the live parent grant");
    }

    #[test]
    fn list_grants_paginates_with_grant_view_key_even_after_cursor_delete() {
        let mut contract = init_live_contract();
        let alice = acct(0);
        let bob = acct(1);
        let carol = acct(2);
        let dave = acct(3);

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(set_request(
                json!({"storage/deposit": {"amount": "1000000000000000000000000"}}),
            ))
            .unwrap();
        for grantee in [&bob, &carol, &dave] {
            contract
                .execute_admin(set_permission_request(
                    grantee.clone(),
                    format!("{alice}/notes"),
                    WRITE,
                    None,
                ))
                .unwrap();
        }

        let page1 = contract.list_grants(alice.clone(), None, Some(1));
        assert_eq!(page1.len(), 1);
        let cursor = page1[0].key.clone();
        assert!(!cursor.is_empty(), "GrantView.key is the pagination cursor");

        let page2 = contract.list_grants(alice.clone(), Some(cursor.clone()), Some(1));
        assert_eq!(page2.len(), 1);
        assert_ne!(page2[0].key, cursor);

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(set_request(json!({
                "permission/revoke": {
                    "grantee": page1[0].grantee.as_ref().unwrap().to_string(),
                    "path": format!("{alice}/notes")
                }
            })))
            .unwrap();

        let after_delete = contract.list_grants(alice, Some(cursor), Some(10));
        assert!(
            !after_delete.is_empty(),
            "pagination must advance when from_key was revoked: {after_delete:?}"
        );
        assert!(
            after_delete.iter().all(|g| g.key != page1[0].key),
            "deleted cursor must not reappear"
        );
    }

    fn app_key_from_seed(seed: u8) -> PublicKey {
        use ed25519_dalek::SigningKey;
        let signing = SigningKey::from_bytes(&[seed; 32]);
        let encoded = bs58::encode(signing.verifying_key().to_bytes()).into_string();
        format!("ed25519:{encoded}")
            .parse()
            .expect("app public key")
    }

    fn signed_app_request(
        seed: u8,
        app_id: &str,
        nonce: u64,
        request: crate::protocol::Request,
    ) -> (String, crate::domain::authz::app_signature::AppAuth) {
        use ed25519_dalek::Signer;
        let raw = near_sdk::serde_json::to_string(&request).expect("request json");
        let signing = ed25519_dalek::SigningKey::from_bytes(&[seed; 32]);
        let hash = near_sdk::env::sha256(raw.as_bytes());
        let expires_at = TEST_BASE_TIMESTAMP + 60_000_000_000;
        let message = crate::domain::authz::app_signature::execute_app_message(
            near_sdk::env::current_account_id().as_str(),
            near_sdk::env::predecessor_account_id().as_str(),
            app_id,
            &hash,
            nonce,
            expires_at,
        );
        let auth = crate::domain::authz::app_signature::AppAuth {
            public_key: app_key_from_seed(seed),
            signature: near_sdk::json_types::Base64VecU8(
                signing.sign(&message).to_bytes().to_vec(),
            ),
            nonce,
            app_id: app_id.to_string(),
            expires_at: near_sdk::json_types::U64(expires_at),
        };
        (raw, auth)
    }

    #[test]
    fn groups_grants_reject_byte_cap_and_allow_uncapped() {
        let mut contract = init_live_contract();
        let alice = acct(0);
        let bob = acct(1);
        let pk = ed25519_pk(11);

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute(create_group_request(
                "capgroup".to_string(),
                json!({ "is_private": false }),
            ))
            .unwrap();
        contract
            .execute(crate::protocol::Request {
                target_account: None,
                action: crate::protocol::Action::AddGroupMember {
                    group_id: "capgroup".to_string(),
                    member_id: bob.clone(),
                },
                options: None,
            })
            .unwrap();

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        let capped_account = contract.execute_admin(set_request(json!({
            "permission/grant": {
                "grantee": bob.to_string(),
                "path": "groups/capgroup/content",
                "level": WRITE,
                "byte_cap": 80
            }
        })));
        assert!(
            capped_account.is_err(),
            "account groups/ grant must reject byte_cap: {capped_account:?}"
        );

        let capped_key = contract.execute_admin(crate::protocol::Request {
            target_account: None,
            action: crate::protocol::Action::SetKeyPermission {
                public_key: pk.clone(),
                path: "groups/capgroup/content".to_string(),
                level: WRITE,
                expires_at: None,
                byte_cap: Some(near_sdk::json_types::U64(80)),
            },
            options: None,
        });
        assert!(
            capped_key.is_err(),
            "key groups/ grant must reject byte_cap: {capped_key:?}"
        );

        contract
            .execute_admin(set_permission_request(
                bob.clone(),
                "groups/capgroup/content".to_string(),
                WRITE,
                None,
            ))
            .expect("uncapped account groups/ grant must succeed");
        contract
            .execute_admin(crate::protocol::Request {
                target_account: None,
                action: crate::protocol::Action::SetKeyPermission {
                    public_key: pk,
                    path: "groups/capgroup/content".to_string(),
                    level: WRITE,
                    expires_at: None,
                    byte_cap: None,
                },
                options: None,
            })
            .expect("uncapped key groups/ grant must succeed");
    }

    #[test]
    fn create_only_rejected_on_groups_and_permission_change() {
        let mut contract = init_live_contract();
        let alice = acct(0);
        let bob = acct(1);
        let pk = ed25519_pk(12);

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(set_request(
                json!({"storage/deposit": {"amount": "1000000000000000000000000"}}),
            ))
            .unwrap();
        contract
            .execute_admin(set_permission_request(
                bob.clone(),
                format!("{alice}/inbox/"),
                CREATE,
                None,
            ))
            .expect("CREATE_ONLY remains valid on account-namespace paths");

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute(create_group_request(
                "lvlgroup".to_string(),
                json!({ "is_private": false }),
            ))
            .unwrap();
        contract
            .execute(crate::protocol::Request {
                target_account: None,
                action: crate::protocol::Action::AddGroupMember {
                    group_id: "lvlgroup".to_string(),
                    member_id: bob.clone(),
                },
                options: None,
            })
            .unwrap();

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        let account_group = contract.execute_admin(set_permission_request(
            bob.clone(),
            "groups/lvlgroup/content".to_string(),
            CREATE,
            None,
        ));
        assert!(
            account_group.is_err(),
            "CREATE_ONLY must be rejected on groups/ account grants: {account_group:?}"
        );

        let key_group = contract.execute_admin(crate::protocol::Request {
            target_account: None,
            action: crate::protocol::Action::SetKeyPermission {
                public_key: pk,
                path: "groups/lvlgroup/content".to_string(),
                level: CREATE,
                expires_at: None,
                byte_cap: None,
            },
            options: None,
        });
        assert!(
            key_group.is_err(),
            "CREATE_ONLY must be rejected on groups/ key grants: {key_group:?}"
        );

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute(create_group_request(
                "lvlvote".to_string(),
                json!({ "member_driven": true, "is_private": true }),
            ))
            .unwrap();
        test_add_member_bypass_proposals(&mut contract, "lvlvote", &bob, 1, &alice);

        testing_env!(get_context_for_proposal(alice.clone()).build());
        let proposal = contract.execute(create_proposal_request(
            "lvlvote".to_string(),
            "permission_change".to_string(),
            json!({
                "target_user": bob.to_string(),
                "level": CREATE,
                "reason": "create only"
            }),
            None,
        ));
        assert!(
            proposal.is_err(),
            "permission_change must reject CREATE_ONLY: {proposal:?}"
        );
    }

    #[test]
    fn execute_app_capped_key_grant_debits_quota() {
        let mut contract = init_live_contract();
        let alice = acct(0);
        let seed = 7u8;
        let pk = app_key_from_seed(seed);

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(set_request(
                json!({"storage/deposit": {"amount": "1000000000000000000000000"}}),
            ))
            .unwrap();
        contract
            .execute_admin(crate::protocol::Request {
                target_account: None,
                action: crate::protocol::Action::SetKeyPermission {
                    public_key: pk.clone(),
                    path: "apps/widget/".to_string(),
                    level: WRITE,
                    expires_at: Some(near_sdk::json_types::U64(
                        TEST_BASE_TIMESTAMP + 60_000_000_000,
                    )),
                    byte_cap: Some(near_sdk::json_types::U64(20)),
                },
                options: None,
            })
            .expect("capped app key grant");

        let grant_key =
            crate::domain::groups::permissions::kv::key_permissions::build_key_permission_key(
                alice.as_str(),
                &pk,
                &format!("{alice}/apps/widget/"),
            );

        testing_env!(get_context(alice.clone()).build());
        let (raw, auth) = signed_app_request(
            seed,
            "widget",
            1,
            set_request(json!({ "apps/widget/item": "ok" })),
        );
        contract
            .execute_app(raw, auth)
            .expect("first execute_app write under cap");
        let quota = contract
            .platform
            .storage_get_string(&format!("{grant_key}#quota"))
            .expect("quota must exist after capped execute_app write");
        let used: u64 = quota
            .split_once(':')
            .and_then(|(_, used)| used.parse().ok())
            .unwrap_or(0);
        assert!(
            used > 0,
            "execute_app must debit the app key #quota, got {quota}"
        );

        testing_env!(get_context(alice.clone()).build());
        let (raw, auth) = signed_app_request(
            seed,
            "widget",
            2,
            set_request(json!({
                "apps/widget/item2": "this payload exceeds the remaining app key byte cap"
            })),
        );
        let over = contract.execute_app(raw, auth);
        assert!(
            over.is_err(),
            "execute_app write exceeding byte_cap must fail: {over:?}"
        );
    }

    #[test]
    fn execute_app_forwarded_call_debits_app_key_quota_not_caller_grant() {
        let mut contract = init_live_contract();
        let alice = acct(0);
        let bob = acct(1);
        let charlie = acct(2);
        let seed = 8u8;
        let pk = app_key_from_seed(seed);

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(set_request(
                json!({"storage/deposit": {"amount": "1000000000000000000000000"}}),
            ))
            .unwrap();
        contract
            .execute_admin(crate::protocol::Request {
                target_account: None,
                action: crate::protocol::Action::SetPermission {
                    grantee: bob.clone(),
                    path: format!("{alice}/apps/widget/"),
                    level: WRITE,
                    expires_at: None,
                    byte_cap: Some(near_sdk::json_types::U64(10_000)),
                },
                options: None,
            })
            .expect("caller account grant with a large byte_cap");
        contract
            .execute_admin(crate::protocol::Request {
                target_account: None,
                action: crate::protocol::Action::SetKeyPermission {
                    public_key: pk.clone(),
                    path: "apps/widget/".to_string(),
                    level: WRITE,
                    expires_at: Some(near_sdk::json_types::U64(
                        TEST_BASE_TIMESTAMP + 60_000_000_000,
                    )),
                    byte_cap: Some(near_sdk::json_types::U64(20)),
                },
                options: None,
            })
            .expect("capped app key grant");

        testing_env!(get_context_with_deposit(bob.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(set_request(
                json!({"storage/deposit": {"amount": "1000000000000000000000000"}}),
            ))
            .unwrap();

        let app_grant_key =
            crate::domain::groups::permissions::kv::key_permissions::build_key_permission_key(
                alice.as_str(),
                &pk,
                &format!("{alice}/apps/widget/"),
            );
        let caller_grant_key = format!("{alice}/permissions/{bob}/apps/widget/");

        // Forwarded execute_app: predecessor is the caller, signer is a third
        // account, and the path owner is alice.
        testing_env!(
            ctx_with_pk(
                bob.clone(),
                charlie.clone(),
                ed25519_pk(21),
                test_deposits::ten_near(),
            )
            .build()
        );
        assert_ne!(
            near_sdk::env::predecessor_account_id(),
            alice,
            "forwarded execute_app predecessor must not be the path owner"
        );
        assert_ne!(
            near_sdk::env::predecessor_account_id(),
            near_sdk::env::signer_account_id(),
            "forwarded execute_app predecessor must not equal signer"
        );

        let (raw, auth) = signed_app_request(
            seed,
            "widget",
            1,
            set_request_for(alice.clone(), json!({ "apps/widget/item": "ok" })),
        );
        contract
            .execute_app(raw, auth)
            .expect("forwarded execute_app write under the app key cap");

        let app_quota = contract
            .platform
            .storage_get_string(&format!("{app_grant_key}#quota"))
            .expect("app key quota must exist after forwarded execute_app write");
        let app_used: u64 = app_quota
            .split_once(':')
            .and_then(|(_, used)| used.parse().ok())
            .unwrap_or(0);
        assert!(
            app_used > 0,
            "forwarded execute_app must debit the verified app key #quota, got {app_quota}"
        );

        let caller_quota = contract
            .platform
            .storage_get_string(&format!("{caller_grant_key}#quota"))
            .expect("caller account grant quota must still exist");
        let caller_used: u64 = caller_quota
            .split_once(':')
            .and_then(|(_, used)| used.parse().ok())
            .unwrap_or(u64::MAX);
        assert_eq!(
            caller_used, 0,
            "forwarded execute_app must leave the caller's account grant quota untouched, got {caller_quota}"
        );

        testing_env!(
            ctx_with_pk(
                bob.clone(),
                charlie.clone(),
                ed25519_pk(21),
                test_deposits::ten_near(),
            )
            .build()
        );
        let (raw, auth) = signed_app_request(
            seed,
            "widget",
            2,
            set_request_for(
                alice.clone(),
                json!({
                    "apps/widget/item2": "this payload exceeds the remaining app key byte cap"
                }),
            ),
        );
        let over = contract.execute_app(raw, auth);
        assert!(
            over.is_err(),
            "forwarded execute_app write exceeding the app key byte_cap must fail: {over:?}"
        );

        let caller_quota_after = contract
            .platform
            .storage_get_string(&format!("{caller_grant_key}#quota"))
            .expect("caller account grant quota must still exist after the capped write");
        let caller_used_after: u64 = caller_quota_after
            .split_once(':')
            .and_then(|(_, used)| used.parse().ok())
            .unwrap_or(u64::MAX);
        assert_eq!(
            caller_used_after, 0,
            "app key cap enforcement must not debit the caller's account grant, got {caller_quota_after}"
        );
    }

    #[test]
    fn key_grant_revoke_clears_slash_twin_quota_and_index() {
        let mut contract = init_live_contract();
        let alice = acct(0);
        let pk = ed25519_pk(13);

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(set_request(
                json!({"storage/deposit": {"amount": "1000000000000000000000000"}}),
            ))
            .unwrap();
        contract
            .execute_admin(crate::protocol::Request {
                target_account: None,
                action: crate::protocol::Action::SetKeyPermission {
                    public_key: pk.clone(),
                    path: format!("{alice}/post/"),
                    level: WRITE,
                    expires_at: None,
                    byte_cap: Some(near_sdk::json_types::U64(50)),
                },
                options: None,
            })
            .unwrap();

        let slash_key =
            crate::domain::groups::permissions::kv::key_permissions::build_key_permission_key(
                alice.as_str(),
                &pk,
                &format!("{alice}/post/"),
            );
        assert!(contract.platform.storage_get_string(&slash_key).is_some());
        assert!(
            contract
                .platform
                .storage_get_string(&format!("{slash_key}#quota"))
                .is_some()
        );

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(crate::protocol::Request {
                target_account: None,
                action: crate::protocol::Action::SetKeyPermission {
                    public_key: pk.clone(),
                    path: format!("{alice}/post"),
                    level: 0,
                    expires_at: None,
                    byte_cap: None,
                },
                options: None,
            })
            .expect("revoke without trailing slash");

        assert!(
            contract.platform.storage_get_string(&slash_key).is_none(),
            "revoke on post must clear the post/ twin"
        );
        assert!(
            contract
                .platform
                .storage_get_string(&format!("{slash_key}#quota"))
                .is_none(),
            "revoke must clear the twin #quota"
        );
        let listed = contract.list_grants(alice.clone(), None, Some(50));
        assert!(
            listed.iter().all(|g| g.key != slash_key),
            "revoked twin must leave list_grants: {listed:?}"
        );
        assert!(
            !contract.has_key_permission(alice.clone(), pk.clone(), format!("{alice}/post"), WRITE),
            "slash twin must not remain active after revoke"
        );

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(crate::protocol::Request {
                target_account: None,
                action: crate::protocol::Action::SetKeyPermission {
                    public_key: pk.clone(),
                    path: format!("{alice}/post"),
                    level: WRITE,
                    expires_at: None,
                    byte_cap: Some(near_sdk::json_types::U64(50)),
                },
                options: None,
            })
            .unwrap();
        let bare_key =
            crate::domain::groups::permissions::kv::key_permissions::build_key_permission_key(
                alice.as_str(),
                &pk,
                &format!("{alice}/post"),
            );
        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(crate::protocol::Request {
                target_account: None,
                action: crate::protocol::Action::SetKeyPermission {
                    public_key: pk.clone(),
                    path: format!("{alice}/post/"),
                    level: 0,
                    expires_at: None,
                    byte_cap: None,
                },
                options: None,
            })
            .expect("revoke with trailing slash");
        assert!(
            contract.platform.storage_get_string(&bare_key).is_none(),
            "revoke on post/ must clear the post twin"
        );
        assert!(!contract.has_key_permission(alice, pk, "post".into(), WRITE));
    }
}
