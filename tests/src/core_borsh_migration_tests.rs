//! Sandbox coverage for core-onsocial Step 2 and wNEAR platform-pool refunds.
//!
//! Step 2 upgrades from Step 1 STATE that already contains `key_index` entries.
//! `migrate()` must leave key_index lookups, pagination, V1 records, and the
//! hash-key count unchanged. No legacy migrator remains.

use anyhow::{anyhow, Result};
use near_workspaces::types::{Gas, NearToken};
use serde_json::json;

use crate::utils::{get_wasm_path, setup_sandbox};

const ONE_YOCTO: NearToken = NearToken::from_yoctonear(1);

fn workspace_root() -> std::path::PathBuf {
    std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..")
}

fn first_existing(candidates: &[std::path::PathBuf]) -> Option<String> {
    candidates
        .iter()
        .find(|path| path.exists())
        .map(|path| path.to_string_lossy().into_owned())
}

fn step1_wasm_path() -> Result<String> {
    if let Ok(path) = std::env::var("CORE_ONSOCIAL_OLD_WASM") {
        if !path.is_empty() {
            return Ok(path);
        }
    }
    let root = workspace_root();
    first_existing(&[
        root.join("target/core-onsocial-step1/core_onsocial.wasm"),
        root.join("target/wasm32-unknown-unknown/release/core_onsocial_step1.wasm"),
    ])
    .ok_or_else(|| {
        anyhow!(
            "Step 1 core-onsocial wasm not found; set CORE_ONSOCIAL_OLD_WASM or build into target/core-onsocial-step1/"
        )
    })
}

fn new_wasm_path() -> String {
    if let Ok(path) = std::env::var("CORE_ONSOCIAL_WASM") {
        if !path.is_empty() {
            return path;
        }
    }
    get_wasm_path("core-onsocial")
}

fn near_wasm_path() -> String {
    if let Ok(path) = std::env::var("CORE_ONSOCIAL_NEAR_WASM") {
        if !path.is_empty() {
            return path;
        }
    }
    let root = workspace_root();
    first_existing(&[
        root.join("target/near/core_onsocial/core_onsocial.wasm"),
        root.join("contracts/core-onsocial/target/near/core_onsocial/core_onsocial.wasm"),
    ])
    .unwrap_or_else(|| {
        root.join("target/near/core_onsocial/core_onsocial.wasm")
            .to_string_lossy()
            .into_owned()
    })
}

fn mock_wnear_wasm_path() -> Result<Vec<u8>> {
    if let Ok(path) = std::env::var("MOCK_WNEAR_WASM") {
        if !path.is_empty() {
            return Ok(std::fs::read(path)?);
        }
    }
    let root = workspace_root();
    let candidates = [
        root.join("target/wasm32-unknown-unknown/release/mock_wnear_sandbox.wasm"),
        root.join("tests/mock-wnear/target/wasm32-unknown-unknown/release/mock_wnear_sandbox.wasm"),
    ];
    for path in candidates {
        if path.exists() {
            return Ok(std::fs::read(path)?);
        }
    }
    Err(anyhow!(
        "MOCK_WNEAR_WASM or built mock_wnear_sandbox.wasm is required"
    ))
}

