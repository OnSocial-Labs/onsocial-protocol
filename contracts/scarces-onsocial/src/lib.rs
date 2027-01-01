use near_sdk::json_types::U128;
use near_sdk::serde_json::Value;
use near_sdk::store::{IterableMap, IterableSet, LookupMap};
use near_sdk::{AccountId, Gas, NearToken, PanicOnDefault, Promise, PromiseOrValue, env, near};

pub mod constants;
mod errors;
mod guards;
mod time;
mod validation;

mod events;
mod external;
mod protocol;

mod collections;
mod lazy_listing;
mod offer;
mod sale;
mod scarce;

mod app_pool;
mod fees;
mod royalties;
mod storage;

mod admin;
mod dollar;
mod stored_codec;
pub(crate) use dollar::{DOLLAR_SCOPE_COLLECTION, DOLLAR_SCOPE_LAZY, DOLLAR_SCOPE_SALE};
mod dispatch;
mod execute;
mod ft_receiver;
mod upgrade;

#[cfg(test)]
mod tests;

pub use admin::ContractInfo;
pub use app_pool::{AppConfig, AppPool, CreatorAccess, TransferStayAs};
pub use collections::{
    AllowlistEntry, CollectionConfig, CollectionProgress, CollectionStats, LazyCollection,
    MintMode, RevocationMode,
};
pub use constants::*;
pub use errors::MarketplaceError;
pub use fees::{FeeConfig, FeeConfigUpdate};
pub(crate) use guards::{check_token_in_collection, collection_id_from_token_id};
pub use lazy_listing::{LazyListing, LazyListingRecord};
pub use offer::{CollectionOffer, Offer};
pub use protocol::{Action, Options, Request};
pub use royalties::Payout;
pub use sale::{
    AuctionListing, AuctionState, AuctionView, GasOverrides, PurchasePayoutContext, Sale, SaleType,
    SaleView,
};
pub use scarce::types::{
    MintContext, RedeemInfo, Scarce, ScarceOptions, ScarceOverrides, TokenMetadata, TokenStatus,
};
pub use storage::{StorageKey, UserStorageBalance};
pub use validation::{
    default_commission_sentinel, default_max_batch_mint, default_one, default_true,
    deserialize_max_per_purchase_collection, deserialize_max_per_purchase_listing,
    deserialize_minted_count, deserialize_trailing_account_vec,
    deserialize_trailing_account_vec_before_map_index, deserialize_trailing_bool,
    deserialize_trailing_commission_bps, deserialize_trailing_creator_access,
    deserialize_trailing_option_account_id, deserialize_trailing_option_u64,
    deserialize_trailing_publish_request_accounts, deserialize_trailing_publish_requests,
    deserialize_trailing_state_bool, deserialize_trailing_u16_or, deserialize_trailing_u32_or,
    deserialize_trailing_u32_or_zero,
};

#[near(
    contract_state,
    contract_metadata(
        version = "0.1.0",
        link = "https://github.com/OnSocial-Labs/onsocial-protocol",
        standard(standard = "nep171", version = "1.2.0"),
        standard(standard = "nep177", version = "1.0.0"),
        standard(standard = "nep178", version = "1.0.0"),
        standard(standard = "nep181", version = "1.0.0"),
        standard(standard = "nep199", version = "2.1.0"),
        standard(standard = "nep297", version = "1.0.0"),
    )
)]
#[derive(PanicOnDefault)]
pub struct Contract {
    pub version: String,

    pub owner_id: AccountId,
    pub fee_recipient: AccountId,
    pub sales: IterableMap<String, stored_codec::Stored<Sale>>,
    pub(crate) by_owner_id: LookupMap<AccountId, IterableSet<String>>,
    pub(crate) by_scarce_contract_id: LookupMap<AccountId, IterableSet<String>>,

    pub(crate) scarces_per_owner: LookupMap<AccountId, IterableSet<String>>,
    pub scarces_by_id: IterableMap<String, stored_codec::Stored<Scarce>>,
    pub next_approval_id: u64,
    // Storage key invariant: shared counter ensures unique IDs across standalone mints and lazy listings.
    pub next_token_id: u64,

    pub collections: IterableMap<String, stored_codec::Stored<LazyCollection>>,
    pub collections_by_creator: LookupMap<AccountId, IterableSet<String>>,

    pub fee_config: FeeConfig,

    pub app_pools: LookupMap<String, stored_codec::Stored<AppPool>>,
    pub app_pool_ids: IterableSet<String>,
    // Storage/accounting invariant: tracks per-(user, app) byte attribution for tiered storage reversal.
    pub(crate) app_user_usage: LookupMap<String, u64>,
    // Relationship invariant: app_creators[app] reflects creators with at least one live collection in `app`.
    pub(crate) app_creators: LookupMap<String, IterableSet<AccountId>>,
    pub(crate) app_creator_collection_counts: LookupMap<String, u32>,
    // Relationship invariant: app_owners[app] reflects accounts currently holding ≥1 token tagged with `app`.
    pub(crate) app_owners: LookupMap<String, IterableSet<AccountId>>,
    pub(crate) app_owner_token_counts: LookupMap<String, u32>,
    pub platform_storage_balance: u128,
    pub user_storage: LookupMap<AccountId, stored_codec::Stored<UserStorageBalance>>,

    pub(crate) collection_mint_counts: LookupMap<String, u32>,
    pub collection_allowlist: LookupMap<String, u32>,

    pub offers: IterableMap<String, stored_codec::Stored<Offer>>,
    pub collection_offers: IterableMap<String, stored_codec::Stored<CollectionOffer>>,

    pub lazy_listings: IterableMap<String, stored_codec::Stored<LazyListingRecord>>,

    pub contract_metadata: external::ScarceContractMetadata,

    // Security boundary: only allowlisted external NFT contracts may use approval callback listing flow.
    pub approved_nft_contracts: IterableSet<AccountId>,

    // Cross-contract boundary: accepted FT receiver source for unwrap-and-credit flow.
    pub wnear_account_id: Option<AccountId>,

    /// When set, marketplace revenue is split 50/50 with `fee_recipient`.
    /// Append-compatible: absent in pre-upgrade state → None (safe `migrate`).
    #[borsh(deserialize_with = "crate::deserialize_trailing_option_account_id")]
    pub fee_recipient_secondary: Option<AccountId>,

    /// Hub publish inbox. Key `{app_id}/{account_id}`. Absent on pre-upgrade state.
    #[borsh(deserialize_with = "crate::deserialize_trailing_publish_requests")]
    pub(crate) publish_requests: LookupMap<String, crate::app_pool::PublishRequest>,

    /// Accounts with a publish-request row, per app, so the inbox can be listed.
    #[borsh(deserialize_with = "crate::deserialize_trailing_publish_request_accounts")]
    pub(crate) publish_request_accounts: LookupMap<String, IterableSet<AccountId>>,

    /// Schema version written by `migrate`. Absent on the current on-chain layout.
    #[borsh(deserialize_with = "crate::deserialize_trailing_u32_or_zero")]
    pub state_version: u32,

    /// True after the offer-index backfill covers the whole book.
    #[borsh(deserialize_with = "crate::deserialize_trailing_state_bool")]
    pub offer_index_ready: bool,

    // Persistence invariant: transient execution balance is non-persistent and excluded from serialization.
    #[borsh(skip)]
    pub pending_attached_balance: u128,

    /// Set only inside a dollar purchase callback. Skipped from state, so upgrades do not migrate it.
    #[borsh(skip)]
    pub(crate) dollar_unit_override: Option<u128>,
}
