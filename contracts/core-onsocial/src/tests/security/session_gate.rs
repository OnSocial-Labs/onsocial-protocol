//! `execute_session` (no grant), `execute_app` (apps grant), and the 1 yocto proof.

#[cfg(test)]
mod session_gate_tests {
    use crate::domain::authz::session_gate::{
        is_app_scoped_relative, session_relative_path_denied,
    };
    use crate::protocol::operation::is_account_grant_storage_root;
    use crate::tests::test_utils::*;
    use crate::{Action, Options, PublicKey, Request, SocialError};
    use ed25519_dalek::SigningKey;
    use near_sdk::json_types::U64;
    use near_sdk::serde_json::json;
    use near_sdk::test_utils::VMContextBuilder;
    use near_sdk::{AccountId, NearToken, testing_env};
    use std::str::FromStr;

    const DEPOSIT: u128 = 10_000_000_000_000_000_000_000_000;
    const WRITE: u8 = 1;

    fn owner() -> AccountId {
        test_account(0)
    }

    fn key_from_seed(seed: u8) -> PublicKey {
        let signing = SigningKey::from_bytes(&[seed; 32]);
        let encoded = bs58::encode(signing.verifying_key().to_bytes()).into_string();
        PublicKey::from_str(&format!("ed25519:{encoded}")).expect("public key")
    }

