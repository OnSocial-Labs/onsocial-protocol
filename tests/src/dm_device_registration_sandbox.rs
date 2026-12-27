//! Sandbox proof for dm_device registration.
//!
//! The wasm path comes from CORE_ONSOCIAL_WASM so the same test runs against
//! the plain cargo wasm and the cargo-near shipping wasm.

use anyhow::{Context, Result};
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use near_crypto::InMemorySigner;
use near_primitives::action::delegate::{DelegateAction, NonDelegateAction, SignedDelegateAction};
use near_primitives::action::{Action, FunctionCallAction};
use near_primitives::transaction::SignedTransaction;
use near_workspaces::types::{AccessKey, Gas, KeyType, NearToken, SecretKey};
use near_workspaces::Account;
use serde_json::{json, Value};
use std::io::Write;
use std::process::{Command, Stdio};

use crate::utils::setup_sandbox;

const BYTE_COST: u128 = 10_000_000_000_000_000_000;
// Covers key_index + user_storage bytes now included in StorageTracker deltas.
const MARGIN_BYTES: u64 = 768;
const TEN_NEAR: NearToken = NearToken::from_near(10);

fn resolve_wasm_path(raw: &str) -> std::path::PathBuf {
    let given = std::path::PathBuf::from(raw);
    // Cargo runs the test with the package directory as cwd, so a repo-root
    // relative path would miss `target/`. Resolve those from the workspace root.
    if given.is_absolute() {
        given
    } else {
        std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
            .join("..")
            .join(given)
    }
}

fn load_wasm() -> Result<Vec<u8>> {
    let raw = std::env::var("CORE_ONSOCIAL_WASM")
        .context("CORE_ONSOCIAL_WASM must name the core wasm to deploy")?;
    let path = resolve_wasm_path(&raw);
    std::fs::read(&path).with_context(|| format!("reading {}", path.display()))
}

fn load_old_wasm() -> Result<Vec<u8>> {
    let raw = std::env::var("CORE_ONSOCIAL_OLD_WASM")
        .context("CORE_ONSOCIAL_OLD_WASM must name the pre-upgrade 6,000B core wasm")?;
    let path = resolve_wasm_path(&raw);
    std::fs::read(&path).with_context(|| format!("reading {}", path.display()))
}

fn hex_encode(bytes: &[u8]) -> String {
    const HEX: &[u8] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        out.push(HEX[(byte >> 4) as usize] as char);
        out.push(HEX[(byte & 0x0f) as usize] as char);
    }
    out
}

fn account_seed_hex(account: &Account) -> Result<String> {
    let secret = account
        .secret_key()
        .to_string()
        .parse::<near_crypto::SecretKey>()?;
    let near_crypto::SecretKey::ED25519(key) = secret else {
        anyhow::bail!("account key is not ed25519");
    };
    Ok(hex_encode(&key.0[..32]))
}

fn sdk_record(account_id: &str, seed_hex: &str, contract_id: &str) -> Result<Value> {
    sdk_record_kind(account_id, seed_hex, contract_id, false, false, false)
}

fn sdk_backup_record(account_id: &str, seed_hex: &str, contract_id: &str) -> Result<Value> {
    sdk_record_kind(account_id, seed_hex, contract_id, true, false, false)
}

fn sdk_pq_record(account_id: &str, seed_hex: &str, contract_id: &str) -> Result<Value> {
    sdk_record_kind(account_id, seed_hex, contract_id, false, true, false)
}

fn sdk_record_kind(
    account_id: &str,
    seed_hex: &str,
    contract_id: &str,
    backup: bool,
    pq: bool,
    ed25519_wallet: bool,
) -> Result<Value> {
    sdk_record_kind_callback(
        account_id,
        seed_hex,
        contract_id,
        backup,
        pq,
        ed25519_wallet,
        None,
    )
}

fn sdk_pq_ed25519_record_with_callback(
    account_id: &str,
    seed_hex: &str,
    contract_id: &str,
    callback_url: &str,
) -> Result<Value> {
    sdk_record_kind_callback(
        account_id,
        seed_hex,
        contract_id,
        false,
        true,
        true,
        Some(callback_url),
    )
}

fn sdk_record_kind_callback(
    account_id: &str,
    seed_hex: &str,
    contract_id: &str,
    backup: bool,
    pq: bool,
    ed25519_wallet: bool,
    callback_url: Option<&str>,
) -> Result<Value> {
    let script = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("fixtures")
        .join("dm-device-record.mjs");
    let mut payload = json!({
        "accountId": account_id,
        "seedHex": seed_hex,
        "network": "testnet",
        "contractId": contract_id,
        "backup": backup,
        "pq": pq,
        "ed25519Wallet": ed25519_wallet,
    });
    if let Some(callback_url) = callback_url {
        payload["callbackUrl"] = json!(callback_url);
    }
    let mut child = Command::new("node")
        .arg(&script)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .context("spawn sdk record builder")?;
    child
        .stdin
        .take()
        .context("record builder stdin")?
        .write_all(serde_json::to_vec(&payload)?.as_slice())?;
    let output = child.wait_with_output()?;
    if !output.status.success() {
        anyhow::bail!(
            "sdk record builder failed: {}",
            String::from_utf8_lossy(&output.stderr)
        );
    }
    serde_json::from_slice(&output.stdout).context("sdk record json")
}

fn deposit_for(storage_bytes: u64, allowance_bytes: u64) -> u128 {
    let chargeable = if allowance_bytes >= storage_bytes {
        0
    } else {
        storage_bytes
    };
    chargeable.saturating_add(MARGIN_BYTES) as u128 * BYTE_COST
}

