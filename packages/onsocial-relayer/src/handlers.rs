//! HTTP request handlers.

use crate::key_pool::FullAccessTxOutcome;
use crate::metrics::METRICS;
use crate::middleware::RequestId;
use crate::response::{ExecuteResponse, HealthResponse, KeyPoolStats, TxStatusResponse};
use crate::state::AppState;
use crate::Error;
use axum::extract::{FromRequest, Path, Query, State};
use axum::http::StatusCode;
use axum::response::IntoResponse;
use axum::Json;
use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
use near_primitives::action::delegate::VersionedDelegateActionPayload;
use near_primitives::errors::{ActionErrorKind, FunctionCallError, TxExecutionError};
use near_primitives::gas::Gas;
use near_primitives::hash::CryptoHash;
use near_primitives::transaction::{Action, FunctionCallAction, TransferAction};
use near_primitives::types::AccountId;
use near_primitives::views::{
    ActionView, ExecutionOutcomeWithIdView, ExecutionStatusView, FinalExecutionOutcomeView,
    FinalExecutionStatus, SignedTransactionView,
};
use near_token::NearToken;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use tracing::{error, info, warn};

/// Query parameters for protected execution endpoints.
#[derive(Deserialize, Default)]
pub struct ExecuteParams {
    /// `wait=true` → `broadcast_tx_commit` (synchronous, confirmed result).
    #[serde(default)]
    pub wait: bool,
}

const MAX_DELEGATE_INNER_DEPOSIT_YOCTO: u128 = 1;

fn is_configured_core(receiver: &str, core_contract_id: &str) -> bool {
    receiver == core_contract_id
}

fn validate_delegate_inner_action(
    action: &Action,
    allowed_methods: &[String],
    receiver: &str,
    core_contract_id: &str,
) -> Result<(), String> {
    let fc = match action {
        Action::FunctionCall(fc) => fc.as_ref(),
        _ => return Err("Only FunctionCall inner actions are allowed".to_string()),
    };

    let deposit = fc.deposit.as_yoctonear();
    if deposit > MAX_DELEGATE_INNER_DEPOSIT_YOCTO {
        return Err(format!(
            "Inner action deposit exceeds max {MAX_DELEGATE_INNER_DEPOSIT_YOCTO} yoctoNEAR"
        ));
    }

    // Core `execute` and `execute_admin` are full-access methods. The 1 yocto
    // deposit is the proof: a function-call key cannot attach NEAR, so only a
    // full-access delegate can sign this. Scarces and rewards keep `execute`
    // at 0. `execute_session` and `execute_app` stay on the allowlist.
    if is_configured_core(receiver, core_contract_id)
        && (fc.method_name == "execute" || fc.method_name == "execute_admin")
    {
        if deposit < 1 {
            return Err(format!(
                "{} on {receiver} requires a 1 yoctoNEAR full-access deposit",
                fc.method_name
            ));
        }
        return Ok(());
    }

    if !allowed_methods.iter().any(|m| m == &fc.method_name) {
        return Err(format!("Inner method not allowed: {}", fc.method_name));
    }

    Ok(())
}

/// Readiness probe. 200 once pool has active keys.
pub async fn ready(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    if !state.ready.load(Ordering::Relaxed)
        && state.key_pool.active_delegate_count() >= state.config.delegate_pool_size.max(1) as usize
    {
        state.ready.store(true, Ordering::Relaxed);
    }

    if state.ready.load(Ordering::Relaxed) {
        StatusCode::OK
    } else {
        StatusCode::SERVICE_UNAVAILABLE
    }
}

/// Prometheus metrics.
pub async fn metrics(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let body = METRICS.render(
        state.key_pool.active_delegate_count(),
        0,
        state.key_pool.delegate_total_in_flight(),
    );
    (
        [(
            axum::http::header::CONTENT_TYPE,
            "text/plain; version=0.0.4",
        )],
        body,
    )
}

/// Health check with pool, KMS, and RPC status.
pub async fn health(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    let pool = &state.key_pool;

    #[cfg(feature = "gcp")]
    let kms_status = if let Some(ref kms) = state.kms_client {
        match kms.health_check().await {
            Ok(()) => "ok",
            Err(_) => "degraded",
        }
    } else {
        "n/a"
    };
    #[cfg(not(feature = "gcp"))]
    let kms_status = "n/a";

    let rpc_status = state.rpc.health_check().await.unwrap_or("unavailable");

    let status = if rpc_status == "unavailable" || pool.active_delegate_count() == 0 {
        "unavailable"
    } else if kms_status == "degraded" || rpc_status == "degraded" {
        "degraded"
    } else {
        "ok"
    };

    Json(HealthResponse {
        status,
        relayer_account: pool.relayer_account().to_string(),
        allowed_contracts: state
            .allowed_contracts
            .iter()
            .map(ToString::to_string)
            .collect(),
        uptime_secs: state.start_time.elapsed().as_secs(),
        requests: state.request_count.load(Ordering::Relaxed),
        active_rpc: state.rpc.active_url().to_string(),
        failovers: state.rpc.failover_count(),
        rpc_status,
        key_pool: KeyPoolStats {
            active_keys: pool.active_delegate_count(),
            warm_keys: 0,
            draining_keys: 0,
            total_in_flight: pool.delegate_total_in_flight(),
            per_key_load: pool.delegate_per_key_load(),
            per_contract: std::collections::HashMap::new(),
        },
    })
}

// ---------------------------------------------------------------------------
// /execute_delegate — NEP-366 meta-transaction relay.
//
// Body: { "signed_delegate": "<base64 borsh SignedDelegateAction>" }
// Query: ?wait=true (optional, broadcast_tx_commit)
//
// Per NEP-366 the OUTER transaction must be:
//   signer  = relayer
//   receiver = delegate.sender_id  (= the user account)
//   actions = [Action::Delegate(signed_delegate)]
//
// On-chain, the runtime expands this into an inner receipt
//   predecessor = signer = sender = user
// so contracts that call `env::signer_account_id()` see the real user
// (and explorers attribute the call to the user account).
//
// We allow-list the inner `delegate.receiver_id` against
// `state.allowed_contracts` so users cannot use our relayer to call
// arbitrary contracts.
// ---------------------------------------------------------------------------

#[derive(Deserialize)]
pub struct ExecuteDelegateBody {
    /// Base64 standard encoding of `borsh(SignedDelegateAction)`.
    pub signed_delegate: String,
}

#[derive(Debug, Deserialize, Serialize)]
#[serde(tag = "type", rename_all = "snake_case")]
pub enum RewardsServiceAction {
    CreditReward {
        account_id: AccountId,
        amount: String,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        source: Option<String>,
        #[serde(default, skip_serializing_if = "Option::is_none")]
        app_id: Option<String>,
    },
    Claim {
        account_id: AccountId,
    },
}

#[derive(Debug, Deserialize)]
pub struct ExecuteRewardsBody {
    pub action: RewardsServiceAction,
}

#[derive(Debug, Deserialize, Serialize)]
pub struct SocialSpendSettlementRequest {
    pub season_id: String,
    pub root: String,
    pub total_amount: String,
    pub active: bool,
}

