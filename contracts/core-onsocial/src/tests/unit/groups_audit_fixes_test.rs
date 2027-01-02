//! Pre-mainnet Groups audit regressions (F5–F16).
//! Each test encodes the fixed behaviour so it fails on unfixed main.

#[cfg(test)]
mod groups_audit_fixes_tests {
    use crate::domain::groups::permissions::kv::types::{MANAGE, MODERATE, WRITE};
    use crate::protocol::{Action, Request};
    use crate::state::models::DataValue;
    use crate::tests::test_utils::*;
    use near_sdk::serde_json::json;
    use near_sdk::test_utils::accounts;
    use near_sdk::{AccountId, NearToken, testing_env};

    fn test_account(index: usize) -> AccountId {
        accounts(index)
    }

    fn ten_near() -> u128 {
        test_deposits::ten_near()
    }

    fn as_user(account: &AccountId) {
        testing_env!(get_context_with_deposit(account.clone(), ten_near()).build());
    }

    fn as_user_one_yocto(account: &AccountId) {
        testing_env!(get_context_with_deposit(account.clone(), 1).build());
    }

    fn zero_deposit_session(account: &AccountId) {
        testing_env!(
            near_sdk::test_utils::VMContextBuilder::new()
                .predecessor_account_id(account.clone())
                .signer_account_id(account.clone())
                .attached_deposit(NearToken::from_yoctonear(0))
                .block_timestamp(TEST_BASE_TIMESTAMP)
                .build()
        );
    }

    fn grant_root(
        contract: &mut crate::Contract,
        owner: &AccountId,
        group_id: &str,
        grantee: &AccountId,
        level: u8,
        expires_at: Option<u64>,
    ) {
        as_user_one_yocto(owner);
        contract
            .execute_admin(set_permission_request(
                grantee.clone(),
                format!("groups/{group_id}"),
                level,
                expires_at.map(near_sdk::json_types::U64),
            ))
            .unwrap();
    }

    fn locked_of(contract: &crate::Contract, account: &AccountId) -> u128 {
        contract
            .get_storage_balance(account.clone())
            .map(|s| s.locked_balance.0)
            .unwrap_or(0)
    }

    fn proposal_status(contract: &crate::Contract, group_id: &str, proposal_id: &str) -> String {
        contract
            .platform
            .storage_get(&format!("groups/{group_id}/proposals/{proposal_id}"))
            .and_then(|v| v.get("status").and_then(|s| s.as_str()).map(str::to_string))
            .unwrap_or_default()
    }

    // ----- F5 -----

