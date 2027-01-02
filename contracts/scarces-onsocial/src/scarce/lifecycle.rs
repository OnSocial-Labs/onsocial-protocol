use crate::*;

/// Closed when the token has an expiry and both that expiry and any
/// collection postpone are already in the past. A token with no expiry
/// stays open.
pub(crate) fn admission_closed(
    token_expires_at: Option<u64>,
    event_ends_at: Option<u64>,
    now_ms: u64,
) -> bool {
    match token_expires_at {
        None => false,
        Some(token_exp) => now_ms >= token_exp.max(event_ends_at.unwrap_or(0)),
    }
}

impl Contract {
    pub(crate) fn token_door_closed(&self, token: &Scarce, token_id: &str) -> bool {
        let cid = collection_id_from_token_id(token_id);
        let event_ends = if cid.is_empty() {
            None
        } else {
            self.collections.get(cid).and_then(|c| c.event_ends_at)
        };
        admission_closed(token.metadata.expires_at, event_ends, crate::time::now_ms())
    }

    pub(crate) fn collection_door_closed(&self, collection: &LazyCollection) -> bool {
        let template_exp =
            near_sdk::serde_json::from_str::<TokenMetadata>(&collection.metadata_template)
                .ok()
                .and_then(|meta| meta.expires_at);
        admission_closed(
            template_exp,
            collection.event_ends_at,
            crate::time::now_ms(),
        )
    }

    pub(crate) fn metadata_door_closed(expires_at: Option<u64>) -> bool {
        admission_closed(expires_at, None, crate::time::now_ms())
    }

    pub(crate) fn held_before_door(token: &Scarce) -> bool {
        token.owner_id != token.creator_id || token.paid_price.0 > 0
    }
}

impl Contract {
    pub(crate) fn renew_token(
        &mut self,
        actor_id: &AccountId,
        token_id: &str,
        collection_id: &str,
        new_expires_at: u64,
    ) -> Result<(), MarketplaceError> {
        check_token_in_collection(token_id, collection_id)?;

        let collection = self
            .collections
            .get(collection_id)
            .ok_or_else(|| MarketplaceError::NotFound("Collection not found".into()))?;

        if !collection.renewable {
            return Err(MarketplaceError::InvalidState(
                "Collection is not renewable".into(),
            ));
        }

        self.check_collection_authority(actor_id, collection)?;

        let mut token = self
            .scarces_by_id
            .get(token_id)
            .ok_or_else(|| MarketplaceError::NotFound("Token not found".into()))?
            .clone();

        let now = env::block_timestamp();
        if new_expires_at <= now {
            return Err(MarketplaceError::InvalidInput(
                "New expiry must be in the future".into(),
            ));
        }

        let owner_id = token.owner_id.clone();
        token.metadata.expires_at = Some(crate::time::ns_to_ms_ceil(new_expires_at));
        token.metadata.updated_at = Some(crate::time::now_ms());
        self.scarces_by_id.insert(token_id.to_string(), token);

        events::emit_token_renewed(actor_id, token_id, collection_id, &owner_id, new_expires_at);
        Ok(())
    }

