//! Pin the TypeScript SDK's ML-DSA-65 NEP-366 bytes to repo-pinned `near_crypto`.

use anyhow::{Context, Result};
use near_crypto::{KeyType, PublicKey, SecretKey, Signature};
use near_primitives::account::{AccessKey, AccessKeyPermission, FunctionCallPermission};
use near_primitives::action::delegate::{DelegateAction, SignedDelegateAction};
use near_primitives::action::{AddKeyAction, DeleteKeyAction, FunctionCallAction};
use near_primitives::types::AccountId;
use serde_json::{json, Value};
use std::io::Write;
use std::process::{Command, Stdio};

const SEED: &str = "mldsa65-session-seed-v1-32bytes!";
const SENDER: &str = "alice.near";
const RECEIVER: &str = "core-onsocial.near";
const NONCE: u64 = 7;
const MAX_BLOCK_HEIGHT: u64 = 12_345_678;
const METHOD: &str = "execute_session";
const ARGS: &str = r#"{"hello":"world"}"#;
const GAS: u64 = 100_000_000_000_000;

pub fn run_sdk_mldsa_fixture(payload: &Value) -> Result<Value> {
    let script = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR"))
        .join("fixtures")
        .join("sdk-mldsa-delegate.mjs");
    let mut child = Command::new("node")
        .arg(&script)
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .context("spawn sdk ml-dsa delegate fixture")?;
    child
        .stdin
        .take()
        .context("fixture stdin")?
        .write_all(serde_json::to_vec(payload)?.as_slice())?;
    let output = child.wait_with_output()?;
    if !output.status.success() {
        anyhow::bail!(
            "sdk ml-dsa fixture failed: {}",
            String::from_utf8_lossy(&output.stderr)
        );
    }
    serde_json::from_slice(&output.stdout).context("sdk ml-dsa fixture json")
}

fn seed_bytes() -> [u8; 32] {
    let bytes = SEED.as_bytes();
    assert_eq!(bytes.len(), 32, "vector seed must be 32 bytes");
    let mut out = [0u8; 32];
    out.copy_from_slice(bytes);
    out
}

fn account(value: &str) -> AccountId {
    value.parse().expect("account")
}

fn session_secret() -> SecretKey {
    // `from_seed` copies the first 32 bytes of the string. `SEED` is exactly 32.
    let secret = SecretKey::from_seed(KeyType::MLDSA65, SEED);
    assert_eq!(secret.public_key().to_string().len() > 2_500, true);
    secret
}

fn decode_hex(value: &str) -> Result<Vec<u8>> {
    if value.len() % 2 != 0 {
        anyhow::bail!("odd hex length");
    }
    let mut out = Vec::with_capacity(value.len() / 2);
    let bytes = value.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        let hi = hex_nibble(bytes[i])?;
        let lo = hex_nibble(bytes[i + 1])?;
        out.push((hi << 4) | lo);
        i += 2;
    }
    Ok(out)
}

fn hex_nibble(byte: u8) -> Result<u8> {
    match byte {
        b'0'..=b'9' => Ok(byte - b'0'),
        b'a'..=b'f' => Ok(byte - b'a' + 10),
        b'A'..=b'F' => Ok(byte - b'A' + 10),
        _ => anyhow::bail!("bad hex"),
    }
}

fn assert_same_bytes(label: &str, left: &[u8], right: &[u8]) {
    assert_eq!(
        left.len(),
        right.len(),
        "{label} length {} vs {}",
        left.len(),
        right.len()
    );
    if let Some(index) = left.iter().zip(right).position(|(a, b)| a != b) {
        panic!(
            "{label} mismatch at {index}: {:02x} vs {:02x}",
            left[index], right[index]
        );
    }
}

fn split_signed(bytes: &[u8]) -> (&[u8], &[u8]) {
    let signature = 1 + near_crypto::ML_DSA_65_SIGNATURE_LENGTH;
    assert!(
        bytes.len() > signature,
        "signed delegate shorter than a signature"
    );
    let split = bytes.len() - signature;
    (&bytes[..split], &bytes[split..])
}

fn function_call_action() -> near_primitives::action::Action {
    near_primitives::action::Action::FunctionCall(Box::new(FunctionCallAction {
        method_name: METHOD.into(),
        args: ARGS.as_bytes().to_vec(),
        gas: near_primitives::gas::Gas::from_teragas(100),
        deposit: near_workspaces::types::NearToken::from_yoctonear(0),
    }))
}

fn add_key_action(public_key: PublicKey) -> near_primitives::action::Action {
    near_primitives::action::Action::AddKey(Box::new(AddKeyAction {
        public_key,
        access_key: AccessKey {
            nonce: 0,
            permission: AccessKeyPermission::FunctionCall(FunctionCallPermission {
                allowance: None,
                receiver_id: RECEIVER.to_string(),
                method_names: vec![METHOD.into()],
            }),
        },
    }))
}

fn delete_key_action(public_key: PublicKey) -> near_primitives::action::Action {
    near_primitives::action::Action::DeleteKey(Box::new(DeleteKeyAction { public_key }))
}

fn signed_delegate(secret: &SecretKey, action: near_primitives::action::Action) -> Result<Vec<u8>> {
    let public_key = secret.public_key();
    let delegate = DelegateAction {
        sender_id: account(SENDER),
        receiver_id: account(RECEIVER),
        actions: vec![action.try_into().expect("non-delegate action")],
        nonce: NONCE,
        max_block_height: MAX_BLOCK_HEIGHT,
        public_key: public_key.clone(),
    };
    let signature = secret.sign(delegate.get_nep461_hash().as_ref());
    let signed = SignedDelegateAction {
        delegate_action: delegate,
        signature,
    };
    assert!(signed.verify(), "near_crypto signature must verify");
    Ok(borsh::to_vec(&signed)?)
}

