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

        as_user_one_yocto(&bob);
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
}