pub async fn execute_delegate(
    State(state): State<Arc<AppState>>,
    Query(params): Query<ExecuteParams>,
    request_parts: axum::extract::Request,
) -> (StatusCode, Json<ExecuteResponse>) {
    use base64::{engine::general_purpose::STANDARD as B64, Engine as _};
    use near_primitives::action::delegate::SignedDelegateAction;
    use near_primitives::borsh::BorshDeserialize;

    let start = std::time::Instant::now();
    METRICS.tx_total.fetch_add(1, Ordering::Relaxed);
    state.request_count.fetch_add(1, Ordering::Relaxed);

    let req_id = request_parts
        .extensions()
        .get::<RequestId>()
        .map(|r| r.0.clone())
        .unwrap_or_default();

    let body: ExecuteDelegateBody =
        match axum::Json::<ExecuteDelegateBody>::from_request(request_parts, &state).await {
            Ok(axum::Json(v)) => v,
            Err(e) => {
                METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
                warn!(req_id = %req_id, error = %e, "Invalid delegate body");
                return (
                    StatusCode::BAD_REQUEST,
                    Json(ExecuteResponse::err(
                        "Body must be { signed_delegate: <base64> }",
                        None,
                    )),
                );
            }
        };

    let bytes = match B64.decode(body.signed_delegate.as_bytes()) {
        Ok(b) => b,
        Err(e) => {
            METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
            warn!(req_id = %req_id, error = %e, "signed_delegate base64 decode failed");
            return (
                StatusCode::BAD_REQUEST,
                Json(ExecuteResponse::err(
                    "signed_delegate is not valid base64",
                    None,
                )),
            );
        }
    };

    let signed_delegate: SignedDelegateAction = match SignedDelegateAction::try_from_slice(&bytes) {
        Ok(sd) => sd,
        Err(e) => {
            METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
            warn!(req_id = %req_id, error = %e, "signed_delegate borsh decode failed");
            return (
                StatusCode::BAD_REQUEST,
                Json(ExecuteResponse::err(
                    "signed_delegate is not a valid borsh SignedDelegateAction",
                    None,
                )),
            );
        }
    };

    // Verify user signature locally so we don't waste a relayer nonce on a
    // doomed tx (the protocol re-verifies on-chain).
    if !signed_delegate.verify() {
        METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
        warn!(req_id = %req_id, "delegate signature verification failed");
        return (
            StatusCode::UNAUTHORIZED,
            Json(ExecuteResponse::err(
                "Invalid signature on SignedDelegateAction",
                None,
            )),
        );
    }

    let inner_receiver = signed_delegate.delegate_action.receiver_id.clone();
    let inner_sender = signed_delegate.delegate_action.sender_id.clone();

    if !state.allowed_contracts.contains(&inner_receiver) {
        METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
        warn!(
            req_id = %req_id,
            receiver = %inner_receiver,
            "delegate inner receiver not in allowlist"
        );
        return (
            StatusCode::BAD_REQUEST,
            Json(ExecuteResponse::err(
                format!("Inner receiver not allowed: {inner_receiver}"),
                None,
            )),
        );
    }

    // ── Inner-action shape check ────────────────────────────────────────
    // Sessions only submit allowlisted FunctionCalls. Permit the standard
    // 1-yocto confirmation deposit, but reject value-bearing deposits so a
    // stolen session key cannot be coerced into spending user funds through
    // the relayer.
    if signed_delegate.delegate_action.actions.is_empty() {
        METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
        warn!(req_id = %req_id, "delegate has no inner actions");
        return (
            StatusCode::BAD_REQUEST,
            Json(ExecuteResponse::err(
                "Delegate must contain at least one action",
                None,
            )),
        );
    }
    for nda in &signed_delegate.delegate_action.actions {
        let action: Action = nda.clone().into();
        if let Err(message) = validate_delegate_inner_action(
            &action,
            &state.allowed_methods,
            inner_receiver.as_str(),
            state.config.core_contract_id.as_str(),
        ) {
            METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
            warn!(
                req_id = %req_id,
                error = %message,
                allowed = ?state.allowed_methods,
                "delegate inner action rejected"
            );
            return (
                StatusCode::BAD_REQUEST,
                Json(ExecuteResponse::err(message, None)),
            );
        }
    }

    // `ml-dsa-65:` public keys stringify to ~2.7 KB. The cache key, the rate
    // limit, and the warn lines keep a fixed SHA-256 fingerprint of that text.
    let sender_key = signed_delegate.delegate_action.public_key.to_string();
    let sender_key_fp = crate::rate_limit::public_key_fingerprint(&sender_key);
    // The limit below is per relayer instance. Replicas do not share buckets.
    let cache_key = crate::rate_limit::access_key_cache_key(inner_sender.as_str(), &sender_key);
    let key_on_sender = if let Some(cached) = state.delegate_access_keys.get(&cache_key) {
        cached
    } else {
        match state
            .rpc
            .query_access_key(&inner_sender, &signed_delegate.delegate_action.public_key)
            .await
        {
            Ok(_) => {
                state.delegate_access_keys.insert(cache_key, true);
                true
            }
            Err(error) if crate::rate_limit::access_key_is_missing(&error.to_string()) => {
                state.delegate_access_keys.insert(cache_key, false);
                false
            }
            Err(error) => {
                METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
                warn!(req_id = %req_id, error = %error, "delegate access key lookup failed");
                return (
                    StatusCode::BAD_GATEWAY,
                    Json(ExecuteResponse::err(
                        "Could not check the delegate access key",
                        None,
                    )),
                );
            }
        }
    };
    if !key_on_sender {
        METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
        warn!(
            req_id = %req_id,
            sender = %inner_sender,
            key = %sender_key_fp,
            "delegate public key is not on the sender"
        );
        return (
            StatusCode::BAD_REQUEST,
            Json(ExecuteResponse::err(
                "Delegate public key is not an access key on the sender",
                None,
            )),
        );
    }
    if let Err(reason) = state
        .delegate_rate_limit
        .try_acquire(inner_sender.as_str(), &sender_key)
    {
        METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
        warn!(
            req_id = %req_id,
            sender = %inner_sender,
            key = %sender_key_fp,
            ?reason,
            "delegate rate limit"
        );
        return (
            StatusCode::TOO_MANY_REQUESTS,
            Json(ExecuteResponse::err(
                match reason {
                    crate::rate_limit::RateLimitReason::Account => {
                        "Too many relays for this account"
                    }
                    crate::rate_limit::RateLimitReason::Key => "Too many relays for this key",
                },
                None,
            )),
        );
    }

    info!(
        req_id = %req_id,
        sender = %inner_sender,
        receiver = %inner_receiver,
        actions = signed_delegate.delegate_action.actions.len(),
        "Relaying NEP-366 delegate"
    );

    let actions: Vec<Action> = vec![Action::Delegate(Box::new(signed_delegate))];
    let submitted = match state
        .key_pool
        .submit_delegate_transaction(&state.rpc, &inner_sender, actions, params.wait)
        .await
    {
        Ok(outcome) => outcome,
        Err(e) => {
            METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
            let (status, public_error) = match &e {
                Error::Config(_) => (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Relayer delegate signer is not configured correctly",
                ),
                Error::Rpc(_) => (StatusCode::BAD_GATEWAY, "RPC temporarily unavailable"),
                Error::KeyPool(_) => (
                    StatusCode::SERVICE_UNAVAILABLE,
                    "Relayer delegate signer is temporarily unavailable",
                ),
            };
            error!(req_id = %req_id, error = %e, "Delegate tx submission failed");
            return (status, Json(ExecuteResponse::err(public_error, None)));
        }
    };

    METRICS.tx_success.fetch_add(1, Ordering::Relaxed);
    METRICS.record_tx_duration(start);

    full_access_tx_response(&req_id, "delegate", submitted)
}

// ---------------------------------------------------------------------------
// /execute_rewards — private service relay for rewards contract actions.
//
// Body: { "action": { "type": "credit_reward" | "claim", ... } }
// Query: ?wait=true (optional, broadcast_tx_commit)
//
// This is intentionally narrower than the old generic `/execute` endpoint:
// it always calls the configured rewards contract's `execute` method with
// zero deposit and only accepts the rewards action enum. The direct transaction
// is signed by the relayer account through the same FullAccess KMS lane pool
// used for NEP-366 outer transactions, so the rewards contract sees
// `env::predecessor_account_id() == relayer.onsocial.*`.
// ---------------------------------------------------------------------------
pub async fn execute_rewards(
    State(state): State<Arc<AppState>>,
    Query(params): Query<ExecuteParams>,
    request_parts: axum::extract::Request,
) -> (StatusCode, Json<ExecuteResponse>) {
    let start = std::time::Instant::now();
    METRICS.tx_total.fetch_add(1, Ordering::Relaxed);
    state.request_count.fetch_add(1, Ordering::Relaxed);

    let req_id = request_parts
        .extensions()
        .get::<RequestId>()
        .map(|r| r.0.clone())
        .unwrap_or_default();

    let body: ExecuteRewardsBody =
        match axum::Json::<ExecuteRewardsBody>::from_request(request_parts, &state).await {
            Ok(axum::Json(v)) => v,
            Err(e) => {
                METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
                warn!(req_id = %req_id, error = %e, "Invalid rewards body");
                return (
                    StatusCode::BAD_REQUEST,
                    Json(ExecuteResponse::err(
                        "Body must be { action: <rewards action> }",
                        None,
                    )),
                );
            }
        };

    if let Err(error) = validate_rewards_action(&body.action) {
        METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
        warn!(req_id = %req_id, error = %error, "Invalid rewards action");
        return (
            StatusCode::BAD_REQUEST,
            Json(ExecuteResponse::err(error, None)),
        );
    }

    let rewards_contract = match state.config.rewards_contract_id.parse::<AccountId>() {
        Ok(account_id) => account_id,
        Err(e) => {
            METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
            error!(req_id = %req_id, error = %e, contract = %state.config.rewards_contract_id, "Invalid rewards contract config");
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(ExecuteResponse::err(
                    "Relayer rewards contract is not configured correctly",
                    None,
                )),
            );
        }
    };

    if !state.allowed_contracts.contains(&rewards_contract) {
        METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
        error!(req_id = %req_id, contract = %rewards_contract, "Rewards contract not in allowlist");
        return (
            StatusCode::INTERNAL_SERVER_ERROR,
            Json(ExecuteResponse::err(
                "Relayer rewards contract is not allowlisted",
                None,
            )),
        );
    }

    let action_type = match &body.action {
        RewardsServiceAction::CreditReward { .. } => "credit_reward",
        RewardsServiceAction::Claim { .. } => "claim",
    };
    info!(req_id = %req_id, action = action_type, contract = %rewards_contract, "Relaying rewards service action");

    let actions = build_rewards_execute_actions(&body.action, state.config.gas_tgas);
    let submitted = match state
        .key_pool
        .submit_delegate_transaction(&state.rpc, &rewards_contract, actions, params.wait)
        .await
    {
        Ok(outcome) => outcome,
        Err(e) => {
            METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
            let (status, public_error) = match &e {
                Error::Config(_) => (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Relayer rewards signer is not configured correctly",
                ),
                Error::Rpc(_) => (StatusCode::BAD_GATEWAY, "RPC temporarily unavailable"),
                Error::KeyPool(_) => (
                    StatusCode::SERVICE_UNAVAILABLE,
                    "Relayer rewards signer is temporarily unavailable",
                ),
            };
            error!(req_id = %req_id, error = %e, "Rewards tx submission failed");
            return (status, Json(ExecuteResponse::err(public_error, None)));
        }
    };

    METRICS.tx_success.fetch_add(1, Ordering::Relaxed);
    METRICS.record_tx_duration(start);

    full_access_tx_response(&req_id, "rewards", submitted)
}

