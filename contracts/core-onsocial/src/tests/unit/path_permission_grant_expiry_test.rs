//! Optional `expires_at` on `PathPermissionGrant`.
//! Nanoseconds. Absent or `0` does not expire. A passed expiry skips execution.

#[cfg(test)]
mod path_permission_grant_expiry_tests {
    use crate::constants::{DEFAULT_VOTING_PERIOD, EVENT_JSON_PREFIX};
    use crate::domain::groups::ProposalType;
    use crate::domain::groups::permissions::kv::types::MODERATE;
    use crate::tests::test_utils::*;
    use near_sdk::serde_json::{Value, json};
    use near_sdk::test_utils::get_logs;
    use near_sdk::testing_env;

    const DAY_NS: u64 = 24 * 60 * 60 * 1_000_000_000;

    fn setup(
        group_id: &str,
    ) -> (
        crate::Contract,
        near_sdk::AccountId,
        near_sdk::AccountId,
        near_sdk::AccountId,
    ) {
        let mut contract = init_live_contract();
        let alice = test_account(0);
        let bob = test_account(1);
        let charlie = test_account(2);

        testing_env!(get_context_with_deposit(alice.clone(), test_deposits::ten_near()).build());
        contract
            .execute(create_group_request(
                group_id.to_string(),
                json!({ "member_driven": true, "is_private": true }),
            ))
            .unwrap();
        test_add_member_bypass_proposals(&mut contract, group_id, &bob, 1, &alice);
        test_add_member_bypass_proposals(&mut contract, group_id, &charlie, 1, &alice);
        (contract, alice, bob, charlie)
    }

    fn propose(
        contract: &mut crate::Contract,
        alice: &near_sdk::AccountId,
        group_id: &str,
        changes: Value,
    ) -> Result<String, crate::SocialError> {
        testing_env!(get_context_for_proposal(alice.clone()).build());
        let value = contract.execute(create_proposal_request(
            group_id.to_string(),
            "path_permission_grant".to_string(),
            changes,
            None,
        ))?;
        Ok(value.as_str().unwrap().to_string())
    }

    fn vote_at(
        contract: &mut crate::Contract,
        voter: &near_sdk::AccountId,
        group_id: &str,
        proposal_id: &str,
        timestamp: u64,
    ) -> Result<Value, crate::SocialError> {
        let mut ctx = get_context_with_deposit(voter.clone(), test_deposits::member_operations());
        ctx.block_timestamp(timestamp);
        testing_env!(ctx.build());
        contract.execute(vote_proposal_request(
            group_id.to_string(),
            proposal_id.to_string(),
            true,
        ))
    }

    fn proposal_of(contract: &crate::Contract, group_id: &str, proposal_id: &str) -> Value {
        contract
            .platform
            .storage_get(&format!("groups/{group_id}/proposals/{proposal_id}"))
            .unwrap()
    }

    fn grant_string(
        contract: &crate::Contract,
        group_id: &str,
        bob: &near_sdk::AccountId,
    ) -> Option<String> {
        let key = format!("groups/{group_id}/permissions/{bob}/n1/docs");
        contract.platform.storage_get_string(&key)
    }

    fn has_moderate(contract: &crate::Contract, group_id: &str, bob: &near_sdk::AccountId) -> bool {
        contract.has_permission(
            test_account(0),
            bob.clone(),
            format!("groups/{group_id}/docs"),
            MODERATE,
        )
    }

    fn event_data(operation: &str) -> Option<Value> {
        get_logs().into_iter().find_map(|line| {
            let json = line.strip_prefix(EVENT_JSON_PREFIX)?;
            let event: Value = near_sdk::serde_json::from_str(json).ok()?;
            let data = event.get("data")?.get(0)?;
            (data.get("operation")?.as_str() == Some(operation)).then(|| data.clone())
        })
    }

    fn changes(bob: &near_sdk::AccountId, group_id: &str, expires_at: Option<Value>) -> Value {
        let mut body = json!({
            "target_user": bob.to_string(),
            "path": format!("groups/{group_id}/docs"),
            "level": MODERATE,
            "reason": "Docs access"
        });
        if let Some(exp) = expires_at {
            body.as_object_mut()
                .unwrap()
                .insert("expires_at".to_string(), exp);
        }
        body
    }

