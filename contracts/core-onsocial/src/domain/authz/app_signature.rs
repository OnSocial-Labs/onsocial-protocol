//! Proof that an `execute_app` call was authorized by the app key, not the
//! outer transaction signer. A NEP-366 relay puts the relayer's key in
//! `signer_account_pk`, so the grant is looked up by this signature's key.

use borsh::BorshSerialize;
use near_sdk::json_types::{Base64VecU8, U64};
use near_sdk::{CurveType, NearSchema, PublicKey, env};

use crate::state::models::SocialPlatform;
use crate::{SocialError, invalid_input};

pub(crate) const DOMAIN: &str = "onsocial:execute_app:v1";

/// `expires_at` may not sit more than 24 hours ahead of the block timestamp.
pub(crate) const MAX_APP_AUTH_TTL_NS: u64 = 86_400 * 1_000_000_000;

/// Attached beside the raw request JSON.
///
/// `public_key` is a curve-tagged NEAR key (`ed25519:...`). `signature` is
/// standard base64 of the raw signature bytes (`Base64VecU8`), so a later
/// curve can use a different length. The signed message does not include the
/// public key or an algorithm field.
#[derive(NearSchema, Clone, near_sdk::serde::Serialize, near_sdk::serde::Deserialize)]
#[abi(json)]
#[serde(crate = "near_sdk::serde")]
pub struct AppAuth {
    pub public_key: PublicKey,
    pub signature: Base64VecU8,
    pub nonce: u64,
    pub app_id: String,
    /// Block timestamp in nanoseconds. JSON is a decimal string (`U64`).
    pub expires_at: U64,
}

/// Borsh body, in order:
/// 1. `domain` string (`onsocial:execute_app:v1`)
/// 2. `contract_id` string (`env::current_account_id`)
/// 3. `predecessor_id` string (`env::predecessor_account_id`)
/// 4. `app_id` string
/// 5. `request_sha256` byte-vector (u32 length, then 32 bytes)
/// 6. `nonce` u64 little-endian
/// 7. `expires_at` u64 little-endian (nanoseconds)
///
/// Strings are standard Borsh: u32 little-endian length, then UTF-8.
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

pub(crate) fn execute_app_message(
    contract_id: &str,
    predecessor_id: &str,
    app_id: &str,
    request_sha256: &[u8],
    nonce: u64,
    expires_at: u64,
) -> Vec<u8> {
    borsh::to_vec(&ExecuteAppMessage {
        domain: DOMAIN.to_string(),
        contract_id: contract_id.to_string(),
        predecessor_id: predecessor_id.to_string(),
        app_id: app_id.to_string(),
        request_sha256: request_sha256.to_vec(),
        nonce,
        expires_at,
    })
    .expect("app auth message")
}

pub(crate) fn verify_app_auth(request_bytes: &[u8], auth: &AppAuth) -> Result<(), SocialError> {
    if !valid_app_id(&auth.app_id) {
        return Err(invalid_input!("invalid app id"));
    }
    let hash = env::sha256(request_bytes);
    let request_sha256: [u8; 32] = hash
        .as_slice()
        .try_into()
        .map_err(|_| invalid_input!("invalid app signature"))?;
    let message = execute_app_message(
        env::current_account_id().as_str(),
        env::predecessor_account_id().as_str(),
        &auth.app_id,
        &request_sha256,
        auth.nonce,
        auth.expires_at.0,
    );

    match auth.public_key.curve_type() {
        CurveType::ED25519 => verify_ed25519(&auth.public_key, &auth.signature.0, &message),
        curve => Err(invalid_input!(format!(
            "app key must be ed25519, got {curve}"
        ))),
    }
}

fn verify_ed25519(
    public_key: &PublicKey,
    signature: &[u8],
    message: &[u8],
) -> Result<(), SocialError> {
    if signature.len() != 64 {
        return Err(invalid_input!("ed25519 app signature must be 64 bytes"));
    }
    let signature: [u8; 64] = signature
        .try_into()
        .map_err(|_| invalid_input!("ed25519 app signature must be 64 bytes"))?;
    let key_bytes = public_key.as_bytes();
    let key: [u8; 32] = key_bytes
        .get(1..)
        .and_then(|bytes| bytes.try_into().ok())
        .ok_or_else(|| invalid_input!("app key must be ed25519"))?;
    if !env::ed25519_verify(&signature, message, &key) {
        return Err(invalid_input!("invalid app signature"));
    }
    Ok(())
}

/// Refuses a proof that is already expired or more than [`MAX_APP_AUTH_TTL_NS`]
/// ahead of this block. Runs before the nonce is read or written.
pub(crate) fn require_app_auth_expiry(expires_at: u64) -> Result<(), SocialError> {
    let now = env::block_timestamp();
    if now > expires_at {
        return Err(invalid_input!("app auth expired"));
    }
    if expires_at > now.saturating_add(MAX_APP_AUTH_TTL_NS) {
        return Err(invalid_input!("app auth expiry too far"));
    }
    Ok(())
}

pub(crate) fn require_fresh_app_nonce(
    platform: &SocialPlatform,
    public_key: &PublicKey,
    nonce: u64,
) -> Result<(), SocialError> {
    let stored = read_nonce(platform, public_key)?;
    if nonce <= stored {
        return Err(invalid_input!("app nonce"));
    }
    Ok(())
}

pub(crate) fn commit_app_nonce(
    platform: &mut SocialPlatform,
    public_key: &PublicKey,
    nonce: u64,
) -> Result<(), SocialError> {
    let path = nonce_path(public_key);
    platform.storage_write_string(&path, &nonce.to_string(), None)
}

fn read_nonce(platform: &SocialPlatform, public_key: &PublicKey) -> Result<u64, SocialError> {
    let Some(raw) = platform.storage_get_string(&nonce_path(public_key)) else {
        return Ok(0);
    };
    raw.parse::<u64>().map_err(|_| invalid_input!("app nonce"))
}

/// `{predecessor}/app_auth_nonce/{public_key}`. `set` cannot write this prefix.
fn nonce_path(public_key: &PublicKey) -> String {
    format!(
        "{}/app_auth_nonce/{public_key}",
        env::predecessor_account_id()
    )
}

fn valid_app_id(id: &str) -> bool {
    !id.is_empty()
        && !id.contains('/')
        && !id.contains("..")
        && id.bytes().all(
            |byte| matches!(byte, b'a'..=b'z' | b'A'..=b'Z' | b'0'..=b'9' | b'_' | b'.' | b'-'),
        )
}