async fn register_paid(contract: &near_workspaces::Contract, account: &Account) -> Result<()> {
    assert_eq!(storage_balance_of(contract, account).await?, 0);
    let built = sdk_record(
        account.id().as_str(),
        &account_seed_hex(account)?,
        contract.id().as_str(),
    )?;
    let record = built["record"].clone();
    let device_id = built["deviceId"].as_str().context("device id")?;
    let storage_bytes = built["storageBytes"].as_u64().context("storage bytes")?;
    let deposit = deposit_for(storage_bytes, 0);
    let paid = account
        .call(contract.id(), "execute")
        .args_json(set_request(
            &format!("dm_device/{device_id}"),
            &record,
            true,
        ))
        .deposit(NearToken::from_yoctonear(deposit))
        .gas(Gas::from_tgas(200))
        .transact()
        .await?;
    assert!(
        paid.is_success(),
        "paid registration failed: {:?}",
        paid.failures()
    );
    let stored: Value = contract
        .view("get_one")
        .args_json(json!({ "key": format!("dm_device/{device_id}"), "account_id": account.id() }))
        .await?
        .json()?;
    assert_eq!(stored["value"]["device_id"], record["device_id"]);
    Ok(())
}

async fn allowance_of(contract: &near_workspaces::Contract, account: &Account) -> Result<u64> {
    let view: Value = contract
        .view("get_platform_allowance")
        .args_json(json!({ "account_id": account.id() }))
        .await?
        .json()?;
    Ok(view["current_allowance"].as_u64().unwrap_or(0))
}

async fn storage_balance_of(
    contract: &near_workspaces::Contract,
    account: &Account,
) -> Result<u128> {
    let view: Option<Value> = contract
        .view("get_storage_balance")
        .args_json(json!({ "account_id": account.id() }))
        .await?
        .json()?;
    let Some(view) = view else {
        return Ok(0);
    };
    let text = view["balance"].as_str().unwrap_or("0");
    Ok(text.parse().unwrap_or(0))
}

fn set_request(path: &str, value: &Value, refund: bool) -> Value {
    set_data(&json!({ path: value }), refund)
}

fn set_data(data: &Value, refund: bool) -> Value {
    json!({
        "request": {
            "action": { "type": "set", "data": data },
            "options": if refund { json!({ "refund_unused_deposit": true }) } else { Value::Null }
        }
    })
}

fn find_failure(value: &Value) -> Option<Value> {
    match value {
        Value::Object(map) => {
            if let Some(failure) = map.get("Failure") {
                return Some(failure.clone());
            }
            for child in map.values() {
                if let Some(found) = find_failure(child) {
                    return Some(found);
                }
            }
            None
        }
        Value::Array(items) => {
            for child in items {
                if let Some(found) = find_failure(child) {
                    return Some(found);
                }
            }
            None
        }
        _ => None,
    }
}

fn broadcast_signed_tx(rpc: &str, signed: &SignedTransaction) -> Result<Value> {
    let encoded = B64.encode(borsh::to_vec(signed)?);
    let body = serde_json::to_vec(&json!({
        "jsonrpc": "2.0",
        "id": "dm-delegate",
        "method": "broadcast_tx_commit",
        "params": [encoded],
    }))?;
    let mut child = Command::new("curl")
        .args([
            "-sS",
            "-X",
            "POST",
            rpc,
            "-H",
            "content-type: application/json",
            "--data-binary",
            "@-",
        ])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .context("curl sandbox rpc")?;
    child.stdin.take().context("curl stdin")?.write_all(&body)?;
    let output = child.wait_with_output()?;
    if !output.status.success() {
        anyhow::bail!(
            "sandbox rpc failed: {}",
            String::from_utf8_lossy(&output.stderr)
        );
    }
    serde_json::from_slice(&output.stdout).context("sandbox rpc json")
}

async fn submit_delegate(
    worker: &near_workspaces::Worker<near_workspaces::network::Sandbox>,
    alice: &Account,
    relayer: &Account,
    contract_id: &near_workspaces::AccountId,
    args: Vec<u8>,
    deposit: u128,
) -> Result<Value> {
    let secret = alice
        .secret_key()
        .to_string()
        .parse::<near_crypto::SecretKey>()?;
    let public_key = secret.public_key();
    let inner_signer = InMemorySigner::from_secret_key(alice.id().as_str().parse()?, secret);
    let access = alice
        .view_access_key(&alice.secret_key().public_key())
        .await?;
    let block = worker.view_block().await?;
    let inner = Action::FunctionCall(Box::new(FunctionCallAction {
        method_name: "execute".into(),
        args,
        gas: near_primitives::gas::Gas::from_teragas(200),
        deposit: NearToken::from_yoctonear(deposit),
    }));
    let inner: NonDelegateAction = inner.try_into().context("function call action")?;
    let delegate = DelegateAction {
        sender_id: alice.id().as_str().parse()?,
        receiver_id: contract_id.as_str().parse()?,
        actions: vec![inner],
        nonce: access.nonce + 1,
        max_block_height: block.height() + 100,
        public_key,
    };
    let signature = inner_signer.sign(delegate.get_nep461_hash().as_ref());
    let signed = SignedDelegateAction {
        delegate_action: delegate,
        signature,
    };
    assert!(signed.verify(), "delegate must self-verify");

    let relayer_secret = relayer
        .secret_key()
        .to_string()
        .parse::<near_crypto::SecretKey>()?;
    let relayer_id: near_primitives::types::AccountId = relayer.id().as_str().parse()?;
    let alice_id: near_primitives::types::AccountId = alice.id().as_str().parse()?;
    let relayer_signer = InMemorySigner::from_secret_key(relayer_id.clone(), relayer_secret);
    let relayer_access = relayer
        .view_access_key(&relayer.secret_key().public_key())
        .await?;
    let block_hash = near_primitives::hash::CryptoHash(block.hash().0);
    let tx = SignedTransaction::from_actions(
        relayer_access.nonce + 1,
        relayer_id,
        alice_id,
        &relayer_signer,
        vec![Action::Delegate(Box::new(signed))],
        block_hash,
    );
    let response = broadcast_signed_tx(&worker.rpc_addr(), &tx)?;
    if response.get("error").is_some() {
        anyhow::bail!("delegate broadcast failed: {response}");
    }
    let status = &response["result"]["status"];
    if status.get("Failure").is_some() {
        anyhow::bail!("delegate transaction failed: {status}");
    }
    Ok(response)
}

