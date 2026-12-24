use near_sdk::AccountId;
use near_sdk::json_types::U128;
use near_sdk::near;

use crate::scarce::types::ScarceOptions;

#[near(serializers = [json])]
#[derive(Clone)]
pub struct AllowlistEntry {
    pub account_id: AccountId,
    pub allocation: u32,
}

#[near(serializers = [borsh, json])]
#[derive(Clone, PartialEq, Default)]
#[serde(rename_all = "snake_case")]
pub enum RevocationMode {
    #[default]
    None,
    Invalidate,
    Burn,
}

#[near(serializers = [borsh, json])]
#[serde(rename_all = "snake_case")]
#[derive(Clone, Debug, PartialEq, Default)]
pub enum MintMode {
    #[default]
    Open,
    PurchaseOnly,
    CreatorOnly,
}

#[near(serializers = [borsh, json])]
#[derive(Clone)]
pub struct LazyCollection {
    pub creator_id: AccountId,
    pub collection_id: String,
    pub total_supply: u32,
    pub minted_count: u32,
    pub metadata_template: String,
    pub price_near: U128,
    #[serde(default)]
    pub start_price: Option<U128>,
    pub start_time: Option<u64>,
    pub end_time: Option<u64>,
    pub created_at: u64,
    pub app_id: Option<String>,
    pub royalty: Option<std::collections::HashMap<AccountId, u32>>,
    #[serde(default)]
    pub renewable: bool,
    #[serde(default)]
    pub revocation_mode: RevocationMode,
    #[serde(default)]
    pub max_redeems: Option<u32>,
    #[serde(default)]
    pub redeemed_count: u32,
    // Refund accounting invariant: excluded from refundable supply on cancellation.
    #[serde(default)]
    pub fully_redeemed_count: u32,
    #[serde(default)]
    pub burnable: bool,
    #[serde(default)]
    pub mint_mode: MintMode,
    #[serde(default)]
    pub max_per_wallet: Option<u32>,
    #[serde(default = "crate::default_true")]
    pub transferable: bool,
    // State transition invariant: `paused` is reversible.
    #[serde(default)]
    pub paused: bool,
    // State transition invariant: `cancelled` enables refund flow and is terminal.
    #[serde(default)]
    pub cancelled: bool,
    // Token accounting guarantee: remaining refundable balance.
    #[serde(default)]
    pub refund_pool: U128,
    // Token accounting guarantee: fixed refund amount per eligible token after cancellation.
    #[serde(default)]
    pub refund_per_token: U128,
    #[serde(default)]
    pub refunded_count: u32,
    #[serde(default)]
    pub refund_deadline: Option<u64>,
    // Token accounting guarantee: cumulative primary-sale revenue.
    #[serde(default)]
    pub total_revenue: U128,
    #[serde(default)]
    pub allowlist_price: Option<U128>,
    #[serde(default)]
    pub banned: bool,
    #[serde(default)]
    pub metadata: Option<String>,
    #[serde(default)]
    pub app_metadata: Option<String>,
    /// Max tokens per purchase call. Legacy collections default to MAX_BATCH_MINT.
    #[serde(default = "crate::default_max_batch_mint")]
    #[borsh(deserialize_with = "crate::deserialize_max_per_purchase_collection")]
    pub max_per_purchase: u32,
    /// Snapshot of app `primary_sale_bps` at create time. `u16::MAX` = legacy (use live pool).
    #[serde(default = "crate::default_commission_sentinel")]
    #[borsh(deserialize_with = "crate::deserialize_trailing_commission_bps")]
    pub app_commission_bps: u16,
    /// Random seat assignment ("random drop"): each mint draws a uniformly
    /// random unminted seat instead of the next sequential one, so rare
    /// variations cannot be sniped by timing a purchase.
    #[serde(default)]
    #[borsh(deserialize_with = "crate::deserialize_trailing_bool")]
    pub random_assignment: bool,
    /// Door staff who may redeem (check in) tokens. Creator always can.
    /// Capped at 20. Trailing for upgrade-safe empty default.
    #[serde(default)]
    #[borsh(deserialize_with = "crate::deserialize_trailing_account_vec_before_map_index")]
    pub redeemers: Vec<AccountId>,
    /// Rain-day door end (NEP-177 ms). Later than a sold token's own
    /// `expires_at` when the organiser postponed. Absent on pre-upgrade drops.
    #[serde(default)]
    #[borsh(deserialize_with = "crate::deserialize_trailing_option_u64")]
    pub event_ends_at: Option<u64>,
    /// Creator cannot cancel this drop. Trailing so pre-upgrade records
    /// deserialize as cancellable (`false`).
    #[serde(default)]
    #[borsh(deserialize_with = "crate::deserialize_trailing_bool")]
    pub uncancellable: bool,
}

#[near(serializers = [json])]
#[derive(Clone)]
pub struct CollectionConfig {
    pub collection_id: String,
    pub total_supply: u32,
    pub metadata_template: String,
    pub price_near: U128,
    #[serde(default)]
    pub start_time: Option<u64>,
    #[serde(default)]
    pub end_time: Option<u64>,
    #[serde(flatten)]
    pub options: ScarceOptions,
    #[serde(default)]
    pub renewable: bool,
    #[serde(default)]
    pub revocation_mode: RevocationMode,
    #[serde(default)]
    pub max_redeems: Option<u32>,
    #[serde(default)]
    pub mint_mode: MintMode,
    #[serde(default)]
    pub metadata: Option<String>,
    #[serde(default)]
    pub max_per_wallet: Option<u32>,
    #[serde(default)]
    pub start_price: Option<U128>,
    #[serde(default)]
    pub allowlist_price: Option<U128>,
    /// Max tokens per purchase call (1..=MAX_BATCH_MINT). None → MAX_BATCH_MINT.
    #[serde(default)]
    pub max_per_purchase: Option<u32>,
    /// Assign seats randomly instead of sequentially (see `LazyCollection`).
    #[serde(default)]
    pub random_assignment: bool,
    /// When true, the creator cannot cancel this drop. Omitted → cancellable.
    #[serde(default)]
    pub uncancellable: bool,
}

#[near(serializers = [json])]
pub struct CollectionProgress {
    pub minted: u32,
    pub total: u32,
    pub remaining: u32,
    pub percentage: u32,
}

#[near(serializers = [json])]
pub struct CollectionStats {
    pub collection_id: String,
    pub creator_id: AccountId,
    pub app_id: Option<String>,
    pub total_supply: u32,
    pub minted_count: u32,
    pub remaining: u32,
    pub price_near: U128,
    pub start_price: Option<U128>,
    pub current_price: U128,
    pub total_revenue: U128,
    pub creator_revenue: U128,
    pub marketplace_fees: U128,
    pub is_active: bool,
    pub is_sold_out: bool,
    pub cancelled: bool,
    pub created_at: u64,
    pub renewable: bool,
    pub revocation_mode: RevocationMode,
    pub max_redeems: Option<u32>,
    pub redeemed_count: u32,
    pub fully_redeemed_count: u32,
    pub burnable: bool,
    pub mint_mode: MintMode,
    pub max_per_wallet: Option<u32>,
    pub transferable: bool,
    pub paused: bool,
    pub banned: bool,
    pub allowlist_price: Option<U128>,
    pub random_assignment: bool,
    pub uncancellable: bool,
}
