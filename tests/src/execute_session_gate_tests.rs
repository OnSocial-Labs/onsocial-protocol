//! Sandbox gate: an `<account>/` function-call key can post in a guild.
//! An `apps/<id>/` key cannot.

use near_workspaces::types::{AccessKey, AccountId, KeyType, NearToken, SecretKey};
use near_workspaces::{Account, Contract};
use serde_json::json;

const ONE_NEAR: NearToken = NearToken::from_near(1);

fn error_text<E: std::error::Error>(
    result: &Result<near_workspaces::result::ExecutionFinalResult, E>,
) -> String {
    match result {
        Ok(outcome) => format!("{outcome:?}"),
        Err(err) => {
            let mut text = format!("{err:?}\n{err}");
            let mut source = err.source();
            while let Some(inner) = source {
                text.push('\n');
                text.push_str(&inner.to_string());
                source = inner.source();
            }
            text
        }
    }
}

fn assert_error_contains<E: std::error::Error>(
    result: &Result<near_workspaces::result::ExecutionFinalResult, E>,
    needle: &str,
    label: &str,
) {
    let text = error_text(result);
    assert!(
        text.contains(needle),
        "{label} must contain {needle:?}, got {text}"
    );
}

fn assert_refusal<E: std::error::Error>(
    result: &Result<near_workspaces::result::ExecutionFinalResult, E>,
    message: &str,
    label: &str,
) {
    let text = error_text(result);
    assert!(
        crate::execute_app_auth::refusal_matches(&text, message),
        "{label} must contain {message:?} or the unreachable trap, got {text}"
    );
}

fn load_core_wasm() -> anyhow::Result<Vec<u8>> {
    let root = std::path::PathBuf::from(env!("CARGO_MANIFEST_DIR")).join("..");
    let candidates = [
        root.join("target/near/core_onsocial/core_onsocial.wasm"),
        root.join("target/wasm32-unknown-unknown/release/core_onsocial.wasm"),
    ];
    for path in &candidates {
        if let Ok(bytes) = std::fs::read(path) {
            assert!(!bytes.is_empty(), "core wasm is empty");
            return Ok(bytes);
        }
    }
    anyhow::bail!("core_onsocial.wasm is not built")
}

async fn deploy_core(
    worker: &near_workspaces::Worker<near_workspaces::network::Sandbox>,
) -> anyhow::Result<Contract> {
    let wasm = load_core_wasm()?;
    let contract = worker.dev_deploy(&wasm).await?;
    let init = contract.call("new").args_json(json!({})).transact().await?;
    assert!(init.is_success(), "new failed: {:?}", init.failures());
    let activate = contract
        .call("activate_contract")
        .deposit(NearToken::from_yoctonear(1))
        .transact()
        .await?;
    assert!(
        activate.is_success(),
        "activate failed: {:?}",
        activate.failures()
    );
    Ok(contract)
}

async fn add_session_key(
    worker: &near_workspaces::Worker<near_workspaces::network::Sandbox>,
    alice: &Account,
    contract_id: &AccountId,
    methods: &[&str],
) -> anyhow::Result<(
    Account,
    near_workspaces::types::PublicKey,
    near_workspaces::types::SecretKey,
)> {
    let secret = SecretKey::from_random(KeyType::ED25519);
    let public_key = secret.public_key();
    let added = alice
        .batch(alice.id())
        .add_key(
            public_key.clone(),
            AccessKey::function_call_access(contract_id, methods, Some(NearToken::from_near(2))),
        )
        .transact()
        .await?;
    assert!(added.is_success(), "AddKey failed: {:?}", added.failures());
    let signer = Account::from_secret_key(alice.id().clone(), secret.clone(), worker);
    Ok((signer, public_key, secret))
}