    fn fund_platform_pool(contract: &mut crate::Contract, donor: &AccountId) {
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

    fn with_deposit(account: &AccountId, deposit: u128) {
        testing_env!(get_context_with_deposit(account.clone(), deposit).build());
    }

    fn as_key(account: &AccountId, public_key: &PublicKey, deposit: u128) {
        let mut builder = get_context_with_deposit(account.clone(), deposit);
        builder.signer_account_pk(public_key.clone());
        builder.block_timestamp(TEST_BASE_TIMESTAMP);
        testing_env!(builder.build());
    }

    fn zero_deposit(account: &AccountId) {
        let mut builder = VMContextBuilder::new();
        builder
            .predecessor_account_id(account.clone())
            .signer_account_id(account.clone())
            .attached_deposit(NearToken::from_yoctonear(0))
            .block_timestamp(TEST_BASE_TIMESTAMP);
        testing_env!(builder.build());
    }

    fn grant_key(
        contract: &mut crate::Contract,
        account: &AccountId,
        public_key: PublicKey,
        path: &str,
        expires_at: Option<U64>,
    ) {
        with_deposit(account, 1);
        contract
            .execute_admin(Request {
                target_account: Some(account.clone()),
                action: Action::SetKeyPermission {
                    public_key,
                    path: path.to_string(),
                    level: WRITE,
                    expires_at,
                    byte_cap: None,
                },
                options: Some(Options::default()),
            })
            .expect("set_key_permission");
    }

    fn set_data(path: &str, value: &str) -> Request {
        set_request(json!({ path: value }))
    }

    fn app_expires_at() -> u64 {
        TEST_BASE_TIMESTAMP + 60_000_000_000
    }

    fn signed_app(
        seed: u8,
        signed_app_id: &str,
        submitted_app_id: &str,
        nonce: u64,
        request: Request,
    ) -> (String, crate::domain::authz::app_signature::AppAuth) {
        signed_app_expiring(
            seed,
            signed_app_id,
            submitted_app_id,
            nonce,
            request,
            app_expires_at(),
        )
    }

    fn signed_app_expiring(
        seed: u8,
        signed_app_id: &str,
        submitted_app_id: &str,
        nonce: u64,
        request: Request,
        expires_at: u64,
    ) -> (String, crate::domain::authz::app_signature::AppAuth) {
        use ed25519_dalek::Signer;
        let raw = near_sdk::serde_json::to_string(&request).expect("request json");
        let signing = SigningKey::from_bytes(&[seed; 32]);
        let hash = near_sdk::env::sha256(raw.as_bytes());
        let message = crate::domain::authz::app_signature::execute_app_message(
            near_sdk::env::current_account_id().as_str(),
            near_sdk::env::predecessor_account_id().as_str(),
            signed_app_id,
            &hash,
            nonce,
            expires_at,
        );
        let auth = crate::domain::authz::app_signature::AppAuth {
            public_key: key_from_seed(seed),
            signature: near_sdk::json_types::Base64VecU8(
                signing.sign(&message).to_bytes().to_vec(),
            ),
            nonce,
            app_id: submitted_app_id.to_string(),
            expires_at: U64(expires_at),
        };
        (raw, auth)
    }

    fn exec_app(
        contract: &mut crate::Contract,
        seed: u8,
        app_id: &str,
        nonce: u64,
        request: Request,
    ) -> Result<near_sdk::serde_json::Value, SocialError> {
        let (raw, auth) = signed_app(seed, app_id, app_id, nonce, request);
        contract.execute_app(raw, auth)
    }

    fn assert_invalid(err: SocialError) {
        assert!(
            matches!(err, SocialError::InvalidInput(_)),
            "expected invalid input, got {err:?}"
        );
    }

    fn assert_denied(err: SocialError) {
        assert!(
            matches!(err, SocialError::PermissionDenied(_, _)),
            "expected permission denied, got {err:?}"
        );
    }

    #[test]
    fn grant_storage_roots_are_rejected_for_every_execute_entry() {
        let mut contract = init_live_contract();
        let alice = owner();
        with_deposit(&alice, DEPOSIT);
        let prefixed = format!("{alice}/permissions/secret");
        let keys = [
            "permissions/",
            "Permissions/Foo",
            "key_permissions/",
            "Key_Permissions/k",
            "app_auth_nonce/",
            "App_Auth_Nonce/k",
            prefixed.as_str(),
        ];
        for key in keys {
            assert_invalid(contract.execute(set_data(key, "x")).unwrap_err());
            assert_invalid(contract.execute_session(set_data(key, "x")).unwrap_err());
            assert_invalid(
                exec_app(&mut contract, 1, "widget", 1, set_data(key, "x")).unwrap_err(),
            );
        }
    }

    #[test]
    fn grant_root_prefix_tricks_stay_writable_on_execute() {
        let mut contract = init_live_contract();
        let alice = owner();
        with_deposit(&alice, DEPOSIT);
        contract
            .execute(set_data("permissions_extra/note", "ok"))
            .expect("permissions_extra is not the grant root");
        contract
            .execute(set_data("key_permissions_extra/note", "ok"))
            .expect("key_permissions_extra is not the grant root");
    }

    #[test]
    fn grant_apis_still_work_and_survive_a_datapath_tombstone() {
        let alice = owner();
        let bob = test_account(1);
        let mut contract = init_live_contract();
        with_deposit(&alice, 1);
        fund_platform_pool(&mut contract, &alice);

        let public_key = key_from_seed(1);
        grant_key(
            &mut contract,
            &alice,
            public_key.clone(),
            "apps/widget/",
            Some(U64(0)),
        );
        let covered = format!("{alice}/apps/widget/item");
        assert!(contract.has_key_permission(alice.clone(), public_key, covered, WRITE));

        with_deposit(&alice, DEPOSIT);
        assert_invalid(
            contract
                .execute(set_data("key_permissions/ed25519:abc", "null"))
                .unwrap_err(),
        );

        with_deposit(&alice, 1);
        contract
            .execute_admin(set_request(json!({
                "permission/grant": {
                    "grantee": bob.to_string(),
                    "path": "profile/",
                    "level": WRITE
                }
            })))
            .expect("permission/grant");
        assert!(contract.has_permission(
            alice.clone(),
            bob.clone(),
            format!("{alice}/profile/"),
            WRITE
        ));
        assert_invalid(
            contract
                .execute(set_data(&format!("permissions/{bob}/profile/"), "gone"))
                .unwrap_err(),
        );
    }

    #[test]
    fn execute_and_execute_admin_reject_zero_deposit() {
        let mut contract = init_live_contract();
        let alice = owner();
        zero_deposit(&alice);
        assert_invalid(
            contract
                .execute(set_data("profile/name", "Ada"))
                .unwrap_err(),
        );
        assert_invalid(
            contract
                .execute_admin(set_request(json!({
                    "permission/grant": {
                        "grantee": alice.to_string(),
                        "path": "profile/",
                        "level": WRITE
                    }
                })))
                .unwrap_err(),
        );
    }

    #[test]
    fn execute_session_writes_own_account_without_a_grant() {
        let mut contract = init_live_contract();
        let alice = owner();
        with_deposit(&alice, DEPOSIT);
        contract
            .execute_session(set_data("profile/name", "Ada"))
            .expect("first-party key needs no grant");
        assert_denied(
            contract
                .execute_session(set_data("profile/messaging_keys", "x"))
                .unwrap_err(),
        );
        assert_denied(
            contract
                .execute_session(set_data("Profile/Messaging_Keys", "x"))
                .unwrap_err(),
        );
        assert_denied(
            contract
                .execute_session(set_data("dm_device/phone", "x"))
                .unwrap_err(),
        );
        assert_denied(
            contract
                .execute_session(set_data("DM_DEVICE/", "x"))
                .unwrap_err(),
        );
        assert_denied(
            contract
                .execute_session(set_data("dm_device_pq/phone", "x"))
                .unwrap_err(),
        );
        assert_denied(
            contract
                .execute_session(set_data("DM_DEVICE_PQ/", "x"))
                .unwrap_err(),
        );
        contract
            .execute_session(set_data("profile/messaging", "plain"))
            .expect("profile/messaging without the underscore suffix is allowed");
        contract
            .execute_session(set_data("dm_device_keys/phone", "plain"))
            .expect("dm_device_keys is not dm_device");
        contract
            .execute_session(set_data("dm_device_pq_keys/phone", "plain"))
            .expect("dm_device_pq_keys is not dm_device_pq");
    }

    #[test]
    fn execute_session_refuses_wallet_only_actions() {
        let mut contract = init_live_contract();
        let alice = owner();
        zero_deposit(&alice);
        let bob = test_account(1);
        let refused = [
            Request {
                target_account: None,
                action: Action::CreateProposal {
                    group_id: "guild1".into(),
                    proposal_type: "text".into(),
                    changes: json!({}),
                    auto_vote: None,
                    description: None,
                },
                options: None,
            },
            Request {
                target_account: None,
                action: Action::VoteOnProposal {
                    group_id: "guild1".into(),
                    proposal_id: "1".into(),
                    approve: true,
                },
                options: None,
            },
            Request {
                target_account: None,
                action: Action::TransferGroupOwnership {
                    group_id: "guild1".into(),
                    new_owner: bob,
                    remove_old_owner: None,
                },
                options: None,
            },
            Request {
                target_account: None,
                action: Action::SetGroupPrivacy {
                    group_id: "guild1".into(),
                    is_private: true,
                },
                options: None,
            },
        ];
        for request in refused {
            let err = contract.execute_session(request).unwrap_err();
            assert!(
                err.to_string().contains("session_action") || err.to_string().contains("admin"),
                "{err}"
            );
        }
        assert_denied(
            contract
                .execute_session(Request {
                    target_account: None,
                    action: Action::SetKeyPermission {
                        public_key: key_from_seed(2),
                        path: "profile/".into(),
                        level: WRITE,
                        expires_at: None,
                        byte_cap: None,
                    },
                    options: None,
                })
                .unwrap_err(),
        );
    }

    #[test]
    fn execute_session_owner_posts_in_a_group_without_a_grant() {
        let alice = owner();
        let mut contract = init_live_contract();
        with_deposit(&alice, DEPOSIT);
        contract
            .execute(create_group_request(
                "guild1".into(),
                json!({ "is_private": false }),
            ))
            .expect("create guild");
        zero_deposit(&alice);
        contract
            .execute_session(set_request(json!({
                "groups/guild1/content/post/1": { "body": "hello" }
            })))
            .expect("owner posts with no key grant");
    }

    #[test]
    fn execute_app_is_set_only_under_a_live_apps_grant() {
        let alice = owner();
        let mut contract = init_live_contract();
        with_deposit(&alice, 1);
        fund_platform_pool(&mut contract, &alice);
        let app_key = key_from_seed(4);
        grant_key(
            &mut contract,
            &alice,
            app_key.clone(),
            "apps/widget/",
            Some(U64(TEST_BASE_TIMESTAMP + 1_000_000_000)),
        );

        as_key(&alice, &app_key, 0);
        exec_app(
            &mut contract,
            4,
            "widget",
            1,
            set_data("apps/widget/item", "ok"),
        )
        .expect("live apps grant covers the path");
        assert_denied(
            exec_app(
                &mut contract,
                4,
                "widget",
                2,
                set_data("profile/name", "no"),
            )
            .unwrap_err(),
        );
        assert_denied(
            exec_app(
                &mut contract,
                4,
                "widget",
                2,
                set_data("apps/other/item", "no"),
            )
            .unwrap_err(),
        );
        assert_denied(
            exec_app(
                &mut contract,
                4,
                "widget",
                2,
                set_request(json!({
                    "groups/guild1/content/post/1": { "body": "no" }
                })),
            )
            .unwrap_err(),
        );
        let join_raw = near_sdk::serde_json::to_string(&Request {
            target_account: None,
            action: Action::JoinGroup {
                group_id: "guild1".into(),
            },
            options: None,
        })
        .expect("join json");
        let join = contract.execute_app(
            join_raw,
            crate::domain::authz::app_signature::AppAuth {
                public_key: app_key.clone(),
                signature: near_sdk::json_types::Base64VecU8(vec![1]),
                nonce: 2,
                app_id: "widget".into(),
                expires_at: U64(app_expires_at()),
            },
        );
        assert!(join.unwrap_err().to_string().contains("app_action"));

        let expired = key_from_seed(5);
        let expired_key =
            crate::domain::groups::permissions::kv::key_permissions::build_key_permission_key(
                alice.as_str(),
                &expired,
                "apps/widget/",
            );
        contract
            .platform
            .storage_write_string(&expired_key, "1:1", None)
            .expect("store already-expired app grant");
        as_key(&alice, &expired, 0);
        assert_denied(
            exec_app(
                &mut contract,
                5,
                "widget",
                1,
                set_data("apps/widget/item", "late"),
            )
            .unwrap_err(),
        );
    }

    #[test]
    fn session_relative_matcher_covers_case_slash_and_prefix_tricks() {
        for path in [
            "profile/messaging_keys",
            "Profile/Messaging_Keys/",
            "dm_device/x",
            "DM_DEVICE/",
            "dm_device_pq",
            "dm_device_pq/",
            "dm_device_pq/id",
            "DM_DEVICE_PQ/Phone",
            "permissions/foo",
            "key_permissions/",
            "dm_device//secret",
            "profile/../name",
            "",
        ] {
            assert!(session_relative_path_denied(path), "deny {path:?}");
        }
        for path in [
            "profile/name",
            "profile/messaging",
            "profile/messaging/",
            "dm_device_keys/x",
            "dm_devicepq/x",
            "dm_device_pq_keys/x",
            "permissions_extra/note",
            "apps/widget/item",
        ] {
            assert!(!session_relative_path_denied(path), "allow {path:?}");
        }
        assert!(is_app_scoped_relative("apps/widget/item"));
        assert!(is_app_scoped_relative("Apps/Widget"));
        assert!(!is_app_scoped_relative("apps"));
        assert!(!is_app_scoped_relative("apps/"));
        assert!(!is_app_scoped_relative("profile/name"));
        assert!(is_account_grant_storage_root("Permissions/Foo"));
        assert!(!is_account_grant_storage_root(
            "alice.near/permissions/secret"
        ));
    }

    fn live_app_expiry() -> U64 {
        U64(TEST_BASE_TIMESTAMP + 1_000_000_000)
    }

    #[test]
    fn execute_app_requires_an_exact_future_grant() {
        let alice = owner();
        let mut contract = init_live_contract();
        with_deposit(&alice, 1);
        fund_platform_pool(&mut contract, &alice);
        let app_key = key_from_seed(7);

        as_key(&alice, &app_key, 0);
        assert_denied(
            exec_app(
                &mut contract,
                7,
                "widget",
                1,
                set_data("apps/widget/item", "missing"),
            )
            .unwrap_err(),
        );

        grant_key(
            &mut contract,
            &alice,
            app_key.clone(),
            "apps/widget/",
            Some(U64(0)),
        );
        as_key(&alice, &app_key, 0);
        assert_denied(
            exec_app(
                &mut contract,
                7,
                "widget",
                1,
                set_data("apps/widget/item", "never"),
            )
            .unwrap_err(),
        );

        let expired_key =
            crate::domain::groups::permissions::kv::key_permissions::build_key_permission_key(
                alice.as_str(),
                &app_key,
                "apps/widget/",
            );
        contract
            .platform
            .storage_write_string(&expired_key, "1:1", None)
            .expect("store already-expired app grant");
        as_key(&alice, &app_key, 0);
        assert_denied(
            exec_app(
                &mut contract,
                7,
                "widget",
                1,
                set_data("apps/widget/item", "expired"),
            )
            .unwrap_err(),
        );

        let revoked_key =
            crate::domain::groups::permissions::kv::key_permissions::build_key_permission_key(
                alice.as_str(),
                &app_key,
                "apps/widget/",
            );
        contract
            .platform
            .storage_write_string(&revoked_key, &format!("0:{}", live_app_expiry().0), None)
            .expect("store level 0 grant");
        as_key(&alice, &app_key, 0);
        assert_denied(
            exec_app(
                &mut contract,
                7,
                "widget",
                1,
                set_data("apps/widget/item", "revoked"),
            )
            .unwrap_err(),
        );

        let parent = key_from_seed(8);
        grant_key(
            &mut contract,
            &alice,
            parent.clone(),
            format!("{alice}/").as_str(),
            Some(live_app_expiry()),
        );
        grant_key(
            &mut contract,
            &alice,
            parent.clone(),
            "apps/",
            Some(live_app_expiry()),
        );
        as_key(&alice, &parent, 0);
        assert_denied(
            exec_app(
                &mut contract,
                8,
                "widget",
                1,
                set_data("apps/widget/item", "parent"),
            )
            .unwrap_err(),
        );

        grant_key(
            &mut contract,
            &alice,
            app_key.clone(),
            "apps/widget/",
            Some(live_app_expiry()),
        );
        as_key(&alice, &app_key, 0);
        exec_app(
            &mut contract,
            7,
            "widget",
            1,
            set_data("apps/widget/item", "live"),
        )
        .expect("exact future grant");
    }

    #[test]
    fn execute_session_refuses_another_account_and_prefixed_deny_paths() {
        let alice = owner();
        let bob = test_account(1);
        let mut contract = init_live_contract();
        zero_deposit(&alice);
        assert_denied(
            contract
                .execute_session(Request {
                    target_account: Some(bob.clone()),
                    action: Action::Set {
                        data: json!({ "profile/name": "no" }),
                    },
                    options: None,
                })
                .unwrap_err(),
        );
        let prefixed_message = format!("{alice}/profile/messaging_keys");
        let prefixed_device = format!("{alice}/dm_device/phone");
        let prefixed_pq = format!("{alice}/dm_device_pq/phone");
        assert_denied(
            contract
                .execute_session(set_data(&prefixed_message, "x"))
                .unwrap_err(),
        );
        assert_denied(
            contract
                .execute_session(set_data(&prefixed_device, "x"))
                .unwrap_err(),
        );
        assert_denied(
            contract
                .execute_session(set_data(&prefixed_pq, "x"))
                .unwrap_err(),
        );
    }

    #[test]
    fn execute_session_refuses_dm_device_pq_write_and_delete() {
        let mut contract = init_live_contract();
        let alice = owner();
        let key = format!("{alice}/dm_device_pq/phone");
        with_deposit(&alice, DEPOSIT);
        contract
            .execute(set_data("dm_device_pq/phone", "pq-key"))
            .expect("wallet stores the companion key");
        assert_eq!(contract.platform.storage_get(&key), Some(json!("pq-key")));

        zero_deposit(&alice);
        let overwritten = contract
            .execute_session(set_data("dm_device_pq/phone", "replaced"))
            .unwrap_err();
        assert_denied(overwritten.clone());
        assert!(
            overwritten
                .to_string()
                .contains(&format!("Permission denied: write on {key}")),
            "{overwritten}"
        );

        let deleted = contract
            .execute_session(set_request(json!({ "dm_device_pq/phone": null })))
            .unwrap_err();
        assert_denied(deleted.clone());
        assert!(
            deleted
                .to_string()
                .contains(&format!("Permission denied: write on {key}")),
            "{deleted}"
        );
        assert_eq!(
            contract.platform.storage_get(&key),
            Some(json!("pq-key")),
            "session key must not replace or delete the companion key"
        );
    }

    #[test]
    fn execute_session_refuses_a_mixed_allowed_and_denied_batch() {
        let alice = owner();
        let mut contract = init_live_contract();
        zero_deposit(&alice);
        assert_denied(
            contract
                .execute_session(set_request(json!({
                    "profile/name": "Ada",
                    "profile/messaging_keys": "secret"
                })))
                .unwrap_err(),
        );
        let stored = contract
            .platform
            .storage_get(&format!("{alice}/profile/name"));
        assert!(stored.is_none(), "allowed key must not land: {stored:?}");
    }

    #[test]
    fn execute_and_execute_admin_refuse_zero_deposit() {
        let alice = owner();
        let mut contract = init_live_contract();
        zero_deposit(&alice);
        let err = contract
            .execute(set_data("profile/name", "Ada"))
            .unwrap_err();
        assert!(err.to_string().contains("at least 1 yoctoNEAR"), "{err}");
        zero_deposit(&alice);
        let err = contract
            .execute_admin(Request {
                target_account: None,
                action: Action::SetKeyPermission {
                    public_key: key_from_seed(9),
                    path: "apps/widget/".into(),
                    level: WRITE,
                    expires_at: Some(live_app_expiry()),
                    byte_cap: None,
                },
                options: None,
            })
            .unwrap_err();
        assert!(err.to_string().contains("at least 1 yoctoNEAR"), "{err}");
    }

    #[test]
    fn session_key_refuses_member_driven_governance_and_allows_owner_led() {
        let alice = owner();
        let bob = test_account(1);
        let carol = test_account(2);
        let mut contract = init_live_contract();
        with_deposit(&alice, DEPOSIT);
        contract
            .execute(create_group_request(
                "led".into(),
                json!({ "member_driven": false, "is_private": false }),
            ))
            .expect("owner-led group");
        contract
            .execute(create_group_request(
                "driven".into(),
                json!({ "member_driven": true, "is_private": true }),
            ))
            .expect("member-driven group");

        zero_deposit(&alice);
        assert_denied(
            contract
                .execute_session(add_group_member_request("led".into(), bob.clone()))
                .unwrap_err(),
        );
        with_deposit(&alice, 1);
        contract
            .execute(add_group_member_request("led".into(), bob.clone()))
            .expect("owner-led add stays on the 1 yocto wallet path");
        assert_denied(
            contract
                .execute_session(add_group_member_request("driven".into(), bob.clone()))
                .unwrap_err(),
        );
        assert_denied(
            contract
                .execute_session(remove_group_member_request("driven".into(), bob.clone()))
                .unwrap_err(),
        );
        assert_denied(
            contract
                .execute_session(blacklist_group_member_request("driven".into(), bob.clone()))
                .unwrap_err(),
        );
        assert_denied(
            contract
                .execute_session(unblacklist_group_member_request(
                    "driven".into(),
                    bob.clone(),
                ))
                .unwrap_err(),
        );

        with_deposit(&carol, DEPOSIT);
        contract
            .execute_session(join_group_request("led".into()))
            .expect("owner-led join stays direct");
        assert_denied(
            contract
                .execute_session(join_group_request("driven".into()))
                .unwrap_err(),
        );
    }

    fn live_widget(contract: &mut crate::Contract, alice: &AccountId, seed: u8) -> PublicKey {
        with_deposit(alice, 1);
        fund_platform_pool(contract, alice);
        let app_key = key_from_seed(seed);
        grant_key(
            contract,
            alice,
            app_key.clone(),
            "apps/widget/",
            Some(live_app_expiry()),
        );
        as_key(alice, &app_key, 0);
        app_key
    }

    #[test]
    fn valid_app_signature_writes() {
        let alice = owner();
        let mut contract = init_live_contract();
        live_widget(&mut contract, &alice, 9);
        exec_app(
            &mut contract,
            9,
            "widget",
            1,
            set_data("apps/widget/item", "ok"),
        )
        .expect("valid signature");
    }

    #[test]
    fn bad_app_signature_is_refused() {
        let alice = owner();
        let mut contract = init_live_contract();
        let app_key = live_widget(&mut contract, &alice, 9);
        let (raw, mut auth) =
            signed_app(9, "widget", "widget", 1, set_data("apps/widget/item", "ok"));
        auth.signature = near_sdk::json_types::Base64VecU8(vec![7u8; 64]);
        let err = contract.execute_app(raw, auth).unwrap_err();
        assert!(err.to_string().contains("invalid app signature"), "{err}");
        let _ = app_key;
    }

    #[test]
    fn replayed_app_nonce_is_refused() {
        let alice = owner();
        let mut contract = init_live_contract();
        live_widget(&mut contract, &alice, 9);
        exec_app(
            &mut contract,
            9,
            "widget",
            5,
            set_data("apps/widget/item", "one"),
        )
        .expect("first");
        let err = exec_app(
            &mut contract,
            9,
            "widget",
            5,
            set_data("apps/widget/item", "two"),
        )
        .unwrap_err();
        assert!(err.to_string().contains("app nonce"), "{err}");
    }

    #[test]
    fn lower_app_nonce_is_refused() {
        let alice = owner();
        let mut contract = init_live_contract();
        live_widget(&mut contract, &alice, 9);
        exec_app(
            &mut contract,
            9,
            "widget",
            5,
            set_data("apps/widget/item", "one"),
        )
        .expect("first");
        let err = exec_app(
            &mut contract,
            9,
            "widget",
            4,
            set_data("apps/widget/item", "two"),
        )
        .unwrap_err();
        assert!(err.to_string().contains("app nonce"), "{err}");
    }

    #[test]
    fn wrong_app_id_in_the_message_is_refused() {
        let alice = owner();
        let mut contract = init_live_contract();
        live_widget(&mut contract, &alice, 9);
        let (raw, auth) = signed_app(9, "other", "widget", 1, set_data("apps/widget/item", "ok"));
        let err = contract.execute_app(raw, auth).unwrap_err();
        assert!(err.to_string().contains("invalid app signature"), "{err}");
    }

    #[test]
    fn path_outside_the_app_is_refused() {
        let alice = owner();
        let mut contract = init_live_contract();
        live_widget(&mut contract, &alice, 9);
        assert_denied(
            exec_app(
                &mut contract,
                9,
                "widget",
                1,
                set_data("profile/name", "no"),
            )
            .unwrap_err(),
        );
        assert_denied(
            exec_app(
                &mut contract,
                9,
                "widget",
                1,
                set_data("apps/other/item", "no"),
            )
            .unwrap_err(),
        );
    }

    #[test]
    fn app_signature_is_refused_on_another_account() {
        let alice = owner();
        let bob = test_account(1);
        let mut contract = init_live_contract();
        live_widget(&mut contract, &alice, 9);
        let (raw, auth) = signed_app(9, "widget", "widget", 1, set_data("apps/widget/item", "ok"));
        as_key(&bob, &key_from_seed(9), 0);
        let err = contract.execute_app(raw, auth).unwrap_err();
        assert!(err.to_string().contains("invalid app signature"), "{err}");
    }

    #[test]
    fn non_ed25519_app_key_is_refused() {
        let alice = owner();
        let mut contract = init_live_contract();
        live_widget(&mut contract, &alice, 9);
        let raw = near_sdk::serde_json::to_string(&set_data("apps/widget/item", "ok")).unwrap();
        let auth = crate::domain::authz::app_signature::AppAuth {
            public_key: PublicKey::from_str(
                "secp256k1:qMoRgcoXai4mBPsdbHi1wfyxF9TdbPCF4qSDQTRP3TfescSRoUdSx6nmeQoN3aiwGzwMyGXAb1gUjBTv5AY8DXj",
            )
            .expect("secp256k1 key"),
            signature: near_sdk::json_types::Base64VecU8(vec![3u8; 10]),
            nonce: 1,
            app_id: "widget".into(),
            expires_at: U64(app_expires_at()),
        };
        let err = contract.execute_app(raw, auth).unwrap_err();
        assert!(err.to_string().contains("ed25519"), "{err}");
    }

    #[test]
    fn expired_app_auth_is_refused_and_unexpired_auth_is_accepted() {
        let alice = owner();
        let mut contract = init_live_contract();
        let app_key = live_widget(&mut contract, &alice, 9);
        let request = set_data("apps/widget/item", "late");
        let (raw, auth) = signed_app_expiring(
            9,
            "widget",
            "widget",
            1,
            request.clone(),
            TEST_BASE_TIMESTAMP - 1,
        );
        let err = contract.execute_app(raw, auth).unwrap_err();
        assert!(err.to_string().contains("app auth expired"), "{err}");
        let full = format!("{alice}/apps/widget/item");
        assert!(contract.platform.get_entry(&full).is_none(), "{full}");
        let nonce_key = format!("{alice}/app_auth_nonce/{app_key}");
        assert!(contract.platform.storage_get_string(&nonce_key).is_none());

        let (raw, auth) =
            signed_app_expiring(9, "widget", "widget", 1, request, TEST_BASE_TIMESTAMP);
        contract
            .execute_app(raw, auth)
            .expect("expires_at equal to the block is still valid");
        assert_eq!(
            contract.platform.storage_get_string(&nonce_key).as_deref(),
            Some("1")
        );
    }

    #[test]
    fn app_auth_expiry_past_24h_is_refused_and_the_cap_is_accepted() {
        let alice = owner();
        let mut contract = init_live_contract();
        live_widget(&mut contract, &alice, 9);
        let max = crate::domain::authz::app_signature::MAX_APP_AUTH_TTL_NS;
        exec_app_at(
            &mut contract,
            9,
            1,
            TEST_BASE_TIMESTAMP + 1_000_000_000,
            set_data("apps/widget/item", "under"),
        )
        .expect("under 24h");
        exec_app_at(
            &mut contract,
            9,
            2,
            TEST_BASE_TIMESTAMP + max,
            set_data("apps/widget/item", "edge"),
        )
        .expect("exactly 24h");
        let err = exec_app_at(
            &mut contract,
            9,
            3,
            TEST_BASE_TIMESTAMP + max + 1,
            set_data("apps/widget/item", "past"),
        )
        .unwrap_err();
        assert!(err.to_string().contains("app auth expiry too far"), "{err}");
        let full = format!("{alice}/apps/widget/item");
        let stored = contract.platform.get_entry(&full).expect("edge write");
        let crate::state::models::DataValue::Value(bytes) = stored.value else {
            panic!("expected a live value");
        };
        let value: near_sdk::serde_json::Value =
            near_sdk::serde_json::from_slice(&bytes).expect("json");
        assert_eq!(value, json!("edge"));
    }

    fn exec_app_at(
        contract: &mut crate::Contract,
        seed: u8,
        nonce: u64,
        expires_at: u64,
        request: Request,
    ) -> Result<near_sdk::serde_json::Value, SocialError> {
        let (raw, auth) = signed_app_expiring(seed, "widget", "widget", nonce, request, expires_at);
        contract.execute_app(raw, auth)
    }

    /// Shared with `packages/onsocial-sdk/src/advanced/app-auth.test.ts`.
    /// Seed is 32 bytes of `0x01`. Public key `ed25519:AKnL4NNf3DGWZJS6cPknBuEGnVsV4A4m5tgebLHaRSZ9`.
    /// `expires_at` is `1700000300000000000` nanoseconds, after the nonce.
    #[test]
    fn sdk_message_matches_the_shared_execute_app_vector() {
        testing_env!(VMContextBuilder::new().build());
        let request = r#"{"action":{"type":"set","data":{"apps/widget/item":"ok"}}}"#;
        let hash = near_sdk::env::sha256(request.as_bytes());
        assert_eq!(
            hex_of(&hash),
            "010577e1ddedda6219cf4b6a302beb930f83331222a9cc940fd9696d1e066ee3"
        );
        let message = crate::domain::authz::app_signature::execute_app_message(
            "core.onsocial.testnet",
            "alice.testnet",
            "widget",
            &hash,
            1_700_000_000_000,
            1_700_000_300_000_000_000,
        );
        assert_eq!(
            hex_of(&message),
            "170000006f6e736f6369616c3a657865637574655f6170703a763115000000636f72652e6f6e736f6369616c2e746573746e65740d000000616c6963652e746573746e65740600000077696467657420000000010577e1ddedda6219cf4b6a302beb930f83331222a9cc940fd9696d1e066ee30068e5cf8b01000000b88e0f449d9717"
        );
        let signature = hex_bytes(
            "44031a64e6699eb5a8d1ba5511a4a3778977147e13d1d8f51794612492be30727f6184c74141b4b35dff15a73dbd9c82fe9f538f074e1a9458e38ba412ccd10b",
        );
        let signature: [u8; 64] = signature.as_slice().try_into().expect("64-byte signature");
        let public_key =
            hex_bytes("8a88e3dd7409f195fd52db2d3cba5d72ca6709bf1d94121bf3748801b40f6f5c");
        let public_key: [u8; 32] = public_key.as_slice().try_into().expect("32-byte key");
        assert!(near_sdk::env::ed25519_verify(
            &signature,
            &message,
            &public_key
        ));
    }

    fn hex_of(bytes: &[u8]) -> String {
        bytes.iter().map(|byte| format!("{byte:02x}")).collect()
    }

    fn hex_bytes(hex: &str) -> Vec<u8> {
        (0..hex.len())
            .step_by(2)
            .map(|index| u8::from_str_radix(&hex[index..index + 2], 16).expect("hex"))
            .collect()
    }
}
