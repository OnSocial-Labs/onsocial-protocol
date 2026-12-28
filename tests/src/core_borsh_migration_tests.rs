//! Sandbox coverage for core-onsocial finding g Step 1.
//!
//! Legacy STATE (0x00..0x04 + raw DataEntry + b"w" + 0x02/0x05)
//! -> update_contract/migrate() -> enter_read_only() -> batch migrate
//! -> wNEAR ReadOnly refunds.

use anyhow::{anyhow, Result};
use base64::Engine;
use near_workspaces::types::{Gas, NearToken};
use serde_json::json;
use crate::utils::{get_wasm_path, setup_sandbox};

const ONE_YOCTO: NearToken = NearToken::from_yoctonear(1);

fn workspace_root() -> std::path::PathBuf {
    std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..")
}

fn first_existing(candidates: &[std::path::PathBuf]) -> Option<String> {
    candidates.iter().find(|path| path.exists()).map(|path| {
        path.to_string_lossy().into_owned()
    })
}

fn old_wasm_path() -> Result<String> {
    if let Ok(path) = std::env::var("CORE_ONSOCIAL_OLD_WASM") {
        if !path.is_empty() {
            return Ok(path);
        }
    }
    let root = workspace_root();
    first_existing(&[
        root.join("target/core-onsocial-pre-step1/core_onsocial.wasm"),
        root.join("target/wasm32-unknown-unknown/release/core_onsocial_pre_step1.wasm"),
    ])
    .ok_or_else(|| {
        anyhow!(
            "pre-Step-1 core-onsocial wasm not found; set CORE_ONSOCIAL_OLD_WASM or build into target/core-onsocial-pre-step1/"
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
    let root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..");
    let candidates = [
        root.join("target/wasm32-unknown-unknown/release/mock_wnear_sandbox.wasm"),
        root.join("tests/mock-wnear/target/wasm32-unknown-unknown/release/mock_wnear_sandbox.wasm"),
    ];
    for path in candidates {
        if path.exists() {
            return Ok(std::fs::read(path)?);
        }
    }
    Err(anyhow!("MOCK_WNEAR_WASM or built mock_wnear_sandbox.wasm is required"))
}

async fn deploy_old_live(
    worker: &near_workspaces::Worker<near_workspaces::network::Sandbox>,
) -> Result<near_workspaces::Contract> {
    let wasm = std::fs::read(old_wasm_path()?)?;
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

fn classify_legacy(key: &[u8]) -> bool {
    if key == b"STATE" || key == b"w" || key.is_empty() {
        return false;
    }
    if matches!(
        key[0],
        0x02 | 0x05 | 0x10 | 0x11 | 0x13 | 0x14 | 0x20
    ) {
        return false;
    }
    matches!(key[0], 0x00 | 0x01 | 0x03 | 0x04)
        || std::str::from_utf8(key)
            .map(|text| text.contains('/'))
            .unwrap_or(false)
}

async fn view_keys(contract: &near_workspaces::Contract) -> Result<Vec<Vec<u8>>> {
    let state = contract.view_state().await?;
    Ok(state.into_keys().collect())
}

fn has_prefix(keys: &[Vec<u8>], prefix: u8) -> bool {
    keys.iter().any(|key| key.first() == Some(&prefix))
}

fn leftover_legacy(keys: &[Vec<u8>]) -> Vec<Vec<u8>> {
    keys.iter()
        .filter(|key| classify_legacy(key))
        .cloned()
        .collect()
}

async fn run_step1_proof(new_wasm: Vec<u8>) -> Result<()> {
    let worker = setup_sandbox().await?;
    let contract = deploy_old_live(&worker).await?;
    eprintln!("deployed old core {}", contract.id());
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
    eprintln!("deposited storage");

    let write = alice
        .call(contract.id(), "execute")
        .args_json(json!({
            "request": {
                "action": { "type": "set", "data": { "profile/name": "Alice" } }
            }
        }))
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(100))
        .transact()
        .await?;
    if write.is_failure() {
        return Err(anyhow!("legacy execute failed: {write:?}"));
    }
    eprintln!("wrote profile");

    let wrap_wasm = mock_wnear_wasm_path()?;
    let wrap = worker.dev_deploy(&wrap_wasm).await?;
    eprintln!("deployed wrap {}", wrap.id());
    let wrap_init = wrap.call("new").args_json(json!({})).transact().await?;
    if wrap_init.is_failure() {
        return Err(anyhow!("mock wrap new failed: {wrap_init:?}"));
    }
    eprintln!("initialized wrap");

    let set_wnear = contract
        .as_account()
        .call(contract.id(), "set_wnear_account")
        .args_json(json!({ "wnear_account_id": wrap.id() }))
        .deposit(ONE_YOCTO)
        .transact()
        .await?;
    if set_wnear.is_failure() {
        return Err(anyhow!("set_wnear_account failed: {set_wnear:?}"));
    }
    eprintln!("set wnear");

    let pool_amount = NearToken::from_near(1).as_yoctonear().to_string();
    alice
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": { "type": "set", "data": {
                    "storage/shared_pool_deposit": {
                        "pool_id": alice.id(),
                        "amount": pool_amount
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
                "action": { "type": "create_group", "group_id": "g1", "config": { "is_private": false } }
            }
        }))
        .deposit(ONE_YOCTO)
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
                        "group_id": "g1",
                        "amount": pool_amount
                    },
                    "storage/group_sponsor_default_set": {
                        "group_id": "g1",
                        "enabled": true,
                        "daily_refill_bytes": 0,
                        "allowance_max_bytes": 10_000
                    },
                    "storage/group_sponsor_quota_set": {
                        "group_id": "g1",
                        "target_id": alice.id(),
                        "enabled": true,
                        "daily_refill_bytes": 0,
                        "allowance_max_bytes": 10_000
                    }
                }}
            }
        }))
        .deposit(NearToken::from_near(1))
        .gas(Gas::from_tgas(100))
        .transact()
        .await?
        .into_result()?;
    alice
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": { "type": "set", "data": {
                    "storage/platform_pool_deposit": { "amount": pool_amount }
                }}
            }
        }))
        .deposit(NearToken::from_near(1))
        .gas(Gas::from_tgas(80))
        .transact()
        .await?
        .into_result()?;
    eprintln!("seeded pool and group sponsor records");

    let before = view_keys(&contract).await?;
    eprintln!("legacy keys={}", before.len());
    assert!(has_prefix(&before, 0x00), "legacy shared_storage_pools prefix 0x00");
    assert!(has_prefix(&before, 0x01), "legacy user_storage prefix 0x01");
    assert!(has_prefix(&before, 0x03), "legacy group_sponsor_quotas prefix 0x03");
    assert!(has_prefix(&before, 0x04), "legacy group_sponsor_defaults prefix 0x04");
    assert!(
        before.iter().any(|key| key == b"w"),
        "wNEAR account key must be present"
    );
    assert!(
        before.iter().any(|key| {
            std::str::from_utf8(key)
                .map(|text| text.contains('/'))
                .unwrap_or(false)
        }),
        "raw DataEntry key must be present"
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
    eprintln!("upgraded and migrated");
    let version: String = contract.view("get_version").await?.json()?;
    eprintln!("version={version}");

    let storage_view = contract
        .view("get_storage_balance")
        .args_json(json!({ "account_id": alice.id() }))
        .await?;
    eprintln!("get_storage_balance view={storage_view:?}");
    let storage: Option<serde_json::Value> = storage_view.json()?;
    assert!(
        storage
            .as_ref()
            .and_then(|value| value.get("balance"))
            .is_some(),
        "dual-read must keep get_storage_balance working after migrate()"
    );

    let name_view = contract
        .view("get")
        .args_json(json!({ "keys": [format!("{}/profile/name", alice.id())] }))
        .await?;
    eprintln!("get view={name_view:?}");
    let name: serde_json::Value = name_view.json()?;
    assert!(
        name.to_string().contains("Alice"),
        "dual-read must keep DataEntry readable after migrate(), got {name}"
    );

    wrap.as_account()
        .transfer_near(wrap.id(), NearToken::from_near(5))
        .await?
        .into_result()?;
    let pool_before: serde_json::Value = contract
        .view("get_platform_pool")
        .await?
        .json()?;
    let wnear_pool = wrap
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
    if wnear_pool.is_failure() {
        return Err(anyhow!(
            "wNEAR platform_pool deposit into legacy pool failed: {wnear_pool:?}"
        ));
    }
    let logs: Vec<String> = wnear_pool.logs().iter().map(|s| s.to_string()).collect();
    assert!(
        logs.iter().any(|log| log.contains("platform_pool_deposit")),
        "wNEAR platform_pool deposit must emit platform_pool_deposit, logs={logs:?}"
    );
    let pool_after: serde_json::Value = contract
        .view("get_platform_pool")
        .await?
        .json()?;
    assert_ne!(
        pool_before, pool_after,
        "wNEAR platform_pool deposit must credit the legacy platform pool"
    );
    eprintln!("wnear platform_pool deposit into legacy pool completed");

    let pause = contract
        .as_account()
        .call(contract.id(), "enter_read_only")
        .deposit(ONE_YOCTO)
        .transact()
        .await?;
    if pause.is_failure() {
        return Err(anyhow!("enter_read_only failed: {pause:?}"));
    }
    eprintln!("entered read only");

    let after_upgrade = view_keys(&contract).await?;
    let migratable: Vec<String> = after_upgrade
        .iter()
        .filter(|key| classify_legacy(key))
        .map(|key| base64::engine::general_purpose::STANDARD.encode(key))
        .collect();
    eprintln!("migratable={}", migratable.len());
    assert!(
        !migratable.is_empty(),
        "legacy keys must remain until the batch migrator runs"
    );

    let first_batch: Vec<String> = migratable.iter().take(32).cloned().collect();
    let migrate = contract
        .as_account()
        .call(contract.id(), "migrate_legacy_keys")
        .args_json(json!({ "args": { "keys": first_batch } }))
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(300))
        .transact()
        .await?;
    if migrate.is_failure() {
        return Err(anyhow!("migrate_legacy_keys failed: {migrate:?}"));
    }
    eprintln!("migrated first batch");

    // Retry the same batch: destination-wins / already-migrated keys stay idempotent.
    let retry = contract
        .as_account()
        .call(contract.id(), "migrate_legacy_keys")
        .args_json(json!({ "args": { "keys": first_batch } }))
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(300))
        .transact()
        .await?;
    if retry.is_failure() {
        return Err(anyhow!("migrate_legacy_keys retry failed: {retry:?}"));
    }
    eprintln!("retried first batch");

    let remaining: Vec<String> = view_keys(&contract)
        .await?
        .iter()
        .filter(|key| classify_legacy(key))
        .map(|key| base64::engine::general_purpose::STANDARD.encode(key))
        .collect();
    eprintln!("remaining={}", remaining.len());
    for chunk in remaining.chunks(32) {
        let more = contract
            .as_account()
            .call(contract.id(), "migrate_legacy_keys")
            .args_json(json!({ "args": { "keys": chunk } }))
            .deposit(ONE_YOCTO)
            .gas(Gas::from_tgas(300))
            .transact()
            .await?;
        if more.is_failure() {
            return Err(anyhow!("migrate remaining failed: {more:?}"));
        }
    }
    eprintln!("migrated remaining");

    let rejected = [
        base64::engine::general_purpose::STANDARD.encode(b"STATE"),
        base64::engine::general_purpose::STANDARD.encode(b"w"),
        base64::engine::general_purpose::STANDARD.encode([0x02u8, 1, 2, 3]),
        base64::engine::general_purpose::STANDARD.encode([0x05u8, 1, 2, 3]),
        base64::engine::general_purpose::STANDARD.encode([0x10u8, 1]),
        base64::engine::general_purpose::STANDARD.encode([0x20u8, b'a', b'/', b'b']),
    ];
    for key in rejected {
        let result = contract
            .as_account()
            .call(contract.id(), "migrate_legacy_keys")
            .args_json(json!({ "args": { "keys": [key] } }))
            .deposit(ONE_YOCTO)
            .gas(Gas::from_tgas(50))
            .transact()
            .await?;
        assert!(
            result.is_failure(),
            "migrator must reject protected or V1 keys"
        );
    }
    eprintln!("rejected protected keys");

    let final_keys = view_keys(&contract).await?;
    let leftover = leftover_legacy(&final_keys);
    assert!(
        leftover.is_empty(),
        "0 legacy source keys must remain, leftover={leftover:?}"
    );
    assert!(has_prefix(&final_keys, 0x10), "V1 shared_storage_pools prefix 0x10");
    assert!(has_prefix(&final_keys, 0x11), "V1 user_storage prefix 0x11");
    assert!(has_prefix(&final_keys, 0x13), "V1 group_sponsor_quotas prefix 0x13");
    assert!(has_prefix(&final_keys, 0x14), "V1 group_sponsor_defaults prefix 0x14");
    assert!(has_prefix(&final_keys, 0x20), "V1 DataEntry prefix 0x20");
    assert!(
        final_keys.iter().any(|key| key == b"w"),
        "wNEAR key must survive migration"
    );
    let storage_after: Option<serde_json::Value> = contract
        .view("get_storage_balance")
        .args_json(json!({ "account_id": alice.id() }))
        .await?
        .json()?;
    assert!(storage_after
        .as_ref()
        .and_then(|value| value.get("balance"))
        .is_some());

    // ReadOnly ft_on_transfer must refund the unused wNEAR amount (no storage credit).
    let storage_before: Option<serde_json::Value> = contract
        .view("get_storage_balance")
        .args_json(json!({ "account_id": alice.id() }))
        .await?
        .json()?;
    let refund = wrap
        .call("ft_transfer_call")
        .args_json(json!({
            "receiver_id": contract.id(),
            "amount": "1000",
            "msg": "",
            "sender_id": alice.id()
        }))
        .gas(Gas::from_tgas(200))
        .transact()
        .await?;
    if refund.is_failure() {
        return Err(anyhow!("ReadOnly ft_on_transfer path failed: {refund:?}"));
    }
    let refund_return: String = refund.json()?;
    assert_eq!(
        refund_return, "1000",
        "ReadOnly ft_on_transfer must return the unused amount, not 0"
    );
    eprintln!("readonly wnear refund path completed");
    let storage_after_refund: Option<serde_json::Value> = contract
        .view("get_storage_balance")
        .args_json(json!({ "account_id": alice.id() }))
        .await?
        .json()?;
    assert_eq!(
        storage_before, storage_after_refund,
        "ReadOnly ft_on_transfer must not credit storage"
    );

    Ok(())
}