#[tokio::test]
async fn execute_session_root_key_posts_in_guild_app_key_refused() -> anyhow::Result<()> {
    let worker = near_workspaces::sandbox().await?;
    let root = worker.root_account()?;
    let contract = deploy_core(&worker).await?;
    let alice = root
        .create_subaccount("alice")
        .initial_balance(NearToken::from_near(20))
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
                }
            }
        }))
        .deposit(ONE_NEAR)
        .gas(near_workspaces::types::Gas::from_tgas(100))
        .transact()
        .await?;
    assert!(
        deposit.is_success(),
        "storage deposit failed: {:?}",
        deposit.failures()
    );

    let created = alice
        .call(contract.id(), "execute")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "create_group",
                    "group_id": "guild1",
                    "config": { "is_private": false }
                }
            }
        }))
        .deposit(ONE_NEAR)
        .gas(near_workspaces::types::Gas::from_tgas(150))
        .transact()
        .await?;
    assert!(
        created.is_success(),
        "create_group failed: {:?}",
        created.failures()
    );

    let (root_signer, _root_pk, _) =
        add_session_key(&worker, &alice, contract.id(), &["execute_session"]).await?;
    let (app_signer, app_pk, app_secret) =
        add_session_key(&worker, &alice, contract.id(), &["execute_app"]).await?;

    let app_grant = alice
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "set_key_permission",
                    "public_key": app_pk,
                    "path": "apps/widget/",
                    "level": 1,
                    "expires_at": "0"
                }
            }
        }))
        .deposit(NearToken::from_yoctonear(1))
        .gas(near_workspaces::types::Gas::from_tgas(80))
        .transact()
        .await?;
    assert!(
        app_grant.is_success(),
        "app grant failed: {:?}",
        app_grant.failures()
    );

    let post = json!({
        "request": {
            "action": {
                "type": "set",
                "data": {
                    "groups/guild1/content/post/1": { "body": "hello from root key" }
                }
            }
        }
    });

    let root_post = root_signer
        .call(contract.id(), "execute_session")
        .args_json(post.clone())
        .gas(near_workspaces::types::Gas::from_tgas(150))
        .transact()
        .await?;
    assert!(
        root_post.is_success(),
        "account root key must post in the guild: {:?}",
        root_post.failures()
    );

    let guild_request = serde_json::to_string(&json!({
        "action": {
            "type": "set",
            "data": {
                "groups/guild1/content/post/1": { "body": "hello from root key" }
            }
        }
    }))?;
    let app_post = app_signer
        .call(contract.id(), "execute_app")
        .args_json(crate::execute_app_auth::signed_execute_app_args(
            &app_secret,
            contract.id().as_str(),
            alice.id().as_str(),
            "widget",
            &guild_request,
            1,
        ))
        .gas(near_workspaces::types::Gas::from_tgas(150))
        .transact()
        .await?;
    assert!(
        !app_post.is_success(),
        "apps/<id>/ key must be refused for a guild post"
    );

    let stored_key = format!("{}/groups/guild1/content/post/1", alice.id());
    let rows: Vec<serde_json::Value> = contract
        .view("get")
        .args_json(json!({
            "keys": [stored_key],
            "account_id": null
        }))
        .await?
        .json()?;
    assert_eq!(rows.len(), 1, "guild post must be stored: {rows:?}");
    assert!(
        rows[0]["value"].get("body").and_then(|v| v.as_str()) == Some("hello from root key"),
        "stored guild post body: {rows:?}"
    );

    Ok(())
}