    pub(crate) fn revoke_token(
        &mut self,
        actor_id: &AccountId,
        token_id: &str,
        collection_id: &str,
        memo: Option<String>,
    ) -> Result<(), MarketplaceError> {
        check_token_in_collection(token_id, collection_id)?;

        let collection = self
            .collections
            .get(collection_id)
            .ok_or_else(|| MarketplaceError::NotFound("Collection not found".into()))?
            .clone();

        if collection.revocation_mode == RevocationMode::None {
            return Err(MarketplaceError::InvalidState(
                "Collection tokens are irrevocable".into(),
            ));
        }

        self.check_collection_authority(actor_id, &collection)?;
        self.reject_if_auction_has_bids(token_id)?;

        match collection.revocation_mode {
            RevocationMode::Invalidate => {
                let mut token = self
                    .scarces_by_id
                    .get(token_id)
                    .ok_or_else(|| MarketplaceError::NotFound("Token not found".into()))?
                    .clone();

                if token.revoked_at.is_some() {
                    return Err(MarketplaceError::InvalidState(
                        "Token is already revoked".into(),
                    ));
                }

                let owner_id = token.owner_id.clone();
                token.revoked_at = Some(env::block_timestamp());
                token.revocation_memo = memo.clone();
                token.approved_account_ids.clear();
                self.scarces_by_id.insert(token_id.to_string(), token);

                self.remove_sale_listing(token_id, &owner_id, "revoked");

                events::emit_token_revoked(
                    actor_id,
                    token_id,
                    collection_id,
                    &owner_id,
                    "invalidate",
                    memo.as_deref(),
                );
            }
            RevocationMode::Burn => {
                let app_for_index = self.resolve_token_app_id(
                    token_id,
                    self.scarces_by_id
                        .get(token_id)
                        .and_then(|t| t.app_id.as_deref()),
                );
                let token = self
                    .scarces_by_id
                    .remove(token_id)
                    .ok_or_else(|| MarketplaceError::NotFound("Token not found".into()))?;
                let owner_id = token.owner_id.clone();

                self.remove_token_from_owner(&owner_id, token_id);
                self.remove_sale_listing(token_id, &owner_id, "burned");

                if let Some(app) = app_for_index {
                    self.untrack_app_owner(&app, &owner_id);
                }

                events::emit_token_revoked(
                    actor_id,
                    token_id,
                    collection_id,
                    &owner_id,
                    "burn",
                    memo.as_deref(),
                );
            }
            RevocationMode::None => unreachable!(),
        }
        Ok(())
    }

    fn reject_if_auction_has_bids(&self, token_id: &str) -> Result<(), MarketplaceError> {
        if self.native_auction_has_bids(token_id) {
            return Err(MarketplaceError::InvalidState(
                "Cannot remove a token with active auction bids".into(),
            ));
        }
        Ok(())
    }

    pub(crate) fn remove_sale_listing(
        &mut self,
        token_id: &str,
        owner_id: &AccountId,
        reason: &str,
    ) {
        let contract_id = env::current_account_id();
        if let Ok(sale) = self.remove_sale(contract_id, token_id.to_string()) {
            if let Some(ref auction) = sale.auction
                && auction.highest_bid.0 > 0
                && let Some(ref bidder) = auction.highest_bidder
            {
                let _ = Promise::new(bidder.clone())
                    .transfer(NearToken::from_yoctonear(auction.highest_bid.0));
            }
            self.clear_dollar(DOLLAR_SCOPE_SALE, token_id, owner_id);
            events::emit_auto_delisted(token_id, owner_id, reason);
        }
    }

    pub(crate) fn redeem_token(
        &mut self,
        actor_id: &AccountId,
        token_id: &str,
        collection_id: &str,
    ) -> Result<(), MarketplaceError> {
        check_token_in_collection(token_id, collection_id)?;

        let mut collection = self
            .collections
            .get(collection_id)
            .ok_or_else(|| MarketplaceError::NotFound("Collection not found".into()))?
            .clone();

        let max_redeems = collection
            .max_redeems
            .ok_or_else(|| MarketplaceError::InvalidState("Collection is not redeemable".into()))?;

        self.check_redeemer_authority(actor_id, &collection)?;

        let mut token = self
            .scarces_by_id
            .get(token_id)
            .ok_or_else(|| MarketplaceError::NotFound("Token not found".into()))?
            .clone();

        if token.redeem_count >= max_redeems {
            return Err(MarketplaceError::InvalidState(format!(
                "Token has reached max redemptions ({}/{})",
                token.redeem_count, max_redeems
            )));
        }

        if token.revoked_at.is_some() {
            return Err(MarketplaceError::InvalidState(
                "Cannot redeem a revoked token".into(),
            ));
        }

        // Door uses the later of the token expiry and the collection postpone.
        // One template update extends every sold seat without rewriting it.
        if admission_closed(
            token.metadata.expires_at,
            collection.event_ends_at,
            crate::time::now_ms(),
        ) {
            return Err(MarketplaceError::InvalidState("Token has expired".into()));
        }

        let owner_id = token.owner_id.clone();
        token.redeemed_at = Some(env::block_timestamp());
        token.redeem_count += 1;
        let current_count = token.redeem_count;
        self.scarces_by_id.insert(token_id.to_string(), token);

        collection.redeemed_count += 1;
        if current_count >= max_redeems {
            collection.fully_redeemed_count += 1;
        }
        self.collections
            .insert(collection_id.to_string(), collection);

        events::emit_token_redeemed(
            actor_id,
            token_id,
            collection_id,
            &owner_id,
            current_count,
            max_redeems,
        );
        Ok(())
    }

