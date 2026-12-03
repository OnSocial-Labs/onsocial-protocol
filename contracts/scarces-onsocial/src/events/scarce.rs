use near_sdk::AccountId;
use near_sdk::env;
use near_sdk::json_types::U128;
use near_sdk::serde_json::{self, Value};

use super::SCARCE;
use super::builder::EventBuilder;
use super::nep171;
use crate::TokenMetadata;

/// Testnet protocol `max_total_log_length` (protocol 89): every log in one
/// function call shares this budget. There is no separate per-log cap.
/// `log_base` 3_543_313_050 + `log_byte` 13_198_791 × 16 KiB ≈ 0.223 TGas.
pub const MAX_TOTAL_LOG_LENGTH: usize = 16 * 1024;

pub fn emit_scarce_list(
    owner_id: &AccountId,
    scarce_contract_id: &AccountId,
    token_ids: Vec<String>,
    prices: Vec<U128>,
) {
    let prices_arr = Value::Array(
        prices
            .into_iter()
            .map(|p| Value::String(p.0.to_string()))
            .collect(),
    );
    EventBuilder::new(SCARCE, "list", owner_id)
        .field("owner_id", owner_id)
        .field("scarce_contract_id", scarce_contract_id)
        .field("token_ids", token_ids)
        .field("prices", prices_arr)
        .emit();
}

pub fn emit_scarce_delist(
    owner_id: &AccountId,
    scarce_contract_id: &AccountId,
    token_ids: Vec<String>,
) {
    EventBuilder::new(SCARCE, "delist", owner_id)
        .field("owner_id", owner_id)
        .field("scarce_contract_id", scarce_contract_id)
        .field("token_ids", token_ids)
        .emit();
}

pub fn emit_scarce_update_price(
    owner_id: &AccountId,
    scarce_contract_id: &AccountId,
    token_id: &str,
    old_price: U128,
    new_price: U128,
    usd_e6: Option<u128>,
) {
    EventBuilder::new(SCARCE, "update_price", owner_id)
        .field("owner_id", owner_id)
        .field("scarce_contract_id", scarce_contract_id)
        .field("token_id", token_id)
        .field("old_price", old_price)
        .field("new_price", new_price)
        .field_opt("usd_e6", usd_e6)
        .emit();
}

pub struct ScarcePurchase<'a> {
    pub buyer_id: &'a AccountId,
    pub seller_id: &'a AccountId,
    pub scarce_contract_id: &'a AccountId,
    pub token_id: &'a str,
    pub price: U128,
    pub marketplace_fee: u128,
    pub app_pool_amount: u128,
    pub app_id: Option<&'a str>,
    /// Dollar sticker the sale settled against, when it had one.
    pub usd_e6: Option<u128>,
}

pub fn emit_scarce_purchase(e: &ScarcePurchase) {
    EventBuilder::new(SCARCE, "purchase", e.buyer_id)
        .field("buyer_id", e.buyer_id)
        .field("seller_id", e.seller_id)
        .field("scarce_contract_id", e.scarce_contract_id)
        .field("token_id", e.token_id)
        .field("price", e.price)
        .field("marketplace_fee", e.marketplace_fee)
        .field("app_pool_amount", e.app_pool_amount)
        .field_opt("app_id", e.app_id)
        .field_opt("usd_e6", e.usd_e6)
        .emit();
}

/// One royalty transfer on a secondary settlement. Indexed via `creator_id` +
/// `creator_payment` so `creatorEarnings` can sum without schema changes.
pub struct RoyaltyPaid<'a> {
    pub recipient_id: &'a AccountId,
    pub buyer_id: &'a AccountId,
    pub seller_id: &'a AccountId,
    pub scarce_contract_id: &'a AccountId,
    pub token_id: &'a str,
    pub sale_price: U128,
    pub amount: U128,
}

