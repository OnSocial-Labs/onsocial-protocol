//! End-to-end NEP-366 delegate coverage against a live sandbox.

use anyhow::{Context, Result};
use axum::body::Body;
use axum::http::{Request, StatusCode};
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use http_body_util::BodyExt;
use near_crypto::{InMemorySigner, KeyType, SecretKey, Signer};
use near_primitives::action::delegate::{DelegateAction, NonDelegateAction, SignedDelegateAction};
use near_primitives::action::{Action, FunctionCallAction};
use near_workspaces::types::{AccessKey, Gas, NearToken};
use onsocial_relayer::config::Config;
use onsocial_relayer::create_router;
use onsocial_relayer::key_pool::{KeyPool, PoolConfig};
use onsocial_relayer::key_store::KeyStore;
use onsocial_relayer::rpc::RpcClient;
use onsocial_relayer::signer::RelayerSigner;
use onsocial_relayer::AppState;
use serde_json::json;
use std::sync::atomic::{AtomicBool, AtomicU64};
use std::sync::Arc;
use std::time::Instant;
use tower::ServiceExt;

use crate::sdk_mldsa_nep366::{
    hex_encode, run_sdk_mldsa_fixture, sdk_signed_delegate, SdkDelegateInput,
};
use crate::utils::setup_sandbox;

const ONE_NEAR: NearToken = NearToken::from_near(1);
const TEN_NEAR: NearToken = NearToken::from_near(10);

fn load_core_wasm() -> Result<Vec<u8>> {
    for path in [
        "../target/near/core_onsocial/core_onsocial.wasm",
        "target/near/core_onsocial/core_onsocial.wasm",
        "../target/wasm32-unknown-unknown/release/core_onsocial.wasm",
        "target/wasm32-unknown-unknown/release/core_onsocial.wasm",
    ] {
        if let Ok(wasm) = std::fs::read(std::path::Path::new(path)) {
            return Ok(wasm);
        }
    }
    Err(anyhow::anyhow!(
        "core_onsocial.wasm not found; run `make build-contract-core-onsocial` first"
    ))
}

/// Convert a `near_workspaces::types::SecretKey` to a `near_crypto::SecretKey`
/// by string roundtrip — the only stable cross-type conversion in 0.22.
fn ws_to_crypto_sk(ws: &near_workspaces::types::SecretKey) -> SecretKey {
    ws.to_string()
        .parse::<SecretKey>()
        .expect("secret key parse")
}

fn crypto_to_ws_pk(pk: &near_crypto::PublicKey) -> near_workspaces::types::PublicKey {
    pk.to_string().parse().expect("ws public key parse")
}

/// Build a single-key `KeyPool` containing the relayer account's full-access
/// key as an ACTIVE slot — bypasses chain bootstrap (we don't need the
/// autoscaler for a single test transaction).
fn build_relayer_key_pool(
    relayer_id: &near_primitives::types::AccountId,
    relayer_sk: &SecretKey,
    starting_nonce: u64,
    tmp_store_path: std::path::PathBuf,
) -> KeyPool {
    let admin_signer_inner =
        InMemorySigner::from_secret_key(relayer_id.clone(), relayer_sk.clone());
    let admin = RelayerSigner::Local {
        signer: admin_signer_inner,
    };
    // `/execute_delegate` signs the outer transaction with a full-access
    // delegate signer lane, so the relayer key is registered in the delegate pool.
    let slot_signer_inner = InMemorySigner::from_secret_key(relayer_id.clone(), relayer_sk.clone());
    let slot_signer = RelayerSigner::Local {
        signer: slot_signer_inner,
    };

    let pool_cfg = PoolConfig {
        account_id: relayer_id.clone(),
        admin_signer: admin,
        store: KeyStore::new_plaintext(tmp_store_path),
    };

    KeyPool::new(pool_cfg, vec![(slot_signer, starting_nonce)])
}

