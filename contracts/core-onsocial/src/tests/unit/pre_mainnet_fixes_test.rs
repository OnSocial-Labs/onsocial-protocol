//! Fail-before / pass-after coverage for permission wrap, member-driven owner
//! bypass, and create_group voting_config validation.

#[cfg(test)]
mod pre_mainnet_fixes_tests {
    use crate::domain::groups::permissions::kv::types::{MANAGE, WRITE};
    use crate::tests::test_utils::*;
    use near_sdk::serde_json::json;
    use near_sdk::{NearToken, testing_env};

    fn fund(account: near_sdk::AccountId, near: u128) {
        testing_env!(
            get_context_with_deposit(account, NearToken::from_near(near).as_yoctonear()).build()
        );
    }

    #[test]
    fn permission_grant_rejects_level_above_u8_max() {
        let mut contract = init_live_contract();
        let owner = test_account(0);
        let grantee = test_account(1);
        fund(owner.clone(), 5);
        contract
            .execute_admin(set_request(json!({
                "storage/deposit": { "amount": NearToken::from_near(2).as_yoctonear().to_string() }
            })))
            .unwrap();

        fund(owner.clone(), 1);
        let result = contract.execute_admin(set_request(json!({
            "permission/grant": {
                "grantee": grantee.to_string(),
                "path": format!("{}/posts", owner),
                "level": 257
            }
        })));
        assert!(
            result.is_err(),
            "level 257 must be rejected instead of wrapping to WRITE, got {result:?}"
        );
        assert!(
            !contract.has_permission(owner.clone(), grantee, format!("{}/posts", owner), WRITE),
            "wrapped level 257 must not grant WRITE"
        );
    }

    fn create_member_driven(
        contract: &mut crate::Contract,
        owner: &near_sdk::AccountId,
        group_id: &str,
    ) {
        fund(owner.clone(), 10);
        contract
            .execute(create_group_request(
                group_id.to_string(),
                json!({"member_driven": true, "is_private": true}),
            ))
            .unwrap();
        fund(owner.clone(), 3);
        contract
            .execute_admin(set_request(json!({
                "storage/deposit": { "amount": NearToken::from_near(2).as_yoctonear().to_string() }
            })))
            .unwrap();
    }

    #[test]
    fn member_driven_owner_cannot_set_sponsor_quota_directly() {
        let mut contract = init_live_contract();
        let owner = test_account(0);
        let target = test_account(1);
        create_member_driven(&mut contract, &owner, "md_quota");

        fund(owner.clone(), 2);
        let result = contract.execute_admin(set_request(json!({
            "storage/group_pool_deposit": {
                "group_id": "md_quota",
                "amount": NearToken::from_near(1).as_yoctonear().to_string()
            },
            "storage/group_sponsor_quota_set": {
                "group_id": "md_quota",
                "target_id": target.to_string(),
                "enabled": true,
                "daily_refill_bytes": 0,
                "allowance_max_bytes": 10_000
            }
        })));
        assert!(
            result.is_err(),
            "member-driven owner must not set sponsor quota directly, got {result:?}"
        );
    }

    #[test]
    fn member_driven_owner_cannot_set_sponsor_default_directly() {
        let mut contract = init_live_contract();
        let owner = test_account(0);
        create_member_driven(&mut contract, &owner, "md_default");

        fund(owner.clone(), 2);
        let result = contract.execute_admin(set_request(json!({
            "storage/group_pool_deposit": {
                "group_id": "md_default",
                "amount": NearToken::from_near(1).as_yoctonear().to_string()
            },
            "storage/group_sponsor_default_set": {
                "group_id": "md_default",
                "enabled": true,
                "daily_refill_bytes": 0,
                "allowance_max_bytes": 10_000
            }
        })));
        assert!(
            result.is_err(),
            "member-driven owner must not set sponsor default directly, got {result:?}"
        );
    }

    #[test]
    fn member_driven_owner_cannot_set_privacy_directly() {
        let mut contract = init_live_contract();
        let owner = test_account(0);
        create_member_driven(&mut contract, &owner, "md_privacy");

        fund(owner.clone(), 1);
        let result = contract.execute(set_group_privacy_request("md_privacy".to_string(), false));
        let err = result.expect_err("member-driven owner must not set privacy directly");
        assert!(
            err.to_string().contains("governance"),
            "privacy change must be routed through governance, got {err}"
        );
    }