#[tokio::test]
async fn dm_device_registers_by_delegate_and_by_paid_wallet() -> Result<()> {
    let worker = setup_sandbox().await?;
    let root = worker.root_account()?;
    let wasm = load_wasm()?;
    let contract = worker.dev_deploy(&wasm).await?;
    let initialized = contract.call("new").args_json(json!({})).transact().await?;
    assert!(
        initialized.is_success(),
        "new: {:?}",
        initialized.failures()
    );
    let activated = contract
        .call("activate_contract")
        .deposit(NearToken::from_yoctonear(1))
        .transact()
        .await?;
    assert!(
        activated.is_success(),
        "activate: {:?}",
        activated.failures()
    );

    let alice = root
        .create_subaccount("alice")
        .initial_balance(TEN_NEAR)
        .transact()
        .await?
        .into_result()?;
    let relayer = root
        .create_subaccount("relayer")
        .initial_balance(TEN_NEAR)
        .transact()
        .await?
        .into_result()?;

    let unsponsored = root
        .create_subaccount("plain")
        .initial_balance(TEN_NEAR)
        .transact()
        .await?
        .into_result()?;
    register_paid(&contract, &unsponsored).await?;

    let long_id: near_workspaces::AccountId = format!("{}z", "a".repeat(63)).parse()?;
    assert_eq!(long_id.as_str().len(), 64);
    let long = worker
        .create_tla(
            long_id,
            SecretKey::from_seed(KeyType::ED25519, "dm-device-64"),
        )
        .await?
        .into_result()?;
    let topped = root.transfer_near(long.id(), TEN_NEAR).await?;
    assert!(
        topped.is_success(),
        "fund 64-char account: {:?}",
        topped.failures()
    );
    register_paid(&contract, &long).await?;

    let funded = root
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "set",
                    "data": {
                        "storage/platform_pool_deposit": {
                            "amount": "1000000000000000000000000"
                        }
                    }
                },
                "options": { "refund_unused_deposit": true }
            }
        }))
        .deposit(NearToken::from_near(1))
        .gas(Gas::from_tgas(100))
        .transact()
        .await?;
    assert!(
        funded.is_success(),
        "platform pool deposit failed: {:?}",
        funded.failures()
    );

    let seed = account_seed_hex(&alice)?;
    let built = sdk_record(alice.id().as_str(), &seed, contract.id().as_str())?;
    let record = built["record"].clone();
    let device_id = built["deviceId"].as_str().context("device id")?.to_string();
    let storage_bytes = built["storageBytes"].as_u64().context("storage bytes")?;
    eprintln!("DM_DEVICE_RECORD_BYTES={storage_bytes}");
    assert!(storage_bytes < 3200, "record is {storage_bytes} bytes");
    assert!(
        storage_bytes * 2 < 8000,
        "two records must fit in 8000 bytes"
    );
    assert!(record["acct_sig"].get("message").is_none());

    let path = format!("dm_device/{device_id}");
    let delegated = submit_delegate(
        &worker,
        &alice,
        &relayer,
        contract.id(),
        serde_json::to_vec(&set_request(&path, &record, true))?,
        1,
    )
    .await?;
    assert!(
        delegated["result"]["status"].get("Failure").is_none(),
        "delegate registration failed: {delegated}"
    );
    if let Some(failure) = find_failure(&delegated) {
        anyhow::bail!("delegate receipt failed: {failure}");
    }

    let stored: Value = contract
        .view("get_one")
        .args_json(json!({ "key": path, "account_id": alice.id() }))
        .await?
        .json()?;
    assert_eq!(stored["value"]["device_id"], record["device_id"]);
    assert!(stored["value"]["acct_sig"].get("message").is_none());
    assert_eq!(storage_balance_of(&contract, &alice).await?, 0);
    let remaining = allowance_of(&contract, &alice).await?;
    assert!(remaining < 8000);
    assert!(remaining + storage_bytes <= 8000);

    for index in 0..40 {
        let left = allowance_of(&contract, &alice).await?;
        if left == 0 {
            break;
        }
        let pad = "x".repeat(48);
        let wrote = alice
            .call(contract.id(), "execute")
            .args_json(set_request(
                &format!("pad/{index}"),
                &Value::String(pad),
                true,
            ))
            .deposit(NearToken::from_yoctonear(1))
            .gas(Gas::from_tgas(80))
            .transact()
            .await?;
        if !wrote.is_success() {
            break;
        }
    }
    let exhausted = allowance_of(&contract, &alice).await?;
    assert!(
        exhausted < storage_bytes,
        "allowance {exhausted} still covers a {storage_bytes} byte device"
    );
    assert_eq!(storage_balance_of(&contract, &alice).await?, 0);

    let second = sdk_record(alice.id().as_str(), &seed, contract.id().as_str())?;
    let second_record = second["record"].clone();
    let second_id = second["deviceId"]
        .as_str()
        .context("second device")?
        .to_string();
    let second_bytes = second["storageBytes"].as_u64().context("second bytes")?;
    let deposit = deposit_for(second_bytes, exhausted);
    assert_ne!(deposit, 1);
    let paid = alice
        .call(contract.id(), "execute")
        .args_json(set_request(
            &format!("dm_device/{second_id}"),
            &second_record,
            true,
        ))
        .deposit(NearToken::from_yoctonear(deposit))
        .gas(Gas::from_tgas(200))
        .transact()
        .await?;
    assert!(
        paid.is_success(),
        "wallet registration with {deposit} yocto failed: {:?}",
        paid.failures()
    );
    let saved: Value = contract
        .view("get_one")
        .args_json(json!({
            "key": format!("dm_device/{second_id}"),
            "account_id": alice.id()
        }))
        .await?
        .json()?;
    assert_eq!(saved["value"]["device_id"], second_record["device_id"]);

    let denied = alice
        .call(contract.id(), "execute_session")
        .args_json(set_request("dm_device/denied", &json!({ "v": 1 }), false))
        .deposit(NearToken::from_yoctonear(1))
        .gas(Gas::from_tgas(50))
        .transact()
        .await?;
    assert!(!denied.is_success(), "execute_session must deny dm_device");
    let failure = format!("{:?}", denied.failures());
    let lower = failure.to_ascii_lowercase();
    assert!(
        lower.contains("permission") || lower.contains("unreachable"),
        "expected a permission denial or unreachable trap, got {failure}"
    );
    Ok(())
}