// ---------------------------------------------------------------------------
// /execute_transfer — private service endpoint for welcome NEAR drips.
//
// Body: { "recipient_id": "...", "amount_yocto": "..." }
// Query: ?wait=true (optional, broadcast_tx_commit)
//
// Transfers NEAR from the relayer account to a user wallet. Amount is capped
// server-side to prevent abuse if backend credentials leak.
// ---------------------------------------------------------------------------

const MAX_TRANSFER_YOCTO: u128 = 25_000_000_000_000_000_000_000; // 0.025 NEAR

#[derive(Deserialize)]
pub struct ExecuteTransferBody {
    pub recipient_id: String,
    pub amount_yocto: String,
}

pub async fn execute_transfer(
    State(state): State<Arc<AppState>>,
    Query(params): Query<ExecuteParams>,
    request_parts: axum::extract::Request,
) -> (StatusCode, Json<ExecuteResponse>) {
    let start = std::time::Instant::now();
    METRICS.tx_total.fetch_add(1, Ordering::Relaxed);
    state.request_count.fetch_add(1, Ordering::Relaxed);

    let req_id = request_parts
        .extensions()
        .get::<RequestId>()
        .map(|r| r.0.clone())
        .unwrap_or_default();

    let body: ExecuteTransferBody =
        match axum::Json::<ExecuteTransferBody>::from_request(request_parts, &state).await {
            Ok(axum::Json(v)) => v,
            Err(e) => {
                METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
                warn!(req_id = %req_id, error = %e, "Invalid transfer body");
                return (
                    StatusCode::BAD_REQUEST,
                    Json(ExecuteResponse::err(
                        "Body must be { recipient_id, amount_yocto }",
                        None,
                    )),
                );
            }
        };

    let recipient_id = match body.recipient_id.parse::<AccountId>() {
        Ok(account_id) => account_id,
        Err(e) => {
            METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
            warn!(req_id = %req_id, error = %e, recipient = %body.recipient_id, "Invalid transfer recipient");
            return (
                StatusCode::BAD_REQUEST,
                Json(ExecuteResponse::err("Invalid recipient_id", None)),
            );
        }
    };

    let amount_yocto = match body.amount_yocto.parse::<u128>() {
        Err(_) => {
            METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
            return (
                StatusCode::BAD_REQUEST,
                Json(ExecuteResponse::err("Invalid amount_yocto", None)),
            );
        }
        Ok(0) => {
            METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
            return (
                StatusCode::BAD_REQUEST,
                Json(ExecuteResponse::err(
                    "Transfer amount must be positive",
                    None,
                )),
            );
        }
        Ok(amount) if amount > MAX_TRANSFER_YOCTO => {
            METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
            return (
                StatusCode::BAD_REQUEST,
                Json(ExecuteResponse::err(
                    "Transfer amount exceeds relayer cap",
                    None,
                )),
            );
        }
        Ok(amount) => amount,
    };

    if recipient_id == *state.key_pool.relayer_account() {
        METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
        return (
            StatusCode::BAD_REQUEST,
            Json(ExecuteResponse::err(
                "Cannot transfer to relayer account",
                None,
            )),
        );
    }

    info!(
        req_id = %req_id,
        recipient = %recipient_id,
        amount_yocto = %amount_yocto,
        "Relaying welcome NEAR transfer"
    );

    let actions = vec![Action::Transfer(TransferAction {
        deposit: NearToken::from_yoctonear(amount_yocto),
    })];

    let submitted = match state
        .key_pool
        .submit_delegate_transaction(&state.rpc, &recipient_id, actions, params.wait)
        .await
    {
        Ok(outcome) => outcome,
        Err(e) => {
            METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
            let (status, public_error) = match &e {
                Error::Config(_) => (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Relayer transfer signer is not configured correctly",
                ),
                Error::Rpc(_) => (StatusCode::BAD_GATEWAY, "RPC temporarily unavailable"),
                Error::KeyPool(_) => (
                    StatusCode::SERVICE_UNAVAILABLE,
                    "Relayer transfer signer is temporarily unavailable",
                ),
            };
            error!(req_id = %req_id, error = %e, "Transfer tx submission failed");
            return (status, Json(ExecuteResponse::err(public_error, None)));
        }
    };

    METRICS.tx_success.fetch_add(1, Ordering::Relaxed);
    METRICS.record_tx_duration(start);

    full_access_tx_response(&req_id, "transfer", submitted)
}

// ---------------------------------------------------------------------------
// /execute_social_spend_settlement — private settlement publisher.
//
// Body: { "season_id", "root", "total_amount", "active" }
// Query: ?wait=true (optional, broadcast_tx_commit)
//
// This endpoint is intentionally narrow: it can only call
// `publish_season_root` on the configured social-spend contract with exactly
// 1 yoctoNEAR. The proof/indexer service owns reward math; relayer only owns
// the authorized settlement-publisher signature.
// ---------------------------------------------------------------------------
pub async fn execute_social_spend_settlement(
    State(state): State<Arc<AppState>>,
    Query(params): Query<ExecuteParams>,
    request_parts: axum::extract::Request,
) -> (StatusCode, Json<ExecuteResponse>) {
    let start = std::time::Instant::now();
    METRICS.tx_total.fetch_add(1, Ordering::Relaxed);
    state.request_count.fetch_add(1, Ordering::Relaxed);

    let req_id = request_parts
        .extensions()
        .get::<RequestId>()
        .map(|r| r.0.clone())
        .unwrap_or_default();

    let body: SocialSpendSettlementRequest =
        match axum::Json::<SocialSpendSettlementRequest>::from_request(request_parts, &state).await
        {
            Ok(axum::Json(v)) => v,
            Err(e) => {
                METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
                warn!(req_id = %req_id, error = %e, "Invalid social-spend settlement body");
                return (
                    StatusCode::BAD_REQUEST,
                    Json(ExecuteResponse::err(
                        "Body must be { season_id, root, total_amount, active }",
                        None,
                    )),
                );
            }
        };

    if let Err(error) = validate_social_spend_settlement(&body) {
        METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
        warn!(req_id = %req_id, error = %error, "Invalid social-spend settlement");
        return (
            StatusCode::BAD_REQUEST,
            Json(ExecuteResponse::err(error, None)),
        );
    }

    let social_spend_contract = match state.config.social_spend_contract_id.parse::<AccountId>() {
        Ok(account_id) => account_id,
        Err(e) => {
            METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
            error!(req_id = %req_id, error = %e, contract = %state.config.social_spend_contract_id, "Invalid social-spend contract config");
            return (
                StatusCode::INTERNAL_SERVER_ERROR,
                Json(ExecuteResponse::err(
                    "Relayer social-spend contract is not configured correctly",
                    None,
                )),
            );
        }
    };

    info!(
        req_id = %req_id,
        contract = %social_spend_contract,
        season_id = %body.season_id,
        total_amount = %body.total_amount,
        active = body.active,
        "Relaying social-spend settlement root"
    );

    let actions = build_social_spend_settlement_actions(&body, state.config.gas_tgas);
    let submitted = match state
        .key_pool
        .submit_delegate_transaction(&state.rpc, &social_spend_contract, actions, params.wait)
        .await
    {
        Ok(outcome) => outcome,
        Err(e) => {
            METRICS.tx_error.fetch_add(1, Ordering::Relaxed);
            let (status, public_error) = match &e {
                Error::Config(_) => (
                    StatusCode::INTERNAL_SERVER_ERROR,
                    "Relayer social-spend signer is not configured correctly",
                ),
                Error::Rpc(_) => (StatusCode::BAD_GATEWAY, "RPC temporarily unavailable"),
                Error::KeyPool(_) => (
                    StatusCode::SERVICE_UNAVAILABLE,
                    "Relayer social-spend signer is temporarily unavailable",
                ),
            };
            error!(req_id = %req_id, error = %e, "Social-spend settlement tx submission failed");
            return (status, Json(ExecuteResponse::err(public_error, None)));
        }
    };

    METRICS.tx_success.fetch_add(1, Ordering::Relaxed);
    METRICS.record_tx_duration(start);

    full_access_tx_response(&req_id, "social_spend_settlement", submitted)
}