#[tokio::test]
async fn delegate_e2e_inner_receipt_attributed_to_user() -> Result<()> {
    // Deploy sandbox and contract.
    let worker = setup_sandbox().await?;
    let root = worker.root_account()?;
    let wasm = load_core_wasm()?;
    let contract = worker.dev_deploy(&wasm).await?;
    contract.call("new").args_json(json!({})).transact().await?;
    contract
        .call("activate_contract")
        .deposit(NearToken::from_yoctonear(1))
        .transact()
        .await?;

    // Create the user and relayer accounts.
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

    // Storage deposit for alice (FunctionCall keys can't attach deposits, so
    // the user's full-access key pays this once at onboarding — same as our
    // SDK `bootstrapSession` flow).
    let res = alice
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "set",
                    "data": { "storage/deposit": { "amount": ONE_NEAR.as_yoctonear().to_string() } }
                },
                "options": null
            }
        }))
        .deposit(ONE_NEAR)
        .gas(Gas::from_tgas(100))
        .transact()
        .await?;
    assert!(
        res.is_success(),
        "alice storage deposit failed: {:?}",
        res.failures()
    );

    // Add the session FunctionCall key on alice.
    let session_sk = SecretKey::from_random(KeyType::ED25519);
    let session_pk = session_sk.public_key();
    let session_signer =
        InMemorySigner::from_secret_key(alice.id().as_str().parse().unwrap(), session_sk.clone());

    let session_pk_ws = crypto_to_ws_pk(&session_pk);
    let add_key_res = alice
        .batch(alice.id())
        .add_key(
            session_pk_ws.clone(),
            AccessKey::function_call_access(
                contract.id(),
                &["execute_session"],
                Some(NearToken::from_millinear(250)),
            ),
        )
        .transact()
        .await?;
    assert!(
        add_key_res.is_success(),
        "AddKey failed: {:?}",
        add_key_res.failures()
    );

    // Point the relayer state at the sandbox RPC.
    let rpc_url = worker.rpc_addr();
    let rpc = RpcClient::new(&rpc_url, &rpc_url);
    let relayer_id: near_primitives::types::AccountId = relayer.id().as_str().parse().unwrap();
    let contract_id: near_primitives::types::AccountId = contract.id().as_str().parse().unwrap();

    let relayer_sk = ws_to_crypto_sk(relayer.secret_key());
    let relayer_pk = relayer_sk.public_key();
    let relayer_nonce = rpc.query_access_key(&relayer_id, &relayer_pk).await?.nonce;

    let store_dir = tempdir_path("relayer_e2e_store");
    let key_pool = Arc::new(build_relayer_key_pool(
        &relayer_id,
        &relayer_sk,
        relayer_nonce,
        store_dir,
    ));

    let mut config = Config::default();
    config.rpc_url = rpc_url.clone();
    config.fallback_rpc_url = rpc_url.clone();
    config.relayer_account_id = relayer_id.to_string();
    config.allowed_contracts = vec![contract_id.to_string()];

    let state = Arc::new(AppState {
        config,
        rpc,
        key_pool,
        allowed_contracts: vec![contract_id.clone()],
        allowed_methods: vec!["execute_session".into(), "execute_app".into()],
        delegate_rate_limit: Arc::new(onsocial_relayer::rate_limit::DelegateRateLimit::new(
            60,
            std::time::Duration::from_secs(60),
        )),
        delegate_access_keys: Arc::new(onsocial_relayer::rate_limit::AccessKeyCache::new(
            std::time::Duration::from_secs(30),
            100,
        )),
        start_time: Instant::now(),
        request_count: AtomicU64::new(0),
        ready: AtomicBool::new(true),
    });

    let router = create_router(state.clone());

    // Build the delegate that calls `core.execute_session` as alice.
    let session_alice: near_primitives::types::AccountId = alice.id().as_str().parse().unwrap();
    // The key was just added. view_access_key at finality lags the sandbox head.
    let mut session_view = None;
    let mut last_lookup = None;
    for _ in 0..20 {
        match state
            .rpc
            .query_access_key(&session_alice, &session_pk)
            .await
        {
            Ok(view) => {
                session_view = Some(view);
                break;
            }
            Err(error) => {
                last_lookup = Some(error);
                tokio::time::sleep(std::time::Duration::from_millis(250)).await;
            }
        }
    }
    let session_nonce = session_view
        .ok_or_else(|| anyhow::anyhow!("session key not visible yet: {last_lookup:?}"))?
        .nonce
        + 1;
    let (_block_hash, block_height) = state.rpc.latest_block().await?;
    let max_block_height = block_height + 100;

    let inner_args = serde_json::to_vec(&json!({
        "request": {
            "action": {
                "type": "set",
                "data": { "profile/name": "Alice via delegate" }
            },
            "options": null
        }
    }))?;

    let inner_fc = Action::FunctionCall(Box::new(FunctionCallAction {
        method_name: "execute_session".into(),
        args: inner_args,
        gas: near_primitives::gas::Gas::from_teragas(100),
        deposit: NearToken::from_yoctonear(0),
    }));
    let inner_non_delegate: NonDelegateAction = inner_fc
        .try_into()
        .expect("FunctionCall is a non-delegate action");

    let delegate = DelegateAction {
        sender_id: session_alice.clone(),
        receiver_id: contract_id.clone(),
        actions: vec![inner_non_delegate],
        nonce: session_nonce,
        max_block_height,
        public_key: session_pk.clone(),
    };

    let hash = delegate.get_nep461_hash();
    let signature = session_signer.sign(hash.as_ref());

    let signed_delegate = SignedDelegateAction {
        delegate_action: delegate,
        signature,
    };
    assert!(
        signed_delegate.verify(),
        "locally constructed SignedDelegateAction must self-verify"
    );

    // Submit the delegate through the in-process router.
    let bytes = borsh::to_vec(&signed_delegate)?;
    let body = serde_json::to_vec(&json!({
        "signed_delegate": B64.encode(&bytes)
    }))?;
    let request = Request::builder()
        .method("POST")
        .uri("/execute_delegate?wait=true")
        .header("content-type", "application/json")
        .body(Body::from(body))?;

    let response = router.oneshot(request).await?;
    let status = response.status();
    let body_bytes = response.into_body().collect().await?.to_bytes();
    let body_value: serde_json::Value = serde_json::from_slice(&body_bytes)
        .unwrap_or_else(|e| json!({ "_decode_error": e.to_string(), "_raw": String::from_utf8_lossy(&body_bytes).to_string() }));

    assert_eq!(
        status,
        StatusCode::OK,
        "expected 200 OK, got {status}: {body_value}"
    );
    assert_eq!(
        body_value["success"].as_bool(),
        Some(true),
        "relayer reported failure: {body_value}"
    );
    assert!(
        body_value["tx_hash"].as_str().is_some(),
        "missing tx_hash: {body_value}"
    );

    // Inspect the on-chain outcome and verify attribution.
    let tx_hash_str = body_value["tx_hash"].as_str().unwrap();
    let tx_hash: near_primitives::hash::CryptoHash = tx_hash_str.parse().expect("tx hash parse");
    let outcome = state
        .rpc
        .tx_status(tx_hash, &relayer_id)
        .await
        .expect("tx_status");
    eprintln!("--- delegate tx outcome ---");
    eprintln!("status: {:?}", outcome.status);
    eprintln!(
        "tx_outcome: executor={} status={:?} logs={:?}",
        outcome.transaction_outcome.outcome.executor_id,
        outcome.transaction_outcome.outcome.status,
        outcome.transaction_outcome.outcome.logs
    );
    for (i, r) in outcome.receipts_outcome.iter().enumerate() {
        eprintln!(
            "receipt[{i}] id={} executor={} status={:?} logs={:?}",
            r.id, r.outcome.executor_id, r.outcome.status, r.outcome.logs
        );
    }

    let v: serde_json::Value = contract
        .view("get_one")
        .args_json(json!({ "key": "profile/name", "account_id": alice.id().to_string() }))
        .await?
        .json()?;
    assert_eq!(
        v.get("value"),
        Some(&json!("Alice via delegate")),
        "expected alice's profile/name to be written via delegate, got: {v}"
    );

    Ok(())
}