    #[test]
    fn member_driven_owner_without_membership_cannot_vote() {
        let mut contract = init_live_contract();
        let owner = test_account(0);
        let bob = test_account(1);
        create_member_driven(&mut contract, &owner, "md_vote");
        contract
            .platform
            .storage_set(
                &format!("groups/md_vote/members/{}", bob.as_str()),
                &json!({"level": 1, "joined_at": "0"}),
            )
            .unwrap();
        contract
            .platform
            .storage_set(
                "groups/md_vote/stats",
                &json!({"total_members": 2, "total_join_requests": 0, "created_at": 0, "last_updated": 0}),
            )
            .unwrap();

        testing_env!(get_context_for_proposal(bob.clone()).build());
        let proposal_id = contract
            .execute(create_proposal_request(
                "md_vote".to_string(),
                "custom_proposal".to_string(),
                json!({"title": "t", "description": "d", "custom_data": {}}),
                Some(false),
            ))
            .unwrap()
            .as_str()
            .unwrap()
            .to_string();

        contract
            .platform
            .insert_entry(
                &format!("groups/md_vote/members/{}", owner.as_str()),
                crate::state::models::DataEntry {
                    value: crate::state::models::DataValue::Deleted(1),
                    block_height: 1,
                },
            )
            .unwrap();

        fund(owner.clone(), 1);
        let vote = contract.execute(vote_proposal_request(
            "md_vote".to_string(),
            proposal_id,
            true,
        ));
        assert!(
            vote.is_err(),
            "owner who is not a member must not vote, got {vote:?}"
        );
    }

    #[test]
    fn member_driven_owner_joined_after_proposal_cannot_vote() {
        let mut contract = init_live_contract();
        let owner = test_account(0);
        let bob = test_account(1);
        create_member_driven(&mut contract, &owner, "md_joined");
        contract
            .platform
            .storage_set(
                &format!("groups/md_joined/members/{}", bob.as_str()),
                &json!({"level": 1, "joined_at": "0"}),
            )
            .unwrap();
        contract
            .platform
            .storage_set(
                "groups/md_joined/stats",
                &json!({"total_members": 2, "total_join_requests": 0, "created_at": 0, "last_updated": 0}),
            )
            .unwrap();

        testing_env!(get_context_for_proposal(bob.clone()).build());
        let proposal_id = contract
            .execute(create_proposal_request(
                "md_joined".to_string(),
                "custom_proposal".to_string(),
                json!({"title": "t", "description": "d", "custom_data": {}}),
                Some(false),
            ))
            .unwrap()
            .as_str()
            .unwrap()
            .to_string();

        let proposal = contract
            .platform
            .storage_get(&format!("groups/md_joined/proposals/{}", proposal_id))
            .unwrap();
        let created_at = proposal
            .get("created_at")
            .and_then(|v| v.as_str())
            .unwrap()
            .parse::<u64>()
            .unwrap();
        contract
            .platform
            .storage_set(
                &format!("groups/md_joined/members/{}", owner.as_str()),
                &json!({"level": 255, "joined_at": (created_at + 1).to_string()}),
            )
            .unwrap();

        fund(owner.clone(), 1);
        let vote = contract.execute(vote_proposal_request(
            "md_joined".to_string(),
            proposal_id,
            true,
        ));
        assert!(
            vote.is_err(),
            "owner who joined after the proposal must not vote, got {vote:?}"
        );
    }

    #[test]
    fn create_group_rejects_out_of_range_voting_config() {
        let mut contract = init_live_contract();
        let owner = test_account(0);
        fund(owner.clone(), 10);
        let result = contract.execute(create_group_request(
            "bad_vote_cfg".to_string(),
            json!({
                "member_driven": true,
                "is_private": true,
                "voting_config": {
                    "participation_quorum_bps": 0,
                    "majority_threshold_bps": 1,
                    "voting_period": "1"
                }
            }),
        ));
        assert!(
            result.is_err(),
            "create_group must reject voting_config that get_voting_config would rewrite, got {result:?}"
        );
        assert!(
            contract
                .get_group_config("bad_vote_cfg".to_string())
                .is_none(),
            "rejected create_group must not store the group"
        );
    }