    #[test]
    fn old_json_without_expires_at_round_trips_and_executes() {
        let old = json!({
            "PathPermissionGrant": {
                "level": MODERATE,
                "path": "groups/legacy/docs",
                "reason": "legacy",
                "target_user": "bob.near"
            }
        });
        let parsed: ProposalType = near_sdk::serde_json::from_value(old.clone()).unwrap();
        assert_eq!(near_sdk::serde_json::to_value(&parsed).unwrap(), old);

        let (mut contract, alice, bob, charlie) = setup("legacy");
        let proposal_id = propose(
            &mut contract,
            &alice,
            "legacy",
            changes(&bob, "legacy", None),
        )
        .unwrap();
        let mut stored = proposal_of(&contract, "legacy", &proposal_id);
        stored["data"] = json!({
            "PathPermissionGrant": {
                "target_user": bob.to_string(),
                "path": "groups/legacy/docs",
                "level": MODERATE,
                "reason": "legacy grant"
            }
        });
        contract
            .platform
            .storage_set(&format!("groups/legacy/proposals/{proposal_id}"), &stored)
            .unwrap();

        vote_at(
            &mut contract,
            &charlie,
            "legacy",
            &proposal_id,
            TEST_BASE_TIMESTAMP,
        )
        .unwrap();
        assert_eq!(
            proposal_of(&contract, "legacy", &proposal_id)["status"],
            json!("executed")
        );
        assert_eq!(
            grant_string(&contract, "legacy", &bob).as_deref(),
            Some("2:0")
        );
        assert!(has_moderate(&contract, "legacy", &bob));
    }

    #[test]
    fn expiry_is_stored_and_then_stops_granting() {
        let (mut contract, alice, bob, charlie) = setup("exp_ok");
        let expiry = TEST_BASE_TIMESTAMP + 30 * DAY_NS;
        let proposal_id = propose(
            &mut contract,
            &alice,
            "exp_ok",
            changes(&bob, "exp_ok", Some(json!(expiry.to_string()))),
        )
        .unwrap();

        let created = event_data("proposal_created").unwrap();
        let voting_deadline = (TEST_BASE_TIMESTAMP + DEFAULT_VOTING_PERIOD).to_string();
        assert_eq!(created["expires_at"], json!(voting_deadline));
        assert_eq!(
            created["value"]["data"]["PathPermissionGrant"]["expires_at"],
            json!(expiry.to_string())
        );

        vote_at(
            &mut contract,
            &charlie,
            "exp_ok",
            &proposal_id,
            TEST_BASE_TIMESTAMP,
        )
        .unwrap();
        assert_eq!(
            proposal_of(&contract, "exp_ok", &proposal_id)["status"],
            json!("executed")
        );
        assert_eq!(
            grant_string(&contract, "exp_ok", &bob).as_deref(),
            Some(format!("2:{expiry}").as_str())
        );
        assert!(has_moderate(&contract, "exp_ok", &bob));
        let granted = event_data("path_permission_granted").unwrap();
        assert_eq!(granted["expires_at"], json!(expiry.to_string()));

        let mut later = get_context(alice.clone());
        later.block_timestamp(expiry + 1);
        testing_env!(later.build());
        assert!(!has_moderate(&contract, "exp_ok", &bob));
    }

    #[test]
    fn omitted_zero_and_number_zero_stay_permanent() {
        let (mut contract, alice, bob, charlie) = setup("exp_perm");
        let proposal_id = propose(
            &mut contract,
            &alice,
            "exp_perm",
            changes(&bob, "exp_perm", Some(json!(0))),
        )
        .unwrap();
        let data = &proposal_of(&contract, "exp_perm", &proposal_id)["data"]["PathPermissionGrant"];
        assert!(data.get("expires_at").is_none());
        let created = event_data("proposal_created").unwrap();
        assert!(
            created["value"]["data"]["PathPermissionGrant"]
                .get("expires_at")
                .is_none()
        );
        assert_eq!(
            created["expires_at"],
            json!((TEST_BASE_TIMESTAMP + DEFAULT_VOTING_PERIOD).to_string())
        );

        vote_at(
            &mut contract,
            &charlie,
            "exp_perm",
            &proposal_id,
            TEST_BASE_TIMESTAMP,
        )
        .unwrap();
        assert!(
            event_data("path_permission_granted")
                .unwrap()
                .get("expires_at")
                .is_none()
        );
        assert_eq!(
            grant_string(&contract, "exp_perm", &bob).as_deref(),
            Some("2:0")
        );

        let mut later = get_context(alice);
        later.block_timestamp(TEST_BASE_TIMESTAMP + 30 * DAY_NS);
        testing_env!(later.build());
        assert!(has_moderate(&contract, "exp_perm", &bob));
    }