#[tokio::test]
async fn delegate_e2e_ml_dsa_65_session_writes_profile() -> Result<()> {
    let worker = setup_sandbox().await?;
    let root = worker.root_account()?;
    let wasm = load_core_wasm()?;
    let contract = worker.dev_deploy(&wasm).await?;
    let init = contract.call("new").args_json(json!({})).transact().await?;
    assert!(init.is_success(), "new: {:?}", init.failures());
    let activate = contract
        .call("activate_contract")
        .deposit(NearToken::from_yoctonear(1))
        .transact()
        .await?;
    assert!(activate.is_success(), "activate: {:?}", activate.failures());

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

    let res = alice
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "set",
                    "data": { "storage/deposit": { "amount": ONE_NEAR.as_yoctonear().to_string() } }
                },
                "options": null
            }
        }))
        .deposit(ONE_NEAR)
        .gas(Gas::from_tgas(100))
        .transact()
        .await?;
    assert!(
        res.is_success(),
        "alice storage deposit failed: {:?}",
        res.failures()
    );

    let session_sk = SecretKey::from_seed(KeyType::MLDSA65, "relayer-e2e-mldsa");
    let session_pk = session_sk.public_key();
    assert!(matches!(session_pk.key_type(), KeyType::MLDSA65));
    let session_pk_text = session_pk.to_string();
    assert!(
        session_pk_text.starts_with("ml-dsa-65:") && session_pk_text.len() > 2_500,
        "session key string len {}",
        session_pk_text.len()
    );
    let session_signer =
        InMemorySigner::from_secret_key(alice.id().as_str().parse().unwrap(), session_sk.clone());

    let add_key_res = alice
        .batch(alice.id())
        .add_key(
            crypto_to_ws_pk(&session_pk),
            AccessKey::function_call_access(
                contract.id(),
                &["execute_session"],
                Some(NearToken::from_millinear(250)),
            ),
        )
        .transact()
        .await?;
    assert!(
        add_key_res.is_success(),
        "AddKey of ML-DSA-65 session key failed: {:?}",
        add_key_res.failures()
    );

    let rpc_url = worker.rpc_addr();
    let rpc = RpcClient::new(&rpc_url, &rpc_url);
    let relayer_id: near_primitives::types::AccountId = relayer.id().as_str().parse().unwrap();
    let contract_id: near_primitives::types::AccountId = contract.id().as_str().parse().unwrap();
    let relayer_sk = ws_to_crypto_sk(relayer.secret_key());
    let relayer_pk = relayer_sk.public_key();
    let relayer_nonce = rpc.query_access_key(&relayer_id, &relayer_pk).await?.nonce;
    let key_pool = Arc::new(build_relayer_key_pool(
        &relayer_id,
        &relayer_sk,
        relayer_nonce,
        tempdir_path("relayer_e2e_mldsa_store"),
    ));

    let mut config = Config::default();
    config.rpc_url = rpc_url.clone();
    config.fallback_rpc_url = rpc_url.clone();
    config.relayer_account_id = relayer_id.to_string();
    config.allowed_contracts = vec![contract_id.to_string()];

    let state = Arc::new(AppState {
        config,
        rpc,
        key_pool,
        allowed_contracts: vec![contract_id.clone()],
        allowed_methods: vec!["execute_session".into(), "execute_app".into()],
        delegate_rate_limit: Arc::new(onsocial_relayer::rate_limit::DelegateRateLimit::new(
            60,
            std::time::Duration::from_secs(60),
        )),
        delegate_access_keys: Arc::new(onsocial_relayer::rate_limit::AccessKeyCache::new(
            std::time::Duration::from_secs(30),
            100,
        )),
        start_time: Instant::now(),
        request_count: AtomicU64::new(0),
        ready: AtomicBool::new(true),
    });
    let router = create_router(state.clone());

    let session_alice: near_primitives::types::AccountId = alice.id().as_str().parse().unwrap();
    let mut session_view = None;
    let mut last_lookup = None;
    for _ in 0..20 {
        match state
            .rpc
            .query_access_key(&session_alice, &session_pk)
            .await
        {
            Ok(view) => {
                session_view = Some(view);
                break;
            }
            Err(error) => {
                last_lookup = Some(error);
                tokio::time::sleep(std::time::Duration::from_millis(250)).await;
            }
        }
    }
    let session_nonce = session_view
        .ok_or_else(|| anyhow::anyhow!("ML-DSA-65 session key not visible yet: {last_lookup:?}"))?
        .nonce
        + 1;
    let (_block_hash, block_height) = state.rpc.latest_block().await?;

    let inner_args = serde_json::to_vec(&json!({
        "request": {
            "action": {
                "type": "set",
                "data": { "profile/name": "Alice via ml-dsa-65" }
            },
            "options": null
        }
    }))?;
    let inner_fc = Action::FunctionCall(Box::new(FunctionCallAction {
        method_name: "execute_session".into(),
        args: inner_args,
        gas: near_primitives::gas::Gas::from_teragas(100),
        deposit: NearToken::from_yoctonear(0),
    }));
    let delegate = DelegateAction {
        sender_id: session_alice.clone(),
        receiver_id: contract_id.clone(),
        actions: vec![inner_fc.try_into().expect("function call")],
        nonce: session_nonce,
        max_block_height: block_height + 100,
        public_key: session_pk.clone(),
    };
    let signature = session_signer.sign(delegate.get_nep461_hash().as_ref());
    let signed_delegate = SignedDelegateAction {
        delegate_action: delegate,
        signature,
    };
    assert!(
        signed_delegate.verify(),
        "ML-DSA-65 SignedDelegateAction must self-verify"
    );

    let bytes = borsh::to_vec(&signed_delegate)?;
    let encoded = B64.encode(&bytes);
    assert!(
        (5_200..8_192).contains(&bytes.len()),
        "borsh SignedDelegateAction len {} (expected ~5.3 KB)",
        bytes.len()
    );
    assert!(
        (7_000..12_000).contains(&encoded.len()),
        "base64 len {} (expected ~7.1 KB)",
        encoded.len()
    );
    let body = serde_json::to_vec(&json!({ "signed_delegate": encoded }))?;
    assert!(
        body.len() < 1024 * 1024,
        "delegate JSON {} exceeds the relayer body cap",
        body.len()
    );
    let request = Request::builder()
        .method("POST")
        .uri("/execute_delegate?wait=true")
        .header("content-type", "application/json")
        .body(Body::from(body))?;

    let response = router.oneshot(request).await?;
    let status = response.status();
    let body_bytes = response.into_body().collect().await?.to_bytes();
    let body_value: serde_json::Value = serde_json::from_slice(&body_bytes).unwrap_or_else(|e| {
        json!({ "_decode_error": e.to_string(), "_raw": String::from_utf8_lossy(&body_bytes).to_string() })
    });
    assert_eq!(
        status,
        StatusCode::OK,
        "expected 200 OK, got {status}: {body_value}"
    );
    assert_eq!(
        body_value["success"].as_bool(),
        Some(true),
        "relayer reported failure: {body_value}"
    );

    let v: serde_json::Value = contract
        .view("get_one")
        .args_json(json!({ "key": "profile/name", "account_id": alice.id().to_string() }))
        .await?
        .json()?;
    assert_eq!(
        v.get("value"),
        Some(&json!("Alice via ml-dsa-65")),
        "expected alice's profile/name to be written via an ML-DSA-65 delegate, got: {v}"
    );

    Ok(())
}