    #[test]
    fn group_and_shared_pool_withdraw_respect_unused_balance_and_owner() {
        let mut contract = init_live_contract();
        let owner = test_account(0);
        let stranger = test_account(1);
        fund(owner.clone(), 10);
        contract
            .execute(create_group_request(
                "pool_wd".to_string(),
                json!({"member_driven": false, "is_private": false}),
            ))
            .unwrap();

        let deposit = NearToken::from_near(1).as_yoctonear();
        let deposit_amount = deposit;
        fund(owner.clone(), 2);
        contract
            .execute_admin(set_request(json!({
                "storage/group_pool_deposit": {
                    "group_id": "pool_wd",
                    "amount": deposit.to_string()
                }
            })))
            .unwrap();

        fund(stranger.clone(), 1);
        let stranger_withdraw = contract.execute_admin(set_request(json!({
            "storage/group_pool_withdraw": {
                "group_id": "pool_wd",
                "amount": "1"
            }
        })));
        assert!(
            stranger_withdraw.is_err(),
            "non-owner must not withdraw group pool, got {stranger_withdraw:?}"
        );

        fund(owner.clone(), 1);
        let over = contract.execute_admin(set_request(json!({
            "storage/group_pool_withdraw": {
                "group_id": "pool_wd",
                "amount": (deposit + 1).to_string()
            }
        })));
        assert!(over.is_err(), "over-withdraw must fail, got {over:?}");

        let manager = test_account(2);
        fund(owner.clone(), 3);
        contract
            .execute_admin(set_request(json!({
                "storage/deposit": { "amount": NearToken::from_near(2).as_yoctonear().to_string() }
            })))
            .unwrap();
        contract
            .execute(add_group_member_request(
                "pool_wd".to_string(),
                manager.clone(),
            ))
            .unwrap();
        fund(owner.clone(), 1);
        contract
            .execute_admin(set_permission_request(
                manager.clone(),
                "groups/pool_wd".to_string(),
                MANAGE,
                None,
            ))
            .expect("owner can grant MANAGE on an owner-led group");
        fund(manager.clone(), 1);
        let manage_withdraw = contract.execute_admin(set_request(json!({
            "storage/group_pool_withdraw": {
                "group_id": "pool_wd",
                "amount": deposit.to_string()
            }
        })));
        assert!(
            manage_withdraw.is_err(),
            "MANAGE non-owner must not withdraw the group pool, got {manage_withdraw:?}"
        );

        fund(owner.clone(), 1);
        contract
            .execute_admin(set_request(json!({
                "storage/group_pool_withdraw": {
                    "group_id": "pool_wd",
                    "amount": deposit.to_string()
                }
            })))
            .expect("owner withdraw of unused group pool");
        let receipts = near_sdk::test_utils::get_created_receipts();
        let paid_owner = receipts.iter().any(|receipt| {
            receipt.receiver_id == owner
                && receipt.actions.iter().any(|action| {
                    matches!(
                        action,
                        near_sdk::mock::MockAction::Transfer { deposit, .. }
                            if deposit.as_yoctonear() == deposit_amount
                    )
                })
        });
        assert!(
            paid_owner,
            "group pool withdraw must transfer the unused NEAR to the current group owner, receipts={receipts:?}"
        );

        fund(owner.clone(), 2);
        contract
            .execute_admin(set_request(json!({
                "storage/shared_pool_deposit": {
                    "pool_id": owner.to_string(),
                    "amount": deposit.to_string()
                }
            })))
            .unwrap();
        fund(stranger.clone(), 1);
        let stranger_shared = contract.execute_admin(set_request_for(
            owner.clone(),
            json!({
                "storage/shared_pool_withdraw": {
                    "pool_id": owner.to_string(),
                    "amount": "1"
                }
            }),
        ));
        assert!(
            stranger_shared.is_err(),
            "non-owner must not withdraw shared pool, got {stranger_shared:?}"
        );
        fund(owner.clone(), 1);
        contract
            .execute_admin(set_request(json!({
                "storage/shared_pool_withdraw": {
                    "pool_id": owner.to_string(),
                    "amount": deposit.to_string()
                }
            })))
            .expect("shared pool owner withdraw");
    }

