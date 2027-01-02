use near_sdk::{AccountId, PublicKey, env};

use crate::SocialError;
use crate::domain::groups::config::GroupConfig;
use crate::events::{EventBatch, EventBuilder};
use crate::state::models::SocialPlatform;
use crate::validation::Path;

/// Parameters for setting account-based permissions.
pub struct SetPermission<'a> {
    pub grantee: AccountId,
    pub path: String,
    pub level: u8,
    pub expires_at: Option<u64>,
    pub byte_cap: Option<u64>,
    pub caller: &'a AccountId,
}

/// Parameters for setting key-based permissions.
pub struct SetKeyPermission<'a> {
    pub public_key: PublicKey,
    pub path: String,
    pub level: u8,
    pub expires_at: Option<u64>,
    pub byte_cap: Option<u64>,
    pub caller: &'a AccountId,
}

impl SocialPlatform {
    pub fn set_permission(
        &mut self,
        perm: SetPermission,
        external_batch: Option<&mut EventBatch>,
        mut attached_balance: Option<&mut u128>,
    ) -> Result<(), SocialError> {
        let should_emit = external_batch.is_none();
        let mut local_batch = EventBatch::new();
        let event_batch: &mut EventBatch = external_batch.unwrap_or(&mut local_batch);

        if perm.level != 0
            && !crate::domain::groups::permissions::kv::types::is_valid_permission_level(
                perm.level, false,
            )
        {
            return Err(crate::invalid_input!("Invalid permission level"));
        }

        let path_obj = Path::new(perm.caller, &perm.path, self)?;
        let full_path = path_obj.full_path().to_string();

        let group_path_info =
            crate::domain::groups::permissions::kv::classify_group_path(&full_path);
        let group_id_from_path = group_path_info.as_ref().map(|info| info.group_id.as_str());
        reject_unsupported_group_grant(&full_path, perm.level, perm.byte_cap)?;

        let (path_identifier, group_owner, is_member_driven_group): (String, Option<String>, bool) =
            if let Some(group_id) = group_id_from_path {
                let config_path = format!("groups/{}/config", group_id);
                let config = self.storage_get(&config_path).ok_or_else(|| {
                    crate::unauthorized!(
                        "set_permission",
                        &format!(
                            "group_not_found={}, caller={}",
                            group_id,
                            perm.caller.as_str()
                        )
                    )
                })?;
                let cfg = GroupConfig::try_from_value(&config).map_err(|_| {
                    crate::unauthorized!(
                        "set_permission",
                        &format!(
                            "group_not_found={}, caller={}",
                            group_id,
                            perm.caller.as_str()
                        )
                    )
                })?;
                (
                    group_id.to_string(),
                    Some(cfg.owner.to_string()),
                    cfg.member_driven,
                )
            } else {
                (
                    crate::domain::groups::permissions::kv::extract_path_owner(self, &full_path)
                        .unwrap_or_else(|| perm.caller.as_str().to_string()),
                    None,
                    false,
                )
            };

        let is_authorized = if group_id_from_path.is_some() {
            group_owner
                .as_deref()
                .is_some_and(|owner| owner == perm.caller.as_str())
        } else {
            path_identifier == perm.caller.as_str()
        };

        // MANAGE holders can delegate lower-level permissions, but not MANAGE itself.
        let is_manage_delegation = group_id_from_path.is_some()
            && crate::domain::groups::permissions::kv::can_manage(
                self,
                &path_identifier,
                perm.caller.as_str(),
                &full_path,
            )
            && perm.level != crate::domain::groups::permissions::kv::types::MANAGE;

        // Guild admins may grant/revoke WRITE on space allowlist capability paths
        // (`groups/{id}/spaces/{spaceId}/write`) without needing path-local MANAGE.
        let is_admin_space_write_grant = group_id_from_path.is_some()
            && crate::domain::groups::structure::is_space_write_capability_path(&full_path)
            && (perm.level == 0
                || perm.level == crate::domain::groups::permissions::kv::types::WRITE)
            && crate::domain::groups::permissions::kv::has_group_admin_permission(
                self,
                &path_identifier,
                perm.caller,
            );

        if !is_authorized && !is_manage_delegation && !is_admin_space_write_grant {
            return Err(crate::unauthorized!(
                "set_permission",
                &format!(
                    "path_owner={}, caller={}",
                    path_identifier,
                    perm.caller.as_str()
                )
            ));
        }

        if let Some(group_id) = group_id_from_path
            && !is_authorized
            && perm.grantee.as_str() != perm.caller.as_str()
        {
            let current = crate::domain::groups::permissions::kv::get_user_permissions(
                self,
                group_id,
                perm.grantee.as_str(),
                &full_path,
            );
            if perm.level < current {
                let root = format!("groups/{group_id}");
                let config = format!("groups/{group_id}/config");
                let on_root = full_path == root
                    || full_path == format!("{root}/")
                    || full_path == config
                    || full_path == format!("{config}/");
                if on_root {
                    crate::domain::groups::GroupStorage::assert_strictly_lower_target(
                        self,
                        group_id,
                        perm.caller,
                        &perm.grantee,
                    )?;
                } else {
                    let actor_level = crate::domain::groups::permissions::kv::get_user_permissions(
                        self,
                        group_id,
                        perm.caller.as_str(),
                        &full_path,
                    )
                    .max(
                        crate::domain::groups::permissions::kv::get_user_permissions(
                            self,
                            group_id,
                            perm.caller.as_str(),
                            &root,
                        ),
                    )
                    .max(
                        crate::domain::groups::permissions::kv::get_user_permissions(
                            self,
                            group_id,
                            perm.caller.as_str(),
                            &config,
                        ),
                    );
                    if actor_level <= current {
                        return Err(crate::permission_denied!("permission_rank", &full_path));
                    }
                }
            }
        }

        if perm.level != 0
            && let Some(group_id) = group_id_from_path
            && !is_authorized
        {
            cap_delegated_expiry(self, group_id, perm.caller, &full_path, perm.expires_at)?;
        }

        // Member-driven groups: owners cannot bypass governance; only MANAGE delegation
        // (or guild-admin allowlist WRITE grants) with expiry allowed.
        if group_id_from_path.is_some() && is_member_driven_group {
            if is_authorized {
                return Err(crate::invalid_input!(
                    "Member-driven groups require governance proposals for permission changes"
                ));
            }

            if !is_manage_delegation && !is_admin_space_write_grant {
                return Err(crate::invalid_input!(
                    "Member-driven groups require governance proposals for permission changes"
                ));
            }

            let group_id = &path_identifier;

            let is_group_root = group_path_info.as_ref().is_some_and(|info| {
                info.kind == crate::domain::groups::permissions::kv::GroupPathKind::Root
            });

            if is_group_root {
                return Err(crate::invalid_input!(
                    "Cannot delegate permissions on group root in member-driven groups"
                ));
            }

            let is_group_config_namespace = group_path_info.as_ref().is_some_and(|info| {
                info.kind == crate::domain::groups::permissions::kv::GroupPathKind::Config
            });

            if is_group_config_namespace {
                return Err(crate::invalid_input!(
                    "Cannot delegate permissions on group config in member-driven groups"
                ));
            }

            if perm.level != 0 {
                let now = env::block_timestamp();
                let exp = perm.expires_at.ok_or_else(|| {
                    crate::invalid_input!(
                        "expires_at is required for delegated permission grants in member-driven groups"
                    )
                })?;
                if exp == 0 || exp <= now {
                    return Err(crate::invalid_input!(
                        "expires_at must be a future timestamp for delegated grants in member-driven groups"
                    ));
                }
            }

            if perm.level != 0
                && !crate::domain::groups::core::GroupStorage::is_member(
                    self,
                    group_id,
                    &perm.grantee,
                )
            {
                return Err(crate::invalid_input!(
                    "Delegated permission grants are only allowed to existing members"
                ));
            }
        }

        if perm.level == 0 {
            crate::domain::groups::permissions::kv::revoke_permissions(
                self,
                perm.caller,
                &perm.grantee,
                &full_path,
                event_batch,
                group_id_from_path,
            )?;
        } else {
            let grant = crate::domain::groups::permissions::kv::PermissionGrant {
                path: &full_path,
                level: perm.level,
                expires_at: perm.expires_at,
            };
            let payer = self.resolve_payer_account(&full_path)?;
            self.activate_platform_sponsorship_if_available(&payer, event_batch);
            crate::domain::groups::permissions::kv::grant_permissions(
                self,
                perm.caller,
                &perm.grantee,
                &grant,
                event_batch,
                attached_balance.as_deref_mut(),
                group_id_from_path,
            )?;
            let grant_key = permission_grant_storage_key(
                self,
                perm.caller,
                &perm.grantee,
                &full_path,
                group_id_from_path,
            )?;
            if let Some(cap) = perm.byte_cap {
                self.write_grant_quota(&grant_key, cap, 0, attached_balance)?;
            } else {
                self.clear_grant_quota(&grant_key)?;
            }
        }

        // Sync member record when group-root permission changes.
        if let Some(group_id) = group_id_from_path {
            let is_group_root = group_path_info.as_ref().is_some_and(|info| {
                info.kind == crate::domain::groups::permissions::kv::GroupPathKind::Root
            });

            if is_group_root {
                let member_key = crate::domain::groups::core::GroupStorage::group_member_path(
                    group_id,
                    perm.grantee.as_str(),
                );
                if let Some(mut member_data) = self.storage_get(&member_key) {
                    if let Some(obj) = member_data.as_object_mut() {
                        obj.insert("level".to_string(), near_sdk::serde_json::json!(perm.level));
                        obj.insert(
                            "updated_at".to_string(),
                            near_sdk::serde_json::Value::String(
                                near_sdk::env::block_timestamp().to_string(),
                            ),
                        );
                        obj.insert(
                            "updated_by".to_string(),
                            near_sdk::serde_json::json!(perm.caller.to_string()),
                        );
                    }
                    self.storage_set(&member_key, &member_data)?;

                    EventBuilder::new(
                        crate::constants::EVENT_TYPE_GROUP_UPDATE,
                        "permission_changed",
                        perm.caller.clone(),
                    )
                    .with_field("group_id", group_id.to_string())
                    .with_target(&perm.grantee)
                    .with_field("level", perm.level)
                    .with_field("via", "direct_api")
                    .with_path(&member_key)
                    .with_value(member_data)
                    .emit(event_batch);
                }
            }
        }

        if should_emit {
            local_batch.emit()?;
        }

        Ok(())
    }

