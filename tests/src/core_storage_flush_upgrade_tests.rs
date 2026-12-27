//! Sandbox coverage for core-onsocial findings f and h.
//!
//! f: `key_index` / `user_storage` writes must be flushed before storage accounting.
//! h: contract upgrades require exactly 1 yoctoNEAR.

use anyhow::Result;
use near_workspaces::types::{Gas, NearToken};
use serde_json::json;

use crate::utils::{get_wasm_path, setup_sandbox};

const ONE_YOCTO: NearToken = NearToken::from_yoctonear(1);

async fn deploy_live_core(
    worker: &near_workspaces::Worker<near_workspaces::network::Sandbox>,
) -> Result<near_workspaces::Contract> {
    let wasm_path = get_wasm_path("core-onsocial");
    let wasm = std::fs::read(&wasm_path)?;
    let contract = worker.dev_deploy(&wasm).await?;
    contract
        .call("new")
        .args_json(json!({}))
        .transact()
        .await?
        .into_result()?;
    contract
        .call("activate_contract")
        .deposit(ONE_YOCTO)
        .transact()
        .await?
        .into_result()?;
    Ok(contract)
}

async fn used_bytes(contract: &near_workspaces::Contract, account_id: &str) -> Result<u64> {
    let storage: Option<serde_json::Value> = contract
        .view("get_storage_balance")
        .args_json(json!({ "account_id": account_id }))
        .await?
        .json()?;
    Ok(storage
        .as_ref()
        .and_then(|s| s.get("used_bytes"))
        .and_then(|v| v.as_u64())
        .unwrap_or(0))
}

fn failure_text(result: &near_workspaces::result::ExecutionFinalResult) -> String {
    format!("{result:?}")
}

#[tokio::test]
async fn fh_sandbox_write_charges_key_index_and_user_storage() -> Result<()> {
    let worker = setup_sandbox().await?;
    let contract = deploy_live_core(&worker).await?;
    let alice = worker.dev_create_account().await?;

    alice
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": { "type": "set", "data": {
                    "storage/deposit": { "amount": NearToken::from_near(2).as_yoctonear().to_string() }
                }}
            }
        }))
        .deposit(NearToken::from_near(2))
        .gas(Gas::from_tgas(50))
        .transact()
        .await?
        .into_result()?;

    alice
        .call(contract.id(), "execute")
        .args_json(json!({
            "request": {
                "action": { "type": "set", "data": { "profile/name": "Alice" } }
            }
        }))
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(50))
        .transact()
        .await?
        .into_result()?;

    let used = used_bytes(&contract, alice.id().as_str()).await?;
    assert!(
        used >= 200,
        "sandbox write under-charged key_index/user_storage: used_bytes={used}"
    );
    Ok(())
}

#[tokio::test]
async fn fh_sandbox_tip_charges_recipient_user_storage() -> Result<()> {
    let worker = setup_sandbox().await?;
    let contract = deploy_live_core(&worker).await?;
    let alice = worker.dev_create_account().await?;
    let bob = worker.dev_create_account().await?;

    alice
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": { "type": "set", "data": {
                    "storage/deposit": { "amount": NearToken::from_near(3).as_yoctonear().to_string() }
                }}
            }
        }))
        .deposit(NearToken::from_near(3))
        .gas(Gas::from_tgas(50))
        .transact()
        .await?
        .into_result()?;

    let before = used_bytes(&contract, alice.id().as_str()).await?;

    alice
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": { "type": "set", "data": {
                    "storage/tip": {
                        "target_id": bob.id().to_string(),
                        "amount": NearToken::from_near(1).as_yoctonear().to_string()
                    }
                }}
            }
        }))
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(50))
        .transact()
        .await?
        .into_result()?;

    let after = used_bytes(&contract, alice.id().as_str()).await?;
    assert!(
        after > before,
        "sandbox tip must charge recipient user_storage: before={before} after={after}"
    );
    Ok(())
}

#[tokio::test]
async fn fh_sandbox_update_contract_rejects_zero_yocto() -> Result<()> {
    let worker = setup_sandbox().await?;
    let wasm_path = get_wasm_path("core-onsocial");
    let wasm = std::fs::read(&wasm_path)?;
    let contract = worker.dev_deploy(&wasm).await?;
    contract
        .call("new")
        .args_json(json!({}))
        .transact()
        .await?
        .into_result()?;
    contract
        .call("activate_contract")
        .deposit(ONE_YOCTO)
        .transact()
        .await?
        .into_result()?;

    // `new` is signed by the contract account, which becomes manager.
    let result = contract
        .as_account()
        .call(contract.id(), "update_contract")
        .args(wasm)
        .gas(Gas::from_tgas(300))
        .transact()
        .await?;

    assert!(
        result.is_failure(),
        "0 yoctoNEAR update_contract must fail, got success"
    );
    let err = failure_text(&result);
    assert!(
        err.contains("yocto") || err.contains("deposit") || err.contains("payable"),
        "0 yoctoNEAR update_contract should fail the deposit gate, got: {err}"
    );
    Ok(())
}

#[tokio::test]
async fn fh_sandbox_update_contract_from_hash_rejects_zero_yocto() -> Result<()> {
    let worker = setup_sandbox().await?;
    let contract = deploy_live_core(&worker).await?;
    let dummy_hash = "11111111111111111111111111111111";

    let result = contract
        .as_account()
        .call(contract.id(), "update_contract_from_hash")
        .args_json(json!({ "code_hash": dummy_hash }))
        .gas(Gas::from_tgas(300))
        .transact()
        .await?;

    assert!(
        result.is_failure(),
        "0 yoctoNEAR update_contract_from_hash must fail, got success"
    );
    let err = failure_text(&result);
    assert!(
        err.contains("yocto") || err.contains("deposit") || err.contains("1 yoctoNEAR"),
        "0 yoctoNEAR update_contract_from_hash should fail the deposit gate, got: {err}"
    );
    Ok(())
}

