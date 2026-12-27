//! Finding f: `key_index` and `user_storage` must be flushed inside the
//! `StorageTracker` window so `used_bytes` includes those records.
//! Finding h: `update_contract` / `update_contract_from_hash` require 1 yoctoNEAR.

#[cfg(test)]
mod storage_flush_upgrade_tests {
    use crate::Contract;
    use crate::state::models::ContractStatus;
    use crate::tests::test_utils::*;
    use near_sdk::json_types::Base58CryptoHash;
    use near_sdk::serde_json::json;
    use near_sdk::test_utils::VMContextBuilder;
    use near_sdk::{AccountId, NearToken, testing_env};
    use std::str::FromStr;

    fn live_contract(manager: &AccountId) -> Contract {
        testing_env!(get_context(manager.clone()).build());
        let mut contract = Contract::new();
        contract.platform.status = ContractStatus::Live;
        contract
    }

    fn deposit(contract: &mut Contract, account: &AccountId, near: u128) {
        let yocto = NearToken::from_near(near).as_yoctonear();
        testing_env!(get_context_with_deposit(account.clone(), yocto).build());
        contract
            .execute_admin(set_request(json!({
                "storage/deposit": { "amount": yocto.to_string() }
            })))
            .unwrap();
    }

    fn zero_deposit_context(predecessor: AccountId) -> VMContextBuilder {
        let mut builder = VMContextBuilder::new();
        builder
            .current_account_id(near_sdk::test_utils::accounts(0))
            .signer_account_id(predecessor.clone())
            .predecessor_account_id(predecessor)
            .block_timestamp(TEST_BASE_TIMESTAMP)
            .attached_deposit(NearToken::from_yoctonear(0));
        builder
    }

    #[test]
    fn data_write_charges_key_index_and_user_storage() {
        let alice = test_account(0);
        let mut contract = live_contract(&alice);
        deposit(&mut contract, &alice, 5);

        testing_env!(get_context(alice.clone()).build());
        contract
            .execute(set_request(json!({ "profile/name": "Alice" })))
            .unwrap();

        let used = contract
            .get_storage_balance(alice)
            .expect("alice storage")
            .used_bytes;

        // Unfixed code charges only the raw data-entry write (~83 bytes).
        // The flushed key_index + user_storage records add well over 100 bytes.
        assert!(
            used >= 200,
            "data write under-charged key_index/user_storage: used_bytes={used}"
        );
    }

    #[test]
    fn second_key_write_charges_additional_key_index_entry() {
        let alice = test_account(0);
        let mut contract = live_contract(&alice);
        deposit(&mut contract, &alice, 5);

        testing_env!(get_context(alice.clone()).build());
        contract
            .execute(set_request(json!({ "profile/name": "Alice" })))
            .unwrap();
        let after_first = contract
            .get_storage_balance(alice.clone())
            .unwrap()
            .used_bytes;

        testing_env!(get_context(alice.clone()).build());
        contract
            .execute(set_request(json!({ "profile/bio": "Builder" })))
            .unwrap();
        let after_second = contract.get_storage_balance(alice).unwrap().used_bytes;
        let delta = after_second.saturating_sub(after_first);

        // Unfixed code charges only the data-entry rewrite (~84 bytes).
        assert!(
            delta >= 120,
            "second key write under-charged key_index: delta={delta} after_first={after_first} after_second={after_second}"
        );
    }

    #[test]
    fn group_content_write_charges_key_index_and_user_storage() {
        let owner = test_account(0);
        let member = test_account(1);
        let mut contract = live_contract(&owner);

        testing_env!(
            get_context_with_deposit(owner.clone(), NearToken::from_near(10).as_yoctonear())
                .build()
        );
        contract
            .execute(create_group_request(
                "flushgroup".to_string(),
                json!({
                    "name": "Flush Group",
                    "is_private": false
                }),
            ))
            .unwrap();

        testing_env!(
            get_context_with_deposit(member.clone(), NearToken::from_near(5).as_yoctonear())
                .build()
        );
        contract
            .execute(join_group_request("flushgroup".to_string()))
            .unwrap();

        testing_env!(get_context_with_deposit(owner.clone(), 1).build());
        contract
            .execute_admin(set_permission_request(
                member.clone(),
                "groups/flushgroup/posts/".to_string(),
                crate::domain::groups::permissions::kv::types::WRITE,
                None,
            ))
            .unwrap();

        let before = contract
            .get_storage_balance(member.clone())
            .map(|s| s.used_bytes)
            .unwrap_or(0);

        testing_env!(
            get_context_with_deposit(member.clone(), NearToken::from_near(2).as_yoctonear())
                .build()
        );
        contract
            .execute(set_request(json!({
                "groups/flushgroup/posts/post1": { "text": "hello flush" }
            })))
            .unwrap();

        let after = contract
            .get_storage_balance(member)
            .expect("member storage")
            .used_bytes;
        let delta = after.saturating_sub(before);

        // Unfixed code charges only the content entry (~113 bytes).
        assert!(
            delta >= 180,
            "group content write under-charged key_index/user_storage: delta={delta} before={before} after={after}"
        );
    }