    /// Grant or revoke key-based permissions at a path.
    pub fn set_key_permission(
        &mut self,
        perm: SetKeyPermission,
        external_batch: Option<&mut EventBatch>,
        mut attached_balance: Option<&mut u128>,
    ) -> Result<(), SocialError> {
        let should_emit = external_batch.is_none();
        let mut local_batch = EventBatch::new();
        let event_batch: &mut EventBatch = external_batch.unwrap_or(&mut local_batch);

        if perm.level != 0
            && !crate::domain::groups::permissions::kv::types::is_valid_permission_level(
                perm.level, false,
            )
        {
            return Err(crate::invalid_input!("Invalid permission level"));
        }

        let full_path = if perm.path.is_empty() {
            String::new()
        } else {
            Path::new(perm.caller, &perm.path, self)?
                .full_path()
                .to_string()
        };
        reject_unsupported_group_grant(&full_path, perm.level, perm.byte_cap)?;

        if perm.level == 0 {
            crate::domain::groups::permissions::kv::revoke_permissions_for_key(
                self,
                perm.caller,
                &perm.public_key,
                &full_path,
                event_batch,
            )?;
        } else {
            let grant = crate::domain::groups::permissions::kv::PermissionGrant {
                path: &full_path,
                level: perm.level,
                expires_at: perm.expires_at,
            };
            let payer = self.resolve_payer_account(&full_path)?;
            self.activate_platform_sponsorship_if_available(&payer, event_batch);
            crate::domain::groups::permissions::kv::grant_permissions_to_key(
                self,
                perm.caller,
                &perm.public_key,
                &grant,
                event_batch,
                attached_balance.as_deref_mut(),
            )?;
            let grant_key =
                crate::domain::groups::permissions::kv::key_permissions::build_key_permission_key(
                    perm.caller.as_str(),
                    &perm.public_key,
                    &full_path,
                );
            if let Some(cap) = perm.byte_cap {
                self.write_grant_quota(&grant_key, cap, 0, attached_balance)?;
            } else {
                self.clear_grant_quota(&grant_key)?;
            }
        }

        if should_emit {
            local_batch.emit()?;
        }

        Ok(())
    }
}

