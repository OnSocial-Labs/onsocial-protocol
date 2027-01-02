//! Sandbox coverage for the core-onsocial Groups pre-mainnet audit fixes.

use anyhow::{anyhow, Result};
use near_workspaces::types::{Gas, NearToken};
use near_workspaces::{Account, Contract};
use serde_json::json;

use crate::utils::setup_sandbox;

const ONE_YOCTO: NearToken = NearToken::from_yoctonear(1);
const TEN_NEAR: NearToken = NearToken::from_near(10);

fn cargo_wasm_path() -> String {
    if let Ok(path) = std::env::var("CORE_ONSOCIAL_WASM") {
        if !path.is_empty() {
            return path;
        }
    }
    let root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..");
    root.join("target/wasm32-unknown-unknown/release/core_onsocial.wasm")
        .to_string_lossy()
        .into_owned()
}

fn near_wasm_path() -> String {
    if let Ok(path) = std::env::var("CORE_ONSOCIAL_NEAR_WASM") {
        if !path.is_empty() {
            return path;
        }
    }
    let root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..");
    root.join("target/near/core_onsocial/core_onsocial.wasm")
        .to_string_lossy()
        .into_owned()
}

async fn deploy(wasm: Vec<u8>) -> Result<(near_workspaces::Worker<near_workspaces::network::Sandbox>, Contract)> {
    let worker = setup_sandbox().await?;
    let contract = worker.dev_deploy(&wasm).await?;
    let init = contract.call("new").args_json(json!({})).transact().await?;
    if init.is_failure() {
        return Err(anyhow!("new failed: {init:?}"));
    }
    let activate = contract
        .call("activate_contract")
        .deposit(ONE_YOCTO)
        .transact()
        .await?;
    if activate.is_failure() {
        return Err(anyhow!("activate failed: {activate:?}"));
    }
    Ok((worker, contract))
}

async fn exec(account: &Account, contract: &Contract, action: serde_json::Value) -> Result<near_workspaces::result::ExecutionFinalResult> {
    Ok(account
        .call(contract.id(), "execute")
        .args_json(json!({ "request": { "action": action } }))
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(200))
        .transact()
        .await?)
}

async fn exec_admin(
    account: &Account,
    contract: &Contract,
    data: serde_json::Value,
    deposit: NearToken,
) -> Result<near_workspaces::result::ExecutionFinalResult> {
    Ok(account
        .call(contract.id(), "execute_admin")
        .args_json(json!({ "request": { "action": { "type": "set", "data": data } } }))
        .deposit(deposit)
        .gas(Gas::from_tgas(200))
        .transact()
        .await?)
}