    #[test]
    fn tip_to_unregistered_account_charges_recipient_user_storage() {
        let alice = test_account(0);
        let bob = test_account(1);
        let mut contract = live_contract(&alice);
        deposit(&mut contract, &alice, 5);

        let before = contract
            .get_storage_balance(alice.clone())
            .unwrap()
            .used_bytes;

        testing_env!(get_context(alice.clone()).build());
        contract
            .execute_admin(set_request(json!({
                "storage/tip": {
                    "target_id": bob.to_string(),
                    "amount": NearToken::from_near(1).as_yoctonear().to_string()
                }
            })))
            .unwrap();

        let after = contract.get_storage_balance(alice).unwrap().used_bytes;
        assert!(
            after > before,
            "tip to unregistered recipient must charge user_storage insert: before={before} after={after}"
        );
    }

    #[test]
    fn deposit_charges_user_storage_record() {
        let alice = test_account(0);
        let mut contract = live_contract(&alice);
        deposit(&mut contract, &alice, 2);

        let used = contract
            .get_storage_balance(alice)
            .expect("alice storage")
            .used_bytes;
        assert!(
            used > 0,
            "first storage deposit must charge the user_storage record, used_bytes={used}"
        );
    }

    #[test]
    fn grant_and_key_permission_bill_and_refund_key_index() {
        let alice = test_account(0);
        let bob = test_account(1);
        let mut contract = live_contract(&alice);
        deposit(&mut contract, &alice, 5);

        let before_grant = contract
            .get_storage_balance(alice.clone())
            .unwrap()
            .used_bytes;

        testing_env!(get_context_with_deposit(alice.clone(), 1).build());
        contract
            .execute_admin(set_permission_request(
                bob.clone(),
                format!("{alice}/notes/"),
                1,
                None,
            ))
            .unwrap();
        let after_grant = contract
            .get_storage_balance(alice.clone())
            .unwrap()
            .used_bytes;
        let grant_delta = after_grant.saturating_sub(before_grant);
        assert!(
            grant_delta >= 180,
            "account grant under-charged key_index: delta={grant_delta} before={before_grant} after={after_grant}"
        );

        testing_env!(get_context_with_deposit(alice.clone(), 1).build());
        contract
            .execute_admin(set_permission_request(
                bob.clone(),
                format!("{alice}/notes/"),
                0,
                None,
            ))
            .unwrap();
        let after_revoke = contract
            .get_storage_balance(alice.clone())
            .unwrap()
            .used_bytes;
        assert!(
            after_revoke < after_grant,
            "account grant revoke must refund key_index: after_grant={after_grant} after_revoke={after_revoke}"
        );

        let pk = near_sdk::PublicKey::from_str(
            "ed25519:DcA2MzgpJbrUATQLLceocVckhhAqrkingax4oJ9kZ847",
        )
        .unwrap();
        testing_env!(get_context_with_deposit(alice.clone(), 1).build());
        contract
            .execute_admin(crate::protocol::Request {
                target_account: None,
                action: crate::protocol::Action::SetKeyPermission {
                    public_key: pk.clone(),
                    path: format!("{alice}/vault/"),
                    level: 1,
                    expires_at: None,
                    byte_cap: None,
                },
                options: None,
            })
            .unwrap();
        let after_key_grant = contract
            .get_storage_balance(alice.clone())
            .unwrap()
            .used_bytes;
        let key_delta = after_key_grant.saturating_sub(after_revoke);
        assert!(
            key_delta >= 180,
            "key grant under-charged key_index: delta={key_delta} before={after_revoke} after={after_key_grant}"
        );

        testing_env!(get_context_with_deposit(alice.clone(), 1).build());
        contract
            .execute_admin(crate::protocol::Request {
                target_account: None,
                action: crate::protocol::Action::SetKeyPermission {
                    public_key: pk,
                    path: format!("{alice}/vault/"),
                    level: 0,
                    expires_at: None,
                    byte_cap: None,
                },
                options: None,
            })
            .unwrap();
        let after_key_revoke = contract.get_storage_balance(alice).unwrap().used_bytes;
        assert!(
            after_key_revoke < after_key_grant,
            "key grant revoke must refund key_index: after_grant={after_key_grant} after_revoke={after_key_revoke}"
        );
    }