async fn deploy_live(
    worker: &near_workspaces::Worker<near_workspaces::network::Sandbox>,
    wasm: &[u8],
) -> Result<near_workspaces::Contract> {
    let contract = worker.dev_deploy(wasm).await?;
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

async fn view_keys(contract: &near_workspaces::Contract) -> Result<Vec<Vec<u8>>> {
    let state = contract.view_state().await?;
    Ok(state.into_keys().collect())
}

fn hash_key_count(keys: &[Vec<u8>]) -> usize {
    keys.iter()
        .filter(|key| {
            key.first() == Some(&0x05)
                || key.first() == Some(&0x10)
                || key.first() == Some(&0x11)
                || key.first() == Some(&0x13)
                || key.first() == Some(&0x14)
                || key.first() == Some(&0x20)
        })
        .count()
}

async fn seed_step1_state(
    contract: &near_workspaces::Contract,
    alice: &near_workspaces::Account,
) -> Result<()> {
    alice
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": { "type": "set", "data": {
                    "storage/deposit": { "amount": NearToken::from_near(10).as_yoctonear().to_string() }
                }}
            }
        }))
        .deposit(NearToken::from_near(10))
        .gas(Gas::from_tgas(50))
        .transact()
        .await?
        .into_result()?;
    alice
        .call(contract.id(), "execute")
        .args_json(json!({
            "request": {
                "action": { "type": "set", "data": {
                    "profile/name": "Alice",
                    "profile/bio": "step1"
                }}
            }
        }))
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(100))
        .transact()
        .await?
        .into_result()?;
    alice
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": { "type": "set", "data": {
                    "storage/shared_pool_deposit": {
                        "pool_id": alice.id(),
                        "amount": NearToken::from_near(1).as_yoctonear().to_string()
                    }
                }}
            }
        }))
        .deposit(NearToken::from_near(1))
        .gas(Gas::from_tgas(80))
        .transact()
        .await?
        .into_result()?;
    alice
        .call(contract.id(), "execute")
        .args_json(json!({
            "request": {
                "action": { "type": "create_group", "group_id": "step1pool", "config": { "is_private": false } }
            }
        }))
        .deposit(NearToken::from_near(1))
        .gas(Gas::from_tgas(80))
        .transact()
        .await?
        .into_result()?;
    alice
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": { "type": "set", "data": {
                    "storage/group_pool_deposit": {
                        "group_id": "step1pool",
                        "amount": NearToken::from_near(1).as_yoctonear().to_string()
                    },
                    "storage/group_sponsor_default_set": {
                        "group_id": "step1pool",
                        "enabled": true,
                        "daily_refill_bytes": 0,
                        "allowance_max_bytes": 10_000
                    },
                    "storage/group_sponsor_quota_set": {
                        "group_id": "step1pool",
                        "target_id": alice.id(),
                        "enabled": true,
                        "daily_refill_bytes": 0,
                        "allowance_max_bytes": 10_000
                    }
                }}
            }
        }))
        .deposit(NearToken::from_near(1))
        .gas(Gas::from_tgas(120))
        .transact()
        .await?
        .into_result()?;
    Ok(())
}