pub fn emit_royalty_paid(e: &RoyaltyPaid) {
    EventBuilder::new(SCARCE, "royalty_paid", e.recipient_id)
        .field("creator_id", e.recipient_id)
        .field("creator_payment", e.amount)
        .field("buyer_id", e.buyer_id)
        .field("seller_id", e.seller_id)
        .field("scarce_contract_id", e.scarce_contract_id)
        .field("token_id", e.token_id)
        .field("price", e.sale_price)
        .field("amount", e.amount)
        .emit();
}

pub fn emit_scarce_purchase_failed(
    buyer_id: &AccountId,
    seller_id: &AccountId,
    scarce_contract_id: &AccountId,
    token_id: &str,
    attempted_price: U128,
    reason: &str,
) {
    EventBuilder::new(SCARCE, "purchase_failed", buyer_id)
        .field("buyer_id", buyer_id)
        .field("seller_id", seller_id)
        .field("scarce_contract_id", scarce_contract_id)
        .field("token_id", token_id)
        .field("attempted_price", attempted_price)
        .field("reason", reason)
        .emit();
}

pub fn emit_scarce_transfer(
    sender_id: &AccountId,
    old_owner_id: &AccountId,
    receiver_id: &AccountId,
    token_id: &str,
    memo: Option<&str>,
) {
    let authorized = if sender_id != old_owner_id {
        Some(sender_id.as_str())
    } else {
        None
    };
    nep171::emit_transfer(
        old_owner_id.as_str(),
        receiver_id.as_str(),
        &[token_id],
        authorized,
        memo,
    );
    EventBuilder::new(SCARCE, "transfer", sender_id)
        .field("sender_id", sender_id)
        .field("old_owner_id", old_owner_id)
        .field("receiver_id", receiver_id)
        .field("token_id", token_id)
        .field_opt("memo", memo)
        .emit();
}

/// Resale listing of a native scarce. `browse` feeds the Market catalog.
pub struct NativeScarceListed<'a> {
    pub owner_id: &'a AccountId,
    pub token_id: &'a str,
    pub price: U128,
    pub expires_at: Option<u64>,
    pub browse: super::ListingBrowseMeta<'a>,
    pub app_id: Option<&'a str>,
    pub creator_id: &'a AccountId,
    /// Dollar sticker in millionths. Empty when the ask is NEAR.
    pub usd_e6: Option<u128>,
}

pub fn emit_native_scarce_listed(e: &NativeScarceListed) {
    EventBuilder::new(SCARCE, "list_native", e.owner_id)
        .field("owner_id", e.owner_id)
        .field("token_id", e.token_id)
        .field("price", e.price)
        .field("creator_id", e.creator_id)
        .field_opt("title", e.browse.title)
        .field_opt("media", e.browse.media)
        .field_opt("extra", e.browse.extra)
        .field_opt("expires_at", e.expires_at)
        .field_opt("app_id", e.app_id)
        .field_opt("usd_e6", e.usd_e6)
        .emit();
}

pub fn emit_native_scarce_delisted(owner_id: &AccountId, token_id: &str) {
    EventBuilder::new(SCARCE, "delist_native", owner_id)
        .field("owner_id", owner_id)
        .field("token_id", token_id)
        .emit();
}

pub fn emit_auto_delisted(token_id: &str, owner_id: &AccountId, reason: &str) {
    EventBuilder::new(SCARCE, "auto_delist", owner_id)
        .field("token_id", token_id)
        .field("owner_id", owner_id)
        .field("reason", reason)
        .emit();
}

pub fn emit_token_renewed(
    actor_id: &AccountId,
    token_id: &str,
    collection_id: &str,
    owner_id: &AccountId,
    new_expires_at: u64,
) {
    nep171::emit_metadata_update(&[token_id]);
    EventBuilder::new(SCARCE, "renew", actor_id)
        .field("token_id", token_id)
        .field("collection_id", collection_id)
        .field("owner_id", owner_id)
        .field("new_expires_at", new_expires_at)
        .emit();
}