#[tokio::test]
async fn delegate_e2e_sdk_mldsa_add_execute_delete() -> Result<()> {
    let worker = setup_sandbox().await?;
    let root = worker.root_account()?;
    let wasm = load_core_wasm()?;
    let contract = worker.dev_deploy(&wasm).await?;
    let init = contract.call("new").args_json(json!({})).transact().await?;
    assert!(init.is_success(), "new: {:?}", init.failures());
    let activate = contract
        .call("activate_contract")
        .deposit(NearToken::from_yoctonear(1))
        .transact()
        .await?;
    assert!(activate.is_success(), "activate: {:?}", activate.failures());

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
    let deposit = alice
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "set",
                    "data": { "storage/deposit": { "amount": ONE_NEAR.as_yoctonear().to_string() } }
                },
                "options": null
            }
        }))
        .deposit(ONE_NEAR)
        .gas(Gas::from_tgas(100))
        .transact()
        .await?;
    assert!(deposit.is_success(), "storage: {:?}", deposit.failures());

    let seed = [0x5au8; 32];
    let seed_hex = hex_encode(&seed);
    let key_only = run_sdk_mldsa_fixture(&json!({
        "seedHex": seed_hex,
        "sign": false,
    }))?;
    let session_pk_text = key_only["publicKey"]
        .as_str()
        .context("session public key")?;
    assert!(
        session_pk_text.starts_with("ml-dsa-65:") && session_pk_text.len() > 2_500,
        "full ml-dsa-65 public key required for AddKey and DeleteKey"
    );
    let session_pk: near_crypto::PublicKey = session_pk_text.parse()?;
    let add_key_res = alice
        .batch(alice.id())
        .add_key(
            crypto_to_ws_pk(&session_pk),
            AccessKey::function_call_access(
                contract.id(),
                &["execute_session"],
                Some(NearToken::from_millinear(250)),
            ),
        )
        .transact()
        .await?;
    assert!(
        add_key_res.is_success(),
        "AddKey of the SDK ml-dsa-65 key failed: {:?}",
        add_key_res.failures()
    );

    let rpc_url = worker.rpc_addr();
    let rpc = RpcClient::new(&rpc_url, &rpc_url);
    let relayer_id: near_primitives::types::AccountId = relayer.id().as_str().parse().unwrap();
    let contract_id: near_primitives::types::AccountId = contract.id().as_str().parse().unwrap();
    let alice_id: near_primitives::types::AccountId = alice.id().as_str().parse().unwrap();
    let relayer_sk = ws_to_crypto_sk(relayer.secret_key());
    let relayer_pk = relayer_sk.public_key();
    let relayer_nonce = rpc.query_access_key(&relayer_id, &relayer_pk).await?.nonce;
    let key_pool = Arc::new(build_relayer_key_pool(
        &relayer_id,
        &relayer_sk,
        relayer_nonce,
        tempdir_path("relayer_e2e_sdk_mldsa"),
    ));
    let mut config = Config::default();
    config.rpc_url = rpc_url.clone();
    config.fallback_rpc_url = rpc_url.clone();
    config.relayer_account_id = relayer_id.to_string();
    config.allowed_contracts = vec![contract_id.to_string()];
    let state = Arc::new(AppState {
        config,
        rpc,
        key_pool,
        allowed_contracts: vec![contract_id.clone()],
        allowed_methods: vec!["execute_session".into(), "execute_app".into()],
        delegate_rate_limit: Arc::new(onsocial_relayer::rate_limit::DelegateRateLimit::new(
            60,
            std::time::Duration::from_secs(60),
        )),
        delegate_access_keys: Arc::new(onsocial_relayer::rate_limit::AccessKeyCache::new(
            std::time::Duration::from_secs(30),
            100,
        )),
        start_time: Instant::now(),
        ready: AtomicBool::new(true),
        request_count: AtomicU64::new(0),
    });

    let mut session_view = None;
    let mut last_lookup = None;
    for _ in 0..20 {
        match state.rpc.query_access_key(&alice_id, &session_pk).await {
            Ok(view) => {
                session_view = Some(view);
                break;
            }
            Err(error) => {
                last_lookup = Some(error);
                tokio::time::sleep(std::time::Duration::from_millis(250)).await;
            }
        }
    }
    let session_nonce = session_view
        .ok_or_else(|| anyhow::anyhow!("SDK ml-dsa key not visible yet: {last_lookup:?}"))?
        .nonce
        + 1;
    let (_block_hash, block_height) = state.rpc.latest_block().await?;

    let router = create_router(state.clone());
    let first_args = execute_session_args("Alice via sdk ml-dsa-65");
    let first = sdk_signed_delegate(SdkDelegateInput {
        seed_hex: &seed_hex,
        sender_id: alice.id().as_str(),
        receiver_id: contract.id().as_str(),
        nonce: session_nonce,
        max_block_height: block_height + 100,
        args_json: &first_args,
        tamper: false,
    })?;
    let ok = post_sdk_delegate(router, &first.signed_delegate_base64).await?;
    assert_eq!(ok.0, StatusCode::OK, "delegate failed: {}", ok.1);
    assert_eq!(ok.1["success"].as_bool(), Some(true), "relayer: {}", ok.1);
    let written = profile_name(&contract, alice.id().as_str()).await?;
    assert_eq!(written, "Alice via sdk ml-dsa-65");

    let tampered = sdk_signed_delegate(SdkDelegateInput {
        seed_hex: &seed_hex,
        sender_id: alice.id().as_str(),
        receiver_id: contract.id().as_str(),
        nonce: session_nonce + 1,
        max_block_height: block_height + 100,
        args_json: &execute_session_args("tampered"),
        tamper: true,
    })?;
    let router = create_router(state.clone());
    let refused = post_sdk_delegate(router, &tampered.signed_delegate_base64).await?;
    assert_eq!(
        refused.0,
        StatusCode::UNAUTHORIZED,
        "bad signature: {}",
        refused.1
    );
    assert_eq!(refused.1["success"].as_bool(), Some(false));
    let refusal = refused.1["error"].as_str().unwrap_or("");
    assert!(
        refusal.contains("Invalid signature"),
        "signature refusal text: {refusal}"
    );

    let stale = sdk_signed_delegate(SdkDelegateInput {
        seed_hex: &seed_hex,
        sender_id: alice.id().as_str(),
        receiver_id: contract.id().as_str(),
        nonce: 1,
        max_block_height: block_height + 100,
        args_json: &execute_session_args("stale nonce"),
        tamper: false,
    })?;
    let router = create_router(state.clone());
    let stale_body = post_sdk_delegate(router, &stale.signed_delegate_base64).await?;
    assert_ne!(
        stale_body.1["success"].as_bool(),
        Some(true),
        "stale nonce must fail: {}",
        stale_body.1
    );
    let stale_text = stale_body.1.to_string().to_ascii_lowercase();
    assert!(
        stale_text.contains("nonce"),
        "nonce failure must name the nonce: {}",
        stale_body.1
    );

    let resynced = state
        .rpc
        .query_access_key(&alice_id, &session_pk)
        .await?
        .nonce
        + 1;
    assert_ne!(resynced, 1, "resync must move off the rejected nonce");
    let (_block_hash, block_height) = state.rpc.latest_block().await?;
    let second = sdk_signed_delegate(SdkDelegateInput {
        seed_hex: &seed_hex,
        sender_id: alice.id().as_str(),
        receiver_id: contract.id().as_str(),
        nonce: resynced,
        max_block_height: block_height + 100,
        args_json: &execute_session_args("Alice after nonce resync"),
        tamper: false,
    })?;
    let router = create_router(state.clone());
    let retried = post_sdk_delegate(router, &second.signed_delegate_base64).await?;
    assert_eq!(retried.0, StatusCode::OK, "resync delegate: {}", retried.1);
    assert_eq!(
        retried.1["success"].as_bool(),
        Some(true),
        "resync: {}",
        retried.1
    );
    let rewritten = profile_name(&contract, alice.id().as_str()).await?;
    assert_eq!(rewritten, "Alice after nonce resync");

    let deleted = alice
        .batch(alice.id())
        .delete_key(crypto_to_ws_pk(&session_pk))
        .transact()
        .await?;
    assert!(
        deleted.is_success(),
        "DeleteKey of the full ml-dsa-65 public key failed: {:?}",
        deleted.failures()
    );
    let mut gone = state.rpc.query_access_key(&alice_id, &session_pk).await;
    for _ in 0..20 {
        if gone.is_err() {
            break;
        }
        tokio::time::sleep(std::time::Duration::from_millis(250)).await;
        gone = state.rpc.query_access_key(&alice_id, &session_pk).await;
    }
    assert!(
        gone.is_err(),
        "full public key must be removed, still present: {gone:?}"
    );
    Ok(())
}