async fn run_groups_audit(wasm: Vec<u8>) -> Result<()> {
    let (worker, contract) = deploy(wasm).await?;
    let owner = worker.dev_create_account().await?;
    let manager = worker.dev_create_account().await?;
    let member = worker.dev_create_account().await?;
    let target = worker.dev_create_account().await?;

    for account in [&owner, &manager, &member, &target] {
        let deposit = exec_admin(
            account,
            &contract,
            json!({ "storage/deposit": { "amount": TEN_NEAR.as_yoctonear().to_string() } }),
            TEN_NEAR,
        )
        .await?;
        if deposit.is_failure() {
            return Err(anyhow!("storage deposit failed: {deposit:?}"));
        }
    }

    let created = exec(
        &owner,
        &contract,
        json!({
            "type": "create_group",
            "group_id": "auditguild",
            "config": { "member_driven": false, "is_private": false }
        }),
    )
    .await?;
    if created.is_failure() {
        return Err(anyhow!("create_group failed: {created:?}"));
    }

    // F12: session key cannot add members on an owner-led group.
    let session_add = owner
        .call(contract.id(), "execute_session")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "add_group_member",
                    "group_id": "auditguild",
                    "member_id": member.id()
                }
            }
        }))
        .gas(Gas::from_tgas(200))
        .transact()
        .await?;
    if session_add.is_success() {
        return Err(anyhow!("F12: session add_group_member must fail"));
    }

    for account in [&manager, &member] {
        let joined = exec(
            account,
            &contract,
            json!({ "type": "join_group", "group_id": "auditguild" }),
        )
        .await?;
        if joined.is_failure() {
            return Err(anyhow!("join failed: {joined:?}"));
        }
    }

    // F7: grant MANAGE to manager, then manager cannot remove a peer manager.
    let grant_manager = owner
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "set_permission",
                    "grantee": manager.id(),
                    "path": "groups/auditguild",
                    "level": 3,
                    "expires_at": null
                }
            }
        }))
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(200))
        .transact()
        .await?;
    if grant_manager.is_failure() {
        return Err(anyhow!("grant manager failed: {grant_manager:?}"));
    }
    let grant_peer = owner
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "set_permission",
                    "grantee": member.id(),
                    "path": "groups/auditguild",
                    "level": 3,
                    "expires_at": null
                }
            }
        }))
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(200))
        .transact()
        .await?;
    if grant_peer.is_failure() {
        return Err(anyhow!("grant peer failed: {grant_peer:?}"));
    }
    let peer_remove = exec(
        &manager,
        &contract,
        json!({
            "type": "remove_group_member",
            "group_id": "auditguild",
            "member_id": member.id()
        }),
    )
    .await?;
    if peer_remove.is_success() {
        return Err(anyhow!("F7: manager must not remove a peer"));
    }

    // F9: author can delete own post after leaving.
    let posted = exec(
        &member,
        &contract,
        json!({
            "type": "set",
            "data": { "groups/auditguild/content/post/p1": { "text": "mine" } }
        }),
    )
    .await?;
    if posted.is_failure() {
        return Err(anyhow!("post failed: {posted:?}"));
    }
    let left = exec(
        &member,
        &contract,
        json!({ "type": "leave_group", "group_id": "auditguild" }),
    )
    .await?;
    if left.is_failure() {
        return Err(anyhow!("leave failed: {left:?}"));
    }
    let deleted = exec(
        &member,
        &contract,
        json!({
            "type": "set",
            "data": { "groups/auditguild/content/post/p1": null }
        }),
    )
    .await?;
    if deleted.is_failure() {
        return Err(anyhow!("F9: author delete after leave failed: {deleted:?}"));
    }

    // F13: transfer keeping old owner downgrades member level.
    let rejoined = exec(
        &member,
        &contract,
        json!({ "type": "join_group", "group_id": "auditguild" }),
    )
    .await?;
    if rejoined.is_failure() {
        return Err(anyhow!("rejoin failed: {rejoined:?}"));
    }
    let transfer = exec(
        &owner,
        &contract,
        json!({
            "type": "transfer_group_ownership",
            "group_id": "auditguild",
            "new_owner": member.id(),
            "remove_old_owner": false
        }),
    )
    .await?;
    if transfer.is_failure() {
        return Err(anyhow!("F13 transfer failed: {transfer:?}"));
    }
    let old_member: serde_json::Value = contract
        .view("get_member_data")
        .args_json(json!({ "group_id": "auditguild", "member_id": owner.id() }))
        .await?
        .json()?;
    if old_member.get("level").and_then(|v| v.as_u64()) == Some(255) {
        return Err(anyhow!("F13: old owner still has level 255: {old_member}"));
    }

    // F14: share is an offer until the target accepts.
    let pool = exec_admin(
        &owner,
        &contract,
        json!({
            "storage/shared_pool_deposit": {
                "pool_id": owner.id(),
                "amount": NearToken::from_near(2).as_yoctonear().to_string()
            }
        }),
        NearToken::from_near(2),
    )
    .await?;
    if pool.is_failure() {
        return Err(anyhow!("pool deposit failed: {pool:?}"));
    }
    let offer = exec_admin(
        &owner,
        &contract,
        json!({
            "storage/share_storage": {
                "target_id": target.id(),
                "max_bytes": 10_000
            }
        }),
        ONE_YOCTO,
    )
    .await?;
    if offer.is_failure() {
        return Err(anyhow!("F14 offer failed: {offer:?}"));
    }
    let before: serde_json::Value = contract
        .view("get_storage_balance")
        .args_json(json!({ "account_id": target.id() }))
        .await?
        .json()?;
    if before.get("shared_storage").is_some() && !before.get("shared_storage").unwrap().is_null() {
        return Err(anyhow!("F14: offer allocated storage before accept: {before}"));
    }
    let decline = exec_admin(
        &target,
        &contract,
        json!({ "storage/decline_shared_storage": { "pool_id": owner.id() } }),
        ONE_YOCTO,
    )
    .await?;
    if decline.is_failure() {
        return Err(anyhow!("F14 decline failed: {decline:?}"));
    }
    let declined: serde_json::Value = contract
        .view("get_storage_balance")
        .args_json(json!({ "account_id": target.id() }))
        .await?
        .json()?;
    if declined.get("shared_storage").is_some() && !declined.get("shared_storage").unwrap().is_null()
    {
        return Err(anyhow!("F14: decline allocated storage: {declined}"));
    }
    let reoffer = exec_admin(
        &owner,
        &contract,
        json!({
            "storage/share_storage": {
                "target_id": target.id(),
                "max_bytes": 10_000
            }
        }),
        ONE_YOCTO,
    )
    .await?;
    if reoffer.is_failure() {
        return Err(anyhow!("F14 reoffer after decline failed: {reoffer:?}"));
    }
    let withdraw = exec_admin(
        &owner,
        &contract,
        json!({ "storage/withdraw_shared_storage_offer": { "target_id": target.id() } }),
        ONE_YOCTO,
    )
    .await?;
    if withdraw.is_failure() {
        return Err(anyhow!("F14 withdraw failed: {withdraw:?}"));
    }
    let offer_again = exec_admin(
        &owner,
        &contract,
        json!({
            "storage/share_storage": {
                "target_id": target.id(),
                "max_bytes": 10_000
            }
        }),
        ONE_YOCTO,
    )
    .await?;
    if offer_again.is_failure() {
        return Err(anyhow!("F14 reoffer after withdraw failed: {offer_again:?}"));
    }
    let accept = exec_admin(
        &target,
        &contract,
        json!({ "storage/accept_shared_storage": { "pool_id": owner.id() } }),
        ONE_YOCTO,
    )
    .await?;
    if accept.is_failure() {
        return Err(anyhow!("F14 accept failed: {accept:?}"));
    }

    // F16: revoke succeeds and removes the grant.
    let grant = owner
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "set_permission",
                    "grantee": target.id(),
                    "path": format!("{}/notes/", owner.id()),
                    "level": 1,
                    "expires_at": null
                }
            }
        }))
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(200))
        .transact()
        .await?;
    if grant.is_failure() {
        return Err(anyhow!("grant failed: {grant:?}"));
    }
    let revoke = owner
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "set_permission",
                    "grantee": target.id(),
                    "path": format!("{}/notes/", owner.id()),
                    "level": 0,
                    "expires_at": null
                }
            }
        }))
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(200))
        .transact()
        .await?;
    if revoke.is_failure() {
        return Err(anyhow!("F16 revoke failed: {revoke:?}"));
    }
    let level: u8 = contract
        .view("get_permissions")
        .args_json(json!({
            "owner": owner.id(),
            "grantee": target.id(),
            "path": format!("{}/notes/", owner.id())
        }))
        .await?
        .json()?;
    if level != 0 {
        return Err(anyhow!("F16: grant still live after revoke"));
    }

    run_bounded_vote_gas(&worker, &contract).await?;

    Ok(())
}

