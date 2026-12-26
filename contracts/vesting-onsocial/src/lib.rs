use near_sdk::json_types::U128;
use near_sdk::serde_json::{self, Value};
use near_sdk::store::LookupMap;
use near_sdk::{
    AccountId, BorshStorageKey, Gas, NearToken, PanicOnDefault, Promise, PromiseError, env, near,
    require,
};
use near_sdk_macros::NearSchema;

const EVENT_STANDARD: &str = "onsocial";
const EVENT_VERSION: &str = "1.0.0";
const GAS_FT_TRANSFER: Gas = Gas::from_tgas(10);
const GAS_STORAGE_DEPOSIT: Gas = Gas::from_tgas(10);
const GAS_CALLBACK: Gas = Gas::from_tgas(15);
const ONE_YOCTO: NearToken = NearToken::from_yoctonear(1);
const FT_STORAGE_DEPOSIT: NearToken = NearToken::from_millinear(2);

#[derive(NearSchema, near_sdk::FunctionError)]
#[abi(json)]
#[derive(Debug, Clone, serde::Serialize)]
pub enum VestingError {
    Unauthorized(String),
    InvalidInput(String),
    InvalidAmount,
    NotFunded,
    ClaimPending,
    NothingToClaim,
}

impl std::fmt::Display for VestingError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Self::Unauthorized(msg) => write!(f, "Unauthorized: {}", msg),
            Self::InvalidInput(msg) => write!(f, "Invalid input: {}", msg),
            Self::InvalidAmount => write!(f, "Invalid amount"),
            Self::NotFunded => write!(f, "Contract not funded"),
            Self::ClaimPending => write!(f, "Claim already pending"),
            Self::NothingToClaim => write!(f, "Nothing to claim"),
        }
    }
}

#[derive(BorshStorageKey)]
#[near]
enum StorageKey {
    PendingClaims,
}

#[near(serializers = [borsh])]
#[derive(Clone)]
pub struct PendingClaim {
    pub amount: u128,
}

#[near(serializers = [json])]
#[derive(Clone, Debug)]
pub struct VestingConfigView {
    pub owner_id: AccountId,
    pub token_id: AccountId,
    pub beneficiary_id: AccountId,
    pub total_amount: U128,
    pub claimed_amount: U128,
    pub start_at_ns: u64,
    pub cliff_at_ns: u64,
    pub end_at_ns: u64,
    pub funded: bool,
}

#[near(serializers = [json])]
#[derive(Clone, Debug)]
pub struct VestingStatusView {
    pub total_amount: U128,
    pub claimed_amount: U128,
    pub vested_amount: U128,
    pub claimable_amount: U128,
    pub unvested_amount: U128,
    pub funded: bool,
    pub now_ns: u64,
}

#[near(serializers = [json])]
#[derive(Clone, Debug)]
pub struct VestingInitConfig {
    pub owner_id: AccountId,
    pub token_id: AccountId,
    pub beneficiary_id: AccountId,
    pub total_amount: U128,
    pub start_at_ns: u64,
    pub cliff_at_ns: u64,
    pub end_at_ns: u64,
}

#[near(contract_state)]
#[derive(PanicOnDefault)]
pub struct VestingContract {
    owner_id: AccountId,
    token_id: AccountId,
    beneficiary_id: AccountId,
    total_amount: u128,
    claimed_amount: u128,
    pending_claims: LookupMap<AccountId, PendingClaim>,
    start_at_ns: u64,
    cliff_at_ns: u64,
    end_at_ns: u64,
    funded: bool,
}

#[near]
impl VestingContract {
    #[init]
    pub fn new(config: VestingInitConfig) -> Self {
        require!(config.total_amount.0 > 0, "Invalid vesting schedule");
        require!(
            config.cliff_at_ns >= config.start_at_ns,
            "Cliff must be >= start"
        );
        require!(config.end_at_ns > config.cliff_at_ns, "End must be > cliff");

        let contract = Self {
            owner_id: config.owner_id,
            token_id: config.token_id,
            beneficiary_id: config.beneficiary_id,
            total_amount: config.total_amount.0,
            claimed_amount: 0,
            pending_claims: LookupMap::new(StorageKey::PendingClaims),
            start_at_ns: config.start_at_ns,
            cliff_at_ns: config.cliff_at_ns,
            end_at_ns: config.end_at_ns,
            funded: false,
        };

        contract.emit_event(
            "VESTING_CREATED",
            &contract.beneficiary_id,
            serde_json::json!({
                "beneficiary_id": contract.beneficiary_id.to_string(),
                "total_amount": contract.total_amount.to_string(),
                "start_at_ns": contract.start_at_ns,
                "cliff_at_ns": contract.cliff_at_ns,
                "end_at_ns": contract.end_at_ns,
            }),
        );

        contract
    }