fn execute_session_args(name: &str) -> String {
    serde_json::json!({
        "request": {
            "action": { "type": "set", "data": { "profile/name": name } },
            "options": null
        }
    })
    .to_string()
}

async fn profile_name(contract: &near_workspaces::Contract, account_id: &str) -> Result<String> {
    let value: serde_json::Value = contract
        .view("get_one")
        .args_json(json!({ "key": "profile/name", "account_id": account_id }))
        .await?
        .json()?;
    Ok(value
        .get("value")
        .and_then(|item| item.as_str())
        .unwrap_or("")
        .to_string())
}

async fn post_sdk_delegate(
    router: axum::Router,
    signed_delegate: &str,
) -> Result<(StatusCode, serde_json::Value)> {
    let body = serde_json::to_vec(&json!({ "signed_delegate": signed_delegate }))?;
    let request = Request::builder()
        .method("POST")
        .uri("/execute_delegate?wait=true")
        .header("content-type", "application/json")
        .body(Body::from(body))?;
    let response = router.oneshot(request).await?;
    let status = response.status();
    let body_bytes = response.into_body().collect().await?.to_bytes();
    let body_value: serde_json::Value =
        serde_json::from_slice(&body_bytes).unwrap_or_else(|error| {
            json!({
                "_decode_error": error.to_string(),
                "_raw": String::from_utf8_lossy(&body_bytes).to_string(),
            })
        });
    Ok((status, body_value))
}