async fn run_bounded_vote_gas(
    worker: &near_workspaces::Worker<near_workspaces::network::Sandbox>,
    contract: &Contract,
) -> Result<()> {
    const MEMBER_COUNT: usize = 120;
    let owner = worker.dev_create_account().await?;
    let deposit = exec_admin(
        &owner,
        contract,
        json!({ "storage/deposit": { "amount": TEN_NEAR.as_yoctonear().to_string() } }),
        TEN_NEAR,
    )
    .await?;
    if deposit.is_failure() {
        return Err(anyhow!("gas owner deposit failed: {deposit:?}"));
    }

    let created = exec(
        &owner,
        contract,
        json!({
            "type": "create_group",
            "group_id": "gasguild",
            "config": {
                "member_driven": true,
                "is_private": true,
                "voting_config": {
                    "participation_quorum_bps": 100,
                    "majority_threshold_bps": 5001,
                    "voting_period": "604800000000000"
                }
            }
        }),
    )
    .await?;
    if created.is_failure() {
        return Err(anyhow!("gas create_group failed: {created:?}"));
    }

    let mut members = Vec::with_capacity(MEMBER_COUNT);
    for _ in 0..MEMBER_COUNT {
        let account = worker.dev_create_account().await?;
        let funded = exec_admin(
            &account,
            contract,
            json!({ "storage/deposit": { "amount": TEN_NEAR.as_yoctonear().to_string() } }),
            TEN_NEAR,
        )
        .await?;
        if funded.is_failure() {
            return Err(anyhow!("gas member deposit failed: {funded:?}"));
        }
        let joined = exec(
            &account,
            contract,
            json!({ "type": "join_group", "group_id": "gasguild" }),
        )
        .await?;
        if joined.is_failure() {
            return Err(anyhow!("gas join failed: {joined:?}"));
        }
        let seq: u64 = contract
            .view("get_proposal_count")
            .args_json(json!({ "group_id": "gasguild" }))
            .await?
            .json()?;
        let join_proposal: serde_json::Value = contract
            .view("get_proposal_by_sequence")
            .args_json(json!({ "group_id": "gasguild", "sequence_number": seq }))
            .await?
            .json()?;
        let join_id = join_proposal
            .get("id")
            .and_then(|v| v.as_str())
            .ok_or_else(|| anyhow!("join proposal id missing: {join_proposal}"))?
            .to_string();
        let approved = exec(
            &owner,
            contract,
            json!({
                "type": "vote_on_proposal",
                "group_id": "gasguild",
                "proposal_id": join_id,
                "approve": true
            }),
        )
        .await?;
        if approved.is_failure() {
            return Err(anyhow!("gas join approve failed: {approved:?}"));
        }
        let member_data: serde_json::Value = contract
            .view("get_member_data")
            .args_json(json!({ "group_id": "gasguild", "member_id": account.id() }))
            .await?
            .json()?;
        if member_data.is_null() {
            // Quorum can need a second yes once the group is large.
            if let Some(helper) = members.last() {
                let second = exec(
                    helper,
                    contract,
                    json!({
                        "type": "vote_on_proposal",
                        "group_id": "gasguild",
                        "proposal_id": join_id,
                        "approve": true
                    }),
                )
                .await?;
                if second.is_failure() {
                    return Err(anyhow!("gas join second vote failed: {second:?}"));
                }
            }
        }
        members.push(account);
    }

    let raise_quorum = exec(
        &owner,
        contract,
        json!({
            "type": "create_proposal",
            "group_id": "gasguild",
            "proposal_type": "voting_config_change",
            "changes": { "participation_quorum_bps": 5100 },
            "auto_vote": true
        }),
    )
    .await?;
    if raise_quorum.is_failure() {
        return Err(anyhow!("raise quorum failed: {raise_quorum:?}"));
    }
    let raise_id = raise_quorum
        .json::<String>()
        .map_err(|err| anyhow!("raise quorum id missing: {err}"))?;
    let raise_vote = exec(
        &members[0],
        contract,
        json!({
            "type": "vote_on_proposal",
            "group_id": "gasguild",
            "proposal_id": raise_id,
            "approve": true
        }),
    )
    .await?;
    if raise_vote.is_failure() {
        return Err(anyhow!(
            "raise quorum vote failed: failures={:?} logs={:?}",
            raise_vote.failures(),
            raise_vote.logs()
        ));
    }
    let config_after: serde_json::Value = contract
        .view("get_group_config")
        .args_json(json!({ "group_id": "gasguild" }))
        .await?
        .json()?;
    if config_after
        .pointer("/voting_config/participation_quorum_bps")
        .and_then(|v| v.as_u64())
        != Some(5100)
    {
        return Err(anyhow!("quorum was not raised: {config_after}"));
    }

    let proposal = exec(
        &owner,
        contract,
        json!({
            "type": "create_proposal",
            "group_id": "gasguild",
            "proposal_type": "custom_proposal",
            "changes": { "title": "gas", "description": "bounded tally", "custom_data": {} },
            "auto_vote": false
        }),
    )
    .await?;
    if proposal.is_failure() {
        return Err(anyhow!("gas proposal failed: {proposal:?}"));
    }
    let proposal_id = proposal
        .json::<String>()
        .map_err(|err| anyhow!("gas proposal id missing: {err}"))?;
    if proposal_id.is_empty() {
        return Err(anyhow!("gas proposal id missing"));
    }

    let mut last_vote_gas = 0u64;
    // 120 members + owner = 121. Stay under the 51% quorum (62 votes).
    for member in members.iter().take(50) {
        let voted = exec(
            member,
            contract,
            json!({
                "type": "vote_on_proposal",
                "group_id": "gasguild",
                "proposal_id": proposal_id,
                "approve": true
            }),
        )
        .await?;
        if voted.is_failure() {
            return Err(anyhow!(
                "gas vote failed: failures={:?} logs={:?}",
                voted.failures(),
                voted.logs()
            ));
        }
        last_vote_gas = voted.total_gas_burnt.as_gas();
    }

    let removed = members[0].clone();
    let left = exec(
        &removed,
        contract,
        json!({ "type": "leave_group", "group_id": "gasguild" }),
    )
    .await?;
    if left.is_failure() {
        return Err(anyhow!("gas leave failed: {left:?}"));
    }

    let tally: serde_json::Value = contract
        .view("get_proposal_tally")
        .args_json(json!({ "group_id": "gasguild", "proposal_id": proposal_id }))
        .await?
        .json()?;
    if tally.get("voters").is_some() {
        return Err(anyhow!("tally still stores voters: {tally}"));
    }
    let yes_after_leave = tally.get("yes_votes").and_then(|v| v.as_u64()).unwrap_or(0);
    if yes_after_leave != 49 {
        return Err(anyhow!(
            "removed voter must drop from the tally, yes_votes={yes_after_leave} tally={tally}"
        ));
    }

    let mut execute_gas = 0u64;
    for member in members.iter().skip(50) {
        let voted = exec(
            member,
            contract,
            json!({
                "type": "vote_on_proposal",
                "group_id": "gasguild",
                "proposal_id": proposal_id,
                "approve": true
            }),
        )
        .await?;
        if voted.is_failure() {
            return Err(anyhow!("gas late vote failed: {voted:?}"));
        }
        last_vote_gas = voted.total_gas_burnt.as_gas();
        let status: serde_json::Value = contract
            .view("get_proposal")
            .args_json(json!({ "group_id": "gasguild", "proposal_id": proposal_id }))
            .await?
            .json()?;
        if status.get("status").and_then(|v| v.as_str()) == Some("executed") {
            execute_gas = voted.total_gas_burnt.as_gas();
            break;
        }
    }
    if execute_gas == 0 {
        return Err(anyhow!("proposal did not execute after bounded votes"));
    }

    eprintln!(
        "F5 gas: vote={} gas, execution vote={} gas, members={}",
        last_vote_gas, execute_gas, MEMBER_COUNT
    );
    Ok(())
}

#[tokio::test]
async fn g_sandbox_groups_audit_cargo_wasm() -> Result<()> {
    run_groups_audit(std::fs::read(cargo_wasm_path())?).await
}

#[tokio::test]
async fn g_sandbox_groups_audit_near_wasm() -> Result<()> {
    run_groups_audit(std::fs::read(near_wasm_path())?).await
}