pub fn emit_token_revoked(
    actor_id: &AccountId,
    token_id: &str,
    collection_id: &str,
    owner_id: &AccountId,
    mode: &str,
    memo: Option<&str>,
) {
    match mode {
        "invalidate" => nep171::emit_metadata_update(&[token_id]),
        "burn" => nep171::emit_burn(owner_id.as_str(), &[token_id], None, memo),
        _ => {}
    }
    EventBuilder::new(SCARCE, "revoke", actor_id)
        .field("token_id", token_id)
        .field("collection_id", collection_id)
        .field("owner_id", owner_id)
        .field("mode", mode)
        .field_opt("memo", memo)
        .emit();
}

pub fn emit_token_redeemed(
    actor_id: &AccountId,
    token_id: &str,
    collection_id: &str,
    owner_id: &AccountId,
    redeem_count: u32,
    max_redeems: u32,
) {
    nep171::emit_metadata_update(&[token_id]);
    EventBuilder::new(SCARCE, "redeem", actor_id)
        .field("token_id", token_id)
        .field("collection_id", collection_id)
        .field("owner_id", owner_id)
        .field("redeem_count", redeem_count)
        .field("max_redeems", max_redeems)
        .emit();
}

pub fn emit_scarce_burned(owner_id: &AccountId, token_id: &str, collection_id: Option<&str>) {
    nep171::emit_burn(owner_id.as_str(), &[token_id], None, None);
    EventBuilder::new(SCARCE, "burn", owner_id)
        .field("owner_id", owner_id)
        .field("token_id", token_id)
        .field_opt("collection_id", collection_id)
        .emit();
}

pub fn emit_approval_granted(
    owner_id: &AccountId,
    token_id: &str,
    account_id: &AccountId,
    approval_id: u64,
) {
    EventBuilder::new(SCARCE, "approval_granted", owner_id)
        .field("owner_id", owner_id)
        .field("token_id", token_id)
        .field("account_id", account_id)
        .field("approval_id", approval_id)
        .emit();
}

pub fn emit_approval_revoked(owner_id: &AccountId, token_id: &str, account_id: &AccountId) {
    EventBuilder::new(SCARCE, "approval_revoked", owner_id)
        .field("owner_id", owner_id)
        .field("token_id", token_id)
        .field("account_id", account_id)
        .emit();
}

pub fn emit_all_approvals_revoked(owner_id: &AccountId, token_id: &str) {
    EventBuilder::new(SCARCE, "all_approvals_revoked", owner_id)
        .field("owner_id", owner_id)
        .field("token_id", token_id)
        .emit();
}

pub fn emit_auction_created(
    owner_id: &AccountId,
    token_id: &str,
    auction: &crate::sale::AuctionState,
    expires_at: Option<u64>,
    browse: super::ListingBrowseMeta<'_>,
    app_id: Option<&str>,
    creator_id: &AccountId,
) {
    EventBuilder::new(SCARCE, "auction_created", owner_id)
        .field("owner_id", owner_id)
        .field("token_id", token_id)
        .field("reserve_price", auction.reserve_price)
        .field("creator_id", creator_id)
        .field_opt("buy_now_price", auction.buy_now_price)
        .field_opt("expires_at", expires_at)
        .field_opt("auction_duration_ns", auction.auction_duration_ns)
        .field("min_bid_increment", auction.min_bid_increment)
        .field("anti_snipe_extension_ns", auction.anti_snipe_extension_ns)
        .field_opt("title", browse.title)
        .field_opt("media", browse.media)
        .field_opt("extra", browse.extra)
        .field_opt("app_id", app_id)
        .emit();
}

pub fn emit_auction_bid(
    bidder: &AccountId,
    token_id: &str,
    bid_amount: u128,
    bid_count: u32,
    new_expires_at: Option<u64>,
) {
    EventBuilder::new(SCARCE, "auction_bid", bidder)
        .field("bidder", bidder)
        .field("token_id", token_id)
        .field("bid_amount", bid_amount)
        .field("bid_count", bid_count)
        .field_opt("new_expires_at", new_expires_at)
        .emit();
}

