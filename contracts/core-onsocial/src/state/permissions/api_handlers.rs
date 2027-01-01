use near_sdk::AccountId;
use serde_json::Value;

use crate::SocialError;
use crate::events::EventBatch;
use crate::state::models::SocialPlatform;
use crate::state::permissions::set::SetPermission;

impl SocialPlatform {
    pub(crate) fn handle_api_permission_grant(
        &mut self,
        value: &Value,
        actor_id: &AccountId,
        event_batch: &mut EventBatch,
        attached_balance: &mut u128,
    ) -> Result<(), SocialError> {
        let grantee_str = value
            .get("grantee")
            .and_then(|v| v.as_str())
            .ok_or_else(|| crate::invalid_input!("grantee required for permission grant"))?;

        let grantee: AccountId = crate::validation::parse_account_id_str(
            grantee_str,
            crate::invalid_input!("Invalid grantee account ID"),
        )?;

        let path = value
            .get("path")
            .and_then(|v| v.as_str())
            .ok_or_else(|| crate::invalid_input!("path required for permission grant"))?;

        let level: u8 = match value.get("level") {
            None => 1, // WRITE
            Some(raw) => {
                let parsed = raw
                    .as_u64()
                    .ok_or_else(|| crate::invalid_input!("level required for permission grant"))?;
                u8::try_from(parsed).map_err(|_| {
                    crate::invalid_input!("permission level must be between 0 and 255")
                })?
            }
        };

        let expires_at = crate::validation::parse_optional_u64_field(value, "expires_at")?;
        let byte_cap = crate::validation::parse_optional_u64_field(value, "byte_cap")?;

        let perm = SetPermission {
            grantee,
            path: path.to_string(),
            level,
            expires_at,
            byte_cap,
            caller: actor_id,
        };
        self.set_permission(perm, Some(event_batch), Some(attached_balance))
    }

    pub(crate) fn handle_api_permission_revoke(
        &mut self,
        value: &Value,
        actor_id: &AccountId,
        event_batch: &mut EventBatch,
    ) -> Result<(), SocialError> {
        let grantee_str = value
            .get("grantee")
            .and_then(|v| v.as_str())
            .ok_or_else(|| crate::invalid_input!("grantee required for permission revoke"))?;

        let grantee: AccountId = crate::validation::parse_account_id_str(
            grantee_str,
            crate::invalid_input!("Invalid grantee account ID"),
        )?;

        let path = value
            .get("path")
            .and_then(|v| v.as_str())
            .ok_or_else(|| crate::invalid_input!("path required for permission revoke"))?;

        let perm = SetPermission {
            grantee,
            path: path.to_string(),
            level: 0,
            expires_at: None,
            byte_cap: None,
            caller: actor_id,
        };
        self.set_permission(perm, Some(event_batch), None)
    }
}