fn pin_part(label: &str, sdk_hex: &str, near_bytes: &[u8], public_key: &PublicKey) -> Result<()> {
    let sdk_bytes = decode_hex(sdk_hex)?;
    let (sdk_delegate, sdk_signature) = split_signed(&sdk_bytes);
    let (near_delegate, near_signature) = split_signed(near_bytes);
    assert_same_bytes(&format!("{label} delegate"), sdk_delegate, near_delegate);
    assert_eq!(sdk_signature[0], 2, "{label} signature tag");
    assert_eq!(near_signature[0], 2, "{label} near signature tag");
    assert_eq!(
        sdk_signature.len(),
        1 + near_crypto::ML_DSA_65_SIGNATURE_LENGTH
    );

    let delegate = borsh::from_slice::<DelegateAction>(sdk_delegate)?;
    let message = delegate.get_nep461_hash();
    let parsed = Signature::from_parts(KeyType::MLDSA65, &sdk_signature[1..])
        .context("parse sdk signature")?;
    assert!(
        parsed.verify(message.as_ref(), public_key),
        "{label} sdk signature rejected by near_crypto"
    );
    let near_parsed = Signature::from_parts(KeyType::MLDSA65, &near_signature[1..])
        .context("parse near signature")?;
    assert!(
        near_parsed.verify(message.as_ref(), public_key),
        "{label} near_crypto signature rejected"
    );
    // noble (`extraEntropy: false`) and aws-lc `sign` are both valid ML-DSA-65
    // signatures over this hash. They are not byte-identical.
    let noble_ok = run_sdk_mldsa_fixture(&json!({
        "seedHex": hex_encode(&seed_bytes()),
        "sign": false,
        "verifySignatureHex": hex_encode(&near_signature[1..]),
        "verifyMessageHex": hex_encode(message.as_ref()),
    }))?;
    assert_eq!(
        noble_ok["nearSignatureValid"].as_bool(),
        Some(true),
        "{label} near_crypto signature rejected by the SDK"
    );
    Ok(())
}

#[test]
fn sdk_mldsa_nep366_matches_near_crypto() -> Result<()> {
    let secret = session_secret();
    let public_key = secret.public_key();
    assert_eq!(seed_bytes().len(), 32);

    let fixture = run_sdk_mldsa_fixture(&json!({
        "seedHex": hex_encode(&seed_bytes()),
        "senderId": SENDER,
        "receiverId": RECEIVER,
        "nonce": NONCE.to_string(),
        "maxBlockHeight": MAX_BLOCK_HEIGHT.to_string(),
        "methodName": METHOD,
        "argsJson": ARGS,
        "gas": GAS.to_string(),
        "deposit": "0",
        "tamper": false,
        "encodeKeyActions": true,
    }))?;

    assert_eq!(
        fixture["publicKey"].as_str(),
        Some(public_key.to_string().as_str())
    );
    let seed_b64 = fixture["seedB64u"].as_str().context("seed")?;
    assert_eq!(seed_b64.len(), 43, "stored seed must be 43-char base64url");
    let reject = fixture["rejectHash"].as_str().context("hash rejection")?;
    assert!(
        reject.contains("ml-dsa-65-hash"),
        "hash keys must be rejected cleanly, got {reject}"
    );

    pin_part(
        "FunctionCall",
        fixture["execute"]["hex"].as_str().context("execute hex")?,
        &signed_delegate(&secret, function_call_action())?,
        &public_key,
    )?;
    pin_part(
        "AddKey",
        fixture["addKey"]["hex"].as_str().context("add key hex")?,
        &signed_delegate(&secret, add_key_action(public_key.clone()))?,
        &public_key,
    )?;
    pin_part(
        "DeleteKey",
        fixture["deleteKey"]["hex"]
            .as_str()
            .context("delete key hex")?,
        &signed_delegate(&secret, delete_key_action(public_key.clone()))?,
        &public_key,
    )?;
    Ok(())
}

pub fn hex_encode(bytes: &[u8]) -> String {
    const HEX: &[u8] = b"0123456789abcdef";
    let mut out = String::with_capacity(bytes.len() * 2);
    for byte in bytes {
        out.push(HEX[(byte >> 4) as usize] as char);
        out.push(HEX[(byte & 0x0f) as usize] as char);
    }
    out
}

pub fn sdk_signed_delegate(input: SdkDelegateInput<'_>) -> Result<SdkDelegateOutput> {
    let fixture = run_sdk_mldsa_fixture(&json!({
        "seedHex": input.seed_hex,
        "senderId": input.sender_id,
        "receiverId": input.receiver_id,
        "nonce": input.nonce.to_string(),
        "maxBlockHeight": input.max_block_height.to_string(),
        "methodName": "execute_session",
        "argsJson": input.args_json,
        "gas": GAS.to_string(),
        "deposit": "0",
        "tamper": input.tamper,
        "encodeKeyActions": false,
    }))?;
    Ok(SdkDelegateOutput {
        public_key: fixture["publicKey"]
            .as_str()
            .context("public key")?
            .to_string(),
        signed_delegate_base64: fixture["execute"]["base64"]
            .as_str()
            .context("signed delegate")?
            .to_string(),
    })
}

pub struct SdkDelegateInput<'a> {
    pub seed_hex: &'a str,
    pub sender_id: &'a str,
    pub receiver_id: &'a str,
    pub nonce: u64,
    pub max_block_height: u64,
    pub args_json: &'a str,
    pub tamper: bool,
}

pub struct SdkDelegateOutput {
    pub public_key: String,
    pub signed_delegate_base64: String,
}