async fn register_paid_id(
    contract: &near_workspaces::Contract,
    account: &Account,
) -> Result<String> {
    let built = sdk_record(
        account.id().as_str(),
        &account_seed_hex(account)?,
        contract.id().as_str(),
    )?;
    let record = built["record"].clone();
    let device_id = built["deviceId"].as_str().context("device id")?.to_string();
    let storage_bytes = built["storageBytes"].as_u64().context("storage bytes")?;
    let deposit = deposit_for(storage_bytes, allowance_of(contract, account).await?);
    let paid = account
        .call(contract.id(), "execute")
        .args_json(set_request(
            &format!("dm_device/{device_id}"),
            &record,
            true,
        ))
        .deposit(NearToken::from_yoctonear(deposit))
        .gas(Gas::from_tgas(200))
        .transact()
        .await?;
    assert!(
        paid.is_success(),
        "paid registration failed: {:?}",
        paid.failures()
    );
    Ok(device_id)
}

async fn list_device_keys(
    contract: &near_workspaces::Contract,
    account: &Account,
    from_key: Option<&str>,
    limit: u32,
) -> Result<Vec<Value>> {
    let listed: Vec<Value> = contract
        .view("list_keys")
        .args_json(json!({
            "prefix": format!("{}/dm_device/", account.id()),
            "from_key": from_key,
            "limit": limit,
            "with_values": true,
        }))
        .await?
        .json()?;
    Ok(listed)
}

#[tokio::test]
async fn dm_device_registers_by_delegate_and_by_paid_wallet_revoke_and_list_keys_pages(
) -> Result<()> {
    let worker = setup_sandbox().await?;
    let root = worker.root_account()?;
    let wasm = load_wasm()?;
    let contract = worker.dev_deploy(&wasm).await?;
    let initialized = contract.call("new").args_json(json!({})).transact().await?;
    assert!(
        initialized.is_success(),
        "new: {:?}",
        initialized.failures()
    );
    let activated = contract
        .call("activate_contract")
        .deposit(NearToken::from_yoctonear(1))
        .transact()
        .await?;
    assert!(
        activated.is_success(),
        "activate: {:?}",
        activated.failures()
    );

    let alice = root
        .create_subaccount("alice")
        .initial_balance(TEN_NEAR)
        .transact()
        .await?
        .into_result()?;
    let relayer = root
        .create_subaccount("relayer")
        .initial_balance(TEN_NEAR)
        .transact()
        .await?
        .into_result()?;

    let first_id = register_paid_id(&contract, &alice).await?;
    let second_id = register_paid_id(&contract, &alice).await?;
    let first_key = format!("{}/dm_device/{first_id}", alice.id());
    let second_key = format!("{}/dm_device/{second_id}", alice.id());

    let page = list_device_keys(&contract, &alice, None, 1).await?;
    assert_eq!(page.len(), 1, "limit 1 returns the first device");
    let cursor = page[0]["key"].as_str().context("page cursor")?.to_string();
    let next = list_device_keys(&contract, &alice, Some(&cursor), 1).await?;
    assert_eq!(next.len(), 1, "from_key returns the next device");
    assert_ne!(next[0]["key"].as_str(), Some(cursor.as_str()));
    let seen = [
        page[0]["key"].as_str().unwrap_or(""),
        next[0]["key"].as_str().unwrap_or(""),
    ];
    assert!(seen.contains(&first_key.as_str()));
    assert!(seen.contains(&second_key.as_str()));

    let delegated = submit_delegate(
        &worker,
        &alice,
        &relayer,
        contract.id(),
        serde_json::to_vec(&set_request(
            &format!("dm_device/{first_id}"),
            &Value::Null,
            true,
        ))?,
        1,
    )
    .await?;
    assert!(
        delegated["result"]["status"].get("Failure").is_none(),
        "delegate revoke failed: {delegated}"
    );
    if let Some(failure) = find_failure(&delegated) {
        anyhow::bail!("delegate revoke receipt failed: {failure}");
    }

    let after_delegate = list_device_keys(&contract, &alice, None, 50).await?;
    assert_eq!(after_delegate.len(), 1);
    assert_eq!(after_delegate[0]["key"].as_str(), Some(second_key.as_str()));
    let tombstone: Value = contract
        .view("get_one")
        .args_json(json!({ "key": format!("dm_device/{first_id}"), "account_id": alice.id() }))
        .await?
        .json()?;
    assert!(tombstone["value"].is_null(), "revoked device stays unread");

    let wallet = alice
        .call(contract.id(), "execute")
        .args_json(set_request(
            &format!("dm_device/{second_id}"),
            &Value::Null,
            true,
        ))
        .deposit(NearToken::from_yoctonear(1))
        .gas(Gas::from_tgas(80))
        .transact()
        .await?;
    assert!(
        wallet.is_success(),
        "wallet revoke failed: {:?}",
        wallet.failures()
    );
    let after_wallet = list_device_keys(&contract, &alice, None, 50).await?;
    assert!(
        after_wallet.is_empty(),
        "list_keys must omit tombstones, got {after_wallet:?}"
    );
    Ok(())
}

