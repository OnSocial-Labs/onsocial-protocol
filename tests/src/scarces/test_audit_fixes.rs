//! Sandbox coverage for the scarces pre-mainnet audit fixes.

use anyhow::{anyhow, Result};
use near_workspaces::types::{Gas, NearToken};
use serde_json::json;

use super::helpers::*;

const OFFER_AMOUNT: &str = "1000000000000000000000000";
const PRICE_1_NEAR: &str = "1000000000000000000000000";

fn current_wasm() -> Vec<u8> {
    let path = crate::utils::get_wasm_path("scarces-onsocial");
    std::fs::read(&path).unwrap_or_else(|_| panic!("scarces wasm missing at {path}"))
}

fn old_wasm() -> Result<Vec<u8>> {
    let path = std::env::var("SCARCES_OLD_WASM")
        .map_err(|_| anyhow!("SCARCES_OLD_WASM must point at the pre-upgrade wasm"))?;
    Ok(std::fs::read(path)?)
}

async fn deploy_bytes(
    worker: &near_workspaces::Worker<near_workspaces::network::Sandbox>,
    owner: &near_workspaces::Account,
    wasm: &[u8],
) -> Result<near_workspaces::Contract> {
    let contract = worker.dev_deploy(wasm).await?;
    owner
        .call(contract.id(), "new")
        .args_json(json!({ "owner_id": owner.id().to_string() }))
        .deposit(NearToken::from_near(5))
        .transact()
        .await?
        .into_result()?;
    Ok(contract)
}

async fn user_with_token(
    worker: &near_workspaces::Worker<near_workspaces::network::Sandbox>,
    contract: &near_workspaces::Contract,
    title: &str,
) -> Result<(near_workspaces::Account, String)> {
    let user = worker.dev_create_account().await?;
    storage_deposit(contract, &user, None, DEPOSIT_LARGE)
        .await?
        .into_result()?;
    quick_mint(contract, &user, title, DEPOSIT_STORAGE)
        .await?
        .into_result()?;
    let tokens = nft_tokens_for_owner(contract, &user.id().to_string(), None, Some(1)).await?;
    Ok((user, tokens[0].token_id.clone()))
}

#[tokio::test]
async fn scarces_audit_purchase_min_gas_settles() -> Result<()> {
    let worker = create_sandbox().await?;
    let owner = worker.dev_create_account().await?;
    let marketplace = deploy_scarces(&worker, &owner).await?;
    let nft_source = deploy_scarces(&worker, &owner).await?;
    owner
        .call(marketplace.id(), "add_approved_nft_contract")
        .args_json(json!({ "nft_contract_id": nft_source.id().to_string() }))
        .deposit(ONE_YOCTO)
        .transact()
        .await?
        .into_result()?;

    let seller = worker.dev_create_account().await?;
    let buyer = worker.dev_create_account().await?;
    for account in [&seller, &buyer] {
        storage_deposit(&marketplace, account, None, DEPOSIT_LARGE)
            .await?
            .into_result()?;
        storage_deposit(&nft_source, account, None, DEPOSIT_LARGE)
            .await?
            .into_result()?;
    }
    quick_mint(&nft_source, &seller, "Min gas", DEPOSIT_LARGE)
        .await?
        .into_result()?;
    let token_id = nft_tokens_for_owner(&nft_source, &seller.id().to_string(), None, Some(1))
        .await?[0]
        .token_id
        .clone();

    seller
        .call(nft_source.id(), "nft_approve")
        .args_json(json!({
            "token_id": token_id,
            "account_id": marketplace.id().to_string(),
            "msg": json!({ "sale_conditions": PRICE_1_NEAR }).to_string(),
        }))
        .deposit(DEPOSIT_STORAGE)
        .max_gas()
        .transact()
        .await?
        .into_result()?;

    let refused = buyer
        .call(marketplace.id(), "offer")
        .args_json(json!({
            "scarce_contract_id": nft_source.id().to_string(),
            "token_id": token_id,
            "resolve_purchase_gas_tgas": 1,
        }))
        .deposit(NearToken::from_near(2))
        .max_gas()
        .transact()
        .await?;
    assert!(refused.is_failure(), "below-floor resolve gas must be refused");

    buyer
        .call(marketplace.id(), "offer")
        .args_json(json!({
            "scarce_contract_id": nft_source.id().to_string(),
            "token_id": token_id,
            "scarce_transfer_gas_tgas": 50,
            "resolve_purchase_gas_tgas": 125,
        }))
        .deposit(NearToken::from_near(2))
        .max_gas()
        .transact()
        .await?
        .into_result()?;

    let token = nft_token(&nft_source, &token_id).await?.unwrap();
    assert_eq!(token.owner_id, buyer.id().to_string());
    Ok(())
}

