use crate::*;

impl Contract {
    pub(crate) fn fund_app_pool(
        &mut self,
        actor_id: &AccountId,
        app_id: &str,
        deposit: u128,
    ) -> Result<(), MarketplaceError> {
        if deposit == 0 {
            return Err(MarketplaceError::InsufficientDeposit(
                "Must attach NEAR".to_string(),
            ));
        }

        let mut pool = self
            .app_pools
            .remove(app_id)
            .ok_or_else(|| MarketplaceError::NotFound(format!("App pool not found: {}", app_id)))?;
        pool.balance.0 = pool.balance.0.saturating_add(deposit);
        let new_balance = pool.balance.0;
        self.app_pools.insert(app_id.to_string(), pool);

        events::emit_app_pool_fund(actor_id, app_id, deposit, new_balance);
        Ok(())
    }

    pub(crate) fn withdraw_app_pool(
        &mut self,
        actor_id: &AccountId,
        app_id: &str,
        amount: U128,
    ) -> Result<(), MarketplaceError> {
        let mut pool = self
            .app_pools
            .remove(app_id)
            .ok_or_else(|| MarketplaceError::NotFound(format!("App pool not found: {}", app_id)))?;
        if actor_id != &pool.owner_id {
            self.app_pools.insert(app_id.to_string(), pool);
            return Err(MarketplaceError::only_owner("pool owner"));
        }
        if amount.0 > pool.balance.0 {
            return Err(MarketplaceError::InsufficientDeposit(
                "Insufficient pool balance".to_string(),
            ));
        }

        pool.balance.0 -= amount.0;
        let new_balance = pool.balance.0;
        self.app_pools.insert(app_id.to_string(), pool);

        let _ = Promise::new(actor_id.clone()).transfer(NearToken::from_yoctonear(amount.0));

        events::emit_app_pool_withdraw(actor_id, app_id, amount.0, new_balance);
        Ok(())
    }
}

impl Contract {
    pub(crate) fn register_app(
        &mut self,
        actor_id: &AccountId,
        app_id: String,
        params: AppConfig,
        initial_balance: u128,
    ) -> Result<(), MarketplaceError> {
        crate::validation::validate_app_id(&app_id)?;

        if self.app_pools.contains_key(&app_id) {
            return Err(MarketplaceError::InvalidState(
                "App ID already exists".to_string(),
            ));
        }

        let AppConfig {
            max_user_bytes,
            default_royalty,
            primary_sale_bps,
            curated,
            metadata,
            creator_access,
        } = params;

        if let Some(ref r) = default_royalty {
            crate::validation::validate_royalty(r)?;
        }

        let bps = primary_sale_bps.unwrap_or(0);
        if bps as u32 > MAX_ROYALTY_BPS {
            return Err(MarketplaceError::InvalidInput(
                "Primary sale commission cannot exceed 50%".to_string(),
            ));
        }

        if let Some(ref m) = metadata {
            crate::validation::validate_metadata_json(m)?;
        }

        let (creator_access, curated_flag) = match (creator_access, curated) {
            (Some(ca), curated_opt) => (ca, curated_opt.unwrap_or(false)),
            (None, Some(true)) => (CreatorAccess::InviteOnly, true),
            (None, Some(false)) => (CreatorAccess::Open, false),
            (None, None) => (CreatorAccess::Open, false),
        };

        let pool = AppPool {
            owner_id: actor_id.clone(),
            balance: U128(initial_balance),
            used_bytes: 0,
            max_user_bytes: max_user_bytes.unwrap_or(DEFAULT_APP_MAX_USER_BYTES),
            default_royalty,
            primary_sale_bps: bps,
            moderators: Vec::new(),
            curated: curated_flag,
            metadata,
            creator_access,
            approved_creators: Vec::new(),
        };

        self.app_pools.insert(app_id.clone(), (pool).into());
        self.app_pool_ids.insert(app_id.clone());

        if let Some(p) = self.app_pools.get(&app_id) {
            events::emit_app_pool_register(&events::AppPoolRegister {
                owner_id: actor_id,
                app_id: &app_id,
                initial_balance,
                primary_sale_bps: p.primary_sale_bps,
                creator_access: p.effective_creator_access().as_str(),
                curated: p.curated,
                metadata: p.metadata.as_deref(),
            });
        }
        Ok(())
    }