    #[test]
    fn member_driven_group_pool_withdraw_requires_governance() {
        let mut contract = init_live_contract();
        let owner = test_account(0);
        let bob = test_account(1);
        create_member_driven(&mut contract, &owner, "md_wd");
        contract
            .platform
            .storage_set(
                &format!("groups/md_wd/members/{}", bob.as_str()),
                &json!({"level": 1, "joined_at": "0"}),
            )
            .unwrap();
        contract
            .platform
            .storage_set(
                "groups/md_wd/stats",
                &json!({"total_members": 2, "total_join_requests": 0, "created_at": 0, "last_updated": 0}),
            )
            .unwrap();

        let deposit = NearToken::from_near(1).as_yoctonear();
        fund(owner.clone(), 2);
        contract
            .execute_admin(set_request(json!({
                "storage/group_pool_deposit": {
                    "group_id": "md_wd",
                    "amount": deposit.to_string()
                }
            })))
            .unwrap();

        fund(owner.clone(), 1);
        let direct = contract.execute_admin(set_request(json!({
            "storage/group_pool_withdraw": {
                "group_id": "md_wd",
                "amount": deposit.to_string()
            }
        })));
        assert!(
            direct.is_err(),
            "member-driven owner must not withdraw directly, got {direct:?}"
        );

        testing_env!(get_context_for_proposal(owner.clone()).build());
        let proposal_id = contract
            .execute(create_proposal_request(
                "md_wd".to_string(),
                "group_update".to_string(),
                json!({
                    "update_type": "group_pool_withdraw",
                    "amount": deposit.to_string()
                }),
                None,
            ))
            .unwrap()
            .as_str()
            .unwrap()
            .to_string();

        fund(bob.clone(), 3);
        contract
            .execute_admin(set_request(json!({
                "storage/deposit": { "amount": NearToken::from_near(2).as_yoctonear().to_string() }
            })))
            .unwrap();
        testing_env!(get_context_with_deposit(bob.clone(), 1).build());
        contract
            .execute(vote_proposal_request(
                "md_wd".to_string(),
                proposal_id,
                true,
            ))
            .expect("governance withdraw");

        let pool_key = crate::state::models::SharedStoragePool::group_pool_key("md_wd").unwrap();
        let pool = contract.platform.shared_pool_get(&pool_key).unwrap();
        assert_eq!(
            pool.storage_balance, 0,
            "governance withdraw must empty unused pool"
        );
    }

    fn setup_md_withdraw_group(
        contract: &mut crate::Contract,
        owner: &near_sdk::AccountId,
        group_id: &str,
    ) -> u128 {
        create_member_driven(contract, owner, group_id);
        let deposit = NearToken::from_near(1).as_yoctonear();
        fund(owner.clone(), 2);
        contract
            .execute_admin(set_request(json!({
                "storage/group_pool_deposit": {
                    "group_id": group_id,
                    "amount": deposit.to_string()
                }
            })))
            .unwrap();
        deposit
    }

    #[test]
    fn governance_group_pool_withdraw_rejects_decoy_nested_payload() {
        let mut contract = init_live_contract();
        let owner = test_account(0);
        let deposit = setup_md_withdraw_group(&mut contract, &owner, "md_decoy");
        testing_env!(get_context_for_proposal(owner.clone()).build());
        let result = contract.execute(create_proposal_request(
            "md_decoy".to_string(),
            "group_update".to_string(),
            json!({
                "update_type": "group_pool_withdraw",
                "amount": "1",
                "changes": { "amount": deposit.to_string() }
            }),
            None,
        ));
        assert!(
            result.is_err(),
            "decoy nested changes must be rejected at proposal creation, got {result:?}"
        );
        let pool_key = crate::state::models::SharedStoragePool::group_pool_key("md_decoy").unwrap();
        let pool = contract.platform.shared_pool_get(&pool_key).unwrap();
        assert_eq!(
            pool.storage_balance, deposit,
            "rejected decoy must leave the pool unchanged"
        );
    }

    #[test]
    fn governance_group_pool_withdraw_rejects_nested_only_payload() {
        let mut contract = init_live_contract();
        let owner = test_account(0);
        let deposit = setup_md_withdraw_group(&mut contract, &owner, "md_nested");
        testing_env!(get_context_for_proposal(owner.clone()).build());
        let result = contract.execute(create_proposal_request(
            "md_nested".to_string(),
            "group_update".to_string(),
            json!({
                "update_type": "group_pool_withdraw",
                "changes": { "amount": deposit.to_string() }
            }),
            None,
        ));
        assert!(
            result.is_err(),
            "nested-only changes must be rejected at proposal creation, got {result:?}"
        );
    }