    #[test]
    fn f5_removed_voter_does_not_count_toward_execution() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);
        let charlie = test_account(2);
        let dave = test_account(3);
        let eve = test_account(4);

        as_user(&alice);
        contract
            .execute(create_group_request(
                "f5_removed".into(),
                json!({"member_driven": true, "is_private": true}),
            ))
            .unwrap();
        test_add_member_bypass_proposals(&mut contract, "f5_removed", &bob, WRITE, &alice);
        test_add_member_bypass_proposals(&mut contract, "f5_removed", &charlie, WRITE, &alice);
        test_add_member_bypass_proposals(&mut contract, "f5_removed", &dave, WRITE, &alice);
        test_add_member_bypass_proposals(&mut contract, "f5_removed", &eve, WRITE, &alice);

        as_user(&alice);
        let proposal_id = contract
            .execute(create_proposal_request(
                "f5_removed".into(),
                "group_update".into(),
                json!({"update_type": "metadata", "changes": {"description": "should not execute"}}),
                None,
            ))
            .unwrap()
            .as_str()
            .unwrap()
            .to_string();

        as_user(&bob);
        contract
            .execute(vote_proposal_request(
                "f5_removed".into(),
                proposal_id.clone(),
                true,
            ))
            .unwrap();

        test_remove_member_bypass_proposals(&mut contract, "f5_removed", &bob);

        as_user(&charlie);
        contract
            .execute(vote_proposal_request(
                "f5_removed".into(),
                proposal_id.clone(),
                true,
            ))
            .unwrap();

        let description = contract
            .platform
            .storage_get("groups/f5_removed/config")
            .and_then(|v| {
                v.get("description")
                    .and_then(|d| d.as_str())
                    .map(str::to_string)
            })
            .unwrap_or_default();
        assert_ne!(
            description, "should not execute",
            "removed member's vote must not count toward execution"
        );
        assert_eq!(
            proposal_status(&contract, "f5_removed", &proposal_id),
            "active",
            "proposal must stay active when only still-members are counted"
        );
    }

    #[test]
    fn f5_removed_proposer_cancels_proposal_and_releases_bond() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);
        let charlie = test_account(2);
        let dave = test_account(3);

        as_user(&alice);
        contract
            .execute(create_group_request(
                "f5_proposer".into(),
                json!({"member_driven": true, "is_private": true}),
            ))
            .unwrap();
        test_add_member_bypass_proposals(&mut contract, "f5_proposer", &bob, WRITE, &alice);
        test_add_member_bypass_proposals(&mut contract, "f5_proposer", &charlie, WRITE, &alice);
        test_add_member_bypass_proposals(&mut contract, "f5_proposer", &dave, WRITE, &alice);

        as_user(&bob);
        let proposal_id = contract
            .execute(create_proposal_request(
                "f5_proposer".into(),
                "permission_change".into(),
                json!({
                    "target_user": charlie.to_string(),
                    "level": MODERATE,
                    "reason": "Promote charlie"
                }),
                Some(true),
            ))
            .unwrap()
            .as_str()
            .unwrap()
            .to_string();

        assert!(
            locked_of(&contract, &bob) >= crate::constants::PROPOSAL_EXECUTION_LOCK,
            "proposer bond must be locked"
        );

        as_user(&bob);
        contract
            .execute(leave_group_request("f5_proposer".into()))
            .unwrap();

        assert_eq!(
            proposal_status(&contract, "f5_proposer", &proposal_id),
            "cancelled",
            "proposal must cancel when the proposer is removed"
        );
        assert_eq!(
            locked_of(&contract, &bob),
            0,
            "bond must be released when the proposer is removed"
        );
    }

    #[test]
    fn f5_failed_execution_records_failed_and_keeps_deciding_vote() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);
        let charlie = test_account(2);

        as_user(&alice);
        contract
            .execute(create_group_request(
                "f5_fail".into(),
                json!({"member_driven": true, "is_private": true}),
            ))
            .unwrap();
        test_add_member_bypass_proposals(&mut contract, "f5_fail", &bob, WRITE, &alice);
        test_add_member_bypass_proposals(&mut contract, "f5_fail", &charlie, WRITE, &alice);

        as_user(&bob);
        let proposal_id = contract
            .execute(create_proposal_request(
                "f5_fail".into(),
                "group_update".into(),
                json!({
                    "update_type": "transfer_ownership",
                    "new_owner": charlie.to_string(),
                    "remove_old_owner": false
                }),
                None,
            ))
            .unwrap()
            .as_str()
            .unwrap()
            .to_string();

        // Make execution fail: new owner leaves before the deciding vote.
        as_user(&charlie);
        contract
            .execute(leave_group_request("f5_fail".into()))
            .unwrap();

        as_user(&alice);
        let deciding = contract.execute(vote_proposal_request(
            "f5_fail".into(),
            proposal_id.clone(),
            true,
        ));
        assert!(
            deciding.is_ok(),
            "deciding vote must not revert when execution fails: {:?}",
            deciding.err()
        );
        assert_eq!(
            proposal_status(&contract, "f5_fail", &proposal_id),
            "failed",
            "failed execution must be recorded as failed"
        );
        assert_eq!(
            locked_of(&contract, &bob),
            0,
            "failed execution must release the bond"
        );
        let vote = contract
            .platform
            .storage_get(&format!("groups/f5_fail/votes/{proposal_id}/{alice}"));
        assert!(vote.is_some(), "deciding vote must remain recorded");
    }

    // ----- F6 -----

    #[test]
    fn f6_delegated_grant_stores_grantor_and_caps_expiry() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);
        let charlie = test_account(2);

        as_user(&alice);
        contract
            .execute(create_group_request(
                "f6_grant".into(),
                json!({"member_driven": true, "is_private": true}),
            ))
            .unwrap();
        test_add_member_bypass_proposals(&mut contract, "f6_grant", &bob, WRITE, &alice);
        test_add_member_bypass_proposals(&mut contract, "f6_grant", &charlie, WRITE, &alice);
        // Member-driven: grant MANAGE via storage so bob can delegate.
        as_user(&alice);
        let parent_expiry = TEST_BASE_TIMESTAMP + 10_000_000_000;
        // Direct storage grant of MANAGE with expiry for the parent.
        let nonce = contract
            .platform
            .storage_get(&format!("groups/f6_grant/member_nonces/{bob}"))
            .and_then(|v| v.as_u64())
            .unwrap();
        contract
            .platform
            .storage_write_string(
                &format!("groups/f6_grant/permissions/{bob}/n{nonce}"),
                &format!("{MANAGE}:{parent_expiry}"),
                None,
            )
            .unwrap();

        as_user_one_yocto(&bob);
        let child_expiry = parent_expiry + 10_000_000_000;
        let grant = contract.execute_admin(set_permission_request(
            charlie.clone(),
            "groups/f6_grant/content/notes".into(),
            WRITE,
            Some(near_sdk::json_types::U64(child_expiry)),
        ));
        assert!(
            grant.is_err(),
            "child expiry must not exceed parent expiry, got {:?}",
            grant.ok()
        );

        as_user(&bob);
        contract
            .execute_admin(set_permission_request(
                charlie.clone(),
                "groups/f6_grant/content/notes".into(),
                WRITE,
                Some(near_sdk::json_types::U64(parent_expiry)),
            ))
            .expect("child expiry equal to parent is allowed");

        let charlie_nonce = contract
            .platform
            .storage_get(&format!("groups/f6_grant/member_nonces/{charlie}"))
            .and_then(|v| v.as_u64())
            .unwrap();
        let stored = contract
            .platform
            .storage_get_string(&format!(
                "groups/f6_grant/permissions/{charlie}/n{charlie_nonce}/content/notes"
            ))
            .expect("delegated grant stored");
        assert!(
            stored.contains(bob.as_str()),
            "delegated grant must store grantor provenance, got {stored}"
        );
    }

    #[test]
    fn f6_child_grant_rechecked_when_grantor_demoted() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);
        let charlie = test_account(2);

        as_user(&alice);
        contract
            .execute(create_group_request(
                "f6_recheck".into(),
                json!({"member_driven": false, "is_private": false}),
            ))
            .unwrap();
        as_user(&bob);
        contract
            .execute(join_group_request("f6_recheck".into()))
            .unwrap();
        as_user(&charlie);
        contract
            .execute(join_group_request("f6_recheck".into()))
            .unwrap();
        grant_root(&mut contract, &alice, "f6_recheck", &bob, MANAGE, None);

        as_user_one_yocto(&bob);
        contract
            .execute_admin(set_permission_request(
                charlie.clone(),
                "groups/f6_recheck/forum/notes".into(),
                WRITE,
                None,
            ))
            .expect("manage holder can delegate write");

        assert!(
            contract.has_permission(
                "f6_recheck".parse().unwrap(),
                charlie.clone(),
                "groups/f6_recheck/forum/notes".into(),
                WRITE
            ),
            "child grant should work while grantor still has MANAGE"
        );

        grant_root(&mut contract, &alice, "f6_recheck", &bob, WRITE, None);

        assert!(
            !contract.has_permission(
                "f6_recheck".parse().unwrap(),
                charlie.clone(),
                "groups/f6_recheck/forum/notes".into(),
                WRITE
            ),
            "child grant must fail recheck after grantor is demoted"
        );
    }

    // ----- F7 -----

    #[test]
    fn f7_manager_cannot_remove_or_ban_peer() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);
        let charlie = test_account(2);

        as_user(&alice);
        contract
            .execute(create_group_request(
                "f7_peer".into(),
                json!({"member_driven": false, "is_private": false}),
            ))
            .unwrap();
        as_user(&bob);
        contract
            .execute(join_group_request("f7_peer".into()))
            .unwrap();
        as_user(&charlie);
        contract
            .execute(join_group_request("f7_peer".into()))
            .unwrap();
        grant_root(&mut contract, &alice, "f7_peer", &bob, MANAGE, None);
        grant_root(&mut contract, &alice, "f7_peer", &charlie, MANAGE, None);

        as_user(&bob);
        let remove = contract.execute(remove_group_member_request(
            "f7_peer".into(),
            charlie.clone(),
        ));
        assert!(
            remove.is_err(),
            "manager must not remove a peer with equal permission"
        );

        as_user(&bob);
        let ban = contract.execute(blacklist_group_member_request(
            "f7_peer".into(),
            charlie.clone(),
        ));
        assert!(
            ban.is_err(),
            "manager must not ban a peer with equal permission"
        );

        as_user_one_yocto(&bob);
        let demote = contract.execute_admin(set_permission_request(
            charlie.clone(),
            "groups/f7_peer".into(),
            WRITE,
            None,
        ));
        assert!(
            demote.is_err(),
            "manager must not demote a peer with equal permission"
        );
    }

    // ----- F9 -----

    #[test]
    fn f9_author_can_delete_own_post_after_leaving() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);

        as_user(&alice);
        contract
            .execute(create_group_request(
                "f9_author".into(),
                json!({"member_driven": false, "is_private": false}),
            ))
            .unwrap();
        as_user(&bob);
        contract
            .execute(join_group_request("f9_author".into()))
            .unwrap();

        as_user(&bob);
        contract
            .execute(set_request(json!({
                "groups/f9_author/content/post/p1": {"text": "mine"}
            })))
            .unwrap();

        as_user(&bob);
        contract
            .execute(leave_group_request("f9_author".into()))
            .unwrap();

        as_user(&bob);
        let deleted = contract.execute(set_request(json!({
            "groups/f9_author/content/post/p1": null
        })));
        assert!(
            deleted.is_ok(),
            "author must delete own post after leaving: {:?}",
            deleted.err()
        );
        let path = format!("{bob}/groups/f9_author/content/post/p1");
        let entry = contract.platform.get_entry(&path);
        assert!(
            entry
                .as_ref()
                .is_none_or(|e| matches!(e.value, DataValue::Deleted(_))),
            "author post must be gone after delete"
        );
    }

    #[test]
    fn f9_moderator_removal_refunds_original_payer() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);
        let carol = test_account(2);

        as_user(&alice);
        contract
            .execute(create_group_request(
                "f9_mod".into(),
                json!({"member_driven": false, "is_private": false}),
            ))
            .unwrap();
        as_user(&bob);
        contract
            .execute(join_group_request("f9_mod".into()))
            .unwrap();
        as_user(&carol);
        contract
            .execute(join_group_request("f9_mod".into()))
            .unwrap();
        grant_root(&mut contract, &alice, "f9_mod", &carol, MODERATE, None);

        as_user(&bob);
        contract
            .execute(set_request(json!({
                "groups/f9_mod/content/post/p2": {"text": "paid by bob"}
            })))
            .unwrap();
        let bob_used_after_post = contract
            .get_storage_balance(bob.clone())
            .unwrap()
            .used_bytes;

        as_user(&carol);
        let removed = contract.execute(set_request_for(
            bob.clone(),
            json!({
                format!("{bob}/groups/f9_mod/content/post/p2"): null
            }),
        ));
        assert!(
            removed.is_ok(),
            "moderator must remove another author's post: {:?}",
            removed.err()
        );
        let bob_used_after_mod = contract
            .get_storage_balance(bob.clone())
            .unwrap()
            .used_bytes;
        assert!(
            bob_used_after_mod < bob_used_after_post,
            "moderator removal must free storage back to the original payer"
        );
    }

    // ----- F11 -----

    #[test]
    fn f11_unknown_and_unnormalized_channels() {
        let mut contract = init_live_contract();
        let owner = test_account(0);
        let member = test_account(1);

        as_user(&owner);
        contract
            .execute(create_group_request(
                "f11_chan".into(),
                json!({ "name": "Policy Guild", "is_private": false }),
            ))
            .unwrap();
        as_user(&owner);
        contract
            .execute(update_group_metadata_request(
                "f11_chan".into(),
                json!({
                    "x": {
                        "onsocial": {
                            "structure": {
                                "v": 1,
                                "defaultSpaceId": "general",
                                "spaces": [
                                    {"id": "general", "enabled": true, "postPolicy": "members"},
                                    {"id": "announcements", "enabled": true, "postPolicy": "admins"}
                                ]
                            }
                        }
                    }
                }),
            ))
            .unwrap();
        as_user(&member);
        contract
            .execute(join_group_request("f11_chan".into()))
            .unwrap();

        as_user(&member);
        let unknown = contract.execute(set_request(json!({
            "groups/f11_chan/content/post/u1": {"text": "nope", "channel": "not-a-space"}
        })));
        assert!(
            unknown.is_err(),
            "unknown channels must be rejected on feed writes"
        );

        as_user(&member);
        let mixed = contract.execute(set_request(json!({
            "groups/f11_chan/content/post/u2": {"text": "hi", "channel": "General"}
        })));
        assert!(
            mixed.is_ok(),
            "channel names must be normalised before matching: {:?}",
            mixed.err()
        );

        as_user(&member);
        let announcements = contract.execute(set_request(json!({
            "groups/f11_chan/content/post/u3": {"text": "no", "channel": "Announcements"}
        })));
        assert!(
            announcements.is_err(),
            "normalised announcements channel must still enforce admins policy"
        );
    }

    // ----- F12 -----

    #[test]
    fn f12_owner_led_admin_requires_wallet_execute() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);

        as_user(&alice);
        contract
            .execute(create_group_request(
                "f12_led".into(),
                json!({"member_driven": false, "is_private": false}),
            ))
            .unwrap();

        zero_deposit_session(&alice);
        let add = contract.execute_session(add_group_member_request("f12_led".into(), bob.clone()));
        assert!(
            add.is_err(),
            "owner-led add_member must need the 1 yocto wallet execute path"
        );

        as_user(&alice);
        contract
            .execute(add_group_member_request("f12_led".into(), bob.clone()))
            .unwrap();

        zero_deposit_session(&alice);
        let remove =
            contract.execute_session(remove_group_member_request("f12_led".into(), bob.clone()));
        assert!(
            remove.is_err(),
            "owner-led remove_member must need the 1 yocto wallet execute path"
        );

        zero_deposit_session(&alice);
        let ban = contract.execute_session(blacklist_group_member_request(
            "f12_led".into(),
            bob.clone(),
        ));
        assert!(
            ban.is_err(),
            "owner-led blacklist must need the 1 yocto wallet execute path"
        );

        zero_deposit_session(&alice);
        let meta = contract.execute_session(update_group_metadata_request(
            "f12_led".into(),
            json!({"description": "session"}),
        ));
        assert!(
            meta.is_err(),
            "owner-led metadata admin must need the 1 yocto wallet execute path"
        );
    }

    // ----- F13 -----

    #[test]
    fn f13_direct_transfer_downgrades_old_owner_when_kept() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);

        as_user(&alice);
        contract
            .execute(create_group_request(
                "f13_direct".into(),
                json!({"member_driven": false, "is_private": false}),
            ))
            .unwrap();
        as_user(&bob);
        contract
            .execute(join_group_request("f13_direct".into()))
            .unwrap();

        as_user(&alice);
        contract
            .execute(Request {
                target_account: None,
                action: Action::TransferGroupOwnership {
                    group_id: "f13_direct".into(),
                    new_owner: bob.clone(),
                    remove_old_owner: Some(false),
                },
                options: None,
            })
            .unwrap();

        let member = contract
            .platform
            .storage_get(&format!("groups/f13_direct/members/{alice}"))
            .expect("old owner stays when remove_old_owner is false");
        let level = member.get("level").and_then(|v| v.as_u64()).unwrap_or(255);
        assert_ne!(
            level, 255,
            "old owner member record must be downgraded after direct transfer"
        );
        assert!(
            !contract.has_permission(
                "f13_direct".parse().unwrap(),
                alice.clone(),
                "groups/f13_direct/config".into(),
                MANAGE
            ) || level < MANAGE as u64,
            "old owner must lose owner-level member record"
        );
        let perms = contract.get_permissions(
            "f13_direct".parse().unwrap(),
            alice.clone(),
            "groups/f13_direct".into(),
        );
        assert_ne!(
            perms, 0xFF,
            "old owner must not keep FULL_ACCESS after transfer"
        );
    }

    #[test]
    fn f13_governance_transfer_downgrades_old_owner_when_kept() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);
        let charlie = test_account(2);

        as_user(&alice);
        contract
            .execute(create_group_request(
                "f13_gov".into(),
                json!({"member_driven": true, "is_private": true}),
            ))
            .unwrap();
        test_add_member_bypass_proposals(&mut contract, "f13_gov", &bob, WRITE, &alice);
        test_add_member_bypass_proposals(&mut contract, "f13_gov", &charlie, WRITE, &alice);

        as_user(&charlie);
        let proposal_id = contract
            .execute(create_proposal_request(
                "f13_gov".into(),
                "group_update".into(),
                json!({
                    "update_type": "transfer_ownership",
                    "new_owner": bob.to_string(),
                    "remove_old_owner": false
                }),
                None,
            ))
            .unwrap()
            .as_str()
            .unwrap()
            .to_string();

        as_user(&alice);
        contract
            .execute(vote_proposal_request("f13_gov".into(), proposal_id, true))
            .unwrap();

        let member = contract
            .platform
            .storage_get(&format!("groups/f13_gov/members/{alice}"))
            .expect("old owner stays");
        let level = member.get("level").and_then(|v| v.as_u64()).unwrap_or(255);
        assert_ne!(
            level, 255,
            "old owner member record must be downgraded after governance transfer"
        );
    }

    // ----- F14 -----

    #[test]
    fn f14_share_storage_requires_target_accept() {
        let mut contract = init_live_contract();
        let owner = test_account(0);
        let target = test_account(1);

        as_user(&owner);
        contract
            .execute_admin(set_request(json!({
                "storage/shared_pool_deposit": {
                    "pool_id": owner.to_string(),
                    "amount": "5000000000000000000000000"
                }
            })))
            .unwrap();

        as_user_one_yocto(&owner);
        contract
            .execute_admin(set_request(json!({
                "storage/share_storage": {
                    "target_id": target.to_string(),
                    "max_bytes": 10_000u64
                }
            })))
            .unwrap();

        let shared = contract
            .get_storage_balance(target.clone())
            .and_then(|s| s.shared_storage);
        assert!(
            shared.is_none(),
            "share_storage must be an offer; target storage must not be allocated yet"
        );

        as_user_one_yocto(&target);
        contract
            .execute_admin(set_request(json!({
                "storage/accept_shared_storage": { "pool_id": owner.to_string() }
            })))
            .expect("target must be able to accept the offer");
        let shared = contract
            .get_storage_balance(target.clone())
            .and_then(|s| s.shared_storage);
        assert!(
            shared.is_some(),
            "accepted offer must allocate shared storage"
        );
    }

    // ----- F15 -----

    #[test]
    fn f15_proposal_bond_cannot_undercollateralise_used_storage() {
        let mut contract = init_live_contract();
        let alice = test_account(0);

        as_user(&alice);
        contract
            .execute(create_group_request(
                "f15_bond".into(),
                json!({"member_driven": true, "is_private": true}),
            ))
            .unwrap();

        // Inflate used storage so the bond cannot hide under leftover balance.
        as_user(&alice);
        contract
            .execute(set_request(json!({
                "groups/f15_bond/content/post/pad": {"text": "x".repeat(4000)}
            })))
            .unwrap();

        let storage = contract.get_storage_balance(alice.clone()).unwrap();
        let needed = storage.storage_balance_needed();
        let bond = crate::constants::PROPOSAL_EXECUTION_LOCK;
        let min_proposal = crate::constants::MIN_PROPOSAL_DEPOSIT;
        let target_available = needed.saturating_add(bond / 2).max(min_proposal);
        if storage.available_balance() > target_available {
            let withdraw = storage.available_balance() - target_available;
            as_user_one_yocto(&alice);
            contract
                .execute_admin(set_request(json!({
                    "storage/withdraw": { "amount": withdraw.to_string() }
                })))
                .unwrap();
        }

        as_user_one_yocto(&alice);
        let created = contract.execute(create_proposal_request(
            "f15_bond".into(),
            "group_update".into(),
            json!({"update_type": "metadata", "changes": {"description": "bond"}}),
            Some(false),
        ));
        assert!(
            created.is_err(),
            "proposal bond lock must not leave used storage undercollateralised"
        );
        let after = contract.get_storage_balance(alice.clone()).unwrap();
        assert!(
            after.available_balance() >= after.storage_balance_needed(),
            "used storage must remain collateralised"
        );
    }

    // ----- F16 -----

    #[test]
    fn f16_revoke_hard_deletes_grant_with_zero_free_balance() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);

        as_user(&alice);
        contract
            .execute_admin(set_permission_request(
                bob.clone(),
                format!("{alice}/notes/"),
                WRITE,
                None,
            ))
            .unwrap();

        let grant_key = format!("{alice}/permissions/{bob}/notes");
        assert!(
            contract.platform.get_entry(&grant_key).is_some()
                || contract
                    .platform
                    .get_entry(&format!("{alice}/permissions/{bob}/notes/"))
                    .is_some(),
            "grant must exist before revoke"
        );

        // Withdraw every free yocto so a tombstone rewrite cannot pay for itself.
        let storage = contract.get_storage_balance(alice.clone()).unwrap();
        let free = storage
            .available_balance()
            .saturating_sub(storage.storage_balance_needed());
        if free > 0 {
            as_user_one_yocto(&alice);
            contract
                .execute_admin(set_request(json!({
                    "storage/withdraw": { "amount": free.to_string() }
                })))
                .unwrap();
        }

        as_user_one_yocto(&alice);
        contract
            .execute_admin(set_permission_request(
                bob.clone(),
                format!("{alice}/notes/"),
                0,
                None,
            ))
            .expect("revoke must succeed with zero free balance");

        let remaining = contract.platform.get_entry(&grant_key).or_else(|| {
            contract
                .platform
                .get_entry(&format!("{alice}/permissions/{bob}/notes/"))
        });
        assert!(
            remaining.is_none(),
            "revoked grant must be hard-deleted, not left as a tombstone"
        );
        assert!(
            contract.platform.key_index.get(&grant_key).is_none()
                && contract
                    .platform
                    .key_index
                    .get(&format!("{alice}/permissions/{bob}/notes/"))
                    .is_none(),
            "hard delete must drop the key_index entry"
        );
        assert_eq!(
            contract.get_permissions(alice.clone(), bob.clone(), format!("{alice}/notes/")),
            0
        );
    }

    #[test]
    fn vote_after_execution_returns_error() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);
        let charlie = test_account(2);

        as_user(&alice);
        contract
            .execute(create_group_request(
                "f5_done".into(),
                json!({"member_driven": true, "is_private": true}),
            ))
            .unwrap();
        test_add_member_bypass_proposals(&mut contract, "f5_done", &bob, WRITE, &alice);
        test_add_member_bypass_proposals(&mut contract, "f5_done", &charlie, WRITE, &alice);

        as_user(&alice);
        let proposal_id = contract
            .execute(create_proposal_request(
                "f5_done".into(),
                "custom_proposal".into(),
                json!({"title": "done", "description": "done", "custom_data": {}}),
                Some(true),
            ))
            .unwrap()
            .as_str()
            .unwrap()
            .to_string();
        as_user(&bob);
        contract
            .execute(vote_proposal_request(
                "f5_done".into(),
                proposal_id.clone(),
                true,
            ))
            .unwrap();
        assert_eq!(
            proposal_status(&contract, "f5_done", &proposal_id),
            "executed"
        );

        as_user(&charlie);
        let late = contract.execute(vote_proposal_request("f5_done".into(), proposal_id, true));
        assert!(late.is_err(), "vote after execution must return an error");
    }

    #[test]
    fn a_tally_does_not_grow_a_voters_list() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);
        let charlie = test_account(2);

        as_user(&alice);
        contract
            .execute(create_group_request(
                "f5_gas".into(),
                json!({"member_driven": true, "is_private": true}),
            ))
            .unwrap();
        test_add_member_bypass_proposals(&mut contract, "f5_gas", &bob, WRITE, &alice);
        test_add_member_bypass_proposals(&mut contract, "f5_gas", &charlie, WRITE, &alice);

        as_user(&alice);
        let proposal_id = contract
            .execute(create_proposal_request(
                "f5_gas".into(),
                "custom_proposal".into(),
                json!({"title": "gas", "description": "bounded tally", "custom_data": {}}),
                Some(false),
            ))
            .unwrap()
            .as_str()
            .unwrap()
            .to_string();

        as_user(&bob);
        contract
            .execute(vote_proposal_request(
                "f5_gas".into(),
                proposal_id.clone(),
                true,
            ))
            .unwrap();

        let tally = contract
            .platform
            .storage_get(&format!("groups/f5_gas/votes/{proposal_id}"))
            .expect("tally");
        assert!(
            tally.get("voters").is_none(),
            "tally must stay O(1) and must not store a voters list: {tally}"
        );
    }

    #[test]
    fn b_failed_permission_change_leaves_member_level_unchanged() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);
        let charlie = test_account(2);

        as_user(&alice);
        contract
            .execute(create_group_request(
                "f5_atomic".into(),
                json!({"member_driven": true, "is_private": true}),
            ))
            .unwrap();
        test_add_member_bypass_proposals(&mut contract, "f5_atomic", &bob, WRITE, &alice);
        test_add_member_bypass_proposals(&mut contract, "f5_atomic", &charlie, WRITE, &alice);

        as_user(&alice);
        let proposal_id = contract
            .execute(create_proposal_request(
                "f5_atomic".into(),
                "permission_change".into(),
                json!({
                    "target_user": bob.to_string(),
                    "level": WRITE,
                    "reason": "promote"
                }),
                Some(false),
            ))
            .unwrap()
            .as_str()
            .unwrap()
            .to_string();

        let nonce_path = format!("groups/f5_atomic/member_nonces/{bob}");
        let entry = contract
            .platform
            .get_entry(&nonce_path)
            .expect("nonce entry");
        crate::storage::soft_delete_entry(&mut contract.platform, &nonce_path, entry)
            .expect("drop nonce so grant fails after the member write");

        let before_level = contract
            .platform
            .storage_get(&format!("groups/f5_atomic/members/{bob}"))
            .and_then(|v| v.get("level").cloned());

        as_user(&bob);
        contract
            .execute(vote_proposal_request(
                "f5_atomic".into(),
                proposal_id.clone(),
                true,
            ))
            .unwrap();
        as_user(&charlie);
        contract
            .execute(vote_proposal_request(
                "f5_atomic".into(),
                proposal_id.clone(),
                true,
            ))
            .unwrap();

        assert_eq!(
            proposal_status(&contract, "f5_atomic", &proposal_id),
            "failed"
        );
        let after_level = contract
            .platform
            .storage_get(&format!("groups/f5_atomic/members/{bob}"))
            .and_then(|v| v.get("level").cloned());
        assert_eq!(
            after_level, before_level,
            "failed executor must not leave the member level write behind"
        );
        assert_eq!(
            locked_of(&contract, &alice),
            0,
            "failed execution must release the proposal bond"
        );
    }

    #[test]
    fn e_legacy_tally_without_voters_still_executes() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);
        let charlie = test_account(2);

        as_user(&alice);
        contract
            .execute(create_group_request(
                "f5_legacy".into(),
                json!({"member_driven": true, "is_private": true}),
            ))
            .unwrap();
        test_add_member_bypass_proposals(&mut contract, "f5_legacy", &bob, WRITE, &alice);
        test_add_member_bypass_proposals(&mut contract, "f5_legacy", &charlie, WRITE, &alice);

        as_user(&alice);
        let proposal_id = contract
            .execute(create_proposal_request(
                "f5_legacy".into(),
                "custom_proposal".into(),
                json!({"title": "legacy", "description": "old tally", "custom_data": {}}),
                Some(true),
            ))
            .unwrap()
            .as_str()
            .unwrap()
            .to_string();

        let tally_path = format!("groups/f5_legacy/votes/{proposal_id}");
        let created_at = contract
            .platform
            .storage_get(&tally_path)
            .and_then(|v| {
                v.get("created_at")
                    .and_then(|c| c.as_str())
                    .map(str::to_string)
            })
            .expect("legacy created_at");
        // Exact pre-upgrade layout from main: no `voters` field.
        let legacy_tally = json!({
            "yes_votes": 1,
            "total_votes": 1,
            "created_at": created_at,
            "locked_member_count": 3
        });
        contract
            .platform
            .storage_set(&tally_path, &legacy_tally)
            .expect("seed legacy tally");

        as_user(&bob);
        contract
            .execute(vote_proposal_request(
                "f5_legacy".into(),
                proposal_id.clone(),
                true,
            ))
            .unwrap();

        assert_eq!(
            proposal_status(&contract, "f5_legacy", &proposal_id),
            "executed",
            "legacy tally without voters must still count stored approvals"
        );
        let after = contract
            .platform
            .storage_get(&tally_path)
            .expect("tally after");
        assert_eq!(
            after.get("yes_votes").and_then(|v| v.as_u64()),
            Some(2),
            "legacy yes_votes must increment from the stored count, not recount to zero: {after}"
        );
    }

    fn fill_active_proposals(
        contract: &mut crate::Contract,
        owner: &AccountId,
        group_id: &str,
    ) -> Vec<String> {
        let mut ids = Vec::new();
        for i in 0..crate::constants::MAX_ACTIVE_PROPOSALS_PER_GROUP {
            as_user(owner);
            let proposal_id = contract
                .execute(create_proposal_request(
                    group_id.into(),
                    "custom_proposal".into(),
                    json!({
                        "title": format!("cap {i}"),
                        "description": "stale or live",
                        "custom_data": {}
                    }),
                    Some(false),
                ))
                .unwrap_or_else(|err| panic!("proposal {i} must be created: {err:?}"))
                .as_str()
                .unwrap()
                .to_string();
            ids.push(proposal_id);
        }
        ids
    }

    #[test]
    fn create_proposal_prunes_stale_indexed_proposals_at_the_cap() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);
        let charlie = test_account(2);

        as_user(&alice);
        contract
            .execute(create_group_request(
                "cap_stale".into(),
                json!({"member_driven": true, "is_private": true}),
            ))
            .unwrap();
        test_add_member_bypass_proposals(&mut contract, "cap_stale", &bob, WRITE, &alice);
        test_add_member_bypass_proposals(&mut contract, "cap_stale", &charlie, WRITE, &alice);

        let stale_ids = fill_active_proposals(&mut contract, &alice, "cap_stale");
        assert_eq!(
            locked_of(&contract, &alice),
            crate::constants::PROPOSAL_EXECUTION_LOCK
                * crate::constants::MAX_ACTIVE_PROPOSALS_PER_GROUP as u128
        );

        testing_env!(
            get_context_with_deposit(alice.clone(), ten_near())
                .block_timestamp(TEST_BASE_TIMESTAMP + crate::constants::DEFAULT_VOTING_PERIOD + 1)
                .build()
        );
        let _ = near_sdk::test_utils::get_logs();
        let fresh_id = contract
            .execute(create_proposal_request(
                "cap_stale".into(),
                "custom_proposal".into(),
                json!({"title": "fresh", "description": "after prune", "custom_data": {}}),
                Some(false),
            ))
            .expect("create must succeed after one stale proposal is pruned")
            .as_str()
            .unwrap()
            .to_string();

        let pruned_id = &stale_ids[0];
        assert_eq!(
            proposal_status(&contract, "cap_stale", pruned_id),
            "expired",
            "the oldest stale proposal must be expired during the cap prune"
        );
        for proposal_id in stale_ids.iter().skip(1) {
            assert_eq!(
                proposal_status(&contract, "cap_stale", proposal_id),
                "active",
                "remaining stale proposals must stay active until expired normally"
            );
        }
        assert_eq!(proposal_status(&contract, "cap_stale", &fresh_id), "active");

        let indexed = contract
            .platform
            .storage_get("groups/cap_stale/active_proposals")
            .and_then(|v| serde_json::from_value::<Vec<String>>(v).ok())
            .unwrap_or_default();
        assert_eq!(
            indexed.len(),
            crate::constants::MAX_ACTIVE_PROPOSALS_PER_GROUP
        );
        assert!(!indexed.iter().any(|id| id == pruned_id));
        assert!(indexed.iter().any(|id| id == &fresh_id));
        for proposal_id in stale_ids.iter().skip(1) {
            assert!(indexed.iter().any(|id| id == proposal_id));
        }

        let expired_event = near_sdk::test_utils::get_logs().into_iter().any(|line| {
            let Some(json) = line.strip_prefix(crate::constants::EVENT_JSON_PREFIX) else {
                return false;
            };
            let Ok(event) = near_sdk::serde_json::from_str::<near_sdk::serde_json::Value>(json)
            else {
                return false;
            };
            let Some(data) = event.get("data").and_then(|v| v.get(0)) else {
                return false;
            };
            data.get("operation").and_then(|v| v.as_str()) == Some("proposal_status_updated")
                && data.get("status").and_then(|v| v.as_str()) == Some("expired")
                && data.get("proposal_id").and_then(|v| v.as_str()) == Some(pruned_id.as_str())
        });
        assert!(
            expired_event,
            "prune must emit the normal proposal_status_updated Expired event"
        );

        let lock = crate::constants::PROPOSAL_EXECUTION_LOCK;
        assert_eq!(
            locked_of(&contract, &alice),
            lock * crate::constants::MAX_ACTIVE_PROPOSALS_PER_GROUP as u128,
            "one pruned bond released and the new proposal locked"
        );

        testing_env!(
            get_context_with_deposit(alice.clone(), ten_near())
                .block_timestamp(TEST_BASE_TIMESTAMP + crate::constants::DEFAULT_VOTING_PERIOD + 1)
                .build()
        );
        let expire_again = contract.execute(expire_proposal_request(
            "cap_stale".into(),
            pruned_id.clone(),
        ));
        assert!(
            expire_again.is_err(),
            "expire after prune must not run again: {:?}",
            expire_again.ok()
        );
        assert_eq!(
            locked_of(&contract, &alice),
            lock * crate::constants::MAX_ACTIVE_PROPOSALS_PER_GROUP as u128,
            "expire after prune must not unlock the bond a second time"
        );

        contract
            .execute(expire_proposal_request(
                "cap_stale".into(),
                stale_ids[1].clone(),
            ))
            .expect("a remaining stale proposal can still be expired normally");
        assert_eq!(
            proposal_status(&contract, "cap_stale", &stale_ids[1]),
            "expired"
        );
    }

    #[test]
    fn create_proposal_still_refuses_64_live_proposals() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);
        let charlie = test_account(2);

        as_user(&alice);
        contract
            .execute(create_group_request(
                "cap_live".into(),
                json!({"member_driven": true, "is_private": true}),
            ))
            .unwrap();
        test_add_member_bypass_proposals(&mut contract, "cap_live", &bob, WRITE, &alice);
        test_add_member_bypass_proposals(&mut contract, "cap_live", &charlie, WRITE, &alice);

        let live_ids = fill_active_proposals(&mut contract, &alice, "cap_live");
        as_user(&alice);
        let refused = contract.execute(create_proposal_request(
            "cap_live".into(),
            "custom_proposal".into(),
            json!({"title": "overflow", "description": "still live", "custom_data": {}}),
            Some(false),
        ));
        assert!(
            refused.is_err(),
            "64 live proposals must still refuse a new proposal"
        );
        for proposal_id in &live_ids {
            assert_eq!(
                proposal_status(&contract, "cap_live", proposal_id),
                "active"
            );
        }
        assert_eq!(
            locked_of(&contract, &alice),
            crate::constants::PROPOSAL_EXECUTION_LOCK
                * crate::constants::MAX_ACTIVE_PROPOSALS_PER_GROUP as u128
        );
    }

    fn group_delete_event() -> near_sdk::serde_json::Value {
        near_sdk::test_utils::get_logs()
            .into_iter()
            .find_map(|line| {
                let json = line.strip_prefix(crate::constants::EVENT_JSON_PREFIX)?;
                let event: near_sdk::serde_json::Value =
                    near_sdk::serde_json::from_str(json).ok()?;
                let data = event.get("data")?.get(0)?;
                (data.get("operation")?.as_str() == Some("delete")).then(|| data.clone())
            })
            .expect("delete event")
    }

    #[test]
    fn f9_delete_event_author_is_the_post_owner() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);
        let carol = test_account(2);

        as_user(&alice);
        contract
            .execute(create_group_request(
                "f9_event".into(),
                json!({"member_driven": false, "is_private": false}),
            ))
            .unwrap();
        as_user(&bob);
        contract
            .execute(join_group_request("f9_event".into()))
            .unwrap();
        as_user(&carol);
        contract
            .execute(join_group_request("f9_event".into()))
            .unwrap();
        grant_root(&mut contract, &alice, "f9_event", &carol, MODERATE, None);

        as_user(&bob);
        contract
            .execute(set_request(json!({
                "groups/f9_event/content/post/own": {"text": "bob"}
            })))
            .unwrap();
        let _ = near_sdk::test_utils::get_logs();
        as_user(&bob);
        contract
            .execute(set_request(json!({
                "groups/f9_event/content/post/own": null
            })))
            .unwrap();
        let self_delete = group_delete_event();
        assert_eq!(
            self_delete.get("author").and_then(|v| v.as_str()),
            Some(bob.as_str()),
            "author self-delete must keep the post owner as author: {self_delete}"
        );
        assert!(
            self_delete.get("removed_by").is_none(),
            "author self-delete must stay byte-identical and omit removed_by: {self_delete}"
        );

        as_user(&bob);
        contract
            .execute(set_request(json!({
                "groups/f9_event/content/post/mod": {"text": "bob again"}
            })))
            .unwrap();
        let _ = near_sdk::test_utils::get_logs();
        as_user(&carol);
        contract
            .execute(set_request_for(
                bob.clone(),
                json!({
                    format!("{bob}/groups/f9_event/content/post/mod"): null
                }),
            ))
            .unwrap();
        let moderated = group_delete_event();
        assert_eq!(
            moderated.get("author").and_then(|v| v.as_str()),
            Some(bob.as_str()),
            "moderator removal must emit the post owner as author: {moderated}"
        );
        assert_eq!(
            moderated.get("removed_by").and_then(|v| v.as_str()),
            Some(carol.as_str()),
            "moderator removal must name the deleting actor in removed_by: {moderated}"
        );
    }

    fn storage_event(operation: &str) -> near_sdk::serde_json::Value {
        near_sdk::test_utils::get_logs()
            .into_iter()
            .find_map(|line| {
                let json = line.strip_prefix(crate::constants::EVENT_JSON_PREFIX)?;
                let event: near_sdk::serde_json::Value =
                    near_sdk::serde_json::from_str(json).ok()?;
                let data = event.get("data")?.get(0)?;
                (data.get("operation")?.as_str() == Some(operation)).then(|| data.clone())
            })
            .unwrap_or_else(|| panic!("{operation} event"))
    }

    fn open_offer(contract: &mut crate::Contract, owner: &AccountId, target: &AccountId) {
        as_user(owner);
        contract
            .execute_admin(set_request(json!({
                "storage/shared_pool_deposit": {
                    "pool_id": owner.to_string(),
                    "amount": "5000000000000000000000000"
                }
            })))
            .unwrap();
        as_user_one_yocto(owner);
        contract
            .execute_admin(set_request(json!({
                "storage/share_storage": {
                    "target_id": target.to_string(),
                    "max_bytes": 10_000u64
                }
            })))
            .unwrap();
    }

    #[test]
    fn f14_target_can_decline_pending_offer() {
        let mut contract = init_live_contract();
        let owner = test_account(0);
        let target = test_account(1);
        let stranger = test_account(2);
        open_offer(&mut contract, &owner, &target);

        let offer_path = format!("{owner}/shared_storage_offers/{target}");
        let used_after_offer = contract
            .get_storage_balance(owner.clone())
            .unwrap()
            .used_bytes;
        let pool_before = contract.platform.shared_pool_get(&owner).expect("pool");

        as_user_one_yocto(&stranger);
        let wrong = contract.execute_admin(set_request(json!({
            "storage/decline_shared_storage": { "pool_id": owner.to_string() }
        })));
        assert!(
            wrong.is_err(),
            "only the target may decline: {:?}",
            wrong.err()
        );

        let _ = near_sdk::test_utils::get_logs();
        as_user_one_yocto(&target);
        contract
            .execute_admin(set_request(json!({
                "storage/decline_shared_storage": { "pool_id": owner.to_string() }
            })))
            .expect("target must decline a pending offer");

        assert!(
            contract.platform.get_entry(&offer_path).is_none(),
            "declined offer must be hard-deleted"
        );
        assert!(
            contract.platform.key_index.get(&offer_path).is_none(),
            "declined offer must leave key_index"
        );
        let used_after_decline = contract
            .get_storage_balance(owner.clone())
            .unwrap()
            .used_bytes;
        assert!(
            used_after_decline < used_after_offer,
            "decline must refund the offer storage to the payer"
        );
        let pool_after = contract.platform.shared_pool_get(&owner).expect("pool");
        assert_eq!(pool_after.shared_bytes, pool_before.shared_bytes);
        assert!(
            contract
                .get_storage_balance(target.clone())
                .and_then(|s| s.shared_storage)
                .is_none(),
            "decline must not allocate shared storage"
        );

        let event = storage_event("decline_shared_storage");
        assert_eq!(
            event.get("author").and_then(|v| v.as_str()),
            Some(target.as_str())
        );
        assert_eq!(
            event.get("pool_id").and_then(|v| v.as_str()),
            Some(owner.as_str())
        );
        assert_eq!(
            event.get("target_id").and_then(|v| v.as_str()),
            Some(target.as_str())
        );
        assert_eq!(
            event.get("max_bytes").and_then(|v| v.as_str()),
            Some("10000")
        );

        as_user_one_yocto(&target);
        let accept = contract.execute_admin(set_request(json!({
            "storage/accept_shared_storage": { "pool_id": owner.to_string() }
        })));
        assert!(
            accept.is_err(),
            "accept after decline must fail: {:?}",
            accept.err()
        );
    }

    #[test]
    fn f14_sponsor_can_withdraw_pending_offer() {
        let mut contract = init_live_contract();
        let owner = test_account(0);
        let target = test_account(1);
        let stranger = test_account(2);
        open_offer(&mut contract, &owner, &target);

        as_user_one_yocto(&stranger);
        let wrong = contract.execute_admin(set_request(json!({
            "storage/withdraw_shared_storage_offer": { "target_id": target.to_string() }
        })));
        assert!(
            wrong.is_err(),
            "only the sponsor may withdraw: {:?}",
            wrong.err()
        );

        let _ = near_sdk::test_utils::get_logs();
        as_user_one_yocto(&owner);
        contract
            .execute_admin(set_request(json!({
                "storage/withdraw_shared_storage_offer": { "target_id": target.to_string() }
            })))
            .expect("sponsor must withdraw a pending offer");

        let offer_path = format!("{owner}/shared_storage_offers/{target}");
        assert!(contract.platform.get_entry(&offer_path).is_none());
        assert!(contract.platform.key_index.get(&offer_path).is_none());
        assert!(
            contract
                .get_storage_balance(target.clone())
                .and_then(|s| s.shared_storage)
                .is_none()
        );

        let event = storage_event("withdraw_shared_storage_offer");
        assert_eq!(
            event.get("author").and_then(|v| v.as_str()),
            Some(owner.as_str())
        );
        assert_eq!(
            event.get("pool_id").and_then(|v| v.as_str()),
            Some(owner.as_str())
        );
        assert_eq!(
            event.get("target_id").and_then(|v| v.as_str()),
            Some(target.as_str())
        );
        assert_eq!(
            event.get("max_bytes").and_then(|v| v.as_str()),
            Some("10000")
        );
    }

    #[test]
    fn f14_decline_after_accept_is_refused() {
        let mut contract = init_live_contract();
        let owner = test_account(0);
        let target = test_account(1);
        open_offer(&mut contract, &owner, &target);

        as_user_one_yocto(&target);
        contract
            .execute_admin(set_request(json!({
                "storage/accept_shared_storage": { "pool_id": owner.to_string() }
            })))
            .unwrap();

        as_user_one_yocto(&target);
        let decline = contract.execute_admin(set_request(json!({
            "storage/decline_shared_storage": { "pool_id": owner.to_string() }
        })));
        let err = decline.expect_err("decline after accept must fail");
        assert!(
            format!("{err:?}").contains("already accepted"),
            "already-accepted decline must say so: {err:?}"
        );
        assert!(
            contract
                .get_storage_balance(target.clone())
                .and_then(|s| s.shared_storage)
                .is_some(),
            "refused decline must leave the allocation in place"
        );
    }

    #[test]
    fn review_forged_shared_storage_offer_cannot_allocate_victim_pool() {
        let mut contract = init_live_contract();
        let victim = test_account(0);
        let attacker = test_account(1);
        let accomplice = test_account(2);

        as_user(&victim);
        contract
            .execute_admin(set_request(json!({
                "storage/shared_pool_deposit": {
                    "pool_id": victim.to_string(),
                    "amount": "5000000000000000000000000"
                }
            })))
            .unwrap();
        let before = contract
            .platform
            .shared_pool_get(&victim)
            .expect("victim pool")
            .shared_bytes;

        as_user(&attacker);
        let forged = contract.execute(set_request(json!({
            format!("{attacker}/shared_storage_offers/{accomplice}"): {
                "pool_id": victim.to_string(),
                "max_bytes": 10_000u64
            }
        })));
        as_user_one_yocto(&accomplice);
        let accepted = contract.execute_admin(set_request(json!({
            "storage/accept_shared_storage": { "pool_id": attacker.to_string() }
        })));

        testing_env!(
            near_sdk::test_utils::VMContextBuilder::new()
                .predecessor_account_id(attacker.clone())
                .signer_account_id(attacker.clone())
                .attached_deposit(NearToken::from_yoctonear(0))
                .block_timestamp(TEST_BASE_TIMESTAMP)
                .build()
        );
        let session = contract.execute_session(set_request(json!({
            format!("shared_storage_offers/{accomplice}"): {
                "pool_id": victim.to_string(),
                "max_bytes": 10_000u64
            }
        })));

        let after = contract
            .platform
            .shared_pool_get(&victim)
            .expect("victim pool")
            .shared_bytes;
        assert!(
            forged.is_err(),
            "Set must not write a shared storage offer: {:?}",
            forged.ok()
        );
        assert!(
            session.is_err(),
            "session write must not write a shared storage offer: {:?}",
            session.ok()
        );
        assert!(
            accepted.is_err(),
            "forged accept must fail: {:?}",
            accepted.ok()
        );
        assert_eq!(after, before, "victim pool must stay unchanged");
        assert!(
            contract
                .get_storage_balance(accomplice.clone())
                .and_then(|s| s.shared_storage)
                .is_none(),
            "accomplice must not receive victim pool storage"
        );
    }

    #[test]
    fn review_vote_after_proposer_left_cancels_once() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);
        let charlie = test_account(2);

        as_user(&alice);
        contract
            .execute(create_group_request(
                "rev_cancel".into(),
                json!({"member_driven": true, "is_private": true}),
            ))
            .unwrap();
        test_add_member_bypass_proposals(&mut contract, "rev_cancel", &bob, WRITE, &alice);
        test_add_member_bypass_proposals(&mut contract, "rev_cancel", &charlie, WRITE, &alice);

        as_user(&bob);
        let proposal_id = contract
            .execute(create_proposal_request(
                "rev_cancel".into(),
                "custom_proposal".into(),
                json!({"title": "leave", "description": "proposer gone", "custom_data": {}}),
                Some(false),
            ))
            .unwrap()
            .as_str()
            .unwrap()
            .to_string();
        assert!(locked_of(&contract, &bob) >= crate::constants::PROPOSAL_EXECUTION_LOCK);

        test_remove_member_bypass_proposals(&mut contract, "rev_cancel", &bob);

        as_user(&charlie);
        let vote = contract.execute(vote_proposal_request(
            "rev_cancel".into(),
            proposal_id.clone(),
            true,
        ));
        assert!(
            vote.is_ok(),
            "vote after proposer left must cancel without rolling back: {:?}",
            vote.err()
        );
        assert_eq!(
            proposal_status(&contract, "rev_cancel", &proposal_id),
            "cancelled"
        );
        assert_eq!(locked_of(&contract, &bob), 0);

        as_user(&charlie);
        let again = contract.execute(vote_proposal_request(
            "rev_cancel".into(),
            proposal_id.clone(),
            true,
        ));
        assert!(
            again.is_err(),
            "second vote on a cancelled proposal must fail"
        );
        assert_eq!(locked_of(&contract, &bob), 0);

        as_user(&alice);
        let expire = contract.execute(expire_proposal_request("rev_cancel".into(), proposal_id));
        assert!(expire.is_err(), "expire on a cancelled proposal must fail");
        assert_eq!(locked_of(&contract, &bob), 0);
    }

    #[test]
    fn review_expiring_manage_caps_delegate_despite_join_write() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);
        let charlie = test_account(2);

        as_user(&alice);
        contract
            .execute(create_group_request(
                "rev_expiry".into(),
                json!({"member_driven": false, "is_private": false}),
            ))
            .unwrap();
        as_user(&bob);
        contract
            .execute(join_group_request("rev_expiry".into()))
            .unwrap();
        as_user(&charlie);
        contract
            .execute(join_group_request("rev_expiry".into()))
            .unwrap();

        let parent_expiry = TEST_BASE_TIMESTAMP + 10_000_000_000;
        let nonce = contract
            .platform
            .storage_get(&format!("groups/rev_expiry/member_nonces/{bob}"))
            .and_then(|v| v.as_u64())
            .unwrap();
        // Join WRITE is permanent and sits on the content root. MANAGE expires.
        contract
            .platform
            .storage_write_string(
                &format!("groups/rev_expiry/permissions/{bob}/n{nonce}/content"),
                "1:0",
                None,
            )
            .unwrap();
        contract
            .platform
            .storage_write_string(
                &format!("groups/rev_expiry/permissions/{bob}/n{nonce}"),
                &format!("{MANAGE}:{parent_expiry}"),
                None,
            )
            .unwrap();

        as_user_one_yocto(&bob);
        let grant = contract.execute_admin(set_permission_request(
            charlie.clone(),
            "groups/rev_expiry/content/notes".into(),
            WRITE,
            Some(near_sdk::json_types::U64(parent_expiry + 1)),
        ));
        assert!(
            grant.is_err(),
            "delegate must not grant past the expiring MANAGE parent: {:?}",
            grant.ok()
        );
    }

    #[test]
    fn review_failed_create_auto_execute_still_emits_created_and_vote() {
        let mut contract = init_live_contract();
        let alice = test_account(0);

        let bob = test_account(1);
        as_user(&alice);
        contract
            .execute(create_group_request(
                "rev_emit".into(),
                json!({
                    "member_driven": true,
                    "is_private": true,
                    "voting_config": {
                        "participation_quorum_bps": 100,
                        "majority_threshold_bps": 5001,
                        "voting_period": "604800000000000"
                    }
                }),
            ))
            .unwrap();
        test_add_member_bypass_proposals(&mut contract, "rev_emit", &bob, WRITE, &alice);
        let nonce_path = format!("groups/rev_emit/member_nonces/{bob}");
        let entry = contract.platform.get_entry(&nonce_path).expect("nonce");
        crate::storage::soft_delete_entry(&mut contract.platform, &nonce_path, entry)
            .expect("drop nonce so auto-execute fails");

        let _ = near_sdk::test_utils::get_logs();
        as_user(&alice);
        let created = contract.execute(create_proposal_request(
            "rev_emit".into(),
            "permission_change".into(),
            json!({
                "target_user": bob.to_string(),
                "level": WRITE,
                "reason": "promote"
            }),
            Some(true),
        ));
        assert!(
            created.is_ok(),
            "failed auto-execute must still return the id"
        );
        let proposal_id = created.unwrap().as_str().unwrap().to_string();
        assert_eq!(
            proposal_status(&contract, "rev_emit", &proposal_id),
            "failed"
        );

        let ops: Vec<String> = near_sdk::test_utils::get_logs()
            .into_iter()
            .filter_map(|line| {
                let json = line.strip_prefix(crate::constants::EVENT_JSON_PREFIX)?;
                let event: near_sdk::serde_json::Value =
                    near_sdk::serde_json::from_str(json).ok()?;
                event
                    .get("data")?
                    .get(0)?
                    .get("operation")?
                    .as_str()
                    .map(str::to_string)
            })
            .collect();
        let created_at = ops.iter().position(|op| op == "proposal_created");
        let voted_at = ops.iter().position(|op| op == "vote_cast");
        let failed_at = ops.iter().position(|op| op == "proposal_status_updated");
        assert!(
            created_at.is_some() && voted_at.is_some() && failed_at.is_some(),
            "failed create must emit proposal_created, vote_cast, and proposal_status_updated: {ops:?}"
        );
        assert!(
            failed_at < created_at && created_at < voted_at,
            "events must follow the normal create order: failed status, proposal_created, vote_cast: {ops:?}"
        );
    }

    #[test]
    fn review_subpath_manage_can_revoke_strictly_lower_write() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);
        let charlie = test_account(2);
        let dave = test_account(3);

        as_user(&alice);
        contract
            .execute(create_group_request(
                "rev_rank".into(),
                json!({"member_driven": false, "is_private": false}),
            ))
            .unwrap();
        for member in [&bob, &charlie, &dave] {
            as_user(member);
            contract
                .execute(join_group_request("rev_rank".into()))
                .unwrap();
        }
        as_user_one_yocto(&alice);
        contract
            .execute_admin(set_permission_request(
                bob.clone(),
                "groups/rev_rank/content/notes".into(),
                MANAGE,
                None,
            ))
            .unwrap();
        as_user_one_yocto(&alice);
        contract
            .execute_admin(set_permission_request(
                charlie.clone(),
                "groups/rev_rank/content/notes".into(),
                WRITE,
                None,
            ))
            .unwrap();
        as_user_one_yocto(&alice);
        contract
            .execute_admin(set_permission_request(
                dave.clone(),
                "groups/rev_rank/content/notes".into(),
                MANAGE,
                None,
            ))
            .unwrap();

        as_user_one_yocto(&bob);
        contract
            .execute_admin(set_permission_request(
                charlie.clone(),
                "groups/rev_rank/content/notes".into(),
                0,
                None,
            ))
            .expect("sub-path MANAGE must revoke a strictly lower WRITE");

        as_user_one_yocto(&bob);
        let equal = contract.execute_admin(set_permission_request(
            dave.clone(),
            "groups/rev_rank/content/notes".into(),
            0,
            None,
        ));
        assert!(
            equal.is_err(),
            "sub-path MANAGE must not revoke an equal MANAGE: {:?}",
            equal.ok()
        );
    }
}
