//! Live sandbox proof that an ML-DSA-65 key permission fits in NEAR storage.
//!
//! The unfixed key is `{owner}/key_permissions/{ml-dsa-65:<base58>}` and is past
//! `max_length_storage_key` (2,048). This test deploys the contract wasm and
//! checks the grant, the view, the on-chain key bytes, and a wallet-signed
//! cross-account `set` from an ML-DSA-65 access key.
//!
//! Wasm selection, in order:
//! - `CORE_ONSOCIAL_WASM` when set (one file; the value is not baked into source)
//! - `target/wasm32-unknown-unknown/release/core_onsocial.wasm` (plain `cargo build`)
//! - `target/near/core_onsocial/core_onsocial.wasm` (`cargo near build` / `make build-contract-core-onsocial`)
//!
//! Every candidate that exists is exercised. Paths are relative to this crate.

use near_sdk::PublicKey as SdkPublicKey;
use near_workspaces::types::{KeyType, NearToken, SecretKey};
use near_workspaces::{Account, Contract};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::path::PathBuf;
use std::str::FromStr;
use std::time::{SystemTime, UNIX_EPOCH};

const MAX_STORAGE_KEY_LEN: usize = 2048;
const ONE_NEAR: NearToken = NearToken::from_near(1);
const TEN_NEAR: NearToken = NearToken::from_near(10);
const ED25519_KEY: &str = "ed25519:DcA2MzgpJbrUATQLLceocVckhhAqrkingax4oJ9kZ847";
const SECP256K1_KEY: &str =
    "secp256k1:4S55ApgNWn8YKQL5J2uuxtfZrYXQZqBs8BUJTqGv3us4cAefggxxMLavbor7u47x4BfUhDRkfFBpW2rJTU6YMxux";

/// Step 1 stores `DataEntry` keys as `0x20` plus the original raw key.
fn v1_data_entry_key(expected: &[u8]) -> Vec<u8> {
    let mut key = Vec::with_capacity(1 + expected.len());
    key.push(0x20);
    key.extend_from_slice(expected);
    key
}

fn wasm_candidates() -> Vec<(&'static str, PathBuf)> {
    let manifest = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    vec![
        (
            "plain-cargo-wasm",
            manifest.join("../target/wasm32-unknown-unknown/release/core_onsocial.wasm"),
        ),
        (
            "cargo-near-wasm",
            manifest.join("../target/near/core_onsocial/core_onsocial.wasm"),
        ),
    ]
}

fn load_wasms() -> anyhow::Result<Vec<(&'static str, Vec<u8>)>> {
    if std::env::var_os("CORE_ONSOCIAL_WASM").is_some() {
        let path = PathBuf::from(std::env::var("CORE_ONSOCIAL_WASM")?);
        let bytes = std::fs::read(&path).map_err(|err| anyhow::anyhow!("read wasm: {err}"))?;
        return Ok(vec![("CORE_ONSOCIAL_WASM", bytes)]);
    }

    let found: Vec<_> = wasm_candidates()
        .into_iter()
        .filter(|(_, path)| path.is_file())
        .filter_map(|(label, path)| std::fs::read(&path).ok().map(|bytes| (label, bytes)))
        .collect();
    if found.is_empty() {
        anyhow::bail!(
            "core_onsocial.wasm not found. Build with cargo (wasm32-unknown-unknown) and/or cargo near build / make build-contract-core-onsocial."
        );
    }
    Ok(found)
}

fn hex_encode(bytes: &[u8]) -> String {
    const HEX: &[u8; 16] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        out.push(char::from(HEX[usize::from(byte >> 4)]));
        out.push(char::from(HEX[usize::from(byte & 0x0f)]));
    }
    out
}

fn mldsa_handle(public_key: &str) -> anyhow::Result<String> {
    let parsed = SdkPublicKey::from_str(public_key)?;
    let digest = Sha256::digest(parsed.as_bytes());
    Ok(format!("ml-dsa-65-sha256:{}", hex_encode(&digest)))
}

fn require_success(
    res: &near_workspaces::result::ExecutionFinalResult,
    step: &str,
) -> anyhow::Result<()> {
    if res.is_success() {
        return Ok(());
    }
    anyhow::bail!("{step} failed: {res:?}")
}