async fn run_step2_upgrade(new_wasm: Vec<u8>) -> Result<()> {
    let worker = setup_sandbox().await?;
    let old_wasm = std::fs::read(step1_wasm_path()?)?;
    let contract = deploy_live(&worker, &old_wasm).await?;
    let alice = worker.dev_create_account().await?;
    seed_step1_state(&contract, &alice).await?;

    let keys_before = view_keys(&contract).await?;
    let hash_before = hash_key_count(&keys_before);
    assert!(
        keys_before.iter().any(|key| key.first() == Some(&0x05)),
        "Step 1 state must contain key_index TreeMap entries"
    );
    assert!(
        keys_before.iter().any(|key| key.first() == Some(&0x20)),
        "Step 1 state must contain V1 DataEntry records"
    );

    let listed_before: serde_json::Value = contract
        .view("list_keys")
        .args_json(json!({
            "prefix": alice.id(),
            "from_key": null,
            "limit": 20,
            "with_values": false
        }))
        .await?
        .json()?;
    let page_before: serde_json::Value = contract
        .view("list_keys")
        .args_json(json!({
            "prefix": alice.id(),
            "from_key": format!("{}/profile/bio", alice.id()),
            "limit": 1,
            "with_values": false
        }))
        .await?
        .json()?;
    let count_before: u32 = contract
        .view("count_keys")
        .args_json(json!({ "prefix": alice.id() }))
        .await?
        .json()?;
    let name_before: serde_json::Value = contract
        .view("get")
        .args_json(json!({ "keys": [format!("{}/profile/name", alice.id())] }))
        .await?
        .json()?;
    let storage_before: serde_json::Value = contract
        .view("get_storage_balance")
        .args_json(json!({ "account_id": alice.id() }))
        .await?
        .json()?;
    let shared_pool_before: serde_json::Value = contract
        .view("get_shared_pool")
        .args_json(json!({ "pool_id": alice.id() }))
        .await?
        .json()?;
    let group_pool_before: serde_json::Value = contract
        .view("get_group_pool_info")
        .args_json(json!({ "group_id": "step1pool" }))
        .await?
        .json()?;
    let sponsor_quota_before: serde_json::Value = contract
        .view("get_group_sponsor_quota")
        .args_json(json!({ "group_id": "step1pool", "target_id": alice.id() }))
        .await?
        .json()?;
    let sponsor_default_before: serde_json::Value = contract
        .view("get_group_sponsor_default")
        .args_json(json!({ "group_id": "step1pool" }))
        .await?
        .json()?;
    assert!(
        pool_balance(&shared_pool_before) > 0,
        "Step 1 seed must create a shared pool, got {shared_pool_before}"
    );
    assert!(
        pool_balance(&group_pool_before) > 0,
        "Step 1 seed must create a group pool, got {group_pool_before}"
    );
    assert!(
        !sponsor_quota_before.is_null(),
        "Step 1 seed must create a sponsor quota"
    );
    assert!(
        !sponsor_default_before.is_null(),
        "Step 1 seed must create a sponsor default"
    );

    let upgrade = contract
        .as_account()
        .call(contract.id(), "update_contract")
        .args(new_wasm)
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(300))
        .transact()
        .await?;
    if upgrade.is_failure() {
        return Err(anyhow!("update_contract/migrate failed: {upgrade:?}"));
    }

    let keys_after = view_keys(&contract).await?;
    assert_eq!(
        hash_key_count(&keys_after),
        hash_before,
        "hash-key count must stay unchanged after Step 2 upgrade"
    );
    assert!(
        keys_after.iter().any(|key| key.first() == Some(&0x05)),
        "key_index entries must survive migrate()"
    );

    let listed_after: serde_json::Value = contract
        .view("list_keys")
        .args_json(json!({
            "prefix": alice.id(),
            "from_key": null,
            "limit": 20,
            "with_values": false
        }))
        .await?
        .json()?;
    let page_after: serde_json::Value = contract
        .view("list_keys")
        .args_json(json!({
            "prefix": alice.id(),
            "from_key": format!("{}/profile/bio", alice.id()),
            "limit": 1,
            "with_values": false
        }))
        .await?
        .json()?;
    let count_after: u32 = contract
        .view("count_keys")
        .args_json(json!({ "prefix": alice.id() }))
        .await?
        .json()?;
    let name_after: serde_json::Value = contract
        .view("get")
        .args_json(json!({ "keys": [format!("{}/profile/name", alice.id())] }))
        .await?
        .json()?;
    let storage_after: serde_json::Value = contract
        .view("get_storage_balance")
        .args_json(json!({ "account_id": alice.id() }))
        .await?
        .json()?;
    let shared_pool_after: serde_json::Value = contract
        .view("get_shared_pool")
        .args_json(json!({ "pool_id": alice.id() }))
        .await?
        .json()?;
    let group_pool_after: serde_json::Value = contract
        .view("get_group_pool_info")
        .args_json(json!({ "group_id": "step1pool" }))
        .await?
        .json()?;
    let sponsor_quota_after: serde_json::Value = contract
        .view("get_group_sponsor_quota")
        .args_json(json!({ "group_id": "step1pool", "target_id": alice.id() }))
        .await?
        .json()?;
    let sponsor_default_after: serde_json::Value = contract
        .view("get_group_sponsor_default")
        .args_json(json!({ "group_id": "step1pool" }))
        .await?
        .json()?;

    assert_eq!(
        listed_before, listed_after,
        "key_index listing must be unchanged"
    );
    assert_eq!(
        page_before, page_after,
        "key_index pagination must be unchanged"
    );
    assert_eq!(
        count_before, count_after,
        "key_index count must be unchanged"
    );
    assert_eq!(name_before, name_after, "V1 DataEntry must stay readable");
    assert_eq!(
        storage_before, storage_after,
        "V1 user_storage must stay readable"
    );
    assert_eq!(
        shared_pool_before, shared_pool_after,
        "shared pool view must stay unchanged"
    );
    assert_eq!(
        group_pool_before, group_pool_after,
        "group pool view must stay unchanged"
    );
    assert_eq!(
        sponsor_quota_before, sponsor_quota_after,
        "sponsor quota view must stay unchanged"
    );
    assert_eq!(
        sponsor_default_before, sponsor_default_after,
        "sponsor default view must stay unchanged"
    );
    Ok(())
}