#[tokio::test]
async fn function_call_keys_cannot_use_wallet_methods() -> anyhow::Result<()> {
    let worker = near_workspaces::sandbox().await?;
    let root = worker.root_account()?;
    let contract = deploy_core(&worker).await?;
    let alice = root
        .create_subaccount("alice")
        .initial_balance(NearToken::from_near(20))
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
        .gas(near_workspaces::types::Gas::from_tgas(100))
        .transact()
        .await?;
    assert!(funded.is_success(), "fund: {:?}", funded.failures());

    let (app_key, _, _) = add_session_key(&worker, &alice, contract.id(), &["execute_app"]).await?;
    let (legacy, _, _) = add_session_key(&worker, &alice, contract.id(), &["execute"]).await?;
    let (admin_key, _, _) =
        add_session_key(&worker, &alice, contract.id(), &["execute_admin"]).await?;
    let (any_key, _, _) = add_session_key(&worker, &alice, contract.id(), &[]).await?;

    let body = json!({
        "request": { "action": { "type": "set", "data": { "profile/name": "Ada" } } }
    });

    for (label, signer, method) in [
        ("app on execute_session", &app_key, "execute_session"),
        ("app on execute", &app_key, "execute"),
        ("app on execute_admin", &app_key, "execute_admin"),
        ("legacy on execute_session", &legacy, "execute_session"),
        ("legacy on execute_app", &legacy, "execute_app"),
    ] {
        let res = signer
            .call(contract.id(), method)
            .args_json(body.clone())
            .gas(near_workspaces::types::Gas::from_tgas(50))
            .transact()
            .await;
        assert_error_contains(
            &res,
            &format!("MethodNameMismatch {{ method_name: \"{method}\" }}"),
            label,
        );
    }

    let zero = legacy
        .call(contract.id(), "execute")
        .args_json(body.clone())
        .deposit(NearToken::from_yoctonear(0))
        .gas(near_workspaces::types::Gas::from_tgas(50))
        .transact()
        .await;
    assert_refusal(
        &zero,
        "Requires attached deposit of at least 1 yoctoNEAR",
        "legacy execute key with 0 deposit",
    );

    let yocto = legacy
        .call(contract.id(), "execute")
        .args_json(body.clone())
        .deposit(NearToken::from_yoctonear(1))
        .gas(near_workspaces::types::Gas::from_tgas(80))
        .transact()
        .await;
    assert_error_contains(
        &yocto,
        "DepositWithFunctionCall",
        "function-call key attaching 1 yocto",
    );

    for (label, signer) in [
        ("execute_admin key", &admin_key),
        ("empty method list", &any_key),
    ] {
        let res = signer
            .call(contract.id(), "execute_admin")
            .args_json(json!({
                "request": {
                    "action": {
                        "type": "set_key_permission",
                        "public_key": "ed25519:DcA2MzgpJbrUATQLLceocVckhhAqrkingax4oJ9kZ847",
                        "path": "apps/widget/",
                        "level": 1,
                        "expires_at": "0"
                    }
                }
            }))
            .deposit(NearToken::from_yoctonear(1))
            .gas(near_workspaces::types::Gas::from_tgas(80))
            .transact()
            .await;
        assert_error_contains(&res, "DepositWithFunctionCall", label);
    }

    let wallet_zero = alice
        .call(contract.id(), "execute")
        .args_json(body)
        .deposit(NearToken::from_yoctonear(0))
        .gas(near_workspaces::types::Gas::from_tgas(40))
        .transact()
        .await?;
    let wallet_text = format!("{:?}", wallet_zero.failures());
    assert!(
        crate::execute_app_auth::refusal_matches(
            &wallet_text,
            "Requires attached deposit of at least 1 yoctoNEAR",
        ),
        "execute at 0 deposit is refused: {wallet_text}"
    );

    Ok(())
}

const APP_GRANT_EXPIRY: &str = "4102444800000000000";