async fn run_legacy_callback_refund_proof(new_wasm: Vec<u8>) -> Result<()> {
    let worker = setup_sandbox().await?;
    let wasm = std::fs::read(old_wasm_path()?)?;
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
    contract
        .as_account()
        .call(contract.id(), "update_contract")
        .args(new_wasm.clone())
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(300))
        .transact()
        .await?
        .into_result()?;

    let wrap_wasm = mock_wnear_wasm_path()?;
    let wrap = worker.dev_deploy(&wrap_wasm).await?;
    wrap.call("new")
        .args_json(json!({}))
        .transact()
        .await?
        .into_result()?;
    wrap.as_account()
        .transfer_near(wrap.id(), NearToken::from_near(5))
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
    let paused = contract
        .as_account()
        .call(contract.id(), "enter_read_only")
        .deposit(ONE_YOCTO)
        .transact()
        .await?;
    if paused.is_failure() {
        return Err(anyhow!("legacy callback pause failed: {paused:?}"));
    }

    let alice = worker.dev_create_account().await?;
    let amount = NearToken::from_millinear(50);
    let decoded = contract
        .as_account()
        .call(contract.id(), "on_wnear_unwrapped")
        .args_json(json!({
            "target": format!("user:{}", alice.id()),
            "amount": amount.as_yoctonear().to_string()
        }))
        .gas(Gas::from_tgas(40))
        .transact()
        .await?;
    if decoded.is_failure() {
        return Err(anyhow!(
            "pre-upgrade callback JSON without refund_account failed to deserialize: {decoded:?}"
        ));
    }
    let returned: String = decoded.json()?;
    assert_eq!(
        returned,
        amount.as_yoctonear().to_string(),
        "callback without promise success returns the unused amount"
    );

    let decoded_some = contract
        .as_account()
        .call(contract.id(), "on_wnear_unwrapped")
        .args_json(json!({
            "target": format!("user:{}", alice.id()),
            "amount": amount.as_yoctonear().to_string(),
            "refund_account": alice.id()
        }))
        .gas(Gas::from_tgas(40))
        .transact()
        .await?;
    if decoded_some.is_failure() {
        return Err(anyhow!(
            "callback JSON with refund_account failed to deserialize: {decoded_some:?}"
        ));
    }
    Ok(())
}