#[tokio::test]
async fn delegate_e2e_rejects_disallowed_inner_receiver() -> Result<()> {
    // Inner-receiver allowlist enforcement — relayer must NOT broadcast a
    // delegate that targets a contract outside `allowed_contracts`.
    let worker = setup_sandbox().await?;
    let root = worker.root_account()?;
    let wasm = load_core_wasm()?;
    let contract = worker.dev_deploy(&wasm).await?;
    contract.call("new").args_json(json!({})).transact().await?;
    contract
        .call("activate_contract")
        .deposit(NearToken::from_yoctonear(1))
        .transact()
        .await?;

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
    // A second contract that is NOT on the allowlist.
    let other_contract = root
        .create_subaccount("other")
        .initial_balance(NearToken::from_near(2))
        .transact()
        .await?
        .into_result()?;

    let session_sk = SecretKey::from_random(KeyType::ED25519);
    let session_pk = session_sk.public_key();
    let session_signer =
        InMemorySigner::from_secret_key(alice.id().as_str().parse().unwrap(), session_sk);

    let rpc_url = worker.rpc_addr();
    let rpc = RpcClient::new(&rpc_url, &rpc_url);
    let relayer_id: near_primitives::types::AccountId = relayer.id().as_str().parse().unwrap();
    let contract_id: near_primitives::types::AccountId = contract.id().as_str().parse().unwrap();
    let other_id: near_primitives::types::AccountId = other_contract.id().as_str().parse().unwrap();
    let alice_id: near_primitives::types::AccountId = alice.id().as_str().parse().unwrap();

    let relayer_sk = ws_to_crypto_sk(relayer.secret_key());
    let relayer_nonce = rpc
        .query_access_key(&relayer_id, &relayer_sk.public_key())
        .await?
        .nonce;

    let key_pool = Arc::new(build_relayer_key_pool(
        &relayer_id,
        &relayer_sk,
        relayer_nonce,
        tempdir_path("relayer_e2e_store_neg"),
    ));

    let mut config = Config::default();
    config.rpc_url = rpc_url.clone();
    config.fallback_rpc_url = rpc_url.clone();
    config.relayer_account_id = relayer_id.to_string();
    config.allowed_contracts = vec![contract_id.to_string()];

    let state = Arc::new(AppState {
        config,
        rpc,
        key_pool,
        allowed_contracts: vec![contract_id.clone()],
        allowed_methods: vec!["execute_session".into()],
        delegate_rate_limit: Arc::new(onsocial_relayer::rate_limit::DelegateRateLimit::new(
            60,
            std::time::Duration::from_secs(60),
        )),
        delegate_access_keys: Arc::new(onsocial_relayer::rate_limit::AccessKeyCache::new(
            std::time::Duration::from_secs(30),
            100,
        )),
        start_time: Instant::now(),
        request_count: AtomicU64::new(0),
        ready: AtomicBool::new(true),
    });
    let router = create_router(state.clone());

    let (_h, block_height) = state.rpc.latest_block().await?;
    // Build a delegate targeting `other_id` (not allowlisted).
    let inner_fc = Action::FunctionCall(Box::new(FunctionCallAction {
        method_name: "noop".into(),
        args: b"{}".to_vec(),
        gas: near_primitives::gas::Gas::from_teragas(30),
        deposit: NearToken::from_yoctonear(0),
    }));
    let delegate = DelegateAction {
        sender_id: alice_id,
        receiver_id: other_id.clone(),
        actions: vec![inner_fc.try_into().unwrap()],
        nonce: 1,
        max_block_height: block_height + 100,
        public_key: session_pk,
    };
    let signature = session_signer.sign(delegate.get_nep461_hash().as_ref());
    let signed = SignedDelegateAction {
        delegate_action: delegate,
        signature,
    };

    let bytes = borsh::to_vec(&signed)?;
    let body = serde_json::to_vec(&json!({ "signed_delegate": B64.encode(&bytes) }))?;
    let request = Request::builder()
        .method("POST")
        .uri("/execute_delegate")
        .header("content-type", "application/json")
        .body(Body::from(body))?;

    let response = router.oneshot(request).await?;
    assert_eq!(
        response.status(),
        StatusCode::BAD_REQUEST,
        "expected 400 for non-allowlisted inner receiver"
    );
    Ok(())
}