#[tokio::test]
async fn scarces_audit_accept_offer_scales_with_other_token_offers() -> Result<()> {
    let worker = create_sandbox().await?;
    let owner = worker.dev_create_account().await?;
    let contract = deploy_scarces(&worker, &owner).await?;
    let (seller, token_id) = user_with_token(&worker, &contract, "Target").await?;

    for i in 0..40 {
        let (other_owner, other_token) =
            user_with_token(&worker, &contract, &format!("Other {i}")).await?;
        let bidder = worker.dev_create_account().await?;
        storage_deposit(&contract, &bidder, None, DEPOSIT_LARGE)
            .await?
            .into_result()?;
        make_offer(
            &contract,
            &bidder,
            &other_token,
            OFFER_AMOUNT,
            None,
            NearToken::from_near(2),
        )
        .await?
        .into_result()?;
        let _ = other_owner;
    }

    let buyer = worker.dev_create_account().await?;
    storage_deposit(&contract, &buyer, None, DEPOSIT_LARGE)
        .await?
        .into_result()?;
    make_offer(
        &contract,
        &buyer,
        &token_id,
        OFFER_AMOUNT,
        None,
        NearToken::from_near(2),
    )
    .await?
    .into_result()?;

    seller
        .call(contract.id(), "execute")
        .args_json(json!({
            "request": {
                "action": {
                    "type": "accept_offer",
                    "token_id": token_id,
                    "buyer_id": buyer.id().to_string(),
                }
            }
        }))
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(80))
        .transact()
        .await?
        .into_result()?;

    let token = nft_token(&contract, &token_id).await?.unwrap();
    assert_eq!(token.owner_id, buyer.id().to_string());
    Ok(())
}

#[tokio::test]
async fn scarces_audit_expired_offers_persist_cleanup() -> Result<()> {
    let worker = create_sandbox().await?;
    let owner = worker.dev_create_account().await?;
    let contract = deploy_scarces(&worker, &owner).await?;
    let (seller, token_id) = user_with_token(&worker, &contract, "Expiry").await?;
    let buyer = worker.dev_create_account().await?;
    storage_deposit(&contract, &buyer, None, DEPOSIT_LARGE)
        .await?
        .into_result()?;

    let expires = worker.view_block().await?.timestamp() + 3_000_000_000;
    make_offer(
        &contract,
        &buyer,
        &token_id,
        OFFER_AMOUNT,
        Some(expires),
        NearToken::from_near(2),
    )
    .await?
    .into_result()?;

    worker.fast_forward(20).await?;
    accept_offer(
        &contract,
        &seller,
        &token_id,
        buyer.id().as_str(),
        ONE_YOCTO,
    )
    .await?
    .into_result()?;
    assert!(get_offer(&contract, &token_id, buyer.id().as_str())
        .await?
        .is_none());

    create_collection(
        &contract,
        &seller,
        "audit-col",
        2,
        PRICE_1_NEAR,
        json!({ "title": "Audit col" }),
        DEPOSIT_LARGE,
    )
    .await?
    .into_result()?;
    mint_from_collection(
        &contract,
        &seller,
        "audit-col",
        1,
        None,
        NearToken::from_near(2),
    )
    .await?
    .into_result()?;
    let collection_token = nft_tokens_for_owner(&contract, seller.id().as_str(), None, Some(10))
        .await?
        .into_iter()
        .find(|t| t.token_id.starts_with("audit-col"))
        .expect("collection token")
        .token_id;
    let collection_expires = worker.view_block().await?.timestamp() + 3_000_000_000;
    make_collection_offer(
        &contract,
        &buyer,
        "audit-col",
        OFFER_AMOUNT,
        Some(collection_expires),
        NearToken::from_near(2),
    )
    .await?
    .into_result()?;
    worker.fast_forward(20).await?;
    accept_collection_offer(
        &contract,
        &seller,
        "audit-col",
        &collection_token,
        buyer.id().as_str(),
        ONE_YOCTO,
    )
    .await?
    .into_result()?;
    assert!(
        get_collection_offer(&contract, "audit-col", buyer.id().as_str())
            .await?
            .is_none()
    );
    Ok(())
}