fn v1_user_storage_key(account_id: &str) -> Vec<u8> {
    let mut key = vec![0x11];
    // Borsh AccountId is a length-prefixed UTF-8 string.
    key.extend_from_slice(&(account_id.len() as u32).to_le_bytes());
    key.extend_from_slice(account_id.as_bytes());
    key
}

fn uncovered_platform_storage_v1() -> Vec<u8> {
    // StorageV1::V1(Storage { used_bytes: 1_000_000, balance: 0, ... })
    let mut value = vec![0x00]; // V1 discriminant
    value.extend_from_slice(&0u128.to_le_bytes()); // balance
    value.extend_from_slice(&1_000_000u64.to_le_bytes()); // used_bytes
    value.push(0); // shared_storage = None
    value.extend_from_slice(&0u64.to_le_bytes()); // group_pool_used_bytes
    value.extend_from_slice(&0u64.to_le_bytes()); // platform_pool_used_bytes
    value.push(0); // platform_sponsored
    value.push(0); // platform_first_write_ns = None
    value.extend_from_slice(&0u64.to_le_bytes()); // platform_allowance
    value.extend_from_slice(&0u64.to_le_bytes()); // platform_last_refill_ns
    value.extend_from_slice(&0u128.to_le_bytes()); // locked_balance
    value
}