#[tokio::test]
async fn dm_backup_device_registers_on_plain_wasm() -> Result<()> {
    let worker = setup_sandbox().await?;
    let root = worker.root_account()?;
    let wasm = load_wasm()?;
    let contract = worker.dev_deploy(&wasm).await?;
    let initialized = contract.call("new").args_json(json!({})).transact().await?;
    assert!(
        initialized.is_success(),
        "new: {:?}",
        initialized.failures()
    );
    let activated = contract
        .call("activate_contract")
        .deposit(NearToken::from_yoctonear(1))
        .transact()
        .await?;
    assert!(
        activated.is_success(),
        "activate: {:?}",
        activated.failures()
    );
    let alice = root
        .create_subaccount("backup")
        .initial_balance(TEN_NEAR)
        .transact()
        .await?
        .into_result()?;
    let built = sdk_backup_record(
        alice.id().as_str(),
        &account_seed_hex(&alice)?,
        contract.id().as_str(),
    )?;
    let record = built["record"].clone();
    assert_eq!(record["device_id"], "backup");
    assert_eq!(record["role"], "backup");
    assert_eq!(record["kdf"]["alg"], "argon2id");
    let storage_bytes = built["storageBytes"].as_u64().context("storage bytes")?;
    let wrote = alice
        .call(contract.id(), "execute")
        .args_json(set_request("dm_device/backup", &record, true))
        .deposit(NearToken::from_yoctonear(deposit_for(storage_bytes, 0)))
        .gas(Gas::from_tgas(200))
        .transact()
        .await?;
    assert!(
        wrote.is_success(),
        "backup registration failed: {:?}",
        wrote.failures()
    );
    let stored: Value = contract
        .view("get_one")
        .args_json(json!({ "key": "dm_device/backup", "account_id": alice.id() }))
        .await?
        .json()?;
    assert_eq!(stored["value"]["device_id"], "backup");
    assert_eq!(stored["value"]["role"], "backup");
    assert_eq!(stored["value"]["kdf"]["m"], 65536);
    Ok(())
}

#[tokio::test]
async fn dm_device_pq_registers_and_revokes_both_keys() -> Result<()> {
    let worker = setup_sandbox().await?;
    let root = worker.root_account()?;
    let wasm = load_wasm()?;
    let contract = worker.dev_deploy(&wasm).await?;
    let initialized = contract.call("new").args_json(json!({})).transact().await?;
    assert!(
        initialized.is_success(),
        "new: {:?}",
        initialized.failures()
    );
    let activated = contract
        .call("activate_contract")
        .deposit(NearToken::from_yoctonear(1))
        .transact()
        .await?;
    assert!(
        activated.is_success(),
        "activate: {:?}",
        activated.failures()
    );
    let alice = root
        .create_subaccount("pq")
        .initial_balance(TEN_NEAR)
        .transact()
        .await?
        .into_result()?;
    let built = sdk_pq_record(
        alice.id().as_str(),
        &account_seed_hex(&alice)?,
        contract.id().as_str(),
    )?;
    let record = built["record"].clone();
    let companion = built["companion"].clone();
    let device_id = built["deviceId"].as_str().context("device id")?.to_string();
    let value_bytes = built["valueBytes"].as_u64().context("value bytes")?;
    let storage_bytes = built["storageBytes"].as_u64().context("storage bytes")?;
    assert!(
        value_bytes <= 10_240,
        "device record is {value_bytes} bytes"
    );
    let headroom = 10_240 - value_bytes;
    eprintln!("DM_PQ_RECORD_BYTES={value_bytes} HEADROOM={headroom}");
    assert!(
        (490..=575).contains(&headroom),
        "ML-DSA registration headroom is {headroom}"
    );
    assert!(record["acct_sig"]["public_key"]
        .as_str()
        .unwrap_or("")
        .starts_with("ml-dsa-65:"));
    assert!(record["mldsa"].is_null());
    assert_eq!(
        record["mldsa_sha256"].as_str().map(|value| value.len()),
        Some(64)
    );
    assert_eq!(companion["device_id"], record["device_id"]);
    let device_path = format!("dm_device/{device_id}");
    let pq_path = format!("dm_device_pq/{device_id}");
    let wrote = alice
        .call(contract.id(), "execute")
        .args_json(set_data(
            &json!({
                (device_path.clone()): record,
                (pq_path.clone()): companion,
            }),
            true,
        ))
        .deposit(NearToken::from_yoctonear(deposit_for(storage_bytes, 0)))
        .gas(Gas::from_tgas(300))
        .transact()
        .await?;
    assert!(
        wrote.is_success(),
        "atomic PQ registration failed: {:?}",
        wrote.failures()
    );
    let stored: Value = contract
        .view("get_one")
        .args_json(json!({ "key": device_path, "account_id": alice.id() }))
        .await?
        .json()?;
    let stored_pq: Value = contract
        .view("get_one")
        .args_json(json!({ "key": pq_path, "account_id": alice.id() }))
        .await?
        .json()?;
    assert_eq!(stored["value"]["device_id"], record["device_id"]);
    assert_eq!(stored["value"]["mldsa_sha256"], record["mldsa_sha256"]);
    assert_eq!(stored_pq["value"]["mldsa"], companion["mldsa"]);

    let revoked = alice
        .call(contract.id(), "execute")
        .args_json(set_data(
            &json!({
                (device_path.clone()): Value::Null,
                (pq_path.clone()): Value::Null,
            }),
            true,
        ))
        .deposit(NearToken::from_yoctonear(1))
        .gas(Gas::from_tgas(200))
        .transact()
        .await?;
    assert!(
        revoked.is_success(),
        "atomic PQ revoke failed: {:?}",
        revoked.failures()
    );
    let gone: Value = contract
        .view("get_one")
        .args_json(json!({ "key": device_path, "account_id": alice.id() }))
        .await?
        .json()?;
    let gone_pq: Value = contract
        .view("get_one")
        .args_json(json!({ "key": pq_path, "account_id": alice.id() }))
        .await?
        .json()?;
    assert!(gone["value"].is_null(), "device record must be deleted");
    assert!(gone_pq["value"].is_null(), "companion key must be deleted");
    Ok(())
}