    #[test]
    fn governance_group_pool_withdraw_rejects_zero_amount() {
        let mut contract = init_live_contract();
        let owner = test_account(0);
        setup_md_withdraw_group(&mut contract, &owner, "md_zero");
        testing_env!(get_context_for_proposal(owner.clone()).build());
        let result = contract.execute(create_proposal_request(
            "md_zero".to_string(),
            "group_update".to_string(),
            json!({
                "update_type": "group_pool_withdraw",
                "amount": "0"
            }),
            None,
        ));
        assert!(
            result.is_err(),
            "amount 0 must be rejected at proposal creation, got {result:?}"
        );
    }

    #[test]
    fn governance_sponsor_updates_reject_nested_changes() {
        let mut contract = init_live_contract();
        let owner = test_account(0);
        let target = test_account(1);
        create_member_driven(&mut contract, &owner, "md_sponsor");

        testing_env!(get_context_for_proposal(owner.clone()).build());
        let quota = contract.execute(create_proposal_request(
            "md_sponsor".to_string(),
            "group_update".to_string(),
            json!({
                "update_type": "group_sponsor_quota_set",
                "target_id": target.to_string(),
                "changes": {
                    "target_id": target.to_string(),
                    "enabled": true,
                    "daily_refill_bytes": 0,
                    "allowance_max_bytes": 10_000
                }
            }),
            None,
        ));
        assert!(
            quota.is_err(),
            "nested sponsor quota payload must be rejected, got {quota:?}"
        );

        testing_env!(get_context_for_proposal(owner.clone()).build());
        let default = contract.execute(create_proposal_request(
            "md_sponsor".to_string(),
            "group_update".to_string(),
            json!({
                "update_type": "group_sponsor_default_set",
                "changes": {
                    "enabled": true,
                    "daily_refill_bytes": 0,
                    "allowance_max_bytes": 10_000
                }
            }),
            None,
        ));
        assert!(
            default.is_err(),
            "nested sponsor default payload must be rejected, got {default:?}"
        );
    }

    #[test]
    fn resolve_pool_withdraw_restores_balance_when_transfer_fails() {
        let mut contract = init_live_contract();
        let owner = test_account(0);
        fund(owner.clone(), 10);
        contract
            .execute(create_group_request(
                "cbwd".to_string(),
                json!({"is_private": false}),
            ))
            .unwrap();
        fund(owner.clone(), 3);
        contract
            .execute_admin(set_request(json!({
                "storage/deposit": { "amount": NearToken::from_near(2).as_yoctonear().to_string() }
            })))
            .unwrap();
        let deposit = NearToken::from_near(1).as_yoctonear();
        fund(owner.clone(), 2);
        contract
            .execute_admin(set_request(json!({
                "storage/group_pool_deposit": {
                    "group_id": "cbwd",
                    "amount": deposit.to_string()
                }
            })))
            .unwrap();
        fund(owner.clone(), 1);
        contract
            .execute_admin(set_request(json!({
                "storage/group_pool_withdraw": {
                    "group_id": "cbwd",
                    "amount": deposit.to_string()
                }
            })))
            .unwrap();

        let pool_key = crate::state::models::SharedStoragePool::group_pool_key("cbwd").unwrap();
        assert_eq!(
            contract
                .platform
                .shared_pool_get(&pool_key)
                .unwrap()
                .storage_balance,
            0
        );

        let current = near_sdk::env::current_account_id();
        testing_env!(
            get_context(current).build(),
            near_sdk::test_vm_config(),
            near_sdk::RuntimeFeesConfig::test(),
            Default::default(),
            vec![near_sdk::PromiseResult::Failed]
        );
        contract.resolve_pool_withdraw(
            pool_key.clone(),
            near_sdk::json_types::U128(deposit),
            "group_pool_withdraw".to_string(),
            "group_id".to_string(),
            "cbwd".to_string(),
            owner,
        );
        assert_eq!(
            contract
                .platform
                .shared_pool_get(&pool_key)
                .unwrap()
                .storage_balance,
            deposit,
            "failed transfer must restore the pool debit"
        );
        let logs = near_sdk::test_utils::get_logs();
        assert!(
            logs.iter()
                .any(|log| log.contains("pool_withdraw_transfer_failed")),
            "failure event must be emitted, logs={logs:?}"
        );
    }
}