    pub(crate) fn set_app_config(
        &mut self,
        actor_id: &AccountId,
        app_id: &str,
        params: AppConfig,
    ) -> Result<(), MarketplaceError> {
        let mut pool = self
            .app_pools
            .remove(app_id)
            .ok_or_else(|| MarketplaceError::NotFound(format!("App pool not found: {}", app_id)))?;
        if actor_id != &pool.owner_id {
            self.app_pools.insert(app_id.to_string(), pool);
            return Err(MarketplaceError::only_owner("pool owner"));
        }

        let AppConfig {
            max_user_bytes,
            default_royalty,
            primary_sale_bps,
            curated,
            metadata,
            creator_access,
        } = params;

        if let Some(max) = max_user_bytes {
            pool.max_user_bytes = max;
        }

        if let Some(r) = default_royalty {
            crate::validation::validate_royalty(&r)?;
            pool.default_royalty = if r.is_empty() { None } else { Some(r) };
        }

        if let Some(bps) = primary_sale_bps {
            if bps as u32 > MAX_ROYALTY_BPS {
                return Err(MarketplaceError::InvalidInput(
                    "Primary sale commission cannot exceed 50%".to_string(),
                ));
            }
            pool.primary_sale_bps = bps;
        }

        match (creator_access, curated) {
            (Some(ca), curated_opt) => {
                pool.creator_access = ca;
                // Explicit creator_access wins over legacy curated. Only keep
                // curated when the caller also sets it in this update.
                pool.curated = curated_opt.unwrap_or(false);
            }
            (None, Some(true)) => {
                pool.creator_access = CreatorAccess::InviteOnly;
                pool.curated = true;
            }
            (None, Some(false)) => {
                pool.creator_access = CreatorAccess::Open;
                pool.curated = false;
            }
            (None, None) => {}
        }

        // State transition invariant: None preserves metadata; Some("") clears persisted metadata.
        if let Some(m) = metadata {
            if m.is_empty() {
                pool.metadata = None;
            } else {
                crate::validation::validate_metadata_json(&m)?;
                pool.metadata = Some(m);
            }
        }

        self.app_pools.insert(app_id.to_string(), pool);

        if let Some(p) = self.app_pools.get(app_id) {
            events::emit_app_config_update(
                actor_id,
                app_id,
                p.primary_sale_bps,
                p.effective_creator_access().as_str(),
                p.curated,
                p.metadata.as_deref(),
            );
        }
        Ok(())
    }

    pub(crate) fn is_app_authority(pool: &AppPool, actor_id: &AccountId) -> bool {
        actor_id == &pool.owner_id || pool.moderators.contains(actor_id)
    }

    // Ownership transfer is immediate. Optional stay keeps the previous owner
    // as moderator (cap 20) or approved creator (cap 200) when a seat is free.
    pub(crate) fn transfer_app_ownership(
        &mut self,
        actor_id: &AccountId,
        app_id: &str,
        new_owner: AccountId,
        stay_as: Option<TransferStayAs>,
    ) -> Result<(), MarketplaceError> {
        let mut pool = self
            .app_pools
            .remove(app_id)
            .ok_or_else(|| MarketplaceError::NotFound(format!("App pool not found: {}", app_id)))?;
        if actor_id != &pool.owner_id {
            self.app_pools.insert(app_id.to_string(), pool);
            return Err(MarketplaceError::only_owner("pool owner"));
        }
        if new_owner == pool.owner_id {
            self.app_pools.insert(app_id.to_string(), pool);
            return Err(MarketplaceError::InvalidInput(
                "New owner must be a different account".into(),
            ));
        }

        let old_owner = pool.owner_id.clone();
        let stay_mod = matches!(stay_as, Some(TransferStayAs::Moderator))
            && !pool.moderators.contains(&old_owner);
        let stay_creator = matches!(stay_as, Some(TransferStayAs::ApprovedCreator))
            && !pool.approved_creators.contains(&old_owner);
        let mod_seats = pool.moderators.iter().filter(|m| *m != &new_owner).count();
        let creator_seats = pool
            .approved_creators
            .iter()
            .filter(|a| *a != &new_owner)
            .count();
        if stay_mod && mod_seats >= 20 {
            self.app_pools.insert(app_id.to_string(), pool);
            return Err(MarketplaceError::InvalidInput(
                "Maximum 20 moderators per app".into(),
            ));
        }
        if stay_creator && creator_seats >= 200 {
            self.app_pools.insert(app_id.to_string(), pool);
            return Err(MarketplaceError::InvalidInput(
                "Maximum 200 approved creators per app".into(),
            ));
        }

        let recipient_was_mod = pool.moderators.iter().any(|m| m == &new_owner);
        let recipient_was_creator = pool.approved_creators.iter().any(|a| a == &new_owner);
        let old_was_creator = pool.approved_creators.iter().any(|a| a == &old_owner);
        let old_was_mod = pool.moderators.iter().any(|m| m == &old_owner);
        pool.moderators.retain(|m| m != &new_owner);
        pool.approved_creators.retain(|a| a != &new_owner);
        // One stay role — drop the other roster seat for the previous owner.
        if stay_mod {
            pool.approved_creators.retain(|a| a != &old_owner);
            if !pool.moderators.contains(&old_owner) {
                pool.moderators.push(old_owner.clone());
            }
        } else if stay_creator {
            pool.moderators.retain(|m| m != &old_owner);
            if !pool.approved_creators.contains(&old_owner) {
                pool.approved_creators.push(old_owner.clone());
            }
        }
        pool.owner_id = new_owner.clone();
        self.app_pools.insert(app_id.to_string(), pool);

        if recipient_was_mod {
            events::emit_moderator_removed(&old_owner, app_id, &new_owner);
        }
        if recipient_was_creator {
            events::emit_approved_creator_removed(&old_owner, app_id, &new_owner);
        }
        if stay_mod && old_was_creator {
            events::emit_approved_creator_removed(&old_owner, app_id, &old_owner);
        }
        if stay_creator && old_was_mod {
            events::emit_moderator_removed(&old_owner, app_id, &old_owner);
        }
        if stay_mod {
            events::emit_moderator_added(&old_owner, app_id, &old_owner);
        }
        if stay_creator {
            events::emit_approved_creator_added(&old_owner, app_id, &old_owner);
        }
        events::emit_app_owner_transferred(&old_owner, &new_owner, app_id);
        Ok(())
    }

    pub(crate) fn extract_base_uri(metadata: Option<&str>) -> Option<String> {
        metadata
            .and_then(|s| near_sdk::serde_json::from_str::<near_sdk::serde_json::Value>(s).ok())
            .and_then(|v| v.get("base_uri")?.as_str().map(|s| s.to_string()))
    }
}