async fn run_wnear_platform_pool_refund(new_wasm: Vec<u8>) -> Result<()> {
    let worker = setup_sandbox().await?;
    let contract = deploy_live(&worker, &new_wasm).await?;
    let wrap_wasm = mock_wnear_wasm_path()?;
    let wrap = worker.dev_deploy(&wrap_wasm).await?;
    wrap.call("new")
        .args_json(json!({}))
        .transact()
        .await?
        .into_result()?;
    wrap.as_account()
        .transfer_near(wrap.id(), NearToken::from_near(8))
        .await?
        .into_result()?;

    contract
        .as_account()
        .call(contract.id(), "set_wnear_account")
        .args_json(json!({ "wnear_account_id": wrap.id() }))
        .deposit(ONE_YOCTO)
        .transact()
        .await?
        .into_result()?;

    let alice = worker.dev_create_account().await?;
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

    // First successful platform-pool deposit so a later uncovered write can fail.
    let seed = wrap
        .call("ft_transfer_call")
        .args_json(json!({
            "receiver_id": contract.id(),
            "amount": NearToken::from_near(1).as_yoctonear().to_string(),
            "msg": "platform_pool",
            "sender_id": alice.id()
        }))
        .gas(Gas::from_tgas(250))
        .transact()
        .await?;
    if seed.is_failure() {
        return Err(anyhow!("seed platform_pool deposit failed: {seed:?}"));
    }

    worker
        .patch_state(
            contract.id(),
            &v1_user_storage_key(contract.id().as_str()),
            &uncovered_platform_storage_v1(),
        )
        .await?;
    let platform_storage: Option<serde_json::Value> = contract
        .view("get_storage_balance")
        .args_json(json!({ "account_id": contract.id() }))
        .await?
        .json()?;
    assert_eq!(
        platform_storage
            .as_ref()
            .and_then(|s| s.get("used_bytes"))
            .and_then(|v| v.as_u64()),
        Some(1_000_000),
        "patched platform storage must be uncovered, got {platform_storage:?}"
    );

    let pool_before: serde_json::Value = contract.view("get_platform_pool").await?.json()?;
    let refund_before = alice.view_account().await?.balance;
    let amount = NearToken::from_millinear(250);

    let failed = wrap
        .call("ft_transfer_call")
        .args_json(json!({
            "receiver_id": contract.id(),
            "amount": amount.as_yoctonear().to_string(),
            "msg": "platform_pool",
            "sender_id": alice.id()
        }))
        .gas(Gas::from_tgas(250))
        .transact()
        .await?;
    if failed.is_failure() {
        return Err(anyhow!("platform_pool unwrap receipt failed: {failed:?}"));
    }

    let logs: Vec<String> = failed.logs().iter().map(|s| s.to_string()).collect();
    let pool_after: serde_json::Value = contract.view("get_platform_pool").await?.json()?;
    let refund_after = alice.view_account().await?.balance;

    assert_eq!(
        pool_before, pool_after,
        "failed deposit must leave pool balance unchanged"
    );
    assert!(
        refund_after.as_yoctonear() > refund_before.as_yoctonear(),
        "refund_to balance must increase by the unwrapped amount minus gas"
    );
    let gained = refund_after
        .as_yoctonear()
        .saturating_sub(refund_before.as_yoctonear());
    assert!(
        gained <= amount.as_yoctonear()
            && gained + NearToken::from_millinear(10).as_yoctonear() >= amount.as_yoctonear(),
        "refund_to must receive the amount minus gas, gained={gained}"
    );
    assert!(
        logs.iter()
            .any(|log| log.contains("wnear_platform_pool_deposit_failed")),
        "failure event must be present, logs={logs:?}"
    );
    assert!(
        !logs
            .iter()
            .any(|log| log.contains("\"operation\":\"platform_pool_deposit\"")),
        "deposit event must not fire, logs={logs:?}"
    );
    Ok(())
}

fn pool_balance(view: &serde_json::Value) -> u128 {
    view.get("storage_balance")
        .and_then(|v| v.as_str())
        .and_then(|s| s.parse().ok())
        .or_else(|| {
            view.get("storage_balance")
                .and_then(|v| v.get("0"))
                .and_then(|v| v.as_str())
                .and_then(|s| s.parse().ok())
        })
        .unwrap_or(0)
}