    #[test]
    fn delete_refunds_indexed_data_and_group_key_index() {
        let owner = test_account(0);
        let member = test_account(1);
        let mut contract = live_contract(&owner);
        deposit(&mut contract, &owner, 5);

        testing_env!(get_context(owner.clone()).build());
        contract
            .execute(set_request(json!({ "profile/name": "Alice" })))
            .unwrap();
        let after_write = contract
            .get_storage_balance(owner.clone())
            .unwrap()
            .used_bytes;

        testing_env!(get_context(owner.clone()).build());
        contract
            .execute(set_request(json!({ "profile/name": null })))
            .unwrap();
        let after_delete = contract
            .get_storage_balance(owner.clone())
            .unwrap()
            .used_bytes;
        assert!(
            after_delete < after_write,
            "data delete must refund key_index: after_write={after_write} after_delete={after_delete}"
        );

        testing_env!(
            get_context_with_deposit(owner.clone(), NearToken::from_near(10).as_yoctonear())
                .build()
        );
        contract
            .execute(create_group_request(
                "refundgroup".to_string(),
                json!({ "name": "Refund Group", "is_private": false }),
            ))
            .unwrap();
        testing_env!(
            get_context_with_deposit(member.clone(), NearToken::from_near(5).as_yoctonear())
                .build()
        );
        contract
            .execute(join_group_request("refundgroup".to_string()))
            .unwrap();
        testing_env!(get_context_with_deposit(owner.clone(), 1).build());
        contract
            .execute_admin(set_permission_request(
                member.clone(),
                "groups/refundgroup/posts/".to_string(),
                1,
                None,
            ))
            .unwrap();

        testing_env!(
            get_context_with_deposit(member.clone(), NearToken::from_near(2).as_yoctonear())
                .build()
        );
        contract
            .execute(set_request(json!({
                "groups/refundgroup/posts/post1": { "text": "hello refund" }
            })))
            .unwrap();
        let after_post = contract
            .get_storage_balance(member.clone())
            .unwrap()
            .used_bytes;

        testing_env!(get_context(member.clone()).build());
        contract
            .execute(set_request(json!({
                "groups/refundgroup/posts/post1": null
            })))
            .unwrap();
        let after_post_delete = contract.get_storage_balance(member).unwrap().used_bytes;
        assert!(
            after_post_delete < after_post,
            "group content delete must refund key_index: after_post={after_post} after_delete={after_post_delete}"
        );
    }

    #[test]
    fn group_pool_first_deposit_charges_user_storage_record() {
        let owner = test_account(0);
        let mut contract = live_contract(&owner);
        deposit(&mut contract, &owner, 5);

        testing_env!(
            get_context_with_deposit(owner.clone(), NearToken::from_near(10).as_yoctonear())
                .build()
        );
        contract
            .execute(create_group_request(
                "poolcharge".to_string(),
                json!({ "name": "Pool Charge", "is_private": false }),
            ))
            .unwrap();

        let pool_key =
            crate::state::models::SharedStoragePool::group_pool_key("poolcharge").unwrap();
        testing_env!(
            get_context_with_deposit(owner.clone(), NearToken::from_near(1).as_yoctonear())
                .build()
        );
        contract
            .execute_admin(set_request(json!({
                "storage/group_pool_deposit": {
                    "group_id": "poolcharge",
                    "amount": NearToken::from_millinear(100).as_yoctonear().to_string()
                }
            })))
            .unwrap();

        let pool_storage = contract
            .get_storage_balance(pool_key)
            .expect("group pool storage record");
        assert!(
            pool_storage.used_bytes > 0,
            "first group pool deposit must charge the pool user_storage record, used_bytes={}",
            pool_storage.used_bytes
        );
    }

    #[test]
    fn update_contract_rejects_zero_yocto() {
        let manager = test_account(0);
        let mut contract = live_contract(&manager);
        testing_env!(zero_deposit_context(manager).build());

        match contract.update_contract() {
            Ok(_) => panic!("update_contract must reject a 0 yoctoNEAR call"),
            Err(err) => {
                let err = err.to_string();
                assert!(
                    err.contains("1 yoctoNEAR"),
                    "expected 1 yoctoNEAR guard, got: {err}"
                );
            }
        }
    }

    #[test]
    fn update_contract_rejects_non_manager_one_yocto() {
        let manager = test_account(0);
        let stranger = test_account(1);
        let mut contract = live_contract(&manager);
        testing_env!(get_context(stranger).build());

        match contract.update_contract() {
            Ok(_) => panic!("non-manager update_contract must fail"),
            Err(err) => {
                let err = err.to_string();
                assert!(
                    err.contains("manager_operation") || err.contains("Unauthorized"),
                    "expected manager rejection, got: {err}"
                );
            }
        }
    }

    #[test]
    fn update_contract_from_hash_rejects_non_manager_one_yocto() {
        let manager = test_account(0);
        let stranger = test_account(1);
        let mut contract = live_contract(&manager);
        testing_env!(get_context(stranger).build());

        match contract.update_contract_from_hash(Base58CryptoHash::from([0u8; 32])) {
            Ok(_) => panic!("non-manager update_contract_from_hash must fail"),
            Err(err) => {
                let err = err.to_string();
                assert!(
                    err.contains("manager_operation") || err.contains("Unauthorized"),
                    "expected manager rejection, got: {err}"
                );
            }
        }
    }

    #[test]
    fn update_contract_from_hash_rejects_zero_yocto() {
        let manager = test_account(0);
        let mut contract = live_contract(&manager);
        testing_env!(zero_deposit_context(manager).build());

        match contract.update_contract_from_hash(Base58CryptoHash::from([0u8; 32])) {
            Ok(_) => panic!("update_contract_from_hash must reject a 0 yoctoNEAR call"),
            Err(err) => {
                let err = err.to_string();
                assert!(
                    err.contains("1 yoctoNEAR"),
                    "expected 1 yoctoNEAR guard, got: {err}"
                );
            }
        }
    }
}
