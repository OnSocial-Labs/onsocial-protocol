use crate::{Request, SocialError, invalid_input, permission_denied};
use near_sdk::{env, near, serde_json::Value};

use crate::AppAuth;
use crate::api::guards::ContractGuards;
use crate::domain::authz::app_signature;
use crate::domain::authz::session_gate::{self, KeyGate, SessionActionGate};
use crate::protocol::Action;
use crate::{Contract, ContractExt};

fn require_min_one_yocto() -> Result<(), SocialError> {
    if env::attached_deposit().as_yoctonear() < 1 {
        return Err(invalid_input!(
            "Requires attached deposit of at least 1 yoctoNEAR"
        ));
    }
    Ok(())
}

#[near]
impl Contract {
    /// Wallet entry. A deposit of at least 1 yoctoNEAR is the full-access proof.
    /// Function-call keys cannot attach NEAR, so they cannot use this method.
    #[payable]
    #[handle_result]
    pub fn execute(&mut self, request: Request) -> Result<Value, SocialError> {
        ContractGuards::require_live_state(&self.platform)?;
        require_min_one_yocto()?;

        if request.action.requires_full_access() {
            return Err(permission_denied!(
                "admin_action",
                request.action.action_type()
            ));
        }

        self.platform.execute(request)
    }

    /// First-party function-call key. Own account minus the hard deny list.
    /// No key grant. Group writes use `can_write` as on `execute`.
    #[payable]
    #[handle_result]
    pub fn execute_session(&mut self, request: Request) -> Result<Value, SocialError> {
        ContractGuards::require_live_state(&self.platform)?;

        if request.action.requires_full_access() {
            return Err(permission_denied!(
                "admin_action",
                request.action.action_type()
            ));
        }

        match session_gate::session_action_gate(&request.action) {
            SessionActionGate::Rejected => {
                return Err(permission_denied!(
                    "session_action",
                    request.action.action_type()
                ));
            }
            SessionActionGate::Set | SessionActionGate::GroupAction => {}
        }

        self.platform
            .execute_keyed(request, session_gate::KeyGate::Session)
    }

    /// Community function-call key. `request` is the raw JSON object. The
    /// signature in `app_auth` covers those exact bytes. `Set` under
    /// `apps/<app_id>/` when that key's grant is live.
    #[payable]
    #[handle_result]
    pub fn execute_app(
        &mut self,
        request: String,
        app_auth: AppAuth,
    ) -> Result<Value, SocialError> {
        ContractGuards::require_live_state(&self.platform)?;

        let parsed: Request = near_sdk::serde_json::from_str(&request)
            .map_err(|_| invalid_input!("invalid app request"))?;

        if parsed.action.requires_full_access() {
            return Err(permission_denied!(
                "admin_action",
                parsed.action.action_type()
            ));
        }

        if !matches!(parsed.action, Action::Set { .. }) {
            return Err(permission_denied!(
                "app_action",
                parsed.action.action_type()
            ));
        }

        app_signature::verify_app_auth(request.as_bytes(), &app_auth)?;
        app_signature::require_app_auth_expiry(app_auth.expires_at.0)?;
        app_signature::require_fresh_app_nonce(
            &self.platform,
            &app_auth.public_key,
            app_auth.nonce,
        )?;

        let result = self.platform.execute_keyed(
            parsed,
            KeyGate::App {
                public_key: app_auth.public_key.clone(),
                app_id: app_auth.app_id.clone(),
            },
        )?;
        app_signature::commit_app_nonce(&mut self.platform, &app_auth.public_key, app_auth.nonce)?;
        Ok(result)
    }

    /// Privileged entry. Same floor as `execute`: at least 1 yoctoNEAR.
    /// Storage actions keep the attached amount they already require.
    #[payable]
    #[handle_result]
    pub fn execute_admin(&mut self, request: Request) -> Result<Value, SocialError> {
        ContractGuards::require_live_state(&self.platform)?;
        // Same 1 yocto floor as `execute`. Exactly 1 would reject storage
        // deposits and permission grants, which attach their value here.
        require_min_one_yocto()?;
        self.platform.execute(request)
    }
}
