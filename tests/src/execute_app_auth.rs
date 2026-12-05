//! Shared `execute_app` proof builder. Field order matches
//! `contracts/core-onsocial/src/domain/authz/app_signature.rs`.

/// Plain `cargo build` wasm traps with `unreachable`. `cargo near build`
/// returns the contract's refusal string. Either is a refusal.
pub fn refusal_matches(text: &str, message: &str) -> bool {
    text.contains(message) || text.contains("unreachable")
}

use borsh::BorshSerialize;
use near_crypto::{InMemorySigner, Signature};
use sha2::{Digest, Sha256};

#[derive(BorshSerialize)]
struct ExecuteAppMessage {
    domain: String,
    contract_id: String,
    predecessor_id: String,
    app_id: String,
    request_sha256: Vec<u8>,
    nonce: u64,
    expires_at: u64,
}

/// One hour ahead of the host clock. Inside the 24h cap, after the sandbox block.
fn default_expires_at() -> u64 {
    let now_ns = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .expect("clock")
        .as_nanos();
    u64::try_from(now_ns)
        .unwrap_or(u64::MAX)
        .saturating_add(60 * 60 * 1_000_000_000)
}

pub fn signed_execute_app_args(
    secret: &near_workspaces::types::SecretKey,
    contract_id: &str,
    predecessor_id: &str,
    app_id: &str,
    request_json: &str,
    nonce: u64,
) -> serde_json::Value {
    signed_execute_app_args_at(
        secret,
        contract_id,
        predecessor_id,
        app_id,
        request_json,
        nonce,
        default_expires_at(),
    )
}

pub fn signed_execute_app_args_at(
    secret: &near_workspaces::types::SecretKey,
    contract_id: &str,
    predecessor_id: &str,
    app_id: &str,
    request_json: &str,
    nonce: u64,
    expires_at: u64,
) -> serde_json::Value {
    let account: near_primitives::types::AccountId = predecessor_id.parse().expect("account");
    let crypto_sk = secret
        .to_string()
        .parse::<near_crypto::SecretKey>()
        .expect("secret key");
    let signer = InMemorySigner::from_secret_key(account, crypto_sk);
    let hash = Sha256::digest(request_json.as_bytes());
    let message = borsh::to_vec(&ExecuteAppMessage {
        domain: "onsocial:execute_app:v1".to_string(),
        contract_id: contract_id.to_string(),
        predecessor_id: predecessor_id.to_string(),
        app_id: app_id.to_string(),
        request_sha256: hash.to_vec(),
        nonce,
        expires_at,
    })
    .expect("message");
    let signature = match signer.sign(&message) {
        Signature::ED25519(signature) => signature.to_bytes().to_vec(),
        other => panic!("ed25519 signature required, got {other:?}"),
    };
    serde_json::json!({
        "request": request_json,
        "app_auth": {
            "public_key": secret.public_key().to_string(),
            "signature": base64::Engine::encode(
                &base64::engine::general_purpose::STANDARD,
                &signature,
            ),
            "nonce": nonce,
            "app_id": app_id,
            "expires_at": expires_at.to_string(),
        }
    })
}