fn cap_delegated_expiry(
    platform: &SocialPlatform,
    group_id: &str,
    granter: &AccountId,
    path: &str,
    child_expires_at: Option<u64>,
) -> Result<(), SocialError> {
    let Some(parent_expiry) = parent_grant_expiry(platform, group_id, granter.as_str(), path)
    else {
        return Err(crate::invalid_input!(
            "No controlling MANAGE grant found for delegated expiry"
        ));
    };
    if parent_expiry == 0 {
        return Ok(());
    }
    let child = child_expires_at.unwrap_or(0);
    if child == 0 || child > parent_expiry {
        return Err(crate::invalid_input!(
            "Delegated grant expiry cannot exceed the grantor's expiry"
        ));
    }
    Ok(())
}

fn parent_grant_expiry(
    platform: &SocialPlatform,
    group_id: &str,
    granter: &str,
    path: &str,
) -> Option<u64> {
    let nonce = crate::domain::groups::permissions::kv::membership::get_active_group_member_nonce(
        platform, group_id, granter,
    )?;
    let mut current =
        crate::domain::groups::permissions::kv::types::normalize_group_path_owned(path)
            .unwrap_or_else(|| path.to_string());
    loop {
        if let Some(expires_at) =
            controlling_manage_expiry(platform, group_id, granter, &current, nonce)
        {
            return Some(expires_at);
        }
        if crate::domain::groups::permissions::kv::is_group_root_path(&current, group_id) {
            break;
        }
        current = crate::domain::groups::permissions::kv::types::get_parent_path(&current)?;
    }
    let config = format!("groups/{group_id}/config");
    controlling_manage_expiry(platform, group_id, granter, &config, nonce)
}