async fn run_wnear_midflight_proof(new_wasm: Vec<u8>) -> Result<()> {
    let worker = setup_sandbox().await?;
    let wasm = std::fs::read(old_wasm_path()?)?;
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

    contract
        .as_account()
        .call(contract.id(), "update_contract")
        .args(new_wasm)
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(300))
        .transact()
        .await?
        .into_result()?;

    let wrap_wasm = mock_wnear_wasm_path()?;
    let wrap = worker.dev_deploy(&wrap_wasm).await?;
    wrap.call("new")
        .args_json(json!({}))
        .transact()
        .await?
        .into_result()?;
    wrap.as_account()
        .transfer_near(wrap.id(), NearToken::from_near(5))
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
    contract
        .as_account()
        .call(contract.id(), "update_manager")
        .args_json(json!({ "new_manager": wrap.id() }))
        .deposit(ONE_YOCTO)
        .transact()
        .await?
        .into_result()?;

    wrap.call("set_pause_on_withdraw")
        .args_json(json!({ "pause": true }))
        .transact()
        .await?
        .into_result()?;

    let alice = worker.dev_create_account().await?;
    let before = alice.view_account().await?.balance;
    wrap.call("ft_transfer_call")
        .args_json(json!({
            "receiver_id": contract.id(),
            "amount": NearToken::from_millinear(100).as_yoctonear().to_string(),
            "msg": "",
            "sender_id": alice.id()
        }))
        .gas(Gas::from_tgas(250))
        .transact()
        .await?
        .into_result()?;

    let status: String = contract.view("get_contract_status").await?.json()?;
    assert_eq!(status, "ReadOnly");
    let after = alice.view_account().await?.balance;
    let amount = NearToken::from_millinear(100).as_yoctonear();
    assert_eq!(
        after.as_yoctonear().saturating_sub(before.as_yoctonear()),
        amount,
        "mid-flight ReadOnly unwrap must refund the exact native NEAR amount"
    );
    let storage: Option<serde_json::Value> = contract
        .view("get_storage_balance")
        .args_json(json!({ "account_id": alice.id() }))
        .await?
        .json()?;
    assert!(
        storage.is_none(),
        "mid-flight ReadOnly unwrap must not credit storage"
    );
    Ok(())
}

#[tokio::test]
async fn g_sandbox_step1_cargo_wasm() -> Result<()> {
    let wasm = std::fs::read(new_wasm_path())?;
    run_step1_proof(wasm.clone()).await?;
    run_wnear_midflight_proof(wasm.clone()).await?;
    run_legacy_callback_refund_proof(wasm).await
}

#[tokio::test]
async fn g_sandbox_step1_near_wasm() -> Result<()> {
    let path = near_wasm_path();
    let wasm = std::fs::read(&path)?;
    run_step1_proof(wasm.clone()).await?;
    run_wnear_midflight_proof(wasm.clone()).await?;
    run_legacy_callback_refund_proof(wasm).await
}
