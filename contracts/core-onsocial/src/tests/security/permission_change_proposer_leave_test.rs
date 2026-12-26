//! Regression: approved PermissionChange must still execute if the proposer
//! leaves the group before the deciding vote.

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

    #[test]
    fn permission_change_executes_after_proposer_leaves_before_deciding_vote() {
        let mut contract = init_live_contract();
        let alice = test_account(0); // owner
        let bob = test_account(1); // proposer
        let charlie = test_account(2); // target
        let dave = test_account(3); // deciding voter

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute(create_group_request(
                "leave_exec".to_string(),
                json!({ "member_driven": true, "is_private": true }),
            ))
            .unwrap();
        test_add_member_bypass_proposals(&mut contract, "leave_exec", &bob, WRITE, &alice);
        test_add_member_bypass_proposals(&mut contract, "leave_exec", &charlie, WRITE, &alice);
        test_add_member_bypass_proposals(&mut contract, "leave_exec", &dave, WRITE, &alice);

        testing_env!(
            get_context_with_deposit(bob.clone(), test_deposits::proposal_creation()).build()
        );
        let proposal_id = contract
            .execute(create_proposal_request(
                "leave_exec".to_string(),
                "permission_change".to_string(),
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

        testing_env!(
            get_context_with_deposit(alice.clone(), test_deposits::member_operations()).build()
        );
        contract
            .execute(vote_proposal_request(
                "leave_exec".to_string(),
                proposal_id.clone(),
                true,
            ))
            .unwrap();

        testing_env!(
            get_context_with_deposit(bob.clone(), test_deposits::member_operations()).build()
        );
        contract
            .execute(leave_group_request("leave_exec".to_string()))
            .expect("proposer should be able to leave before the deciding vote");
        assert!(
            !contract.is_group_member("leave_exec".to_string(), bob.clone()),
            "proposer must no longer be a member"
        );

        testing_env!(
            get_context_with_deposit(dave.clone(), test_deposits::member_operations()).build()
        );
        let deciding_vote = contract.execute(vote_proposal_request(
            "leave_exec".to_string(),
            proposal_id.clone(),
            true,
        ));
        assert!(
            deciding_vote.is_ok(),
            "approved PermissionChange must execute after proposer leaves: {:?}",
            deciding_vote.err()
        );

        let proposal = contract
            .platform
            .storage_get(&format!("groups/leave_exec/proposals/{proposal_id}"))
            .unwrap();
        assert_eq!(
            proposal["status"], "executed",
            "proposal should be executed, got {:?}",
            proposal["status"]
        );

        let member = contract
            .platform
            .storage_get(&format!("groups/leave_exec/members/{}", charlie))
            .unwrap();
        assert_eq!(
            member["level"].as_u64().unwrap() as u8,
            MODERATE,
            "target member level should update after execution"
        );
    }
}