fn controlling_manage_expiry(
    platform: &SocialPlatform,
    group_id: &str,
    granter: &str,
    path: &str,
    nonce: u64,
) -> Option<u64> {
    for candidate in [path.to_string(), format!("{path}/")] {
        let key = crate::domain::groups::permissions::kv::keys::build_group_permission_key(
            group_id, granter, &candidate, nonce,
        );
        let Some(value) = platform.storage_get_string(&key) else {
            continue;
        };
        let Some((level, expires_at, _)) =
            crate::domain::groups::permissions::kv::types::parse_permission_grant(&value)
        else {
            continue;
        };
        if level.as_u8() < crate::domain::groups::permissions::kv::types::MANAGE {
            continue;
        }
        if expires_at != 0 && expires_at <= near_sdk::env::block_timestamp() {
            continue;
        }
        return Some(expires_at);
    }
    None
}

fn reject_unsupported_group_grant(
    full_path: &str,
    level: u8,
    byte_cap: Option<u64>,
) -> Result<(), SocialError> {
    let is_group = crate::domain::groups::permissions::kv::classify_group_path(full_path).is_some()
        || full_path.starts_with("groups/");
    if !is_group {
        return Ok(());
    }
    if byte_cap.is_some() {
        return Err(crate::invalid_input!(
            "byte_cap is not supported on groups/ paths"
        ));
    }
    if level == crate::domain::groups::permissions::kv::types::CREATE {
        return Err(crate::invalid_input!(
            "CREATE_ONLY is not supported on groups/ paths"
        ));
    }
    Ok(())
}

fn permission_grant_storage_key(
    platform: &SocialPlatform,
    granter: &AccountId,
    grantee: &AccountId,
    path: &str,
    expected_group_id: Option<&str>,
) -> Result<String, SocialError> {
    if let Some(group_id) = expected_group_id {
        let info = crate::domain::groups::permissions::kv::types::parse_group_path(path)
            .ok_or_else(|| crate::invalid_input!("Path must be within this group"))?;
        let nonce_path = format!("groups/{group_id}/member_nonces/{grantee}");
        let nonce = platform
            .storage_get(&nonce_path)
            .and_then(|v| v.as_u64())
            .ok_or_else(|| crate::invalid_input!("Member nonce missing"))?;
        Ok(
            crate::domain::groups::permissions::kv::keys::build_group_permission_key(
                group_id,
                grantee.as_str(),
                &info.normalized,
                nonce,
            ),
        )
    } else {
        let path_identifier =
            crate::domain::groups::permissions::kv::extract_path_owner(platform, path)
                .unwrap_or_else(|| granter.as_str().to_string());
        Ok(
            crate::domain::groups::permissions::kv::keys::build_permission_key(
                &path_identifier,
                grantee.as_str(),
                path,
            ),
        )
    }
}