#[tokio::test]
async fn execute_app_direct_auth_writes_and_refuses() -> anyhow::Result<()> {
    let worker = near_workspaces::sandbox().await?;
    let root = worker.root_account()?;
    let contract = deploy_core(&worker).await?;
    let alice = root
        .create_subaccount("alice")
        .initial_balance(NearToken::from_near(20))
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
                }
            }
        }))
        .deposit(ONE_NEAR)
        .gas(near_workspaces::types::Gas::from_tgas(100))
        .transact()
        .await?;
    assert!(
        deposit.is_success(),
        "storage deposit: {:?}",
        deposit.failures()
    );

    let (app_signer, app_pk, app_secret) =
        add_session_key(&worker, &alice, contract.id(), &["execute_app"]).await?;
    let grant = alice
        .call(contract.id(), "execute_admin")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "set_key_permission",
                    "public_key": app_pk,
                    "path": "apps/widget/",
                    "level": 1,
                    "expires_at": APP_GRANT_EXPIRY
                }
            }
        }))
        .deposit(NearToken::from_yoctonear(1))
        .gas(near_workspaces::types::Gas::from_tgas(80))
        .transact()
        .await?;
    assert!(grant.is_success(), "grant: {:?}", grant.failures());

    let request_json = serde_json::to_string(&json!({
        "action": { "type": "set", "data": { "apps/widget/item": "from-app" } }
    }))?;
    let expired = app_signer
        .call(contract.id(), "execute_app")
        .args_json(crate::execute_app_auth::signed_execute_app_args_at(
            &app_secret,
            contract.id().as_str(),
            alice.id().as_str(),
            "widget",
            &request_json,
            1,
            1,
        ))
        .gas(near_workspaces::types::Gas::from_tgas(80))
        .transact()
        .await;
    assert_refusal(&expired, "app auth expired", "expired app auth");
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
        "expired auth must not write: {untouched}"
    );

    let args = crate::execute_app_auth::signed_execute_app_args(
        &app_secret,
        contract.id().as_str(),
        alice.id().as_str(),
        "widget",
        &request_json,
        1,
    );
    let wrote = app_signer
        .call(contract.id(), "execute_app")
        .args_json(args.clone())
        .gas(near_workspaces::types::Gas::from_tgas(150))
        .transact()
        .await?;
    assert!(
        wrote.is_success(),
        "same nonce after an expired refusal must still write: {:?}",
        wrote.failures()
    );

    let stored: serde_json::Value = contract
        .view("get_one")
        .args_json(json!({
            "key": "apps/widget/item",
            "account_id": alice.id().to_string()
        }))
        .await?
        .json()?;
    assert_eq!(stored.get("value"), Some(&json!("from-app")), "{stored}");

    let replay = app_signer
        .call(contract.id(), "execute_app")
        .args_json(args)
        .gas(near_workspaces::types::Gas::from_tgas(80))
        .transact()
        .await?;
    assert!(!replay.is_success(), "replayed nonce must be refused");

    let mut bad = crate::execute_app_auth::signed_execute_app_args(
        &app_secret,
        contract.id().as_str(),
        alice.id().as_str(),
        "widget",
        &request_json,
        2,
    );
    bad["app_auth"]["signature"] = json!(
        "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=="
    );
    let bad_sig = app_signer
        .call(contract.id(), "execute_app")
        .args_json(bad)
        .gas(near_workspaces::types::Gas::from_tgas(80))
        .transact()
        .await?;
    assert!(!bad_sig.is_success(), "bad signature must be refused");

    let other_json = serde_json::to_string(&json!({
        "action": { "type": "set", "data": { "apps/other/item": "no" } }
    }))?;
    let other = app_signer
        .call(contract.id(), "execute_app")
        .args_json(crate::execute_app_auth::signed_execute_app_args(
            &app_secret,
            contract.id().as_str(),
            alice.id().as_str(),
            "widget",
            &other_json,
            2,
        ))
        .gas(near_workspaces::types::Gas::from_tgas(80))
        .transact()
        .await?;
    assert!(!other.is_success(), "app widget must not write apps/other");

    Ok(())
}

/// Shared with `packages/onsocial-sdk/src/advanced/session-key.test.ts`.
/// Seed is 32 bytes of `0x01`. `expiresAtMs` is `4102444800000` (year 2100).
const SDK_APP_GRANT: &str = include_str!(
    "../../packages/onsocial-sdk/src/advanced/set-key-permission-grant.fixture.json"
);
const SDK_APP_GRANT_SECRET: &str = "ed25519:2AXDGYSE4f2sz7tvMMzyHvUfcoJmxudvdhBcmiUSo6iuCXagjUCKEQF21awZnUGxmwD4m9vGXuC3qieHXJQHAcT";