async fn run_pool_withdraw_moves_near(new_wasm: Vec<u8>) -> Result<()> {
    let worker = setup_sandbox().await?;
    let contract = deploy_live(&worker, &new_wasm).await?;
    let owner = worker.dev_create_account().await?;
    let deposit = NearToken::from_near(1);

    owner
        .call(contract.id(), "execute")
        .args_json(json!({
            "request": {
                "action": { "type": "create_group", "group_id": "poolwd", "config": { "is_private": false } }
            }
        }))
        .deposit(NearToken::from_near(1))
        .gas(Gas::from_tgas(80))
        .transact()
        .await?
        .into_result()?;

    owner
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": { "type": "set", "data": {
                    "storage/group_pool_deposit": {
                        "group_id": "poolwd",
                        "amount": deposit.as_yoctonear().to_string()
                    }
                }}
            }
        }))
        .deposit(deposit)
        .gas(Gas::from_tgas(80))
        .transact()
        .await?
        .into_result()?;

    let group_pool_before: serde_json::Value = contract
        .view("get_group_pool_info")
        .args_json(json!({ "group_id": "poolwd" }))
        .await?
        .json()?;
    let owner_before = owner.view_account().await?.balance;
    let group_withdraw = owner
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": { "type": "set", "data": {
                    "storage/group_pool_withdraw": {
                        "group_id": "poolwd",
                        "amount": deposit.as_yoctonear().to_string()
                    }
                }}
            }
        }))
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(150))
        .transact()
        .await?;
    if group_withdraw.is_failure() {
        return Err(anyhow!("group_pool_withdraw failed: {group_withdraw:?}"));
    }
    let group_pool_after: serde_json::Value = contract
        .view("get_group_pool_info")
        .args_json(json!({ "group_id": "poolwd" }))
        .await?
        .json()?;
    let owner_after_group = owner.view_account().await?.balance;
    assert!(
        pool_balance(&group_pool_after) < pool_balance(&group_pool_before),
        "group_pool_withdraw must lower the pool, before={group_pool_before} after={group_pool_after}"
    );
    assert!(
        owner_after_group.as_yoctonear() > owner_before.as_yoctonear(),
        "group_pool_withdraw must move NEAR to the group owner"
    );

    owner
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": { "type": "set", "data": {
                    "storage/shared_pool_deposit": {
                        "pool_id": owner.id(),
                        "amount": deposit.as_yoctonear().to_string()
                    }
                }}
            }
        }))
        .deposit(deposit)
        .gas(Gas::from_tgas(80))
        .transact()
        .await?
        .into_result()?;
    let shared_before: serde_json::Value = contract
        .view("get_shared_pool")
        .args_json(json!({ "pool_id": owner.id() }))
        .await?
        .json()?;
    let owner_before_shared = owner.view_account().await?.balance;
    let shared_withdraw = owner
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": { "type": "set", "data": {
                    "storage/shared_pool_withdraw": {
                        "pool_id": owner.id(),
                        "amount": deposit.as_yoctonear().to_string()
                    }
                }}
            }
        }))
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(150))
        .transact()
        .await?;
    if shared_withdraw.is_failure() {
        return Err(anyhow!("shared_pool_withdraw failed: {shared_withdraw:?}"));
    }
    let shared_after: serde_json::Value = contract
        .view("get_shared_pool")
        .args_json(json!({ "pool_id": owner.id() }))
        .await?
        .json()?;
    let owner_after_shared = owner.view_account().await?.balance;
    assert!(
        pool_balance(&shared_after) < pool_balance(&shared_before),
        "shared_pool_withdraw must lower the pool, before={shared_before} after={shared_after}"
    );
    assert!(
        owner_after_shared.as_yoctonear() > owner_before_shared.as_yoctonear(),
        "shared_pool_withdraw must move NEAR to the pool owner"
    );
    Ok(())
}

#[tokio::test]
async fn g_sandbox_step2_cargo_wasm() -> Result<()> {
    run_step2_upgrade(std::fs::read(new_wasm_path())?).await
}

#[tokio::test]
async fn g_sandbox_step2_near_wasm() -> Result<()> {
    run_step2_upgrade(std::fs::read(near_wasm_path())?).await
}

#[tokio::test]
async fn g_sandbox_wnear_platform_pool_refund_cargo_wasm() -> Result<()> {
    run_wnear_platform_pool_refund(std::fs::read(new_wasm_path())?).await
}

#[tokio::test]
async fn g_sandbox_wnear_platform_pool_refund_near_wasm() -> Result<()> {
    run_wnear_platform_pool_refund(std::fs::read(near_wasm_path())?).await
}

#[tokio::test]
async fn g_sandbox_pool_withdraw_cargo_wasm() -> Result<()> {
    run_pool_withdraw_moves_near(std::fs::read(new_wasm_path())?).await
}

#[tokio::test]
async fn g_sandbox_pool_withdraw_near_wasm() -> Result<()> {
    run_pool_withdraw_moves_near(std::fs::read(near_wasm_path())?).await
}

#[derive(borsh::BorshDeserialize, borsh::BorshSerialize)]
enum DataValue {
    Value(Vec<u8>),
    Deleted(u64),
}