fn validate_rewards_action(action: &RewardsServiceAction) -> Result<(), String> {
    match action {
        RewardsServiceAction::CreditReward { amount, .. } => {
            let parsed = amount
                .parse::<u128>()
                .map_err(|_| "credit_reward amount must be a decimal u128 string".to_string())?;
            if parsed == 0 {
                return Err("credit_reward amount must be greater than 0".to_string());
            }
        }
        RewardsServiceAction::Claim { .. } => {}
    }
    Ok(())
}

fn build_rewards_execute_actions(action: &RewardsServiceAction, gas_tgas: u64) -> Vec<Action> {
    let args = serde_json::to_vec(&serde_json::json!({
        "request": {
            "action": action,
        }
    }))
    .unwrap_or_default();

    vec![Action::FunctionCall(Box::new(FunctionCallAction {
        method_name: "execute".to_string(),
        args,
        gas: Gas::from_teragas(gas_tgas),
        deposit: NearToken::from_yoctonear(0),
    }))]
}

fn validate_social_spend_settlement(
    settlement: &SocialSpendSettlementRequest,
) -> Result<(), String> {
    if settlement.season_id.is_empty() || settlement.season_id.len() > 64 {
        return Err("season_id must be 1-64 characters".to_string());
    }
    if !settlement
        .season_id
        .chars()
        .all(|ch| ch.is_ascii_alphanumeric() || ch == '-' || ch == '_')
    {
        return Err("season_id may only contain ASCII letters, numbers, '-' and '_'".to_string());
    }

    let root = B64
        .decode(settlement.root.as_bytes())
        .map_err(|_| "root must be valid base64".to_string())?;
    if root.len() != 32 {
        return Err("root must decode to exactly 32 bytes".to_string());
    }

    let total_amount = settlement
        .total_amount
        .parse::<u128>()
        .map_err(|_| "total_amount must be a decimal u128 string".to_string())?;
    if total_amount == 0 {
        return Err("total_amount must be greater than 0".to_string());
    }

    Ok(())
}

fn build_social_spend_settlement_actions(
    settlement: &SocialSpendSettlementRequest,
    gas_tgas: u64,
) -> Vec<Action> {
    let args = serde_json::to_vec(&serde_json::json!({
        "season_id": settlement.season_id,
        "root": settlement.root,
        "total_amount": settlement.total_amount,
        "active": settlement.active,
    }))
    .unwrap_or_default();

    vec![Action::FunctionCall(Box::new(FunctionCallAction {
        method_name: "publish_season_root".to_string(),
        args,
        gas: Gas::from_teragas(gas_tgas),
        deposit: NearToken::from_yoctonear(1),
    }))]
}

/// How a committed transaction is reported. Pending stays `success: true`.
enum CommittedExecution {
    Success(Option<Value>),
    Failure(String),
    Pending,
}

/// Who the request called, read from the signed transaction.
///
/// Direct full-access txs (rewards, transfer, social-spend settlement) put
/// the called account in `transaction.receiver_id`. A relayed delegate puts
/// the user in `receiver_id` and the called contract in the delegate action.
enum CalledAccount<'a> {
    Direct(&'a AccountId),
    Delegate {
        /// Account the outer meta-tx runs on (the delegate sender).
        sender: &'a AccountId,
        contract: &'a AccountId,
    },
}

fn called_account(tx: &SignedTransactionView) -> CalledAccount<'_> {
    for action in &tx.actions {
        let contract = match action {
            ActionView::Delegate {
                delegate_action, ..
            } => &delegate_action.receiver_id,
            ActionView::DelegateV2 {
                delegate_action, ..
            } => match delegate_action {
                VersionedDelegateActionPayload::V2(action) => &action.receiver_id,
            },
            _ => continue,
        };
        return CalledAccount::Delegate {
            sender: &tx.receiver_id,
            contract,
        };
    }
    CalledAccount::Direct(&tx.receiver_id)
}

fn committed_execution(outcome: &FinalExecutionOutcomeView) -> CommittedExecution {
    match target_call(outcome) {
        TargetCall::Failed(error) => CommittedExecution::Failure(error),
        TargetCall::Succeeded(value) => CommittedExecution::Success(value),
        TargetCall::Pending => CommittedExecution::Pending,
    }
}

enum TargetCall {
    Succeeded(Option<Value>),
    Failed(String),
    /// The called contract's receipt is not in this outcome. This is not a
    /// failure: `success: false` is what makes reward credit, claim, and
    /// settlement retry.
    Pending,
}

/// Success or failure of the account the request called.
///
/// Direct: the receipt created by the transaction
/// (`transaction_outcome.receipt_ids`) whose executor is
/// `transaction.receiver_id`.
/// Delegate: that first receipt is the meta-tx hop on the delegate sender.
/// A failure of that hop means the inner call was never created. Otherwise
/// the target is the hop's child whose executor is the delegate action's
/// `receiver_id`.
///
/// Receipts the target spawns (promises, callbacks) and refund receipts are
/// not read. A `Failure` final status that comes only from one of those
/// leaves does not flip the result. When the target receipt cannot be found,
/// the result stays pending.
fn target_call(outcome: &FinalExecutionOutcomeView) -> TargetCall {
    if let ExecutionStatusView::Failure(error) = &outcome.transaction_outcome.outcome.status {
        return TargetCall::Failed(execution_failure_text(error));
    }

    match called_account(&outcome.transaction) {
        CalledAccount::Direct(contract) => classify_target(
            outcome,
            &outcome.transaction_outcome.outcome.receipt_ids,
            contract,
        ),
        CalledAccount::Delegate { sender, contract } => {
            classify_delegated_target(outcome, sender, contract)
        }
    }
}

fn classify_delegated_target(
    outcome: &FinalExecutionOutcomeView,
    sender: &AccountId,
    contract: &AccountId,
) -> TargetCall {
    for id in &outcome.transaction_outcome.outcome.receipt_ids {
        let Some(hop) = receipt_by_id(outcome, id) else {
            return TargetCall::Pending;
        };
        if hop.outcome.executor_id == *contract {
            return classify_receipt(outcome, hop);
        }
        if hop.outcome.executor_id != *sender {
            continue;
        }
        match &hop.outcome.status {
            ExecutionStatusView::Failure(error) => {
                return TargetCall::Failed(execution_failure_text(error));
            }
            ExecutionStatusView::Unknown => return TargetCall::Pending,
            ExecutionStatusView::SuccessReceiptId(_) | ExecutionStatusView::SuccessValue(_) => {
                match classify_target(outcome, &hop.outcome.receipt_ids, contract) {
                    TargetCall::Pending => {}
                    found => return found,
                }
            }
        }
    }
    TargetCall::Pending
}

/// First receipt in `ids` executed on `contract`. That receipt's children are not read.
fn classify_target(
    outcome: &FinalExecutionOutcomeView,
    ids: &[CryptoHash],
    contract: &AccountId,
) -> TargetCall {
    for id in ids {
        let Some(receipt) = receipt_by_id(outcome, id) else {
            continue;
        };
        if receipt.outcome.executor_id == *contract {
            return classify_receipt(outcome, receipt);
        }
    }
    TargetCall::Pending
}

fn classify_receipt(
    outcome: &FinalExecutionOutcomeView,
    receipt: &ExecutionOutcomeWithIdView,
) -> TargetCall {
    match &receipt.outcome.status {
        ExecutionStatusView::Failure(error) => TargetCall::Failed(execution_failure_text(error)),
        ExecutionStatusView::Unknown => TargetCall::Pending,
        ExecutionStatusView::SuccessValue(bytes) => {
            TargetCall::Succeeded(serde_json::from_slice(bytes).ok())
        }
        ExecutionStatusView::SuccessReceiptId(_) => TargetCall::Succeeded(success_value(outcome)),
    }
}

