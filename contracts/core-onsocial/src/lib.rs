use crate::state::models::SocialPlatform;
use near_sdk::{PanicOnDefault, json_types::U64, near, serde_json::Value};

pub use near_sdk::PublicKey;

mod api;
mod config;
pub mod constants;
mod domain;
mod errors;
mod events;
mod protocol;

pub use errors::SocialError;

mod state;
mod status;
mod storage;
mod validation;
pub use domain::authz::app_signature::AppAuth;
pub use protocol::{Action, Options, Request};
#[cfg(test)]
mod tests;

#[derive(
    near_sdk_macros::NearSchema, near_sdk::serde::Serialize, near_sdk::serde::Deserialize, Clone,
)]
#[serde(crate = "near_sdk::serde")]
pub struct PlatformPoolInfo {
    pub storage_balance: near_sdk::json_types::U128,
    pub total_bytes: u64,
    pub used_bytes: u64,
    pub shared_bytes: u64,
    pub available_bytes: u64,
}

#[near(contract_state)]
#[derive(PanicOnDefault)]
pub struct Contract {
    platform: SocialPlatform,
}

#[derive(
    near_sdk_macros::NearSchema, near_sdk::serde::Serialize, near_sdk::serde::Deserialize, Clone,
)]
#[serde(crate = "near_sdk::serde")]
pub struct EntryView {
    pub requested_key: String,
    pub full_key: String,
    pub value: Option<Value>,
    pub block_height: Option<U64>,
    pub deleted: bool,
    pub corrupted: bool,
}

#[derive(
    near_sdk_macros::NearSchema,
    near_sdk::serde::Serialize,
    near_sdk::serde::Deserialize,
    Clone,
    Debug,
)]
#[serde(crate = "near_sdk::serde")]
pub struct GrantView {
    pub key: String,
    pub grantee: Option<near_sdk::AccountId>,
    pub public_key: Option<String>,
    pub path: String,
    pub level: u8,
    pub expires_at: U64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub byte_cap: Option<U64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub bytes_used: Option<U64>,
}
