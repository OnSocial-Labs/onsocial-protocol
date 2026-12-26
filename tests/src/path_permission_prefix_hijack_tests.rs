//! Sandbox regression tests for NEAR audit F1 (cross-group prefix hijack)
//! and F10 (`"post"` vs `"post/"` trailing-slash revoke mismatch).
//!
//! Run with:
//!   cargo test -p onsocial-integration-tests path_permission_prefix_hijack -- --test-threads=1

use near_workspaces::types::NearToken;
use near_workspaces::{Account, Contract};
use serde_json::json;
use std::path::Path;

const ONE_NEAR: NearToken = NearToken::from_near(1);
const TEN_NEAR: NearToken = NearToken::from_near(10);

const WRITE: u8 = 1;
const MODERATE: u8 = 2;

fn load_core_onsocial_wasm() -> anyhow::Result<Vec<u8>> {
    let paths = [
        "../target/near/core_onsocial/core_onsocial.wasm",
        "target/near/core_onsocial/core_onsocial.wasm",
        "/code/target/near/core_onsocial/core_onsocial.wasm",
        "target/wasm32-unknown-unknown/release/core_onsocial.wasm",
        "../target/wasm32-unknown-unknown/release/core_onsocial.wasm",
    ];

    for path in paths {
        if let Ok(wasm) = std::fs::read(Path::new(path)) {
            return Ok(wasm);
        }
    }

    Err(anyhow::anyhow!(
        "Could not find core_onsocial.wasm. Build it first with: make build-contract-core-onsocial"
    ))
}

async fn deploy_core_onsocial(
    worker: &near_workspaces::Worker<near_workspaces::network::Sandbox>,
) -> anyhow::Result<Contract> {
    let wasm = load_core_onsocial_wasm()?;
    let contract = worker.dev_deploy(&wasm).await?;

    contract
        .call("new")
        .args_json(json!({}))
        .transact()
        .await?
        .into_result()?;
    contract
        .call("activate_contract")
        .deposit(NearToken::from_yoctonear(1))
        .transact()
        .await?
        .into_result()?;

    Ok(contract)
}

async fn create_user(root: &Account, name: &str, balance: NearToken) -> anyhow::Result<Account> {
    Ok(root
        .create_subaccount(name)
        .initial_balance(balance)
        .transact()
        .await?
        .into_result()?)
}

async fn create_group(
    contract: &Contract,
    owner: &Account,
    group_id: &str,
    member_driven: bool,
) -> anyhow::Result<()> {
    let res = owner
        .call(contract.id(), "execute")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "create_group",
                    "group_id": group_id,
                    "config": {
                        "is_private": member_driven,
                        "member_driven": member_driven
                    }
                }
            }
        }))
        .deposit(ONE_NEAR)
        .gas(near_workspaces::types::Gas::from_tgas(140))
        .transact()
        .await?;
    assert!(
        res.is_success(),
        "create_group {group_id} should succeed: {:?}",
        res.failures()
    );
    Ok(())
}

async fn add_member(
    contract: &Contract,
    owner: &Account,
    group_id: &str,
    member: &Account,
) -> anyhow::Result<()> {
    let res = owner
        .call(contract.id(), "execute")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "add_group_member",
                    "group_id": group_id,
                    "member_id": member.id()
                }
            }
        }))
        .deposit(ONE_NEAR)
        .gas(near_workspaces::types::Gas::from_tgas(120))
        .transact()
        .await?;
    assert!(
        res.is_success(),
        "add_group_member should succeed: {:?}",
        res.failures()
    );
    Ok(())
}

async fn invite_member(
    contract: &Contract,
    owner: &Account,
    group_id: &str,
    member: &Account,
    extra_yes_voter: Option<&Account>,
) -> anyhow::Result<()> {
    let res = owner
        .call(contract.id(), "execute")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "create_proposal",
                    "group_id": group_id,
                    "proposal_type": "member_invite",
                    "changes": { "target_user": member.id().to_string() },
                    "auto_vote": null
                }
            }
        }))
        .deposit(ONE_NEAR)
        .gas(near_workspaces::types::Gas::from_tgas(180))
        .transact()
        .await?;
    assert!(
        res.is_success(),
        "member_invite should succeed: {:?}",
        res.failures()
    );
    if let Some(voter) = extra_yes_voter {
        let proposal_id: String = res.json()?;
        let vote = voter
            .call(contract.id(), "execute")
            .args_json(json!({
                "request": {
                    "action": {
                        "type": "vote_on_proposal",
                        "group_id": group_id,
                        "proposal_id": proposal_id,
                        "approve": true
                    }
                }
            }))
            .deposit(ONE_NEAR)
            .gas(near_workspaces::types::Gas::from_tgas(160))
            .transact()
            .await?;
        assert!(
            vote.is_success(),
            "member_invite vote should succeed: {:?}",
            vote.failures()
        );
    }
    Ok(())
}

