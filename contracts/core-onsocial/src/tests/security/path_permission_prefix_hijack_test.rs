//! Regression tests for NEAR audit F1 (cross-group prefix hijack) and F10
//! (`"post"` vs `"post/"` trailing-slash revoke mismatch).

#[cfg(test)]
mod tests {
    use crate::domain::groups::permissions::kv::types::{MODERATE, WRITE};
    use crate::tests::test_utils::*;
    use near_sdk::serde_json::json;
    use near_sdk::test_utils::accounts;
    use near_sdk::{AccountId, testing_env};

    fn test_account(index: usize) -> AccountId {
        accounts(index)
    }

    fn member_driven_config() -> near_sdk::serde_json::Value {
        json!({ "member_driven": true, "is_private": true })
    }

    fn setup_prefix_groups() -> (
        crate::Contract,
        AccountId,
        AccountId,
        AccountId,
        AccountId,
        AccountId,
    ) {
        let mut contract = init_live_contract();
        let alice = test_account(0); // owner of prefix group "dev"
        let bob = test_account(1); // member of "dev"
        let charlie = test_account(2); // member of "dev"
        let dave = test_account(3); // owner of victim group "devs"
        let victim = test_account(4); // member of "devs"

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute(create_group_request(
                "dev".to_string(),
                member_driven_config(),
            ))
            .unwrap();
        test_add_member_bypass_proposals(&mut contract, "dev", &bob, WRITE, &alice);
        test_add_member_bypass_proposals(&mut contract, "dev", &charlie, WRITE, &alice);

        testing_env!(get_context_with_deposit(dave.clone(), test_deposits::ten_near()).build());
        contract
            .execute(create_group_request(
                "devs".to_string(),
                json!({ "member_driven": false, "is_private": false }),
            ))
            .unwrap();
        contract
            .execute(add_group_member_request("devs".to_string(), victim.clone()))
            .unwrap();

        testing_env!(get_context_with_deposit(dave.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(set_permission_request(
                victim.clone(),
                "groups/devs/content".to_string(),
                MODERATE,
                None,
            ))
            .unwrap();

        (contract, alice, bob, charlie, dave, victim)
    }

    fn victim_has_moderate(
        contract: &crate::Contract,
        dave: &AccountId,
        victim: &AccountId,
    ) -> bool {
        contract.has_permission(
            dave.clone(),
            victim.clone(),
            "groups/devs/content".to_string(),
            MODERATE,
        )
    }

    fn proposal_of(
        contract: &crate::Contract,
        group_id: &str,
        proposal_id: &str,
    ) -> near_sdk::serde_json::Value {
        contract
            .platform
            .storage_get(&format!("groups/{group_id}/proposals/{proposal_id}"))
            .unwrap()
    }

    #[test]
    fn prefix_group_cannot_propose_grant_into_longer_group_root_or_content() {
        let (mut contract, alice, _bob, _charlie, dave, victim) = setup_prefix_groups();
        assert!(
            victim_has_moderate(&contract, &dave, &victim),
            "setup: victim should hold MODERATE on groups/devs/content"
        );

        testing_env!(get_context_for_proposal(alice.clone()).build());
        for path in ["groups/devs", "groups/devs/content"] {
            let result = contract.execute(create_proposal_request(
                "dev".to_string(),
                "path_permission_grant".to_string(),
                json!({
                    "target_user": victim.to_string(),
                    "path": path,
                    "level": WRITE,
                    "reason": "prefix hijack grant"
                }),
                None,
            ));
            assert!(
                result.is_err(),
                "group 'dev' must not grant on prefix-colliding path {path}"
            );
        }
    }

    #[test]
    fn prefix_group_cannot_propose_revoke_into_longer_group_root_or_content() {
        let (mut contract, alice, _bob, _charlie, dave, victim) = setup_prefix_groups();

        testing_env!(get_context_for_proposal(alice.clone()).build());
        for path in ["groups/devs", "groups/devs/content"] {
            let result = contract.execute(create_proposal_request(
                "dev".to_string(),
                "path_permission_revoke".to_string(),
                json!({
                    "target_user": victim.to_string(),
                    "path": path,
                    "reason": "prefix hijack revoke"
                }),
                None,
            ));
            assert!(
                result.is_err(),
                "group 'dev' must not revoke on prefix-colliding path {path}"
            );
        }

        assert!(
            victim_has_moderate(&contract, &dave, &victim),
            "victim permission in 'devs' must survive a rejected prefix revoke"
        );
    }

    #[test]
    fn same_group_path_grant_and_revoke_still_succeed() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);
        let charlie = test_account(2);

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute(create_group_request(
                "dev".to_string(),
                member_driven_config(),
            ))
            .unwrap();
        test_add_member_bypass_proposals(&mut contract, "dev", &bob, WRITE, &alice);
        test_add_member_bypass_proposals(&mut contract, "dev", &charlie, WRITE, &alice);

        testing_env!(get_context_for_proposal(alice.clone()).build());
        let grant_id = contract
            .execute(create_proposal_request(
                "dev".to_string(),
                "path_permission_grant".to_string(),
                json!({
                    "target_user": bob.to_string(),
                    "path": "groups/dev/content",
                    "level": MODERATE,
                    "reason": "same-group grant"
                }),
                None,
            ))
            .unwrap()
            .as_str()
            .unwrap()
            .to_string();

        testing_env!(
            get_context_with_deposit(charlie.clone(), test_deposits::member_operations()).build()
        );
        contract
            .execute(vote_proposal_request("dev".to_string(), grant_id, true))
            .unwrap();

        assert!(
            contract.has_permission(
                alice.clone(),
                bob.clone(),
                "groups/dev/content".to_string(),
                MODERATE,
            ),
            "same-group grant must apply"
        );

        testing_env!(get_context_for_proposal(alice.clone()).build());
        let revoke_id = contract
            .execute(create_proposal_request(
                "dev".to_string(),
                "path_permission_revoke".to_string(),
                json!({
                    "target_user": bob.to_string(),
                    "path": "groups/dev/content",
                    "reason": "same-group revoke"
                }),
                None,
            ))
            .unwrap()
            .as_str()
            .unwrap()
            .to_string();

        testing_env!(
            get_context_with_deposit(charlie.clone(), test_deposits::member_operations()).build()
        );
        contract
            .execute(vote_proposal_request("dev".to_string(), revoke_id, true))
            .unwrap();

        assert!(
            !contract.has_permission(
                alice.clone(),
                bob.clone(),
                "groups/dev/content".to_string(),
                MODERATE,
            ),
            "same-group revoke must remove the grant"
        );
    }