#[derive(borsh::BorshDeserialize, borsh::BorshSerialize)]
struct DataEntry {
    value: DataValue,
    block_height: u64,
}

#[derive(borsh::BorshDeserialize, borsh::BorshSerialize)]
enum DataEntryV1 {
    V1(DataEntry),
}

fn group_config_v1_key(group_id: &str) -> Vec<u8> {
    let mut key = vec![0x20];
    key.extend_from_slice(format!("groups/{group_id}/config").as_bytes());
    key
}

async fn patch_group_owner(
    worker: &near_workspaces::Worker<near_workspaces::network::Sandbox>,
    contract: &near_workspaces::Contract,
    group_id: &str,
    new_owner: &str,
) -> Result<()> {
    let key = group_config_v1_key(group_id);
    let state = contract.view_state().await?;
    let raw = state
        .get(&key)
        .ok_or_else(|| anyhow!("group config key missing for {group_id}"))?;
    let mut entry: DataEntryV1 = borsh::from_slice(raw)?;
    let DataEntryV1::V1(inner) = &mut entry;
    let DataValue::Value(bytes) = &mut inner.value else {
        return Err(anyhow!("group config is deleted"));
    };
    let mut config: serde_json::Value = serde_json::from_slice(bytes)?;
    config["owner"] = json!(new_owner);
    *bytes = serde_json::to_vec(&config)?;
    let encoded = borsh::to_vec(&entry)?;
    worker.patch_state(contract.id(), &key, &encoded).await?;
    let patched: serde_json::Value = contract
        .view("get_group_config")
        .args_json(json!({ "group_id": group_id }))
        .await?
        .json()?;
    assert_eq!(
        patched.get("owner").and_then(|v| v.as_str()),
        Some(new_owner),
        "patched owner must be visible, got {patched}"
    );
    Ok(())
}

async fn run_governance_pool_withdraw(new_wasm: Vec<u8>) -> Result<()> {
    let worker = setup_sandbox().await?;
    let contract = deploy_live(&worker, &new_wasm).await?;
    let owner = worker.dev_create_account().await?;
    let deposit = NearToken::from_near(1);

    owner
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
    owner
        .call(contract.id(), "execute")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "create_group",
                    "group_id": "govwd",
                    "config": { "member_driven": true, "is_private": true }
                }
            }
        }))
        .deposit(NearToken::from_near(1))
        .gas(Gas::from_tgas(80))
        .transact()
        .await?
        .into_result()?;
    owner
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": { "type": "set", "data": {
                    "storage/group_pool_deposit": {
                        "group_id": "govwd",
                        "amount": deposit.as_yoctonear().to_string()
                    }
                }}
            }
        }))
        .deposit(deposit)
        .gas(Gas::from_tgas(80))
        .transact()
        .await?
        .into_result()?;

    let pool_before: serde_json::Value = contract
        .view("get_group_pool_info")
        .args_json(json!({ "group_id": "govwd" }))
        .await?
        .json()?;
    let owner_before = owner.view_account().await?.balance;
    let executed = owner
        .call(contract.id(), "execute")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "create_proposal",
                    "group_id": "govwd",
                    "proposal_type": "group_update",
                    "changes": {
                        "update_type": "group_pool_withdraw",
                        "amount": deposit.as_yoctonear().to_string()
                    }
                }
            }
        }))
        .deposit(NearToken::from_millinear(100))
        .gas(Gas::from_tgas(200))
        .transact()
        .await?;
    if executed.is_failure() {
        return Err(anyhow!("governance pool withdraw failed: {executed:?}"));
    }
    let pool_after: serde_json::Value = contract
        .view("get_group_pool_info")
        .args_json(json!({ "group_id": "govwd" }))
        .await?
        .json()?;
    let owner_after = owner.view_account().await?.balance;
    assert!(
        pool_balance(&pool_after) < pool_balance(&pool_before),
        "governance withdraw must lower the pool, before={pool_before} after={pool_after}"
    );
    assert!(
        owner_after.as_yoctonear() > owner_before.as_yoctonear(),
        "governance withdraw must move NEAR to the group owner"
    );
    Ok(())
}