    pub fn get_config(&self) -> VestingConfigView {
        VestingConfigView {
            owner_id: self.owner_id.clone(),
            token_id: self.token_id.clone(),
            beneficiary_id: self.beneficiary_id.clone(),
            total_amount: U128(self.total_amount),
            claimed_amount: U128(self.claimed_amount),
            start_at_ns: self.start_at_ns,
            cliff_at_ns: self.cliff_at_ns,
            end_at_ns: self.end_at_ns,
            funded: self.funded,
        }
    }

    pub fn get_status(&self) -> VestingStatusView {
        let now_ns = env::block_timestamp();
        let vested_amount = self.compute_vested(now_ns);
        let claimable_amount = vested_amount.saturating_sub(self.claimed_amount);

        VestingStatusView {
            total_amount: U128(self.total_amount),
            claimed_amount: U128(self.claimed_amount),
            vested_amount: U128(vested_amount),
            claimable_amount: U128(claimable_amount),
            unvested_amount: U128(self.total_amount.saturating_sub(vested_amount)),
            funded: self.funded,
            now_ns,
        }
    }

    pub fn get_vested_amount(&self) -> U128 {
        U128(self.compute_vested(env::block_timestamp()))
    }

    pub fn get_claimable_amount(&self) -> U128 {
        let vested_amount = self.compute_vested(env::block_timestamp());
        U128(vested_amount.saturating_sub(self.claimed_amount))
    }

    pub fn get_unvested_amount(&self) -> U128 {
        let vested_amount = self.compute_vested(env::block_timestamp());
        U128(self.total_amount.saturating_sub(vested_amount))
    }

    #[handle_result]
    pub fn set_beneficiary(&mut self, new_beneficiary: AccountId) -> Result<(), VestingError> {
        self.assert_owner()?;
        let old_beneficiary = self.beneficiary_id.clone();
        self.beneficiary_id = new_beneficiary.clone();
        self.emit_event(
            "BENEFICIARY_CHANGED",
            &old_beneficiary,
            serde_json::json!({
                "old_beneficiary": old_beneficiary.to_string(),
                "new_beneficiary": new_beneficiary.to_string(),
            }),
        );
        Ok(())
    }

    #[handle_result]
    pub fn claim(&mut self) -> Result<Promise, VestingError> {
        let account_id = env::predecessor_account_id();
        self.assert_beneficiary()?;
        if !self.funded {
            return Err(VestingError::NotFunded);
        }
        if self.pending_claims.contains_key(&account_id) {
            return Err(VestingError::ClaimPending);
        }

        let claimable = self
            .compute_vested(env::block_timestamp())
            .saturating_sub(self.claimed_amount);
        if claimable == 0 {
            return Err(VestingError::NothingToClaim);
        }

        self.claimed_amount = self.claimed_amount.saturating_add(claimable);
        self.pending_claims
            .insert(account_id.clone(), PendingClaim { amount: claimable });

        Ok(self.ft_transfer_with_callback(
            account_id.clone(),
            claimable,
            "on_claim_callback",
            serde_json::json!({
                "account_id": account_id,
                "amount": U128(claimable)
            }),
        ))
    }

    #[handle_result]
    pub fn ft_on_transfer(
        &mut self,
        sender_id: AccountId,
        amount: U128,
        msg: String,
    ) -> Result<U128, VestingError> {
        let _ = msg;
        if env::predecessor_account_id() != self.token_id {
            return Err(VestingError::InvalidInput("Wrong token".into()));
        }
        if amount.0 == 0 {
            return Err(VestingError::InvalidAmount);
        }
        if sender_id != self.owner_id {
            return Err(VestingError::Unauthorized("Only owner can fund".into()));
        }
        if self.funded {
            return Err(VestingError::InvalidInput("Already funded".into()));
        }
        if amount.0 != self.total_amount {
            return Err(VestingError::InvalidInput("Funding amount mismatch".into()));
        }

        self.funded = true;
        self.emit_event(
            "VESTING_FUNDED",
            &sender_id,
            serde_json::json!({
                "amount": amount.0.to_string(),
                "total_amount": self.total_amount.to_string(),
            }),
        );
        Ok(U128(0))
    }