#[tokio::test]
async fn relayed_execute_app_auth_writes_and_refuses() -> Result<()> {
    let worker = setup_sandbox().await?;
    let root = worker.root_account()?;
    let wasm = load_core_wasm()?;
    let contract = worker.dev_deploy(&wasm).await?;
    let init = contract.call("new").args_json(json!({})).transact().await?;
    assert!(init.is_success(), "new: {:?}", init.failures());
    let activate = contract
        .call("activate_contract")
        .deposit(NearToken::from_yoctonear(1))
        .transact()
        .await?;
    assert!(activate.is_success(), "activate: {:?}", activate.failures());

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

    let funded = alice
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "set",
                    "data": { "storage/deposit": { "amount": ONE_NEAR.as_yoctonear().to_string() } }
                }
            }
        }))
        .deposit(ONE_NEAR)
        .gas(Gas::from_tgas(100))
        .transact()
        .await?;
    assert!(funded.is_success(), "fund: {:?}", funded.failures());

    let session_sk = SecretKey::from_random(KeyType::ED25519);
    let session_pk = session_sk.public_key();
    let session_signer =
        InMemorySigner::from_secret_key(alice.id().as_str().parse().unwrap(), session_sk.clone());
    let ws_secret: near_workspaces::types::SecretKey = session_sk.to_string().parse().unwrap();
    let added = alice
        .batch(alice.id())
        .add_key(
            crypto_to_ws_pk(&session_pk),
            near_workspaces::types::AccessKey::function_call_access(
                contract.id(),
                &["execute_app"],
                Some(NearToken::from_millinear(250)),
            ),
        )
        .transact()
        .await?;
    assert!(added.is_success(), "AddKey: {:?}", added.failures());

    let granted = alice
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "set_key_permission",
                    "public_key": session_pk.to_string(),
                    "path": "apps/widget/",
                    "level": 1,
                    "expires_at": "4102444800000000000"
                }
            }
        }))
        .deposit(NearToken::from_yoctonear(1))
        .gas(Gas::from_tgas(80))
        .transact()
        .await?;
    assert!(granted.is_success(), "grant: {:?}", granted.failures());

    let rpc_url = worker.rpc_addr();
    let rpc = RpcClient::new(&rpc_url, &rpc_url);
    let relayer_id: near_primitives::types::AccountId = relayer.id().as_str().parse().unwrap();
    let contract_id: near_primitives::types::AccountId = contract.id().as_str().parse().unwrap();
    let session_alice: near_primitives::types::AccountId = alice.id().as_str().parse().unwrap();
    let relayer_sk = ws_to_crypto_sk(relayer.secret_key());
    let relayer_nonce = rpc
        .query_access_key(&relayer_id, &relayer_sk.public_key())
        .await?
        .nonce;
    let key_pool = Arc::new(build_relayer_key_pool(
        &relayer_id,
        &relayer_sk,
        relayer_nonce,
        tempdir_path("relayer_e2e_app_auth"),
    ));
    let mut config = Config::default();
    config.rpc_url = rpc_url.clone();
    config.fallback_rpc_url = rpc_url;
    config.relayer_account_id = relayer_id.to_string();
    config.allowed_contracts = vec![contract_id.to_string()];
    let state = Arc::new(AppState {
        config,
        rpc,
        key_pool,
        allowed_contracts: vec![contract_id.clone()],
        allowed_methods: vec!["execute_session".into(), "execute_app".into()],
        delegate_rate_limit: Arc::new(onsocial_relayer::rate_limit::DelegateRateLimit::new(
            60,
            std::time::Duration::from_secs(60),
        )),
        delegate_access_keys: Arc::new(onsocial_relayer::rate_limit::AccessKeyCache::new(
            std::time::Duration::from_secs(30),
            100,
        )),
        start_time: Instant::now(),
        request_count: AtomicU64::new(0),
        ready: AtomicBool::new(true),
    });
    let router = create_router(state.clone());

    let mut session_view = None;
    for _ in 0..20 {
        match state
            .rpc
            .query_access_key(&session_alice, &session_pk)
            .await
        {
            Ok(view) => {
                session_view = Some(view);
                break;
            }
            Err(_) => tokio::time::sleep(std::time::Duration::from_millis(250)).await,
        }
    }
    let mut delegate_nonce = session_view
        .ok_or_else(|| anyhow::anyhow!("app key not visible"))?
        .nonce
        + 1;

    let request_json = serde_json::to_string(&json!({
        "action": { "type": "set", "data": { "apps/widget/item": "relayed" } }
    }))?;
    let lane = DelegateLane {
        router: &router,
        signer: &session_signer,
        sender: &session_alice,
        receiver: &contract_id,
        public_key: &session_pk,
        state: &state,
    };
    let expired = crate::execute_app_auth::signed_execute_app_args_at(
        &ws_secret,
        contract.id().as_str(),
        alice.id().as_str(),
        "widget",
        &request_json,
        1,
        1,
    );
    let expired_body = post_delegate(&lane, delegate_nonce, &expired).await?;
    delegate_nonce += 1;
    assert_chain_refused(&state, &relayer_id, &expired_body, "app auth expired").await?;
    let untouched: serde_json::Value = contract
        .view("get_one")
        .args_json(json!({
            "key": "apps/widget/item",
            "account_id": alice.id().to_string()
        }))
        .await?
        .json()?;
    assert!(
        untouched.get("value").is_none_or(|value| value.is_null()),
        "expired relay must not write: {untouched}"
    );

    let good = crate::execute_app_auth::signed_execute_app_args(
        &ws_secret,
        contract.id().as_str(),
        alice.id().as_str(),
        "widget",
        &request_json,
        1,
    );
    let good_body = post_delegate(&lane, delegate_nonce, &good).await?;
    delegate_nonce += 1;
    assert_eq!(
        good_body["success"].as_bool(),
        Some(true),
        "same nonce after an expired relay must still write: {good_body}"
    );
    let stored: serde_json::Value = contract
        .view("get_one")
        .args_json(json!({
            "key": "apps/widget/item",
            "account_id": alice.id().to_string()
        }))
        .await?
        .json()?;
    assert_eq!(stored.get("value"), Some(&json!("relayed")), "{stored}");

    let mut bad = good.clone();
    bad["request"] = json!(serde_json::to_string(&json!({
        "action": { "type": "set", "data": { "apps/widget/item": "should-not-land" } }
    }))?);
    bad["app_auth"]["nonce"] = json!(2);
    bad["app_auth"]["signature"] = json!(
        "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=="
    );
    let bad_body = post_delegate(&lane, delegate_nonce, &bad).await?;
    delegate_nonce += 1;
    assert_chain_refused(&state, &relayer_id, &bad_body, "invalid app signature").await?;
    let after_bad: serde_json::Value = contract
        .view("get_one")
        .args_json(json!({
            "key": "apps/widget/item",
            "account_id": alice.id().to_string()
        }))
        .await?
        .json()?;
    assert_eq!(
        after_bad.get("value"),
        Some(&json!("relayed")),
        "bad signature must not write: {after_bad}"
    );

    let replay_body = post_delegate(&lane, delegate_nonce, &good).await?;
    assert_chain_refused(&state, &relayer_id, &replay_body, "app nonce").await?;

    Ok(())
}