    #[test]
    fn execution_rejects_rewritten_prefix_grant_into_victim_group() {
        let (mut contract, alice, bob, charlie, dave, victim) = setup_prefix_groups();

        testing_env!(get_context_for_proposal(alice.clone()).build());
        let proposal_id = contract
            .execute(create_proposal_request(
                "dev".to_string(),
                "path_permission_grant".to_string(),
                json!({
                    "target_user": bob.to_string(),
                    "path": "groups/dev/docs",
                    "level": WRITE,
                    "reason": "valid grant later rewritten"
                }),
                Some(false),
            ))
            .unwrap()
            .as_str()
            .unwrap()
            .to_string();

        let mut stored = proposal_of(&contract, "dev", &proposal_id);
        stored["data"] = json!({
            "PathPermissionGrant": {
                "target_user": victim.to_string(),
                "path": "groups/devs/content",
                "level": WRITE,
                "reason": "rewritten prefix hijack"
            }
        });
        contract
            .platform
            .storage_set(&format!("groups/dev/proposals/{proposal_id}"), &stored)
            .unwrap();

        testing_env!(
            get_context_with_deposit(alice.clone(), test_deposits::member_operations()).build()
        );
        let _ = contract.execute(vote_proposal_request(
            "dev".to_string(),
            proposal_id.clone(),
            true,
        ));
        testing_env!(
            get_context_with_deposit(charlie.clone(), test_deposits::member_operations()).build()
        );
        let _ = contract.execute(vote_proposal_request("dev".to_string(), proposal_id, true));

        let victim_level = contract.get_permissions(
            dave.clone(),
            victim.clone(),
            "groups/devs/content".to_string(),
        );
        assert_eq!(
            victim_level, MODERATE,
            "execution must not overwrite victim-group permission level, got {victim_level}"
        );
    }