#[tokio::test]
async fn fh_sandbox_update_contract_accepts_one_yocto() -> Result<()> {
    let worker = setup_sandbox().await?;
    let wasm_path = get_wasm_path("core-onsocial");
    let wasm = std::fs::read(&wasm_path)?;
    let contract = worker.dev_deploy(&wasm).await?;
    contract
        .call("new")
        .args_json(json!({}))
        .transact()
        .await?
        .into_result()?;
    contract
        .call("activate_contract")
        .deposit(ONE_YOCTO)
        .transact()
        .await?
        .into_result()?;

    let result = contract
        .as_account()
        .call(contract.id(), "update_contract")
        .args(wasm)
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(300))
        .transact()
        .await?;

    result.into_result()?;
    let version: String = contract.view("get_version").await?.json()?;
    assert!(
        !version.is_empty(),
        "contract should remain callable after upgrade"
    );
    Ok(())
}

#[tokio::test]
async fn fh_sandbox_grant_bills_and_refunds_key_index() -> Result<()> {
    let worker = setup_sandbox().await?;
    let contract = deploy_live_core(&worker).await?;
    let alice = worker.dev_create_account().await?;
    let bob = worker.dev_create_account().await?;

    alice
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": { "type": "set", "data": {
                    "storage/deposit": { "amount": NearToken::from_near(2).as_yoctonear().to_string() }
                }}
            }
        }))
        .deposit(NearToken::from_near(2))
        .gas(Gas::from_tgas(50))
        .transact()
        .await?
        .into_result()?;

    let before = used_bytes(&contract, alice.id().as_str()).await?;
    alice
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "set_permission",
                    "grantee": bob.id().to_string(),
                    "path": format!("{}/notes/", alice.id()),
                    "level": 1
                }
            }
        }))
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(50))
        .transact()
        .await?
        .into_result()?;
    let after_grant = used_bytes(&contract, alice.id().as_str()).await?;
    assert!(
        after_grant.saturating_sub(before) >= 180,
        "sandbox grant under-charged key_index: before={before} after={after_grant}"
    );

    alice
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "set_permission",
                    "grantee": bob.id().to_string(),
                    "path": format!("{}/notes/", alice.id()),
                    "level": 0
                }
            }
        }))
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(50))
        .transact()
        .await?
        .into_result()?;
    let after_revoke = used_bytes(&contract, alice.id().as_str()).await?;
    assert!(
        after_revoke < after_grant,
        "sandbox grant revoke must refund key_index: after_grant={after_grant} after_revoke={after_revoke}"
    );
    Ok(())
}

#[tokio::test]
async fn fh_sandbox_delete_refunds_key_index() -> Result<()> {
    let worker = setup_sandbox().await?;
    let contract = deploy_live_core(&worker).await?;
    let alice = worker.dev_create_account().await?;

    alice
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": { "type": "set", "data": {
                    "storage/deposit": { "amount": NearToken::from_near(2).as_yoctonear().to_string() }
                }}
            }
        }))
        .deposit(NearToken::from_near(2))
        .gas(Gas::from_tgas(50))
        .transact()
        .await?
        .into_result()?;

    alice
        .call(contract.id(), "execute")
        .args_json(json!({
            "request": { "action": { "type": "set", "data": { "profile/name": "Alice" } } }
        }))
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(50))
        .transact()
        .await?
        .into_result()?;
    let after_write = used_bytes(&contract, alice.id().as_str()).await?;

    alice
        .call(contract.id(), "execute")
        .args_json(json!({
            "request": { "action": { "type": "set", "data": { "profile/name": null } } }
        }))
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(50))
        .transact()
        .await?
        .into_result()?;
    let after_delete = used_bytes(&contract, alice.id().as_str()).await?;
    assert!(
        after_delete < after_write,
        "sandbox delete must refund key_index: after_write={after_write} after_delete={after_delete}"
    );
    Ok(())
}

#[tokio::test]
async fn fh_sandbox_update_contract_rejects_non_manager_one_yocto() -> Result<()> {
    let worker = setup_sandbox().await?;
    let wasm_path = get_wasm_path("core-onsocial");
    let wasm = std::fs::read(&wasm_path)?;
    let contract = deploy_live_core(&worker).await?;
    let stranger = worker.dev_create_account().await?;

    let result = stranger
        .call(contract.id(), "update_contract")
        .args(wasm)
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(300))
        .transact()
        .await?;
    assert!(
        result.is_failure(),
        "non-manager 1 yocto update_contract must fail"
    );
    let err = failure_text(&result);
    assert!(
        err.contains("manager") || err.contains("Unauthorized") || err.contains("manager_operation"),
        "non-manager update_contract should fail manager check, got: {err}"
    );

    let hash_result = stranger
        .call(contract.id(), "update_contract_from_hash")
        .args_json(json!({ "code_hash": "11111111111111111111111111111111" }))
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(300))
        .transact()
        .await?;
    assert!(
        hash_result.is_failure(),
        "non-manager 1 yocto update_contract_from_hash must fail"
    );
    let hash_err = failure_text(&hash_result);
    assert!(
        hash_err.contains("manager")
            || hash_err.contains("Unauthorized")
            || hash_err.contains("manager_operation"),
        "non-manager update_contract_from_hash should fail manager check, got: {hash_err}"
    );
    Ok(())
}