async fn deploy_and_init(
    worker: &near_workspaces::Worker<near_workspaces::network::Sandbox>,
    wasm: &[u8],
) -> anyhow::Result<Contract> {
    let contract = worker.dev_deploy(wasm).await?;
    let _ = contract.call("new").args_json(json!({})).transact().await?;
    let _ = contract
        .call("activate_contract")
        .deposit(NearToken::from_yoctonear(1))
        .transact()
        .await?;
    Ok(contract)
}

async fn create_user(root: &Account, name: &str, balance: NearToken) -> anyhow::Result<Account> {
    let user = root
        .create_subaccount(name)
        .initial_balance(balance)
        .transact()
        .await?
        .into_result()?;
    Ok(user)
}

async fn exercise(
    label: &str,
    wasm: &[u8],
    signer_sk: SecretKey,
    pk_string: &str,
) -> anyhow::Result<()> {
    let worker = near_workspaces::sandbox().await?;
    let root = worker.root_account()?;
    let contract = deploy_and_init(&worker, wasm).await?;
    let alice = create_user(&root, "alice", TEN_NEAR).await?;
    let alice_id = alice.id().to_string();

    let legacy = format!("{alice_id}/key_permissions/{pk_string}");
    assert!(
        legacy.len() > MAX_STORAGE_KEY_LEN,
        "{label}: unfixed key is {} bytes",
        legacy.len()
    );

    let deposit = alice
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": { "type": "set", "data": {
                    "storage/deposit": {"amount": "1000000000000000000000000"}
                } },
                "options": null
            }
        }))
        .deposit(ONE_NEAR)
        .gas(near_workspaces::types::Gas::from_tgas(100))
        .transact()
        .await?;
    require_success(&deposit, "storage deposit")?;

    let before: u8 = contract
        .view("get_key_permissions")
        .args_json(json!({
            "owner": alice.id(),
            "public_key": pk_string,
            "path": "profile/"
        }))
        .await?
        .json()?;
    assert_eq!(before, 0, "{label}: missing ML-DSA grant should read as 0");

    let grant = alice
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "set_key_permission",
                    "public_key": pk_string,
                    "path": "profile/",
                    "level": 1,
                    "expires_at": null
                }
            }
        }))
        .deposit(NearToken::from_yoctonear(1))
        .gas(near_workspaces::types::Gas::from_tgas(200))
        .transact()
        .await?;
    require_success(&grant, &format!("{label}: set_key_permission ml-dsa-65"))?;

    let level: u8 = contract
        .view("get_key_permissions")
        .args_json(json!({
            "owner": alice.id(),
            "public_key": pk_string,
            "path": format!("{alice_id}/profile/")
        }))
        .await?
        .json()?;
    assert_eq!(level, 1, "{label}: granted ML-DSA key should be WRITE");

    for classical in [ED25519_KEY, SECP256K1_KEY] {
        let res = alice
            .call(contract.id(), "execute_admin")
            .args_json(json!({
                "request": {
                    "action": {
                        "type": "set_key_permission",
                        "public_key": classical,
                        "path": "profile/",
                        "level": 1,
                        "expires_at": null
                    }
                }
            }))
            .deposit(NearToken::from_yoctonear(1))
            .gas(near_workspaces::types::Gas::from_tgas(80))
            .transact()
            .await?;
        require_success(&res, &format!("{label}: set_key_permission {classical}"))?;
    }

    let handle = mldsa_handle(pk_string)?;
    let expected_mldsa = format!("{alice_id}/key_permissions/{handle}/profile/");
    let expected_ed = format!("{alice_id}/key_permissions/{ED25519_KEY}/profile/");
    let expected_secp = format!("{alice_id}/key_permissions/{SECP256K1_KEY}/profile/");
    let expected_mldsa_v1 = v1_data_entry_key(expected_mldsa.as_bytes());
    let expected_ed_v1 = v1_data_entry_key(expected_ed.as_bytes());
    let expected_secp_v1 = v1_data_entry_key(expected_secp.as_bytes());
    assert!(expected_mldsa.len() < MAX_STORAGE_KEY_LEN);
    assert!(expected_mldsa_v1.len() <= MAX_STORAGE_KEY_LEN);
    assert!(
        expected_mldsa.len() < 512,
        "{label}: handle key {}",
        expected_mldsa.len()
    );

    let state = contract.view_state().await?;
    let mut saw_mldsa = false;
    let mut saw_ed = false;
    let mut saw_secp = false;
    let body = pk_string
        .strip_prefix("ml-dsa-65:")
        .expect("ml-dsa-65 prefix");
    for (key_bytes, _) in state.iter() {
        assert!(
            key_bytes.len() <= MAX_STORAGE_KEY_LEN,
            "{label}: storage key is {} bytes",
            key_bytes.len()
        );
        let Ok(key) = String::from_utf8(key_bytes.clone()) else {
            continue;
        };
        assert!(
            !key.contains(body),
            "{label}: raw ML-DSA public key leaked into a storage key"
        );
        assert!(
            key_bytes.as_slice() != expected_mldsa.as_bytes()
                && key_bytes.as_slice() != expected_ed.as_bytes()
                && key_bytes.as_slice() != expected_secp.as_bytes(),
            "{label}: legacy unprefixed DataEntry key was written"
        );
        if key_bytes.as_slice() == expected_mldsa_v1.as_slice() {
            saw_mldsa = true;
        }
        if key_bytes.as_slice() == expected_ed_v1.as_slice() {
            saw_ed = true;
        }
        if key_bytes.as_slice() == expected_secp_v1.as_slice() {
            saw_secp = true;
        }
    }
    assert!(saw_mldsa, "{label}: compact ML-DSA storage key missing");
    assert!(saw_ed, "{label}: ed25519 storage key bytes changed");
    assert!(saw_secp, "{label}: secp256k1 storage key bytes changed");

    let nanos = SystemTime::now().duration_since(UNIX_EPOCH)?.as_nanos();
    let bob_id: near_workspaces::AccountId = format!("pq{nanos}").parse()?;
    let bob = worker.create_tla(bob_id, signer_sk).await?.into_result()?;

    let write = bob
        .call(contract.id(), "execute")
        .args_json(json!({
            "request": {
                "target_account": alice.id(),
                "action": { "type": "set", "data": {
                    "profile/name": "via ml-dsa-65"
                } },
                "options": null
            }
        }))
        .deposit(ONE_NEAR)
        .gas(near_workspaces::types::Gas::from_tgas(250))
        .transact()
        .await?;
    require_success(&write, &format!("{label}: wallet-signed cross-account set"))?;

    let entries: Vec<serde_json::Value> = contract
        .view("get")
        .args_json(json!({
            "keys": ["profile/name"],
            "account_id": alice.id()
        }))
        .await?
        .json()?;
    assert_eq!(
        entries
            .first()
            .and_then(|entry| entry.get("value"))
            .and_then(|v| v.as_str()),
        Some("via ml-dsa-65"),
        "{label}: profile write did not land"
    );

    eprintln!(
        "{label}: ml-dsa-65 storage key {} bytes (limit {MAX_STORAGE_KEY_LEN})",
        expected_mldsa.len()
    );
    Ok(())
}

#[tokio::test]
async fn mldsa65_key_permission_fits_and_authorizes_cross_account_set() -> anyhow::Result<()> {
    let wasms = load_wasms()?;
    let signer_sk = SecretKey::from_random(KeyType::MLDSA65);
    let pk_string = signer_sk.public_key().to_string();
    assert!(
        pk_string.starts_with("ml-dsa-65:"),
        "signer key must be the full ml-dsa-65 form"
    );
    assert!(
        pk_string.len() > MAX_STORAGE_KEY_LEN,
        "canonical ML-DSA-65 key is {} bytes; the unfixed storage key cannot fit",
        pk_string.len()
    );

    assert!(
        !wasms.is_empty(),
        "at least one core_onsocial.wasm is required"
    );
    for (label, wasm) in wasms {
        exercise(label, &wasm, signer_sk.clone(), &pk_string).await?;
    }
    Ok(())
}