async fn deploy_live_core(
    worker: &near_workspaces::Worker<near_workspaces::network::Sandbox>,
    wasm: &[u8],
) -> Result<near_workspaces::Contract> {
    let contract = worker.dev_deploy(wasm).await?;
    let initialized = contract.call("new").args_json(json!({})).transact().await?;
    assert!(
        initialized.is_success(),
        "new: {:?}",
        initialized.failures()
    );
    let activated = contract
        .call("activate_contract")
        .deposit(NearToken::from_yoctonear(1))
        .transact()
        .await?;
    assert!(
        activated.is_success(),
        "activate: {:?}",
        activated.failures()
    );
    Ok(contract)
}

async fn fund_platform_pool(root: &Account, contract: &near_workspaces::Contract) -> Result<()> {
    let funded = root
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "set",
                    "data": {
                        "storage/platform_pool_deposit": {
                            "amount": "1000000000000000000000000"
                        }
                    }
                },
                "options": { "refund_unused_deposit": true }
            }
        }))
        .deposit(NearToken::from_near(1))
        .gas(Gas::from_tgas(100))
        .transact()
        .await?;
    assert!(
        funded.is_success(),
        "platform pool deposit failed: {:?}",
        funded.failures()
    );
    Ok(())
}

async fn config_bytes(contract: &near_workspaces::Contract) -> Result<(u64, u64, u64)> {
    let config: Value = contract
        .view("get_config")
        .args_json(json!({}))
        .await?
        .json()?;
    Ok((
        config["platform_onboarding_bytes"]
            .as_u64()
            .context("platform_onboarding_bytes")?,
        config["platform_allowance_max_bytes"]
            .as_u64()
            .context("platform_allowance_max_bytes")?,
        config["platform_daily_refill_bytes"]
            .as_u64()
            .context("platform_daily_refill_bytes")?,
    ))
}

async fn pq_one_yocto_onboarding(
    worker: &near_workspaces::Worker<near_workspaces::network::Sandbox>,
    root: &Account,
    contract: &near_workspaces::Contract,
    seed: &str,
) -> Result<u64> {
    let long_id: near_workspaces::AccountId = format!("{}z", "a".repeat(63)).parse()?;
    assert_eq!(long_id.as_str().len(), 64);
    let alice = worker
        .create_tla(long_id, SecretKey::from_seed(KeyType::ED25519, seed))
        .await?
        .into_result()?;
    let topped = root.transfer_near(alice.id(), TEN_NEAR).await?;
    assert!(
        topped.is_success(),
        "fund 64-char account: {:?}",
        topped.failures()
    );
    let relayer = root
        .create_subaccount("relayer")
        .initial_balance(TEN_NEAR)
        .transact()
        .await?
        .into_result()?;
    fund_platform_pool(root, contract).await?;
    let callback_url = "https://onsocial.test/callback/x";
    assert_eq!(callback_url.len(), 32);
    let built = sdk_pq_ed25519_record_with_callback(
        alice.id().as_str(),
        &account_seed_hex(&alice)?,
        contract.id().as_str(),
        callback_url,
    )?;
    let record = built["record"].clone();
    let companion = built["companion"].clone();
    let device_id = built["deviceId"].as_str().context("device id")?.to_string();
    let storage_bytes = built["storageBytes"].as_u64().context("storage bytes")?;
    eprintln!(
        "DM_PQ_ONBOARDING_BYTES storage_bytes={storage_bytes} account_len={}",
        alice.id().as_str().len()
    );
    assert_eq!(
        record["acct_sig"]["callback_url"].as_str(),
        Some(callback_url)
    );
    assert!(record["acct_sig"]["public_key"]
        .as_str()
        .unwrap_or("")
        .starts_with("ed25519:"));
    assert!(record.get("mldsa_sha256").is_some());
    let device_path = format!("dm_device/{device_id}");
    let pq_path = format!("dm_device_pq/{device_id}");
    let delegated = submit_delegate(
        worker,
        &alice,
        &relayer,
        contract.id(),
        serde_json::to_vec(&set_data(
            &json!({
                (device_path.clone()): record,
                (pq_path.clone()): companion,
            }),
            true,
        ))?,
        1,
    )
    .await?;
    assert!(
        delegated["result"]["status"].get("Failure").is_none(),
        "delegate PQ registration failed: {delegated}"
    );
    if let Some(failure) = find_failure(&delegated) {
        anyhow::bail!("delegate PQ receipt failed: {failure}");
    }
    let stored: Value = contract
        .view("get_one")
        .args_json(json!({ "key": device_path, "account_id": alice.id() }))
        .await?
        .json()?;
    let stored_pq: Value = contract
        .view("get_one")
        .args_json(json!({ "key": pq_path, "account_id": alice.id() }))
        .await?
        .json()?;
    assert_eq!(stored["value"]["mldsa_sha256"], record["mldsa_sha256"]);
    assert_eq!(stored_pq["value"]["device_id"], companion["device_id"]);
    let used = used_bytes_of(contract, alice.id().as_str()).await?;
    eprintln!("DM_PQ_ONBOARDING_USED_BYTES={used}");
    assert!(
        used <= 8000,
        "fully metered 1-yocto PQ onboarding used_bytes={used} exceeds the 8000B grant"
    );
    let remaining = allowance_of(contract, &alice).await?;
    assert!(
        remaining < 8000,
        "onboarding grant should be partly consumed, remaining={remaining}"
    );
    Ok(used)
}