    pub(crate) fn check_collection_authority(
        &self,
        actor_id: &AccountId,
        collection: &LazyCollection,
    ) -> Result<(), MarketplaceError> {
        if actor_id == &collection.creator_id {
            return Ok(());
        }
        Err(MarketplaceError::Unauthorized(
            "Only the collection creator can perform this action".into(),
        ))
    }

    /// Creator or an explicit door-staff redeemer may check in a pass.
    pub(crate) fn check_redeemer_authority(
        &self,
        actor_id: &AccountId,
        collection: &LazyCollection,
    ) -> Result<(), MarketplaceError> {
        if actor_id == &collection.creator_id {
            return Ok(());
        }
        if collection.redeemers.iter().any(|id| id == actor_id) {
            return Ok(());
        }
        Err(MarketplaceError::Unauthorized(
            "Only the collection creator or a redeemer can perform this action".into(),
        ))
    }

    pub(crate) fn burn_scarce(
        &mut self,
        actor_id: &AccountId,
        token_id: &str,
        collection_id: &str,
    ) -> Result<(), MarketplaceError> {
        check_token_in_collection(token_id, collection_id)?;

        let collection = self
            .collections
            .get(collection_id)
            .ok_or_else(|| MarketplaceError::NotFound("Collection not found".into()))?
            .clone();

        if !collection.burnable {
            return Err(MarketplaceError::InvalidState(
                "Collection tokens are not burnable".into(),
            ));
        }

        let (owner_id, token_app_id) = {
            let token = self
                .scarces_by_id
                .get(token_id)
                .ok_or_else(|| MarketplaceError::NotFound("Token not found".into()))?;
            if &token.owner_id != actor_id {
                return Err(MarketplaceError::Unauthorized(
                    "Only the token owner can burn their token".into(),
                ));
            }
            (token.owner_id.clone(), token.app_id.clone())
        };

        self.reject_if_auction_has_bids(token_id)?;

        let before = self.storage_usage_flushed();

        let app_for_index = self.resolve_token_app_id(token_id, token_app_id.as_deref());

        self.scarces_by_id.remove(token_id).map(|stored| stored.0);

        self.remove_token_from_owner(&owner_id, token_id);
        self.remove_sale_listing(token_id, &owner_id, "burned");

        let bytes_freed = before.saturating_sub(self.storage_usage_flushed());
        if bytes_freed > 0 {
            self.release_storage_waterfall(&owner_id, bytes_freed, token_app_id.as_deref());
        }

        if let Some(app) = app_for_index {
            self.untrack_app_owner(&app, &owner_id);
        }

        events::emit_scarce_burned(&owner_id, token_id, Some(collection_id));
        Ok(())
    }

    pub(crate) fn burn_standalone(
        &mut self,
        actor_id: &AccountId,
        token_id: &str,
    ) -> Result<(), MarketplaceError> {
        let (owner_id, token_app_id) = {
            let token = self
                .scarces_by_id
                .get(token_id)
                .ok_or_else(|| MarketplaceError::NotFound("Token not found".into()))?;
            if token.burnable == Some(false) {
                return Err(MarketplaceError::InvalidState(
                    "Token is not burnable".into(),
                ));
            }
            if &token.owner_id != actor_id {
                return Err(MarketplaceError::Unauthorized(
                    "Only the token owner can burn their token".into(),
                ));
            }
            (token.owner_id.clone(), token.app_id.clone())
        };

        self.reject_if_auction_has_bids(token_id)?;

        let before = self.storage_usage_flushed();

        let app_for_index = self.resolve_token_app_id(token_id, token_app_id.as_deref());

        self.scarces_by_id.remove(token_id).map(|stored| stored.0);

        self.remove_token_from_owner(&owner_id, token_id);
        self.remove_sale_listing(token_id, &owner_id, "burned");

        let bytes_freed = before.saturating_sub(self.storage_usage_flushed());
        if bytes_freed > 0 {
            self.release_storage_waterfall(&owner_id, bytes_freed, token_app_id.as_deref());
        }

        if let Some(app) = app_for_index {
            self.untrack_app_owner(&app, &owner_id);
        }

        events::emit_scarce_burned(&owner_id, token_id, None);
        Ok(())
    }
}