async fn set_permission(
    contract: &Contract,
    caller: &Account,
    grantee: &Account,
    path: &str,
    level: u8,
) -> anyhow::Result<near_workspaces::result::ExecutionFinalResult> {
    Ok(caller
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "set_permission",
                    "grantee": grantee.id(),
                    "path": path,
                    "level": level,
                    "expires_at": null
                }
            }
        }))
        .deposit(NearToken::from_yoctonear(1))
        .gas(near_workspaces::types::Gas::from_tgas(100))
        .transact()
        .await?)
}

async fn has_permission(
    contract: &Contract,
    owner: &Account,
    grantee: &Account,
    path: &str,
    level: u8,
) -> anyhow::Result<bool> {
    Ok(contract
        .view("has_permission")
        .args_json(json!({
            "owner": owner.id(),
            "grantee": grantee.id(),
            "path": path,
            "level": level
        }))
        .await?
        .json()?)
}

async fn create_path_proposal(
    contract: &Contract,
    proposer: &Account,
    group_id: &str,
    proposal_type: &str,
    changes: serde_json::Value,
) -> anyhow::Result<near_workspaces::result::ExecutionFinalResult> {
    Ok(proposer
        .call(contract.id(), "execute")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "create_proposal",
                    "group_id": group_id,
                    "proposal_type": proposal_type,
                    "changes": changes,
                    "auto_vote": null
                }
            }
        }))
        .deposit(ONE_NEAR)
        .gas(near_workspaces::types::Gas::from_tgas(180))
        .transact()
        .await?)
}

#[tokio::test]
async fn test_path_permission_prefix_hijack_grant_and_revoke_rejected() -> anyhow::Result<()> {
    let worker = near_workspaces::sandbox().await?;
    let root = worker.root_account()?;
    let contract = deploy_core_onsocial(&worker).await?;

    let alice = create_user(&root, "alice", TEN_NEAR).await?;
    let bob = create_user(&root, "bob", TEN_NEAR).await?;
    let dave = create_user(&root, "dave", TEN_NEAR).await?;
    let victim = create_user(&root, "victim", TEN_NEAR).await?;

    create_group(&contract, &alice, "dev", true).await?;
    invite_member(&contract, &alice, "dev", &bob, None).await?;

    create_group(&contract, &dave, "devs", false).await?;
    add_member(&contract, &dave, "devs", &victim).await?;

    let grant_mod =
        set_permission(&contract, &dave, &victim, "groups/devs/content", MODERATE).await?;
    assert!(
        grant_mod.is_success(),
        "victim group grant should succeed: {:?}",
        grant_mod.failures()
    );
    assert!(
        has_permission(&contract, &dave, &victim, "groups/devs/content", MODERATE).await?,
        "victim should hold MODERATE before hijack attempts"
    );

    for path in ["groups/devs", "groups/devs/content"] {
        let grant = create_path_proposal(
            &contract,
            &alice,
            "dev",
            "path_permission_grant",
            json!({
                "target_user": victim.id().to_string(),
                "path": path,
                "level": WRITE,
                "reason": "prefix hijack grant"
            }),
        )
        .await?;
        assert!(
            grant.is_failure(),
            "group 'dev' must reject PathPermissionGrant on {path}"
        );

        let revoke = create_path_proposal(
            &contract,
            &alice,
            "dev",
            "path_permission_revoke",
            json!({
                "target_user": victim.id().to_string(),
                "path": path,
                "reason": "prefix hijack revoke"
            }),
        )
        .await?;
        assert!(
            revoke.is_failure(),
            "group 'dev' must reject PathPermissionRevoke on {path}"
        );
    }

    assert!(
        has_permission(&contract, &dave, &victim, "groups/devs/content", MODERATE).await?,
        "victim-group permission must survive rejected prefix proposals"
    );
    Ok(())
}