#[tokio::test]
async fn dm_device_pq_ed25519_fits_the_onboarding_grant() -> Result<()> {
    let worker = setup_sandbox().await?;
    let root = worker.root_account()?;
    let wasm = load_wasm()?;
    let contract = deploy_live_core(&worker, &wasm).await?;
    let (onboarding, max, refill) = config_bytes(&contract).await?;
    assert_eq!(onboarding, 8000);
    assert_eq!(max, 8000);
    assert_eq!(refill, 3000);
    pq_one_yocto_onboarding(&worker, &root, &contract, "dm-pq-grant-64").await?;
    Ok(())
}

#[tokio::test]
async fn dm_device_pq_ed25519_fits_after_upgrade_from_six_thousand() -> Result<()> {
    let worker = setup_sandbox().await?;
    let root = worker.root_account()?;
    let old_wasm = load_old_wasm()?;
    let new_wasm = load_wasm()?;
    let contract = deploy_live_core(&worker, &old_wasm).await?;
    let (onboarding, max, refill) = config_bytes(&contract).await?;
    assert_eq!(onboarding, 6000, "pre-upgrade onboarding must be 6000");
    assert_eq!(max, 6000, "pre-upgrade allowance max must be 6000");
    assert_eq!(refill, 3000);

    let upgraded = contract
        .as_account()
        .call(contract.id(), "update_contract")
        .args(new_wasm)
        .deposit(NearToken::from_yoctonear(1))
        .gas(Gas::from_tgas(300))
        .transact()
        .await?;
    assert!(
        upgraded.is_success(),
        "upgrade from 6000B wasm failed: {:?}",
        upgraded.failures()
    );
    let (onboarding_after, max_after, refill_after) = config_bytes(&contract).await?;
    assert_eq!(
        onboarding_after, 6000,
        "upgrade must keep stored platform_onboarding_bytes"
    );
    assert_eq!(
        max_after, 6000,
        "upgrade must keep stored platform_allowance_max_bytes"
    );
    assert_eq!(refill_after, 3000);

    let patched = contract
        .as_account()
        .call(contract.id(), "update_config")
        .args_json(json!({
            "update": {
                "platform_onboarding_bytes": 8000,
                "platform_allowance_max_bytes": 8000
            }
        }))
        .deposit(NearToken::from_yoctonear(1))
        .gas(Gas::from_tgas(50))
        .transact()
        .await?;
    assert!(
        patched.is_success(),
        "dual-field update_config failed: {:?}",
        patched.failures()
    );
    let (onboarding_raised, max_raised, refill_raised) = config_bytes(&contract).await?;
    assert_eq!(onboarding_raised, 8000);
    assert_eq!(max_raised, 8000);
    assert_eq!(refill_raised, 3000);

    pq_one_yocto_onboarding(&worker, &root, &contract, "dm-pq-upgrade-64").await?;
    Ok(())
}