async fn assert_chain_refused(
    state: &AppState,
    relayer_id: &near_primitives::types::AccountId,
    body: &serde_json::Value,
    needle: &str,
) -> Result<()> {
    let tx_hash = body["tx_hash"]
        .as_str()
        .ok_or_else(|| anyhow::anyhow!("missing tx_hash: {body}"))?;
    let parsed: near_primitives::hash::CryptoHash = tx_hash
        .parse()
        .map_err(|error| anyhow::anyhow!("tx hash: {error}"))?;
    let outcome = state.rpc.tx_status(parsed, relayer_id).await?;
    let text = format!("{outcome:?}");
    assert!(
        text.contains("FunctionCallError")
            && crate::execute_app_auth::refusal_matches(&text, needle),
        "chain outcome must contain {needle:?} or the unreachable trap, relayer body {body}, outcome {text}"
    );
    Ok(())
}

struct DelegateLane<'a> {
    router: &'a axum::Router,
    signer: &'a Signer,
    sender: &'a near_primitives::types::AccountId,
    receiver: &'a near_primitives::types::AccountId,
    public_key: &'a near_crypto::PublicKey,
    state: &'a AppState,
}

async fn post_delegate(
    lane: &DelegateLane<'_>,
    nonce: u64,
    args: &serde_json::Value,
) -> Result<serde_json::Value> {
    let (_hash, block_height) = lane.state.rpc.latest_block().await?;
    let inner = Action::FunctionCall(Box::new(FunctionCallAction {
        method_name: "execute_app".into(),
        args: serde_json::to_vec(args)?,
        gas: near_primitives::gas::Gas::from_teragas(100),
        deposit: NearToken::from_yoctonear(0),
    }));
    let delegate = DelegateAction {
        sender_id: lane.sender.clone(),
        receiver_id: lane.receiver.clone(),
        actions: vec![inner.try_into().expect("function call")],
        nonce,
        max_block_height: block_height + 100,
        public_key: lane.public_key.clone(),
    };
    let signature = lane.signer.sign(delegate.get_nep461_hash().as_ref());
    let signed = SignedDelegateAction {
        delegate_action: delegate,
        signature,
    };
    let bytes = borsh::to_vec(&signed)?;
    let body = serde_json::to_vec(&json!({ "signed_delegate": B64.encode(&bytes) }))?;
    let request = Request::builder()
        .method("POST")
        .uri("/execute_delegate?wait=true")
        .header("content-type", "application/json")
        .body(Body::from(body))?;
    let response = lane.router.clone().oneshot(request).await?;
    let status = response.status();
    let bytes = response.into_body().collect().await?.to_bytes();
    let value: serde_json::Value = serde_json::from_slice(&bytes).unwrap_or_else(|error| {
        json!({ "_decode_error": error.to_string(), "_raw": String::from_utf8_lossy(&bytes).to_string() })
    });
    assert_eq!(status, StatusCode::OK, "{value}");
    Ok(value)
}

fn tempdir_path(prefix: &str) -> std::path::PathBuf {
    let nanos = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_nanos();
    let path = std::env::temp_dir().join(format!("{prefix}-{nanos}"));
    std::fs::create_dir_all(&path).ok();
    path
}