    #[test]
    fn past_and_malformed_expiry_are_rejected_at_creation() {
        let (mut contract, alice, bob, _) = setup("exp_bad");
        let past = propose(
            &mut contract,
            &alice,
            "exp_bad",
            changes(
                &bob,
                "exp_bad",
                Some(json!(TEST_BASE_TIMESTAMP.to_string())),
            ),
        );
        assert!(
            past.unwrap_err().to_string().contains("future timestamp"),
            "a timestamp equal to the block is not in the future"
        );

        let negative = propose(
            &mut contract,
            &alice,
            "exp_bad",
            changes(&bob, "exp_bad", Some(json!("-1"))),
        );
        assert!(negative.unwrap_err().to_string().contains("non-negative"));

        let garbage = propose(
            &mut contract,
            &alice,
            "exp_bad",
            changes(&bob, "exp_bad", Some(json!("nope"))),
        );
        assert!(garbage.unwrap_err().to_string().contains("non-negative"));

        let fraction = propose(
            &mut contract,
            &alice,
            "exp_bad",
            changes(&bob, "exp_bad", Some(json!(1.5))),
        );
        assert!(fraction.unwrap_err().to_string().contains("non-negative"));

        let as_number = propose(
            &mut contract,
            &alice,
            "exp_bad",
            changes(&bob, "exp_bad", Some(json!(TEST_BASE_TIMESTAMP + DAY_NS))),
        )
        .unwrap();
        assert_eq!(
            proposal_of(&contract, "exp_bad", &as_number)["data"]["PathPermissionGrant"]["expires_at"],
            json!((TEST_BASE_TIMESTAMP + DAY_NS).to_string()),
            "a JSON number is stored as a decimal string"
        );
    }

    #[test]
    fn expiry_that_passes_before_the_deciding_vote_skips() {
        let (mut contract, alice, bob, charlie) = setup("exp_skip");
        let expiry = TEST_BASE_TIMESTAMP + DAY_NS;
        let proposal_id = propose(
            &mut contract,
            &alice,
            "exp_skip",
            changes(&bob, "exp_skip", Some(json!(expiry.to_string()))),
        )
        .unwrap();

        let voted = vote_at(
            &mut contract,
            &charlie,
            "exp_skip",
            &proposal_id,
            TEST_BASE_TIMESTAMP + 2 * DAY_NS,
        );
        assert!(voted.is_ok(), "the deciding vote must succeed: {voted:?}");
        assert_eq!(
            proposal_of(&contract, "exp_skip", &proposal_id)["status"],
            json!("executed_skipped")
        );
        assert!(grant_string(&contract, "exp_skip", &bob).is_none());
        assert!(!has_moderate(&contract, "exp_skip", &bob));
        assert!(event_data("path_permission_granted").is_none());
        assert_eq!(
            event_data("proposal_status_updated").unwrap()["status"],
            json!("executed_skipped")
        );
    }

    #[test]
    fn permission_grant_api_accepts_expires_at_decimal_string() {
        let owner = test_account(0);
        let grantee = test_account(1);
        testing_env!(get_context_with_deposit(owner.clone(), test_deposits::ten_near()).build());
        let mut contract = init_live_contract();
        contract
            .execute_admin(set_request(
                json!({"storage/deposit": {"amount": "1000000000000000000000000"}}),
            ))
            .unwrap();

        let expires = TEST_BASE_TIMESTAMP + 3_600_000_000_000;
        let path = format!("{owner}/notes");
        contract
            .execute_admin(set_request(json!({
                "permission/grant": {
                    "grantee": grantee.to_string(),
                    "path": path,
                    "level": 1,
                    "expires_at": expires.to_string()
                }
            })))
            .unwrap();

        let key = format!("{owner}/permissions/{grantee}/notes");
        assert_eq!(
            contract.platform.storage_get_string(&key).as_deref(),
            Some(format!("1:{expires}").as_str())
        );

        let rejected = contract.execute_admin(set_request(json!({
            "permission/grant": {
                "grantee": grantee.to_string(),
                "path": format!("{owner}/other"),
                "level": 1,
                "expires_at": "-5"
            }
        })));
        assert!(rejected.is_err());
    }
}
