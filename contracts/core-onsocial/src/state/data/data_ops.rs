use near_sdk::AccountId;
use near_sdk::serde_json::Value;

use crate::SocialError;
use crate::state::models::SocialPlatform;
use crate::state::set_context::{ApiOperationContext, DataOperationContext, OperationContext};
use crate::validation::Path;
use crate::validation::validate_json_value_simple;

impl SocialPlatform {
    pub(crate) fn process_operation(
        &mut self,
        path: &str,
        value: &Value,
        account_id: &AccountId,
        predecessor: &AccountId,
        ctx: &mut OperationContext,
    ) -> Result<(), SocialError> {
        let path_obj = Path::new(account_id, path, self)?;
        let full_path = path_obj.full_path();

        validate_json_value_simple(value)?;

        let data_ctx = DataOperationContext {
            value,
            account_id,
            predecessor,
            full_path,
        };
        self.handle_data_operation(&data_ctx, ctx)
    }

    pub(crate) fn handle_data_operation(
        &mut self,
        data_ctx: &DataOperationContext,
        ctx: &mut OperationContext,
    ) -> Result<(), SocialError> {
        if crate::storage::utils::extract_group_id_from_path(data_ctx.full_path).is_some() {
            match crate::domain::groups::GroupContentManager::create_group_content(
                self,
                data_ctx.full_path,
                data_ctx.value,
                data_ctx.predecessor,
                ctx.attached_balance.as_deref_mut(),
                ctx.event_batch,
            ) {
                Ok(user_path) => {
                    ctx.success_paths.push(user_path);
                    return Ok(());
                }
                Err(e) => {
                    ctx.errors.push(e);
                    return Ok(());
                }
            }
        }

        let serialized_value = crate::validation::serialize_json_with_max_len(
            data_ctx.value,
            self.config.max_value_bytes as usize,
            "Serialization failed",
            "Value payload too large",
        )?;
        let data_entry = crate::state::models::DataEntry {
            value: crate::state::models::DataValue::Value(serialized_value),
            block_height: near_sdk::env::block_height(),
        };

        self.enforce_delegated_write_guards(data_ctx, ctx)?;

        let storage_payer = self
            .resolve_payer_account(data_ctx.full_path)
            .unwrap_or_else(|_| ctx.payer_id.clone());

        if data_ctx.value.is_null() {
            let deleted = if let Some(entry) = self.get_entry(data_ctx.full_path) {
                self.soft_delete_indexed_entry(data_ctx.full_path, entry)?
            } else {
                false
            };

            if deleted {
                crate::events::EventBuilder::new(
                    crate::constants::EVENT_TYPE_DATA_UPDATE,
                    "remove",
                    data_ctx.account_id.clone(),
                )
                .with_path(data_ctx.full_path)
                .with_value(data_ctx.value.clone())
                .with_field("actor_id", ctx.actor_id.to_string())
                .with_field("payer_id", storage_payer.to_string())
                .emit(ctx.event_batch);
            }
        } else {
            crate::events::EventBuilder::new(
                crate::constants::EVENT_TYPE_DATA_UPDATE,
                "set",
                data_ctx.account_id.clone(),
            )
            .with_path(data_ctx.full_path)
            .with_value(data_ctx.value.clone())
            .with_field("actor_id", ctx.actor_id.to_string())
            .with_field("payer_id", storage_payer.to_string())
            .emit(ctx.event_batch);

            let sponsor_outcome = self
                .insert_indexed_entry_with_fallback(
                    data_ctx.full_path,
                    data_entry,
                    ctx.attached_balance.as_deref_mut(),
                )?
                .1;

            if let Some(crate::state::operations::SponsorOutcome::GroupSpend {
                group_id,
                payer,
                bytes,
                remaining_allowance,
            }) = sponsor_outcome
            {
                let mut builder = crate::events::EventBuilder::new(
                    crate::constants::EVENT_TYPE_STORAGE_UPDATE,
                    "group_sponsor_spend",
                    payer.clone(),
                )
                .with_field("group_id", group_id)
                .with_field("payer", payer.to_string())
                .with_field("bytes", bytes.to_string());

                if let Some(remaining_allowance) = remaining_allowance {
                    builder =
                        builder.with_field("remaining_allowance", remaining_allowance.to_string());
                }

                builder.emit(ctx.event_batch);
            }
        }

        ctx.success_paths.push(data_ctx.full_path.to_string());
        Ok(())
    }