fn success_value(outcome: &FinalExecutionOutcomeView) -> Option<Value> {
    match &outcome.status {
        FinalExecutionStatus::SuccessValue(bytes) => serde_json::from_slice(bytes).ok(),
        _ => None,
    }
}

fn receipt_by_id<'a>(
    outcome: &'a FinalExecutionOutcomeView,
    id: &CryptoHash,
) -> Option<&'a ExecutionOutcomeWithIdView> {
    outcome
        .receipts_outcome
        .iter()
        .find(|receipt| &receipt.id == id)
}

fn execution_failure_text(error: &TxExecutionError) -> String {
    match error {
        TxExecutionError::InvalidTxError(invalid) => format!("InvalidTxError: {invalid}"),
        TxExecutionError::ActionError(action) => match &action.kind {
            ActionErrorKind::FunctionCallError(call) => function_call_failure_text(call),
            kind => {
                let debug = format!("{kind:?}");
                let kind_name = debug.split([' ', '{', '(']).next().unwrap_or("ActionError");
                format!("{kind_name}: {kind}")
            }
        },
    }
}

fn function_call_failure_text(error: &FunctionCallError) -> String {
    match error {
        FunctionCallError::ExecutionError(message) => format!("ExecutionError: {message}"),
        FunctionCallError::LinkError { msg } => format!("LinkError: {msg}"),
        FunctionCallError::CompilationError(inner) => format!("CompilationError: {inner:?}"),
        FunctionCallError::MethodResolveError(inner) => format!("MethodResolveError: {inner:?}"),
        FunctionCallError::WasmTrap(inner) => format!("WasmTrap: {inner:?}"),
        FunctionCallError::WasmUnknownError => "WasmUnknownError: unknown wasm error".to_string(),
        FunctionCallError::HostError(inner) => format!("HostError: {inner:?}"),
        FunctionCallError::_EVMError => "FunctionCallError: evm error".to_string(),
    }
}

fn tx_status_body(outcome: &FinalExecutionOutcomeView) -> TxStatusResponse {
    let hash = format!("{}", outcome.transaction_outcome.id);
    match committed_execution(outcome) {
        CommittedExecution::Success(value) => TxStatusResponse::final_ok(hash, value),
        CommittedExecution::Failure(error) => TxStatusResponse::final_err(hash, error),
        CommittedExecution::Pending => TxStatusResponse::pending_status(hash),
    }
}

fn full_access_tx_response(
    req_id: &str,
    kind: &str,
    submitted: FullAccessTxOutcome,
) -> (StatusCode, Json<ExecuteResponse>) {
    match submitted {
        FullAccessTxOutcome::Committed(outcome) => {
            let hash = format!("{}", outcome.transaction_outcome.id);
            match committed_execution(&outcome) {
                CommittedExecution::Success(value) => {
                    info!(req_id = %req_id, tx_hash = %hash, kind = %kind, "TX committed (success)");
                    (StatusCode::OK, Json(ExecuteResponse::success(hash, value)))
                }
                CommittedExecution::Failure(err_msg) => {
                    warn!(req_id = %req_id, tx_hash = %hash, kind = %kind, error = %err_msg, "TX committed (failure)");
                    (
                        StatusCode::OK,
                        Json(ExecuteResponse::failure(hash, err_msg)),
                    )
                }
                CommittedExecution::Pending => {
                    (StatusCode::ACCEPTED, Json(ExecuteResponse::pending(hash)))
                }
            }
        }
        FullAccessTxOutcome::Submitted(tx_hash) => {
            info!(req_id = %req_id, tx_hash = %tx_hash, kind = %kind, "TX submitted (async)");
            (
                StatusCode::ACCEPTED,
                Json(ExecuteResponse::pending(tx_hash.to_string())),
            )
        }
    }
}

/// `GET /tx/:tx_hash`
pub async fn tx_status(
    State(state): State<Arc<AppState>>,
    Path(tx_hash_str): Path<String>,
) -> impl IntoResponse {
    let tx_hash: CryptoHash = match tx_hash_str.parse() {
        Ok(h) => h,
        Err(_) => {
            return (
                StatusCode::BAD_REQUEST,
                Json(TxStatusResponse::err("Invalid tx_hash format")),
            );
        }
    };

    let sender_id = state.key_pool.relayer_account();

    match state.rpc.tx_status(tx_hash, sender_id).await {
        Ok(outcome) => (StatusCode::OK, Json(tx_status_body(&outcome))),
        Err(e) => {
            let err_str = format!("{e}");
            if err_str.contains("UNKNOWN_TRANSACTION") || err_str.contains("not found") {
                (
                    StatusCode::OK,
                    Json(TxStatusResponse::pending_status(tx_hash_str)),
                )
            } else {
                error!(error = %e, "TX status RPC error");
                (
                    StatusCode::BAD_GATEWAY,
                    Json(TxStatusResponse::err("RPC temporarily unavailable")),
                )
            }
        }
    }
}

