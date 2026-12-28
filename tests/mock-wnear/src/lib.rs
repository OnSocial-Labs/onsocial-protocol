//! Sandbox-only mock wNEAR. `near_withdraw` sends native NEAR to the caller
//! (core) so ReadOnly refund paths can be proven. Optional pause-on-withdraw
//! chains `enter_read_only` so the unwrap callback observes ReadOnly.

use near_sdk::json_types::U128;
use near_sdk::{env, near, AccountId, Gas, NearToken, PanicOnDefault, Promise};

#[near(contract_state)]
#[derive(PanicOnDefault)]
pub struct MockWnear {
    pause_on_withdraw: bool,
}

#[near]
impl MockWnear {
    #[init]
    pub fn new() -> Self {
        Self {
            pause_on_withdraw: false,
        }
    }

    pub fn set_pause_on_withdraw(&mut self, pause: bool) {
        self.pause_on_withdraw = pause;
    }

    #[payable]
    pub fn near_withdraw(&mut self, amount: U128) -> Promise {
        let core = env::predecessor_account_id();
        let transfer =
            Promise::new(core.clone()).transfer(NearToken::from_yoctonear(amount.0));
        if self.pause_on_withdraw {
            transfer.then(
                Promise::new(core).function_call(
                    "enter_read_only".to_string(),
                    vec![],
                    NearToken::from_yoctonear(1),
                    Gas::from_tgas(10),
                ),
            )
        } else {
            transfer
        }
    }

    pub fn ft_transfer_call(
        &mut self,
        receiver_id: AccountId,
        amount: U128,
        msg: String,
        sender_id: AccountId,
    ) -> Promise {
        Promise::new(receiver_id).function_call(
            "ft_on_transfer".to_string(),
            near_sdk::serde_json::json!({
                "sender_id": sender_id,
                "amount": amount,
                "msg": msg
            })
            .to_string()
            .into_bytes(),
            NearToken::from_yoctonear(0),
            Gas::from_tgas(80),
        )
    }
}