#[tokio::test]
async fn scarces_audit_locked_auction_refunds_and_blocks_transfer() -> Result<()> {
    let worker = create_sandbox().await?;
    let owner = worker.dev_create_account().await?;
    let contract = deploy_scarces(&worker, &owner).await?;
    let seller = worker.dev_create_account().await?;
    storage_deposit(&contract, &seller, None, DEPOSIT_LARGE)
        .await?
        .into_result()?;
    let expires_at_ms = worker.view_block().await?.timestamp() / 1_000_000 + 8_000;
    quick_mint_full(
        &contract,
        &seller,
        json!({
            "title": "Auction lock",
            "expires_at": expires_at_ms,
        }),
        None,
        None,
        true,
        true,
        DEPOSIT_LARGE,
    )
    .await?
    .into_result()?;
    let token_id = nft_tokens_for_owner(&contract, &seller.id().to_string(), None, Some(1))
        .await?[0]
        .token_id
        .clone();
    let bidder = worker.dev_create_account().await?;
    storage_deposit(&contract, &bidder, None, DEPOSIT_LARGE)
        .await?
        .into_result()?;

    list_native_scarce_auction(
        &contract,
        &seller,
        &token_id,
        PRICE_1_NEAR,
        "100000000000000000000000",
        Some(5_000_000_000),
        None,
        None,
        0,
        ONE_YOCTO,
    )
    .await?
    .into_result()?;
    place_bid(
        &contract,
        &bidder,
        &token_id,
        PRICE_1_NEAR,
        NearToken::from_near(2),
    )
    .await?
    .into_result()?;

    let transfer = seller
        .call(contract.id(), "nft_transfer")
        .args_json(json!({
            "receiver_id": owner.id().to_string(),
            "token_id": token_id,
        }))
        .deposit(ONE_YOCTO)
        .max_gas()
        .transact()
        .await?;
    assert!(
        transfer.is_failure(),
        "nft_transfer must not bypass the auction bid guard"
    );

    worker.fast_forward(30).await?;
    settle_auction(&contract, &seller, &token_id, ONE_YOCTO)
        .await?
        .into_result()?;
    let token = nft_token(&contract, &token_id).await?.unwrap();
    assert_eq!(
        token.owner_id,
        seller.id().to_string(),
        "expired token stays with seller after bid refund"
    );
    assert!(get_sale(&contract, &token_id).await?.is_none());
    Ok(())
}

#[tokio::test]
async fn scarces_audit_approval_churn_keeps_platform_balance() -> Result<()> {
    let worker = create_sandbox().await?;
    let owner = worker.dev_create_account().await?;
    let contract = deploy_scarces(&worker, &owner).await?;
    let (holder, token_id) = user_with_token(&worker, &contract, "Approve").await?;
    let before = get_platform_storage_balance(&contract).await?;

    for _ in 0..4 {
        holder
            .call(contract.id(), "nft_approve")
            .args_json(json!({
                "token_id": token_id,
                "account_id": owner.id().to_string(),
            }))
            .deposit(DEPOSIT_LARGE)
            .max_gas()
            .transact()
            .await?
            .into_result()?;
        holder
            .call(contract.id(), "nft_revoke")
            .args_json(json!({
                "token_id": token_id,
                "account_id": owner.id().to_string(),
            }))
            .deposit(ONE_YOCTO)
            .max_gas()
            .transact()
            .await?
            .into_result()?;
    }

    let after = get_platform_storage_balance(&contract).await?;
    assert_eq!(before, after);
    Ok(())
}