#[tokio::test]
async fn sdk_app_key_grant_writes_under_the_app() -> anyhow::Result<()> {
    let worker = near_workspaces::sandbox().await?;
    let root = worker.root_account()?;
    let contract = deploy_core(&worker).await?;
    let alice = root
        .create_subaccount("alice")
        .initial_balance(NearToken::from_near(20))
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
                }
            }
        }))
        .deposit(ONE_NEAR)
        .gas(near_workspaces::types::Gas::from_tgas(100))
        .transact()
        .await?;
    assert!(
        deposit.is_success(),
        "storage deposit: {:?}",
        deposit.failures()
    );

    let secret: SecretKey = SDK_APP_GRANT_SECRET.parse()?;
    let public_key = secret.public_key();
    let added = alice
        .batch(alice.id())
        .add_key(
            public_key.clone(),
            AccessKey::function_call_access(
                contract.id(),
                &["execute_app"],
                Some(NearToken::from_near(2)),
            ),
        )
        .transact()
        .await?;
    assert!(added.is_success(), "AddKey failed: {:?}", added.failures());
    let app_signer = Account::from_secret_key(alice.id().clone(), secret.clone(), &worker);
    let action: serde_json::Value = serde_json::from_str(SDK_APP_GRANT)?;
    assert_eq!(action["public_key"], public_key.to_string());
    let grant = alice
        .call(contract.id(), "execute_admin")
        .args_json(json!({ "request": { "action": action } }))
        .deposit(NearToken::from_yoctonear(1))
        .gas(near_workspaces::types::Gas::from_tgas(80))
        .transact()
        .await?;
    assert!(grant.is_success(), "sdk grant: {:?}", grant.failures());

    let request_json = serde_json::to_string(&json!({
        "action": { "type": "set", "data": { "apps/widget/item": "from-sdk-grant" } }
    }))?;
    let wrote = app_signer
        .call(contract.id(), "execute_app")
        .args_json(crate::execute_app_auth::signed_execute_app_args(
            &secret,
            contract.id().as_str(),
            alice.id().as_str(),
            "widget",
            &request_json,
            1,
        ))
        .gas(near_workspaces::types::Gas::from_tgas(150))
        .transact()
        .await?;
    assert!(
        wrote.is_success(),
        "sdk grant must allow the app write: {:?}",
        wrote.failures()
    );
    let stored: serde_json::Value = contract
        .view("get_one")
        .args_json(json!({
            "key": "apps/widget/item",
            "account_id": alice.id().to_string()
        }))
        .await?
        .json()?;
    assert_eq!(
        stored.get("value"),
        Some(&json!("from-sdk-grant")),
        "{stored}"
    );
    Ok(())
}

/// Shared with the SDK vitest for `buildSetPermissionAction`.
/// `expiresAtMs` is `4102444800000` (year 2100). The grantee is `bob.test.near`.
const SDK_ACCOUNT_GRANT: &str = include_str!(
    "../../packages/onsocial-sdk/src/advanced/set-permission-grant.fixture.json"
);

#[tokio::test]
async fn sdk_account_permission_grant_writes_as_grantee() -> anyhow::Result<()> {
    let worker = near_workspaces::sandbox().await?;
    let root = worker.root_account()?;
    let contract = deploy_core(&worker).await?;
    let alice = root
        .create_subaccount("alice")
        .initial_balance(NearToken::from_near(20))
        .transact()
        .await?
        .into_result()?;
    let bob = root
        .create_subaccount("bob")
        .initial_balance(NearToken::from_near(20))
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
                }
            }
        }))
        .deposit(ONE_NEAR)
        .gas(near_workspaces::types::Gas::from_tgas(100))
        .transact()
        .await?;
    assert!(
        deposit.is_success(),
        "storage deposit: {:?}",
        deposit.failures()
    );

    let action: serde_json::Value = serde_json::from_str(SDK_ACCOUNT_GRANT)?;
    assert_eq!(action["grantee"], bob.id().as_str());
    let grant = alice
        .call(contract.id(), "execute_admin")
        .args_json(json!({ "request": { "action": action } }))
        .deposit(NearToken::from_yoctonear(1))
        .gas(near_workspaces::types::Gas::from_tgas(80))
        .transact()
        .await?;
    assert!(grant.is_success(), "sdk grant: {:?}", grant.failures());

    let wrote = bob
        .call(contract.id(), "execute")
        .args_json(json!({
            "request": {
                "target_account": alice.id(),
                "action": { "type": "set", "data": { "profile/name": "from-sdk-grant" } }
            }
        }))
        .deposit(ONE_NEAR)
        .gas(near_workspaces::types::Gas::from_tgas(120))
        .transact()
        .await?;
    assert!(
        wrote.is_success(),
        "sdk account grant must allow the grantee write: {:?}",
        wrote.failures()
    );
    let stored: serde_json::Value = contract
        .view("get_one")
        .args_json(json!({
            "key": "profile/name",
            "account_id": alice.id().to_string()
        }))
        .await?
        .json()?;
    assert_eq!(
        stored.get("value"),
        Some(&json!("from-sdk-grant")),
        "{stored}"
    );
    Ok(())
}