pub fn emit_auction_settled(
    winner_id: &AccountId,
    seller_id: &AccountId,
    token_id: &str,
    winning_bid: u128,
    revenue: u128,
    app_pool_amount: u128,
    app_id: Option<&str>,
) {
    EventBuilder::new(SCARCE, "auction_settled", winner_id)
        .field("winner_id", winner_id)
        .field("buyer_id", winner_id)
        .field("seller_id", seller_id)
        .field("token_id", token_id)
        .field("winning_bid", winning_bid)
        .field("price", winning_bid)
        .field("revenue", revenue)
        .field("marketplace_fee", revenue)
        .field("app_pool_amount", app_pool_amount)
        .field_opt("app_id", app_id)
        .emit();
}

pub fn emit_auction_cancelled(actor_id: &AccountId, token_id: &str, reason: &str) {
    EventBuilder::new(SCARCE, "auction_cancelled", actor_id)
        .field("actor_id", actor_id)
        .field("token_id", token_id)
        .field("reason", reason)
        .emit();
}

fn quick_mint_event(
    actor_id: &AccountId,
    token_id: &str,
    metadata_json: Option<&str>,
    extra: Option<&str>,
) -> String {
    EventBuilder::new(SCARCE, "quick_mint", actor_id)
        .field("token_id", token_id)
        .field("owner_id", actor_id)
        .field_opt("metadata", metadata_json)
        .field_opt("extra", extra)
        .render()
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum QuickMintLogKind {
    Metadata,
    Extra,
    Ids,
}

fn quick_mint_logs_fit(nep171_log: &str, onsocial_log: &str) -> bool {
    nep171_log
        .len()
        .saturating_add(onsocial_log.len())
        .saturating_add(super::storage::unused_deposit_log_reserve())
        <= MAX_TOTAL_LOG_LENGTH
}

/// Which `quick_mint` payload fits beside `nft_mint` and the trailing
/// unused-deposit log `execute` emits when the caller attaches NEAR.
pub(crate) fn plan_quick_mint_log(
    actor_id: &AccountId,
    token_id: &str,
    metadata: &TokenMetadata,
) -> (QuickMintLogKind, String, String) {
    let token_ids = [token_id.to_string()];
    let nep171_log = nep171::render_mint(actor_id.as_str(), &token_ids, None);
    let metadata_json =
        serde_json::to_string(metadata).expect("token metadata serialization failed");
    let with_metadata = quick_mint_event(actor_id, token_id, Some(metadata_json.as_str()), None);
    if quick_mint_logs_fit(&nep171_log, &with_metadata) {
        return (QuickMintLogKind::Metadata, nep171_log, with_metadata);
    }
    let extra = metadata.extra.as_deref().filter(|extra| !extra.is_empty());
    let with_extra = quick_mint_event(actor_id, token_id, None, extra);
    if extra.is_some() && quick_mint_logs_fit(&nep171_log, &with_extra) {
        return (QuickMintLogKind::Extra, nep171_log, with_extra);
    }
    let ids_only = quick_mint_event(actor_id, token_id, None, None);
    (QuickMintLogKind::Ids, nep171_log, ids_only)
}

/// `nft_mint` stays ids-only. Token metadata rides the OnSocial `quick_mint`
/// event in the same `metadata` string shape collection create uses
/// (`serde_json` of `TokenMetadata`).
///
/// `MAX_METADATA_LEN` is 16 KiB, equal to the whole call's log budget, and
/// embedding that JSON as a string escapes quotes. The budget also reserves
/// the worst-case `credit_unused_deposit` / `refund_unused_deposit` log,
/// because `execute` emits one of those after mint when deposit is left over.
/// When metadata does not fit, emit only `extra`. When `extra` does not fit,
/// emit ids only so the mint still succeeds.
pub fn emit_quick_mint(actor_id: &AccountId, token_id: &str, metadata: &TokenMetadata) {
    let (_kind, nep171_log, onsocial_log) = plan_quick_mint_log(actor_id, token_id, metadata);
    env::log_str(&nep171_log);
    env::log_str(&onsocial_log);
}