#[tokio::test]
async fn test_path_permission_same_group_grant_and_revoke() -> anyhow::Result<()> {
    let worker = near_workspaces::sandbox().await?;
    let root = worker.root_account()?;
    let contract = deploy_core_onsocial(&worker).await?;

    let alice = create_user(&root, "alice", TEN_NEAR).await?;
    let bob = create_user(&root, "bob", TEN_NEAR).await?;
    let charlie = create_user(&root, "charlie", TEN_NEAR).await?;

    create_group(&contract, &alice, "dev", true).await?;
    invite_member(&contract, &alice, "dev", &bob, None).await?;
    invite_member(&contract, &alice, "dev", &charlie, Some(&bob)).await?;

    let grant = create_path_proposal(
        &contract,
        &alice,
        "dev",
        "path_permission_grant",
        json!({
            "target_user": bob.id().to_string(),
            "path": "groups/dev/docs",
            "level": MODERATE,
            "reason": "same-group grant"
        }),
    )
    .await?;
    assert!(
        grant.is_success(),
        "same-group grant proposal should succeed: {:?}",
        grant.failures()
    );
    let grant_id: String = grant.json()?;

    let vote = charlie
        .call(contract.id(), "execute")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "vote_on_proposal",
                    "group_id": "dev",
                    "proposal_id": grant_id,
                    "approve": true
                }
            }
        }))
        .deposit(ONE_NEAR)
        .gas(near_workspaces::types::Gas::from_tgas(160))
        .transact()
        .await?;
    assert!(
        vote.is_success(),
        "grant vote should succeed: {:?}",
        vote.failures()
    );
    assert!(
        has_permission(&contract, &alice, &bob, "groups/dev/docs", MODERATE).await?,
        "same-group grant must apply"
    );

    let revoke = create_path_proposal(
        &contract,
        &alice,
        "dev",
        "path_permission_revoke",
        json!({
            "target_user": bob.id().to_string(),
            "path": "groups/dev/docs",
            "reason": "same-group revoke"
        }),
    )
    .await?;
    assert!(
        revoke.is_success(),
        "same-group revoke proposal should succeed: {:?}",
        revoke.failures()
    );
    let revoke_id: String = revoke.json()?;

    let vote = charlie
        .call(contract.id(), "execute")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "vote_on_proposal",
                    "group_id": "dev",
                    "proposal_id": revoke_id,
                    "approve": true
                }
            }
        }))
        .deposit(ONE_NEAR)
        .gas(near_workspaces::types::Gas::from_tgas(160))
        .transact()
        .await?;
    assert!(
        vote.is_success(),
        "revoke vote should succeed: {:?}",
        vote.failures()
    );
    assert!(
        !has_permission(&contract, &alice, &bob, "groups/dev/docs", MODERATE).await?,
        "same-group revoke must remove the grant"
    );
    Ok(())
}

#[tokio::test]
async fn test_path_permission_trailing_slash_revoke_parity() -> anyhow::Result<()> {
    let worker = near_workspaces::sandbox().await?;
    let root = worker.root_account()?;
    let contract = deploy_core_onsocial(&worker).await?;

    let alice = create_user(&root, "alice", TEN_NEAR).await?;
    let bob = create_user(&root, "bob", TEN_NEAR).await?;

    create_group(&contract, &alice, "slashgrp", false).await?;
    add_member(&contract, &alice, "slashgrp", &bob).await?;

    let grant = set_permission(&contract, &alice, &bob, "groups/slashgrp/post", WRITE).await?;
    assert!(
        grant.is_success(),
        "grant on post should succeed: {:?}",
        grant.failures()
    );
    assert!(
        has_permission(&contract, &alice, &bob, "groups/slashgrp/post", WRITE).await?,
        "grant on post must apply"
    );

    let revoke = set_permission(&contract, &alice, &bob, "groups/slashgrp/post/", 0).await?;
    assert!(
        revoke.is_success(),
        "revoke on post/ should succeed: {:?}",
        revoke.failures()
    );
    assert!(
        !has_permission(&contract, &alice, &bob, "groups/slashgrp/post", WRITE).await?,
        "revoke of post/ must clear a grant stored at post"
    );

    let grant_slash =
        set_permission(&contract, &alice, &bob, "groups/slashgrp/post/", WRITE).await?;
    assert!(
        grant_slash.is_success(),
        "grant on post/ should succeed: {:?}",
        grant_slash.failures()
    );
    let revoke_plain = set_permission(&contract, &alice, &bob, "groups/slashgrp/post", 0).await?;
    assert!(
        revoke_plain.is_success(),
        "revoke on post should succeed: {:?}",
        revoke_plain.failures()
    );
    assert!(
        !has_permission(&contract, &alice, &bob, "groups/slashgrp/post", WRITE).await?,
        "revoke of post must clear a grant stored at post/"
    );
    Ok(())
}

#[tokio::test]
async fn test_personal_account_grant_and_revoke_non_regression() -> anyhow::Result<()> {
    let worker = near_workspaces::sandbox().await?;
    let root = worker.root_account()?;
    let contract = deploy_core_onsocial(&worker).await?;

    let alice = create_user(&root, "alice", TEN_NEAR).await?;
    let bob = create_user(&root, "bob", TEN_NEAR).await?;

    let deposit = alice
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": { "type": "set", "data": { "storage/deposit": { "amount": ONE_NEAR.as_yoctonear().to_string() } } },
                "options": null
            }
        }))
        .deposit(ONE_NEAR)
        .gas(near_workspaces::types::Gas::from_tgas(80))
        .transact()
        .await?;
    assert!(
        deposit.is_success(),
        "storage deposit should succeed: {:?}",
        deposit.failures()
    );

    let path = format!("{}/notes", alice.id());
    let grant = set_permission(&contract, &alice, &bob, &path, WRITE).await?;
    assert!(
        grant.is_success(),
        "personal-account grant should succeed: {:?}",
        grant.failures()
    );
    assert!(
        has_permission(&contract, &alice, &bob, &path, WRITE).await?,
        "personal-account grant must apply"
    );

    let revoke = set_permission(&contract, &alice, &bob, &path, 0).await?;
    assert!(
        revoke.is_success(),
        "personal-account revoke should succeed: {:?}",
        revoke.failures()
    );
    assert!(
        !has_permission(&contract, &alice, &bob, &path, WRITE).await?,
        "personal-account revoke must apply"
    );
    Ok(())
}