    #[test]
    fn execution_rejects_rewritten_prefix_revoke_of_victim_group() {
        let (mut contract, alice, bob, charlie, dave, victim) = setup_prefix_groups();

        testing_env!(get_context_for_proposal(alice.clone()).build());
        let proposal_id = contract
            .execute(create_proposal_request(
                "dev".to_string(),
                "path_permission_revoke".to_string(),
                json!({
                    "target_user": bob.to_string(),
                    "path": "groups/dev/content",
                    "reason": "valid revoke later rewritten"
                }),
                Some(false),
            ))
            .unwrap()
            .as_str()
            .unwrap()
            .to_string();

        let mut stored = proposal_of(&contract, "dev", &proposal_id);
        stored["data"] = json!({
            "PathPermissionRevoke": {
                "target_user": victim.to_string(),
                "path": "groups/devs/content",
                "reason": "rewritten prefix hijack revoke"
            }
        });
        contract
            .platform
            .storage_set(&format!("groups/dev/proposals/{proposal_id}"), &stored)
            .unwrap();

        testing_env!(
            get_context_with_deposit(alice.clone(), test_deposits::member_operations()).build()
        );
        let _ = contract.execute(vote_proposal_request(
            "dev".to_string(),
            proposal_id.clone(),
            true,
        ));
        testing_env!(
            get_context_with_deposit(charlie.clone(), test_deposits::member_operations()).build()
        );
        let _ = contract.execute(vote_proposal_request("dev".to_string(), proposal_id, true));

        assert!(
            victim_has_moderate(&contract, &dave, &victim),
            "rewritten revoke must not delete victim-group permissions"
        );
    }

    #[test]
    fn trailing_slash_revoke_matches_grant_without_slash() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute(create_group_request(
                "slash_group".to_string(),
                json!({ "member_driven": false, "is_private": false }),
            ))
            .unwrap();
        contract
            .execute(add_group_member_request(
                "slash_group".to_string(),
                bob.clone(),
            ))
            .unwrap();

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(set_permission_request(
                bob.clone(),
                "groups/slash_group/post".to_string(),
                WRITE,
                None,
            ))
            .unwrap();
        assert!(
            contract.has_permission(
                alice.clone(),
                bob.clone(),
                "groups/slash_group/post".to_string(),
                WRITE,
            ),
            "grant on post must apply"
        );

        contract
            .execute_admin(set_permission_request(
                bob.clone(),
                "groups/slash_group/post/".to_string(),
                0,
                None,
            ))
            .unwrap();
        assert!(
            !contract.has_permission(
                alice.clone(),
                bob.clone(),
                "groups/slash_group/post".to_string(),
                WRITE,
            ),
            "revoke of post/ must clear a grant stored at post"
        );
    }

    #[test]
    fn trailing_slash_grant_is_cleared_by_revoke_without_slash() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute(create_group_request(
                "slash_group_rev".to_string(),
                json!({ "member_driven": false, "is_private": false }),
            ))
            .unwrap();
        contract
            .execute(add_group_member_request(
                "slash_group_rev".to_string(),
                bob.clone(),
            ))
            .unwrap();

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(set_permission_request(
                bob.clone(),
                "groups/slash_group_rev/post/".to_string(),
                WRITE,
                None,
            ))
            .unwrap();

        contract
            .execute_admin(set_permission_request(
                bob.clone(),
                "groups/slash_group_rev/post".to_string(),
                0,
                None,
            ))
            .unwrap();
        assert!(
            !contract.has_permission(
                alice.clone(),
                bob.clone(),
                "groups/slash_group_rev/post".to_string(),
                WRITE,
            ),
            "revoke of post must clear a grant stored at post/"
        );
    }

    #[test]
    fn personal_account_grant_and_revoke_still_work() {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute_admin(set_request(
                json!({"storage/deposit": {"amount": "1000000000000000000000000"}}),
            ))
            .unwrap();

        let path = format!("{}/notes", alice);
        contract
            .execute_admin(set_permission_request(
                bob.clone(),
                path.clone(),
                WRITE,
                None,
            ))
            .unwrap();
        assert!(
            contract.has_permission(alice.clone(), bob.clone(), path.clone(), WRITE),
            "personal-account grant must succeed"
        );

        contract
            .execute_admin(set_permission_request(bob.clone(), path.clone(), 0, None))
            .unwrap();
        assert!(
            !contract.has_permission(alice.clone(), bob.clone(), path, WRITE),
            "personal-account revoke must succeed"
        );
    }
}