#[tokio::test]
async fn scarces_audit_upgrade_from_live_layout() -> Result<()> {
    let worker = create_sandbox().await?;
    let owner = worker.dev_create_account().await?;
    let old = old_wasm()?;
    let contract = deploy_bytes(&worker, &owner, &old).await?;

    let (seller, token_id) = user_with_token(&worker, &contract, "Upgrade seed").await?;
    let buyer = worker.dev_create_account().await?;
    storage_deposit(&contract, &buyer, None, DEPOSIT_LARGE)
        .await?
        .into_result()?;

    list_native_scarce(
        &contract,
        &seller,
        &token_id,
        PRICE_1_NEAR,
        ONE_YOCTO,
    )
    .await?
    .into_result()?;
    make_offer(
        &contract,
        &buyer,
        &token_id,
        OFFER_AMOUNT,
        None,
        NearToken::from_near(2),
    )
    .await?
    .into_result()?;
    create_collection(
        &contract,
        &seller,
        "upgrade-col",
        3,
        PRICE_1_NEAR,
        json!({ "title": "Upgrade col" }),
        DEPOSIT_LARGE,
    )
    .await?
    .into_result()?;
    make_collection_offer(
        &contract,
        &buyer,
        "upgrade-col",
        OFFER_AMOUNT,
        None,
        NearToken::from_near(2),
    )
    .await?
    .into_result()?;
    register_app(&contract, &seller, TEST_APP_ID, DEPOSIT_LARGE)
        .await?
        .into_result()?;
    create_lazy_listing(
        &contract,
        &seller,
        json!({ "title": "Lazy upgrade" }),
        PRICE_1_NEAR,
        true,
        true,
        None,
        DEPOSIT_LARGE,
    )
    .await?
    .into_result()?;

    let token_before = nft_token(&contract, &token_id).await?;
    let sale_before = get_sale(&contract, &token_id).await?;
    let offer_before = get_offer(&contract, &token_id, buyer.id().as_str()).await?;
    let collection_before = get_collection(&contract, "upgrade-col").await?;
    let collection_offer_before =
        get_collection_offer(&contract, "upgrade-col", buyer.id().as_str()).await?;
    let pool_before = get_app_pool(&contract, TEST_APP_ID).await?;
    let listings_before = get_lazy_listings_by_creator(&contract, seller.id().as_str()).await?;
    let storage_before = get_user_storage(&contract, seller.id().as_str()).await?;
    let platform_before = get_platform_storage_balance(&contract).await?;

    let new_wasm = current_wasm();
    owner
        .call(contract.id(), "update_contract")
        .args(new_wasm)
        .deposit(ONE_YOCTO)
        .gas(Gas::from_tgas(300))
        .transact()
        .await?
        .into_result()?;

    assert_eq!(
        format!("{:?}", nft_token(&contract, &token_id).await?),
        format!("{:?}", token_before)
    );
    assert_eq!(
        format!("{:?}", get_sale(&contract, &token_id).await?),
        format!("{:?}", sale_before)
    );
    assert_eq!(
        format!(
            "{:?}",
            get_offer(&contract, &token_id, buyer.id().as_str()).await?
        ),
        format!("{:?}", offer_before)
    );
    assert_eq!(
        format!("{:?}", get_collection(&contract, "upgrade-col").await?),
        format!("{:?}", collection_before)
    );
    assert_eq!(
        format!(
            "{:?}",
            get_collection_offer(&contract, "upgrade-col", buyer.id().as_str()).await?
        ),
        format!("{:?}", collection_offer_before)
    );
    assert_eq!(
        format!("{:?}", get_app_pool(&contract, TEST_APP_ID).await?),
        format!("{:?}", pool_before)
    );
    assert_eq!(
        format!(
            "{:?}",
            get_lazy_listings_by_creator(&contract, seller.id().as_str()).await?
        ),
        format!("{:?}", listings_before)
    );
    assert_eq!(
        get_user_storage(&contract, seller.id().as_str()).await?,
        storage_before
    );
    assert_eq!(
        get_platform_storage_balance(&contract).await?,
        platform_before
    );
    Ok(())
}