async fn run_pool_withdraw_failed_transfer_restores(new_wasm: Vec<u8>) -> Result<()> {
    let worker = setup_sandbox().await?;
    let contract = deploy_live(&worker, &new_wasm).await?;
    let owner = worker.dev_create_account().await?;
    let deposit = NearToken::from_near(1);

    owner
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
    owner
        .call(contract.id(), "execute")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "create_group",
                    "group_id": "cbwd",
                    "config": { "member_driven": true, "is_private": true }
                }
            }
        }))
        .deposit(NearToken::from_near(1))
        .gas(Gas::from_tgas(80))
        .transact()
        .await?
        .into_result()?;
    owner
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": { "type": "set", "data": {
                    "storage/group_pool_deposit": {
                        "group_id": "cbwd",
                        "amount": deposit.as_yoctonear().to_string()
                    }
                }}
            }
        }))
        .deposit(deposit)
        .gas(Gas::from_tgas(80))
        .transact()
        .await?
        .into_result()?;

    let created = owner
        .call(contract.id(), "execute")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "create_proposal",
                    "group_id": "cbwd",
                    "proposal_type": "group_update",
                    "auto_vote": false,
                    "changes": {
                        "update_type": "group_pool_withdraw",
                        "amount": deposit.as_yoctonear().to_string()
                    }
                }
            }
        }))
        .deposit(NearToken::from_millinear(100))
        .gas(Gas::from_tgas(150))
        .transact()
        .await?;
    if created.is_failure() {
        return Err(anyhow!("withdraw proposal create failed: {created:?}"));
    }
    let proposal_id: String = created.json()?;
    patch_group_owner(&worker, &contract, "cbwd", "deleted-pool-owner.invalid").await?;

    let pool_before: serde_json::Value = contract
        .view("get_group_pool_info")
        .args_json(json!({ "group_id": "cbwd" }))
        .await?
        .json()?;
    let voted = owner
        .call(contract.id(), "execute")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "vote_on_proposal",
                    "group_id": "cbwd",
                    "proposal_id": proposal_id,
                    "approve": true
                }
            }
        }))
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(200))
        .transact()
        .await?;
    if voted.is_failure() {
        return Err(anyhow!("vote to execute withdraw failed: {voted:?}"));
    }
    let logs: Vec<String> = voted.logs().iter().map(|s| s.to_string()).collect();
    let pool_after: serde_json::Value = contract
        .view("get_group_pool_info")
        .args_json(json!({ "group_id": "cbwd" }))
        .await?
        .json()?;
    assert_eq!(
        pool_balance(&pool_before),
        pool_balance(&pool_after),
        "failed transfer must restore the pool, before={pool_before} after={pool_after}"
    );
    assert!(
        logs.iter()
            .any(|log| log.contains("pool_withdraw_transfer_failed")),
        "callback failure event must be present, logs={logs:?}"
    );
    Ok(())
}

#[tokio::test]
async fn g_sandbox_governance_pool_withdraw_cargo_wasm() -> Result<()> {
    run_governance_pool_withdraw(std::fs::read(new_wasm_path())?).await
}

#[tokio::test]
async fn g_sandbox_governance_pool_withdraw_near_wasm() -> Result<()> {
    run_governance_pool_withdraw(std::fs::read(near_wasm_path())?).await
}

#[tokio::test]
async fn g_sandbox_pool_withdraw_callback_cargo_wasm() -> Result<()> {
    run_pool_withdraw_failed_transfer_restores(std::fs::read(new_wasm_path())?).await
}

#[tokio::test]
async fn g_sandbox_pool_withdraw_callback_near_wasm() -> Result<()> {
    run_pool_withdraw_failed_transfer_restores(std::fs::read(near_wasm_path())?).await
}