/// `GET /latest_block` — finalized block hash + height. Used by SDK
/// clients to compute `max_block_height` for NEP-366 SignedDelegateAction.
pub async fn latest_block(State(state): State<Arc<AppState>>) -> impl IntoResponse {
    match state.rpc.latest_block().await {
        Ok((hash, height)) => (
            StatusCode::OK,
            Json(serde_json::json!({
                "block_hash": hash.to_string(),
                "block_height": height,
            })),
        ),
        Err(e) => {
            error!(error = %e, "latest_block RPC error");
            (
                StatusCode::BAD_GATEWAY,
                Json(serde_json::json!({"error": "RPC temporarily unavailable"})),
            )
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use near_crypto::{KeyType, SecretKey};
    use near_primitives::action::delegate::{DelegateAction, NonDelegateAction};
    use near_primitives::errors::{
        ActionError, ActionErrorKind, FunctionCallError, TxExecutionError,
    };
    use near_primitives::hash::CryptoHash;
    use near_primitives::views::{
        ActionView, ExecutionMetadataView, ExecutionOutcomeView, ExecutionOutcomeWithIdView,
        ExecutionStatusView, FinalExecutionOutcomeView, SignedTransactionView,
    };

    #[test]
    fn rewards_action_validation_rejects_bad_credit_amount() {
        let action = RewardsServiceAction::CreditReward {
            account_id: "alice.testnet".parse().unwrap(),
            amount: "0".to_string(),
            source: Some("telegram".to_string()),
            app_id: Some("onsocial_telegram".to_string()),
        };

        assert_eq!(
            validate_rewards_action(&action),
            Err("credit_reward amount must be greater than 0".to_string())
        );
    }

    #[test]
    fn rewards_execute_action_wraps_claim_account_id() {
        let action = RewardsServiceAction::Claim {
            account_id: "alice.testnet".parse().unwrap(),
        };

        let actions = build_rewards_execute_actions(&action, 100);
        let Action::FunctionCall(fc) = &actions[0] else {
            panic!("expected FunctionCall");
        };

        assert_eq!(fc.method_name, "execute");
        assert_eq!(fc.deposit, NearToken::from_yoctonear(0));
        let args: Value = serde_json::from_slice(&fc.args).unwrap();
        assert_eq!(args["request"]["action"]["type"], "claim");
        assert_eq!(args["request"]["action"]["account_id"], "alice.testnet");
    }

    #[test]
    fn social_spend_settlement_validation_rejects_bad_root() {
        let settlement = SocialSpendSettlementRequest {
            season_id: "season0".to_string(),
            root: "not-base64".to_string(),
            total_amount: "100".to_string(),
            active: true,
        };

        assert_eq!(
            validate_social_spend_settlement(&settlement),
            Err("root must be valid base64".to_string())
        );
    }

    #[test]
    fn social_spend_settlement_action_calls_publish_root_with_one_yocto() {
        let settlement = SocialSpendSettlementRequest {
            season_id: "season0".to_string(),
            root: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=".to_string(),
            total_amount: "900000000000000000".to_string(),
            active: true,
        };

        assert!(validate_social_spend_settlement(&settlement).is_ok());
        let actions = build_social_spend_settlement_actions(&settlement, 100);
        let Action::FunctionCall(fc) = &actions[0] else {
            panic!("expected FunctionCall");
        };

        assert_eq!(fc.method_name, "publish_season_root");
        assert_eq!(fc.deposit, NearToken::from_yoctonear(1));
        let args: Value = serde_json::from_slice(&fc.args).unwrap();
        assert_eq!(args["season_id"], "season0");
        assert_eq!(args["root"], "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=");
        assert_eq!(args["total_amount"], "900000000000000000");
        assert_eq!(args["active"], true);
    }

    #[test]
    fn delegate_validation_allows_one_yocto_confirmation_deposit() {
        let action = Action::FunctionCall(Box::new(FunctionCallAction {
            method_name: "execute".to_string(),
            args: vec![],
            gas: Gas::from_gas(100_000_000_000_000),
            deposit: NearToken::from_yoctonear(1),
        }));

        assert!(validate_delegate_inner_action(
            &action,
            &["execute".to_string()],
            "scarces.onsocial.testnet",
            "core.onsocial.testnet"
        )
        .is_ok());
    }

    #[test]
    fn delegate_validation_rejects_value_bearing_deposits() {
        let action = Action::FunctionCall(Box::new(FunctionCallAction {
            method_name: "execute".to_string(),
            args: vec![],
            gas: Gas::from_gas(100_000_000_000_000),
            deposit: NearToken::from_yoctonear(2),
        }));

        assert_eq!(
            validate_delegate_inner_action(
                &action,
                &["execute".to_string()],
                "scarces.onsocial.testnet",
                "core.onsocial.testnet"
            ),
            Err("Inner action deposit exceeds max 1 yoctoNEAR".to_string())
        );
    }

    #[test]
    fn delegate_validation_rejects_non_allowlisted_methods() {
        let action = Action::FunctionCall(Box::new(FunctionCallAction {
            method_name: "danger".to_string(),
            args: vec![],
            gas: Gas::from_gas(100_000_000_000_000),
            deposit: NearToken::from_yoctonear(0),
        }));

        assert_eq!(
            validate_delegate_inner_action(
                &action,
                &["execute_session".to_string(), "execute_app".to_string()],
                "core.onsocial.testnet",
                "core.onsocial.testnet"
            ),
            Err("Inner method not allowed: danger".to_string())
        );
    }

    #[test]
    fn core_execute_and_execute_admin_require_one_yocto() {
        let allowed = [
            "execute".to_string(),
            "execute_session".to_string(),
            "execute_app".to_string(),
        ];
        for method in ["execute", "execute_admin"] {
            let zero = Action::FunctionCall(Box::new(FunctionCallAction {
                method_name: method.to_string(),
                args: vec![],
                gas: Gas::from_gas(100_000_000_000_000),
                deposit: NearToken::from_yoctonear(0),
            }));
            let err = validate_delegate_inner_action(
                &zero,
                &allowed,
                "core.onsocial.testnet",
                "core.onsocial.testnet",
            )
            .expect_err(method);
            assert!(
                err.contains("1 yoctoNEAR"),
                "{method} on core at 0 deposit must be refused, got {err}"
            );

            let proof = Action::FunctionCall(Box::new(FunctionCallAction {
                method_name: method.to_string(),
                args: vec![],
                gas: Gas::from_gas(100_000_000_000_000),
                deposit: NearToken::from_yoctonear(1),
            }));
            assert!(
                validate_delegate_inner_action(
                    &proof,
                    &allowed,
                    "core.onsocial.testnet",
                    "core.onsocial.testnet"
                )
                .is_ok(),
                "{method} on core with 1 yocto is a full-access delegate"
            );
        }

        let session = Action::FunctionCall(Box::new(FunctionCallAction {
            method_name: "execute_session".to_string(),
            args: vec![],
            gas: Gas::from_gas(100_000_000_000_000),
            deposit: NearToken::from_yoctonear(0),
        }));
        assert!(validate_delegate_inner_action(
            &session,
            &allowed,
            "core.onsocial.testnet",
            "core.onsocial.testnet"
        )
        .is_ok());
        let app = Action::FunctionCall(Box::new(FunctionCallAction {
            method_name: "execute_app".to_string(),
            args: vec![],
            gas: Gas::from_gas(100_000_000_000_000),
            deposit: NearToken::from_yoctonear(0),
        }));
        assert!(validate_delegate_inner_action(
            &app,
            &allowed,
            "core.onsocial.testnet",
            "core.onsocial.testnet"
        )
        .is_ok());
    }

    fn execution_outcome(
        id: CryptoHash,
        executor_id: &str,
        status: ExecutionStatusView,
        receipt_ids: Vec<CryptoHash>,
    ) -> ExecutionOutcomeWithIdView {
        ExecutionOutcomeWithIdView {
            proof: vec![],
            block_hash: CryptoHash::hash_bytes(b"testnet-block"),
            id,
            outcome: ExecutionOutcomeView {
                logs: vec![],
                receipt_ids,
                gas_burnt: Gas::from_gas(2_424_683_937_500),
                tokens_burnt: NearToken::from_yoctonear(0),
                executor_id: executor_id.parse().unwrap(),
                status,
                metadata: ExecutionMetadataView::default(),
            },
        }
    }

    fn signed_tx_to(
        hash: CryptoHash,
        receiver_id: &str,
        actions: Vec<ActionView>,
    ) -> SignedTransactionView {
        let secret = SecretKey::from_seed(KeyType::ED25519, "relayer-receipt-failure");
        SignedTransactionView {
            signer_id: "relayer.onsocial.testnet".parse().unwrap(),
            public_key: secret.public_key(),
            nonce: 1,
            receiver_id: receiver_id.parse().unwrap(),
            actions,
            _priority_fee: 0,
            signature: secret.sign(b"relay"),
            hash,
            nonce_index: None,
            nonce_mode: None,
        }
    }

    fn direct_tx(hash: CryptoHash, receiver_id: &str) -> SignedTransactionView {
        signed_tx_to(hash, receiver_id, vec![])
    }

    fn delegate_tx(hash: CryptoHash, contract: &str) -> SignedTransactionView {
        let secret = SecretKey::from_seed(KeyType::ED25519, "relayer-receipt-failure");
        let inner = Action::FunctionCall(Box::new(FunctionCallAction {
            method_name: "execute".to_string(),
            args: vec![],
            gas: Gas::from_gas(30_000_000_000_000),
            deposit: NearToken::from_yoctonear(1),
        }));
        signed_tx_to(
            hash,
            "alice.testnet",
            vec![ActionView::Delegate {
                delegate_action: DelegateAction {
                    sender_id: "alice.testnet".parse().unwrap(),
                    receiver_id: contract.parse().unwrap(),
                    actions: vec![NonDelegateAction::try_from(inner).unwrap()],
                    nonce: 2,
                    max_block_height: 100,
                    public_key: secret.public_key(),
                },
                signature: secret.sign(b"delegate"),
            }],
        )
    }

    fn execution_error(message: &str) -> TxExecutionError {
        TxExecutionError::ActionError(ActionError {
            index: Some(0),
            kind: ActionErrorKind::FunctionCallError(FunctionCallError::ExecutionError(
                message.to_string(),
            )),
        })
    }

    /// Direct full-access call. The core receipt failed; the refund leaf is an
    /// empty SuccessValue, which NEAR copies into the top-level status.
    fn core_receipt_failed_under_success_value() -> FinalExecutionOutcomeView {
        let tx_hash = CryptoHash::hash_bytes(b"CGUEj8Cw");
        let core_receipt = CryptoHash::hash_bytes(b"core-receipt");
        let refund_receipt = CryptoHash::hash_bytes(b"refund-receipt");

        FinalExecutionOutcomeView {
            status: FinalExecutionStatus::SuccessValue(Vec::new()),
            transaction: direct_tx(tx_hash, "core.onsocial.testnet"),
            transaction_outcome: execution_outcome(
                tx_hash,
                "relayer.onsocial.testnet",
                ExecutionStatusView::SuccessReceiptId(core_receipt),
                vec![core_receipt],
            ),
            receipts_outcome: vec![
                execution_outcome(
                    core_receipt,
                    "core.onsocial.testnet",
                    ExecutionStatusView::Failure(execution_error(
                        "Smart contract panicked: app auth expired",
                    )),
                    vec![refund_receipt],
                ),
                execution_outcome(
                    refund_receipt,
                    "relayer.onsocial.testnet",
                    ExecutionStatusView::SuccessValue(Vec::new()),
                    vec![],
                ),
            ],
        }
    }

    #[test]
    fn relay_reports_failure_when_core_receipt_fails_under_success_value() {
        let outcome = core_receipt_failed_under_success_value();
        let tx_hash = format!("{}", outcome.transaction_outcome.id);
        let (status, Json(body)) = full_access_tx_response(
            "req-smoke",
            "delegate",
            FullAccessTxOutcome::Committed(Box::new(outcome)),
        );
        let summary = format!(
            "success={} status={:?} error={:?} tx_hash={:?} http={status}",
            body.success, body.status, body.error, body.tx_hash
        );
        assert_eq!(status, StatusCode::OK, "{summary}");
        assert_eq!(
            (
                body.success,
                body.status.as_deref(),
                body.error.as_deref(),
                body.tx_hash.as_deref(),
                body.result.is_none(),
            ),
            (
                false,
                Some("failure"),
                Some("ExecutionError: Smart contract panicked: app auth expired"),
                Some(tx_hash.as_str()),
                true,
            ),
            "{summary}"
        );
    }

    #[test]
    fn relay_reports_success_when_no_receipt_failed() {
        let tx_hash = CryptoHash::hash_bytes(b"success-tx");
        let core_receipt = CryptoHash::hash_bytes(b"success-core");
        let returned = br#"{"ok":true}"#.to_vec();
        let outcome = FinalExecutionOutcomeView {
            status: FinalExecutionStatus::SuccessValue(returned.clone()),
            transaction: direct_tx(tx_hash, "core.onsocial.testnet"),
            transaction_outcome: execution_outcome(
                tx_hash,
                "relayer.onsocial.testnet",
                ExecutionStatusView::SuccessReceiptId(core_receipt),
                vec![core_receipt],
            ),
            receipts_outcome: vec![execution_outcome(
                core_receipt,
                "core.onsocial.testnet",
                ExecutionStatusView::SuccessValue(returned),
                vec![],
            )],
        };
        let expected_hash = format!("{}", outcome.transaction_outcome.id);
        let (status, Json(body)) = full_access_tx_response(
            "req-ok",
            "delegate",
            FullAccessTxOutcome::Committed(Box::new(outcome)),
        );

        assert_eq!(status, StatusCode::OK);
        assert!(body.success);
        assert_eq!(body.status.as_deref(), Some("success"));
        assert_eq!(body.error, None);
        assert_eq!(body.tx_hash.as_deref(), Some(expected_hash.as_str()));
        assert_eq!(body.result, Some(serde_json::json!({"ok": true})));
    }

    #[test]
    fn tx_status_reports_failure_when_core_receipt_fails_under_success_value() {
        let outcome = core_receipt_failed_under_success_value();
        let tx_hash = format!("{}", outcome.transaction_outcome.id);
        let body = tx_status_body(&outcome);

        assert_eq!(body.tx_hash, tx_hash);
        assert_eq!(body.status, "failure");
        assert_eq!(
            body.error.as_deref(),
            Some("ExecutionError: Smart contract panicked: app auth expired")
        );
        assert!(body.result.is_none());
    }

    #[test]
    fn relay_reports_success_when_callback_receipt_fails() {
        let tx_hash = CryptoHash::hash_bytes(b"callback-tx");
        let core_receipt = CryptoHash::hash_bytes(b"callback-core");
        let callback_receipt = CryptoHash::hash_bytes(b"callback-child");
        let outcome = FinalExecutionOutcomeView {
            status: FinalExecutionStatus::Failure(execution_error(
                "Smart contract panicked: callback failed",
            )),
            transaction: direct_tx(tx_hash, "rewards.onsocial.testnet"),
            transaction_outcome: execution_outcome(
                tx_hash,
                "relayer.onsocial.testnet",
                ExecutionStatusView::SuccessReceiptId(core_receipt),
                vec![core_receipt],
            ),
            receipts_outcome: vec![
                execution_outcome(
                    core_receipt,
                    "rewards.onsocial.testnet",
                    ExecutionStatusView::SuccessReceiptId(callback_receipt),
                    vec![callback_receipt],
                ),
                execution_outcome(
                    callback_receipt,
                    "social.near",
                    ExecutionStatusView::Failure(execution_error(
                        "Smart contract panicked: callback failed",
                    )),
                    vec![],
                ),
            ],
        };
        let (status, Json(body)) = full_access_tx_response(
            "req-callback",
            "rewards",
            FullAccessTxOutcome::Committed(Box::new(outcome)),
        );

        assert_eq!(status, StatusCode::OK);
        assert!(body.success);
        assert_eq!(body.status.as_deref(), Some("success"));
        assert_eq!(body.error, None);
    }

    #[test]
    fn relay_reports_success_when_refund_receipt_fails() {
        let tx_hash = CryptoHash::hash_bytes(b"refund-tx");
        let core_receipt = CryptoHash::hash_bytes(b"refund-core");
        let refund_receipt = CryptoHash::hash_bytes(b"refund-child");
        let returned = br#"{"credited":true}"#.to_vec();
        let outcome = FinalExecutionOutcomeView {
            status: FinalExecutionStatus::Failure(execution_error(
                "Smart contract panicked: refund failed",
            )),
            transaction: direct_tx(tx_hash, "rewards.onsocial.testnet"),
            transaction_outcome: execution_outcome(
                tx_hash,
                "relayer.onsocial.testnet",
                ExecutionStatusView::SuccessReceiptId(core_receipt),
                vec![core_receipt],
            ),
            receipts_outcome: vec![
                execution_outcome(
                    core_receipt,
                    "rewards.onsocial.testnet",
                    ExecutionStatusView::SuccessValue(returned),
                    vec![refund_receipt],
                ),
                execution_outcome(
                    refund_receipt,
                    "relayer.onsocial.testnet",
                    ExecutionStatusView::Failure(execution_error(
                        "Smart contract panicked: refund failed",
                    )),
                    vec![],
                ),
            ],
        };
        let (status, Json(body)) = full_access_tx_response(
            "req-refund",
            "rewards",
            FullAccessTxOutcome::Committed(Box::new(outcome)),
        );

        assert_eq!(status, StatusCode::OK);
        assert!(body.success);
        assert_eq!(body.status.as_deref(), Some("success"));
        assert_eq!(body.error, None);
        assert_eq!(body.result, Some(serde_json::json!({"credited": true})));
    }

    #[test]
    fn relay_reports_failure_when_delegated_target_call_fails() {
        let tx_hash = CryptoHash::hash_bytes(b"delegate-tx");
        let hop = CryptoHash::hash_bytes(b"delegate-hop");
        let core_receipt = CryptoHash::hash_bytes(b"delegate-core");
        let refund_receipt = CryptoHash::hash_bytes(b"delegate-refund");
        let outcome = FinalExecutionOutcomeView {
            status: FinalExecutionStatus::SuccessValue(Vec::new()),
            transaction: delegate_tx(tx_hash, "core.onsocial.testnet"),
            transaction_outcome: execution_outcome(
                tx_hash,
                "relayer.onsocial.testnet",
                ExecutionStatusView::SuccessReceiptId(hop),
                vec![hop],
            ),
            receipts_outcome: vec![
                execution_outcome(
                    hop,
                    "alice.testnet",
                    ExecutionStatusView::SuccessReceiptId(core_receipt),
                    vec![core_receipt, refund_receipt],
                ),
                execution_outcome(
                    core_receipt,
                    "core.onsocial.testnet",
                    ExecutionStatusView::Failure(execution_error(
                        "Smart contract panicked: app auth expired",
                    )),
                    vec![],
                ),
                execution_outcome(
                    refund_receipt,
                    "relayer.onsocial.testnet",
                    ExecutionStatusView::SuccessValue(Vec::new()),
                    vec![],
                ),
            ],
        };
        let (status, Json(body)) = full_access_tx_response(
            "req-delegate",
            "delegate",
            FullAccessTxOutcome::Committed(Box::new(outcome)),
        );

        assert_eq!(status, StatusCode::OK);
        assert!(!body.success);
        assert_eq!(body.status.as_deref(), Some("failure"));
        assert_eq!(
            body.error.as_deref(),
            Some("ExecutionError: Smart contract panicked: app auth expired")
        );
    }

    #[test]
    fn relay_stays_pending_when_target_receipt_is_missing() {
        let tx_hash = CryptoHash::hash_bytes(b"missing-target");
        let refund_receipt = CryptoHash::hash_bytes(b"missing-refund");
        let outcome = FinalExecutionOutcomeView {
            status: FinalExecutionStatus::Failure(execution_error(
                "Smart contract panicked: callback failed",
            )),
            transaction: direct_tx(tx_hash, "rewards.onsocial.testnet"),
            transaction_outcome: execution_outcome(
                tx_hash,
                "relayer.onsocial.testnet",
                ExecutionStatusView::SuccessReceiptId(refund_receipt),
                vec![refund_receipt],
            ),
            receipts_outcome: vec![execution_outcome(
                refund_receipt,
                "relayer.onsocial.testnet",
                ExecutionStatusView::Failure(execution_error(
                    "Smart contract panicked: callback failed",
                )),
                vec![],
            )],
        };
        let (status, Json(body)) = full_access_tx_response(
            "req-missing",
            "rewards",
            FullAccessTxOutcome::Committed(Box::new(outcome)),
        );

        assert_eq!(status, StatusCode::ACCEPTED);
        assert!(body.success);
        assert_eq!(body.status.as_deref(), Some("pending"));
        assert_eq!(body.error, None);
    }

    #[test]
    fn relay_reports_failure_when_tx_outcome_failed() {
        let tx_hash = CryptoHash::hash_bytes(b"invalid-tx");
        let outcome = FinalExecutionOutcomeView {
            status: FinalExecutionStatus::Failure(execution_error("invalid tx")),
            transaction: direct_tx(tx_hash, "rewards.onsocial.testnet"),
            transaction_outcome: execution_outcome(
                tx_hash,
                "relayer.onsocial.testnet",
                ExecutionStatusView::Failure(execution_error("invalid tx")),
                vec![],
            ),
            receipts_outcome: vec![],
        };
        let (_, Json(body)) = full_access_tx_response(
            "req-invalid",
            "rewards",
            FullAccessTxOutcome::Committed(Box::new(outcome)),
        );

        assert!(!body.success);
        assert_eq!(body.status.as_deref(), Some("failure"));
        assert_eq!(body.error.as_deref(), Some("ExecutionError: invalid tx"));
    }

    #[test]
    fn relay_keeps_pending_when_execution_has_not_finished() {
        let tx_hash = CryptoHash::hash_bytes(b"still-started");
        let receipt = CryptoHash::hash_bytes(b"still-started-receipt");
        let outcome = FinalExecutionOutcomeView {
            status: FinalExecutionStatus::Started,
            transaction: direct_tx(tx_hash, "core.onsocial.testnet"),
            transaction_outcome: execution_outcome(
                tx_hash,
                "relayer.onsocial.testnet",
                ExecutionStatusView::SuccessReceiptId(receipt),
                vec![receipt],
            ),
            receipts_outcome: vec![execution_outcome(
                receipt,
                "core.onsocial.testnet",
                ExecutionStatusView::Unknown,
                vec![],
            )],
        };
        let (status, Json(body)) = full_access_tx_response(
            "req-pending",
            "delegate",
            FullAccessTxOutcome::Committed(Box::new(outcome.clone())),
        );

        assert_eq!(status, StatusCode::ACCEPTED);
        assert!(body.success);
        assert_eq!(body.status.as_deref(), Some("pending"));
        assert_eq!(body.error, None);
        assert_eq!(tx_status_body(&outcome).status, "pending");
    }

    #[tokio::test]
    async fn execute_delegate_accepts_ml_dsa_65_body_and_fingerprints_the_key() {
        use crate::config::Config;
        use crate::key_pool::{KeyPool, PoolConfig};
        use crate::key_store::KeyStore;
        use crate::rate_limit::{
            access_key_cache_key, public_key_fingerprint, AccessKeyCache, DelegateRateLimit,
            RateLimitReason, PUBLIC_KEY_FINGERPRINT_LEN,
        };
        use crate::rpc::RpcClient;
        use crate::signer::RelayerSigner;
        use near_crypto::InMemorySigner;
        use near_primitives::action::delegate::SignedDelegateAction;
        use near_primitives::borsh::{to_vec, BorshDeserialize};
        use std::sync::atomic::{AtomicBool, AtomicU64};
        use std::time::Instant;

        let secret = SecretKey::from_seed(KeyType::MLDSA65, "handler-mldsa-delegate");
        let public_key = secret.public_key();
        let raw_key = public_key.to_string();
        assert!(raw_key.starts_with("ml-dsa-65:"));
        assert!(
            raw_key.len() > 2_500,
            "ml-dsa-65 public key string len {}",
            raw_key.len()
        );
        let fingerprint = public_key_fingerprint(&raw_key);
        assert_eq!(fingerprint.len(), PUBLIC_KEY_FINGERPRINT_LEN);
        assert!(!fingerprint.contains("ml-dsa"));

        let sender: AccountId = "alice.testnet".parse().unwrap();
        let receiver: AccountId = "scarces.onsocial.testnet".parse().unwrap();
        let inner = Action::FunctionCall(Box::new(FunctionCallAction {
            method_name: "execute".to_string(),
            args: b"{}".to_vec(),
            gas: Gas::from_gas(30_000_000_000_000),
            deposit: NearToken::from_yoctonear(1),
        }));
        let delegate = DelegateAction {
            sender_id: sender.clone(),
            receiver_id: receiver.clone(),
            actions: vec![NonDelegateAction::try_from(inner).expect("function call")],
            nonce: 1,
            max_block_height: 100,
            public_key,
        };
        let signer = InMemorySigner::from_secret_key(sender.clone(), secret);
        let signature = signer.sign(delegate.get_nep461_hash().as_ref());
        let signed = SignedDelegateAction {
            delegate_action: delegate,
            signature,
        };
        assert!(
            signed.verify(),
            "ML-DSA-65 SignedDelegateAction must verify"
        );

        let bytes = to_vec(&signed).expect("borsh");
        assert!(
            (5_200..8_192).contains(&bytes.len()),
            "borsh SignedDelegateAction len {} (expected ~5.3 KB)",
            bytes.len()
        );
        let encoded = B64.encode(&bytes);
        assert!(
            (7_000..12_000).contains(&encoded.len()),
            "base64 len {} (expected ~7.1 KB)",
            encoded.len()
        );
        let json_body =
            serde_json::to_vec(&serde_json::json!({ "signed_delegate": encoded })).expect("json");
        assert!(
            json_body.len() > 7_000 && json_body.len() < crate::router::MAX_BODY_SIZE,
            "json body {} must sit under the {} byte router cap",
            json_body.len(),
            crate::router::MAX_BODY_SIZE
        );
        let decoded = SignedDelegateAction::try_from_slice(&bytes).expect("round trip");
        assert!(decoded.verify());

        let cache_key = access_key_cache_key(sender.as_str(), &raw_key);
        assert!(cache_key.ends_with(&fingerprint));
        assert!(cache_key.len() < 200);
        assert!(!cache_key.contains(&raw_key));

        let cache = Arc::new(AccessKeyCache::new(std::time::Duration::from_secs(30), 8));
        cache.insert(cache_key, false);
        let limit = Arc::new(DelegateRateLimit::new(
            1,
            std::time::Duration::from_secs(60),
        ));

        let relayer_id: AccountId = "relayer.onsocial.testnet".parse().unwrap();
        let relayer_signer = InMemorySigner::from_secret_key(
            relayer_id.clone(),
            SecretKey::from_seed(KeyType::ED25519, "handler-relayer-lane"),
        );
        let store_dir = std::env::temp_dir().join(format!(
            "onsocial-relayer-mldsa-{}-{}",
            std::process::id(),
            Instant::now().elapsed().as_nanos()
        ));
        std::fs::create_dir_all(&store_dir).expect("temp dir");
        let key_pool = Arc::new(KeyPool::new(
            PoolConfig {
                account_id: relayer_id.clone(),
                admin_signer: RelayerSigner::Local {
                    signer: relayer_signer.clone(),
                },
                store: KeyStore::new_plaintext(store_dir.join("keys.json")),
            },
            vec![(
                RelayerSigner::Local {
                    signer: relayer_signer,
                },
                1,
            )],
        ));

        let config = Config {
            core_contract_id: "core.onsocial.testnet".into(),
            ..Config::default()
        };
        let state = Arc::new(AppState {
            config,
            rpc: RpcClient::new("http://127.0.0.1:9", "http://127.0.0.1:9"),
            key_pool,
            allowed_contracts: vec![receiver],
            allowed_methods: vec!["execute".into()],
            delegate_rate_limit: Arc::clone(&limit),
            delegate_access_keys: Arc::clone(&cache),
            start_time: Instant::now(),
            request_count: AtomicU64::new(0),
            ready: AtomicBool::new(true),
            #[cfg(feature = "gcp")]
            kms_client: None,
        });

        let request = axum::extract::Request::builder()
            .method("POST")
            .uri("/execute_delegate")
            .header(axum::http::header::CONTENT_TYPE, "application/json")
            .body(axum::body::Body::from(json_body))
            .expect("request");
        let (status, Json(response)) = execute_delegate(
            State(Arc::clone(&state)),
            Query(ExecuteParams { wait: false }),
            request,
        )
        .await;
        assert_eq!(
            status,
            StatusCode::BAD_REQUEST,
            "{}",
            response.error.as_deref().unwrap_or("")
        );
        assert_eq!(
            response.error.as_deref(),
            Some("Delegate public key is not an access key on the sender"),
            "the handler must hit the fingerprinted cache entry instead of rejecting the body"
        );
        assert_eq!(cache.max_stored_key_len(), PUBLIC_KEY_FINGERPRINT_LEN);
        assert_eq!(limit.bucket_count(), 0);

        assert!(limit.try_acquire(sender.as_str(), &raw_key).is_ok());
        assert_eq!(
            limit.try_acquire("bob.testnet", &raw_key),
            Err(RateLimitReason::Key)
        );
        assert_eq!(
            limit.max_stored_key_len(),
            "key:".len() + PUBLIC_KEY_FINGERPRINT_LEN
        );
    }
}