    #[private]
    pub fn on_claim_callback(
        &mut self,
        #[callback_result] call_result: Result<(), PromiseError>,
        account_id: AccountId,
        amount: U128,
    ) {
        let pending = self
            .pending_claims
            .remove(&account_id)
            .unwrap_or_else(|| env::panic_str("No pending claim"));

        if call_result.is_ok() {
            self.emit_event(
                "VESTING_CLAIMED",
                &account_id,
                serde_json::json!({
                    "amount": amount.0.to_string(),
                    "claimed_amount": self.claimed_amount.to_string(),
                    "claimable_amount": "0",
                }),
            );
        } else {
            self.claimed_amount = self.claimed_amount.saturating_sub(pending.amount);
            self.emit_event(
                "CLAIM_FAILED",
                &account_id,
                serde_json::json!({
                    "amount": pending.amount.to_string(),
                    "claimed_amount": self.claimed_amount.to_string(),
                }),
            );
        }
    }
}

impl VestingContract {
    fn assert_owner(&self) -> Result<(), VestingError> {
        if env::predecessor_account_id() != self.owner_id {
            return Err(VestingError::Unauthorized("Only owner".into()));
        }
        Ok(())
    }

    fn assert_beneficiary(&self) -> Result<(), VestingError> {
        if env::predecessor_account_id() != self.beneficiary_id {
            return Err(VestingError::Unauthorized("Only beneficiary".into()));
        }
        Ok(())
    }

    fn compute_vested(&self, now_ns: u64) -> u128 {
        if now_ns < self.cliff_at_ns {
            return 0;
        }
        if now_ns >= self.end_at_ns {
            return self.total_amount;
        }

        let elapsed = (now_ns - self.cliff_at_ns) as u128;
        let duration = (self.end_at_ns - self.cliff_at_ns) as u128;
        mul_div(self.total_amount, elapsed, duration)
    }

    fn emit_event(&self, event: &str, account_id: &AccountId, mut data: Value) {
        if let Value::Object(ref mut map) = data {
            map.insert(
                "account_id".into(),
                serde_json::json!(account_id.to_string()),
            );
        }
        let log = serde_json::json!({
            "standard": EVENT_STANDARD,
            "version": EVENT_VERSION,
            "event": event,
            "data": [data]
        });
        env::log_str(&format!("EVENT_JSON:{}", log));
    }

    fn ft_transfer_with_callback(
        &self,
        receiver: AccountId,
        amount: u128,
        callback: &str,
        args: Value,
    ) -> Promise {
        Promise::new(self.token_id.clone())
            .function_call(
                "storage_deposit".to_string(),
                serde_json::json!({
                    "account_id": receiver.clone(),
                    "registration_only": true
                })
                .to_string()
                .into_bytes(),
                FT_STORAGE_DEPOSIT,
                GAS_STORAGE_DEPOSIT,
            )
            .function_call(
                "ft_transfer".to_string(),
                serde_json::json!({
                    "receiver_id": receiver,
                    "amount": U128(amount)
                })
                .to_string()
                .into_bytes(),
                ONE_YOCTO,
                GAS_FT_TRANSFER,
            )
            .then(Promise::new(env::current_account_id()).function_call(
                callback.to_string(),
                args.to_string().into_bytes(),
                NearToken::from_yoctonear(0),
                GAS_CALLBACK,
            ))
    }
}

/// Returns `(high, low)` 128-bit limbs of `a * b`.
fn widening_mul(a: u128, b: u128) -> (u128, u128) {
    const MASK: u128 = u64::MAX as u128;
    let a0 = a & MASK;
    let a1 = a >> 64;
    let b0 = b & MASK;
    let b1 = b >> 64;

    let p00 = a0 * b0;
    let p01 = a0 * b1;
    let p10 = a1 * b0;
    let p11 = a1 * b1;

    let mid = (p00 >> 64) + (p01 & MASK) + (p10 & MASK);
    let lo = (p00 & MASK) | ((mid & MASK) << 64);
    let hi = p11 + (p01 >> 64) + (p10 >> 64) + (mid >> 64);
    (hi, lo)
}

/// `floor(a * b / d)` computed in 256-bit intermediates so the product cannot
/// saturate `u128`. `d` must be non-zero. The quotient must fit in `u128`.
fn mul_div(a: u128, b: u128, d: u128) -> u128 {
    let (hi, lo) = widening_mul(a, b);
    if hi == 0 {
        return lo / d;
    }

    let q_hi = hi / d;
    let mut rem = hi % d;
    require!(q_hi == 0, "vested amount overflow");

    let mut quot = 0u128;
    for i in (0..128).rev() {
        let bit = (lo >> i) & 1;
        let overflow = rem >> 127;
        rem = (rem << 1) | bit;
        if overflow == 1 || rem >= d {
            rem = rem.wrapping_sub(d);
            quot |= 1 << i;
        }
    }
    quot
}

#[cfg(test)]
mod tests;