    fn enforce_delegated_write_guards(
        &mut self,
        data_ctx: &DataOperationContext,
        ctx: &mut OperationContext,
    ) -> Result<(), SocialError> {
        let path_owner =
            crate::domain::groups::permissions::kv::extract_path_owner(self, data_ctx.full_path)
                .unwrap_or_else(|| data_ctx.account_id.as_str().to_string());
        if ctx.app_grant_pk.is_none() && ctx.actor_id.as_str() == path_owner.as_str() {
            return Ok(());
        }

        let actor_pk = ctx
            .app_grant_pk
            .clone()
            .unwrap_or_else(near_sdk::env::signer_account_pk);
        let (has_write, has_create) = if ctx.app_grant_pk.is_some() {
            (
                crate::domain::groups::permissions::kv::has_permissions_for_key(
                    self,
                    &path_owner,
                    &actor_pk,
                    data_ctx.full_path,
                    crate::domain::groups::permissions::kv::types::WRITE,
                ),
                crate::domain::groups::permissions::kv::has_permissions_for_key(
                    self,
                    &path_owner,
                    &actor_pk,
                    data_ctx.full_path,
                    crate::domain::groups::permissions::kv::types::CREATE,
                ),
            )
        } else {
            (
                crate::domain::groups::permissions::kv::has_permissions_or_key_for_actor(
                    self,
                    &path_owner,
                    data_ctx.full_path,
                    crate::domain::groups::permissions::kv::types::WRITE,
                    ctx.actor_id.as_str(),
                    &actor_pk,
                ),
                crate::domain::groups::permissions::kv::has_permissions_or_key_for_actor(
                    self,
                    &path_owner,
                    data_ctx.full_path,
                    crate::domain::groups::permissions::kv::types::CREATE,
                    ctx.actor_id.as_str(),
                    &actor_pk,
                ),
            )
        };

        if !has_write && has_create {
            if data_ctx.value.is_null() {
                return Err(crate::permission_denied!("delete", data_ctx.full_path));
            }
            if let Some(entry) = self.get_entry(data_ctx.full_path)
                && matches!(entry.value, crate::state::models::DataValue::Value(_))
            {
                return Err(crate::permission_denied!("overwrite", data_ctx.full_path));
            }
        }

        if has_write || has_create {
            let debit = if data_ctx.value.is_null() {
                0
            } else {
                crate::validation::serialize_json_with_max_len(
                    data_ctx.value,
                    self.config.max_value_bytes as usize,
                    "Serialization failed",
                    "Value payload too large",
                )?
                .len() as u64
            };
            if ctx.app_grant_pk.is_some() {
                self.debit_app_grant_byte_allowance(
                    &path_owner,
                    &actor_pk,
                    data_ctx.full_path,
                    debit,
                    ctx.attached_balance.as_deref_mut(),
                )?;
            } else {
                self.debit_grant_byte_allowance(
                    &path_owner,
                    ctx.actor_id.as_str(),
                    &actor_pk,
                    data_ctx.full_path,
                    debit,
                    ctx.attached_balance.as_deref_mut(),
                )?;
            }
        }

        Ok(())
    }

    pub(crate) fn handle_api_data_operation(
        &mut self,
        path: &str,
        value: &Value,
        account_id: &AccountId,
        predecessor: &AccountId,
        ctx: &mut ApiOperationContext,
    ) -> Result<(), SocialError> {
        // Ensure storage coverage is initialized once per account.
        // Do not credit the whole attached deposit onto an empty target:
        // `ensure_storage_covered` takes only the shortfall, and unused
        // remainder is refunded or credited to `deposit_owner`.
        if !ctx.processed_accounts.contains(account_id) {
            let storage = self.user_storage_get(account_id).unwrap_or_default();

            if !storage.platform_sponsored {
                self.activate_platform_sponsorship_if_available(account_id, ctx.event_batch);
            }

            ctx.processed_accounts.insert(account_id.clone());
        }

        if path
            .split('/')
            .any(|segment| segment.eq_ignore_ascii_case("shared_storage_offers"))
        {
            return Err(crate::invalid_input!(
                "shared_storage_offers is reserved for share_storage, accept, decline, and withdraw"
            ));
        }

        let mut success_paths = vec![];
        let mut errors = vec![];
        let mut op_ctx = OperationContext {
            event_batch: ctx.event_batch,
            success_paths: &mut success_paths,
            errors: &mut errors,
            attached_balance: Some(ctx.attached_balance),
            actor_id: ctx.actor_id.clone(),
            payer_id: ctx.payer_id.clone(),
            app_grant_pk: ctx.app_grant_pk.clone(),
        };
        self.process_operation(path, value, account_id, predecessor, &mut op_ctx)?;

        if let Some(err) = errors.into_iter().next() {
            return Err(err);
        }

        Ok(())
    }
}