async fn used_bytes_of(contract: &near_workspaces::Contract, account_id: &str) -> Result<u64> {
    let storage: Option<Value> = contract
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

#[tokio::test]
async fn dm_device_legacy_revoke_deletes_both_null_keys() -> Result<()> {
    let worker = setup_sandbox().await?;
    let root = worker.root_account()?;
    let wasm = load_wasm()?;
    let contract = worker.dev_deploy(&wasm).await?;
    let initialized = contract.call("new").args_json(json!({})).transact().await?;
    assert!(
        initialized.is_success(),
        "new: {:?}",
        initialized.failures()
    );
    let activated = contract
        .call("activate_contract")
        .deposit(NearToken::from_yoctonear(1))
        .transact()
        .await?;
    assert!(
        activated.is_success(),
        "activate: {:?}",
        activated.failures()
    );
    let alice = root
        .create_subaccount("legacy")
        .initial_balance(TEN_NEAR)
        .transact()
        .await?
        .into_result()?;
    let built = sdk_record(
        alice.id().as_str(),
        &account_seed_hex(&alice)?,
        contract.id().as_str(),
    )?;
    let record = built["record"].clone();
    let device_id = built["deviceId"].as_str().context("device id")?.to_string();
    let storage_bytes = built["storageBytes"].as_u64().context("storage bytes")?;
    assert!(record.get("mldsa_sha256").is_none());
    let device_path = format!("dm_device/{device_id}");
    let pq_path = format!("dm_device_pq/{device_id}");
    let wrote = alice
        .call(contract.id(), "execute")
        .args_json(set_request(&device_path, &record, true))
        .deposit(NearToken::from_yoctonear(deposit_for(storage_bytes, 0)))
        .gas(Gas::from_tgas(200))
        .transact()
        .await?;
    assert!(
        wrote.is_success(),
        "legacy registration failed: {:?}",
        wrote.failures()
    );
    let absent: Value = contract
        .view("get_one")
        .args_json(json!({ "key": pq_path, "account_id": alice.id() }))
        .await?
        .json()?;
    assert!(
        absent["value"].is_null(),
        "legacy device has no companion key"
    );
    let revoked = alice
        .call(contract.id(), "execute")
        .args_json(set_data(
            &json!({
                (device_path.clone()): Value::Null,
                (pq_path.clone()): Value::Null,
            }),
            true,
        ))
        .deposit(NearToken::from_yoctonear(1))
        .gas(Gas::from_tgas(200))
        .transact()
        .await?;
    assert!(
        revoked.is_success(),
        "legacy dual-null revoke failed: {:?}",
        revoked.failures()
    );
    let gone: Value = contract
        .view("get_one")
        .args_json(json!({ "key": device_path, "account_id": alice.id() }))
        .await?
        .json()?;
    let gone_pq: Value = contract
        .view("get_one")
        .args_json(json!({ "key": pq_path, "account_id": alice.id() }))
        .await?
        .json()?;
    assert!(
        gone["value"].is_null(),
        "legacy device record must be deleted"
    );
    assert!(
        gone_pq["value"].is_null(),
        "missing companion delete must succeed"
    );
    Ok(())
}

fn assert_pq_session_refused(
    outcome: &near_workspaces::result::ExecutionFinalResult,
    full_path: &str,
) {
    assert!(
        !outcome.is_success(),
        "session key changed {full_path}: {outcome:?}"
    );
    let text = format!("{:?}", outcome.failures());
    let message = format!("Permission denied: write on {full_path}");
    assert!(
        crate::execute_app_auth::refusal_matches(&text, &message),
        "expected {message:?} or the unreachable trap, got {text}"
    );
    eprintln!("DM_DEVICE_PQ_SESSION_REFUSAL path={full_path} {text}");
}

/// A function-call session key must not overwrite or delete `dm_device_pq/{id}`.
#[tokio::test]
async fn dm_device_pq_execute_session_refuses_write_and_delete() -> Result<()> {
    let worker = setup_sandbox().await?;
    let root = worker.root_account()?;
    let wasm = load_wasm()?;
    let contract = worker.dev_deploy(&wasm).await?;
    let initialized = contract.call("new").args_json(json!({})).transact().await?;
    assert!(
        initialized.is_success(),
        "new: {:?}",
        initialized.failures()
    );
    let activated = contract
        .call("activate_contract")
        .deposit(NearToken::from_yoctonear(1))
        .transact()
        .await?;
    assert!(
        activated.is_success(),
        "activate: {:?}",
        activated.failures()
    );

    let alice = root
        .create_subaccount("alice")
        .initial_balance(TEN_NEAR)
        .transact()
        .await?
        .into_result()?;
    let deposit = NearToken::from_near(1);
    let funded = alice
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "set",
                    "data": { "storage/deposit": { "amount": deposit.as_yoctonear().to_string() } }
                }
            }
        }))
        .deposit(deposit)
        .gas(Gas::from_tgas(100))
        .transact()
        .await?;
    assert!(
        funded.is_success(),
        "storage deposit: {:?}",
        funded.failures()
    );

    let path = "dm_device_pq/phone";
    let full_path = format!("{}/{}", alice.id(), path);
    let stored_value = json!("pq-key");
    let wrote = alice
        .call(contract.id(), "execute")
        .args_json(set_request(path, &stored_value, false))
        .deposit(NearToken::from_yoctonear(1))
        .gas(Gas::from_tgas(100))
        .transact()
        .await?;
    assert!(
        wrote.is_success(),
        "wallet must store the companion key: {:?}",
        wrote.failures()
    );

    let secret = SecretKey::from_random(KeyType::ED25519);
    let added = alice
        .batch(alice.id())
        .add_key(
            secret.public_key(),
            AccessKey::function_call_access(
                contract.id(),
                &["execute_session"],
                Some(NearToken::from_near(2)),
            ),
        )
        .transact()
        .await?;
    assert!(added.is_success(), "AddKey failed: {:?}", added.failures());
    let session = Account::from_secret_key(alice.id().clone(), secret, &worker);

    let replaced = session
        .call(contract.id(), "execute_session")
        .args_json(set_request(path, &json!("replaced"), false))
        .gas(Gas::from_tgas(150))
        .transact()
        .await?;
    assert_pq_session_refused(&replaced, &full_path);

    let deleted = session
        .call(contract.id(), "execute_session")
        .args_json(set_request(path, &Value::Null, false))
        .gas(Gas::from_tgas(150))
        .transact()
        .await?;
    assert_pq_session_refused(&deleted, &full_path);

    let stored: Value = contract
        .view("get_one")
        .args_json(json!({ "key": path, "account_id": alice.id() }))
        .await?
        .json()?;
    assert_eq!(stored["value"], stored_value, "{stored}");
    assert_eq!(stored["deleted"], false, "{stored}");
    Ok(())
}
