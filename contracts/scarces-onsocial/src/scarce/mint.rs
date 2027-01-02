use crate::*;
use near_sdk::serde_json;
use std::collections::HashMap;

impl Contract {
    pub(crate) fn mint(
        &mut self,
        token_id: String,
        ctx: crate::MintContext,
        metadata: TokenMetadata,
        overrides: Option<crate::ScarceOverrides>,
    ) -> Result<String, MarketplaceError> {
        if token_id.len() > MAX_TOKEN_ID_LEN {
            return Err(MarketplaceError::InvalidInput(format!(
                "Token ID exceeds max length of {}",
                MAX_TOKEN_ID_LEN
            )));
        }

        let mut metadata = metadata;
        if metadata.issued_at.is_none() {
            metadata.issued_at = Some(crate::time::now_ms());
        }
        crate::validation::validate_token_metadata(&metadata)?;

        let metadata_json = serde_json::to_string(&metadata)
            .map_err(|_| MarketplaceError::InternalError("Failed to serialize metadata".into()))?;
        let metadata_size = metadata_json.len();
        if metadata_size > MAX_METADATA_LEN {
            return Err(MarketplaceError::InvalidInput(format!(
                "Metadata exceeds max length of {} bytes (got {} bytes)",
                MAX_METADATA_LEN, metadata_size
            )));
        }

        if self.scarces_by_id.contains_key(&token_id) {
            return Err(MarketplaceError::InvalidState(
                "Token ID already exists".into(),
            ));
        }

        let ovr = overrides.unwrap_or_default();

        // Defense-in-depth: validate royalties even if callers already validated.
        if let Some(ref royalty) = ovr.royalty {
            crate::validation::validate_royalty(royalty)?;
        }

        let owner_id = ctx.owner_id.clone();
        let token = Scarce {
            owner_id: ctx.owner_id,
            creator_id: ctx.creator_id,
            minter_id: ctx.minter_id,
            metadata,
            approved_account_ids: HashMap::new(),
            royalty: ovr.royalty,
            revoked_at: None,
            revocation_memo: None,
            redeemed_at: None,
            redeem_count: 0,
            paid_price: U128(ovr.paid_price),
            refunded: false,
            transferable: ovr.transferable,
            burnable: ovr.burnable,
            app_id: ovr.app_id.clone(),
        };

        self.scarces_by_id.insert(token_id.clone(), (token).into());
        self.add_token_to_owner(&owner_id, &token_id);

        if let Some(app) = self.resolve_token_app_id(&token_id, ovr.app_id.as_deref()) {
            self.track_app_owner(&app, &owner_id);
        }

        Ok(token_id)
    }

    pub(crate) fn quick_mint(
        &mut self,
        actor_id: &AccountId,
        metadata: crate::TokenMetadata,
        options: crate::ScarceOptions,
    ) -> Result<String, MarketplaceError> {
        let crate::ScarceOptions {
            royalty,
            app_id,
            transferable,
            burnable,
        } = options;

        if let Some(ref app) = app_id
            && !self.app_pools.contains_key(app)
        {
            return Err(MarketplaceError::NotFound("App pool not found".into()));
        }

        let merged_royalty = self.merge_royalties(app_id.as_deref(), royalty)?;
        let id = self.next_token_id;
        self.next_token_id = self
            .next_token_id
            .checked_add(1)
            .ok_or_else(|| MarketplaceError::InternalError("Token ID counter overflow".into()))?;
        let token_id = format!("s:{id}");

        let before = self.storage_usage_flushed();

        let ctx = crate::MintContext {
            owner_id: actor_id.clone(),
            creator_id: actor_id.clone(),
            minter_id: actor_id.clone(),
        };
        let ovr = crate::ScarceOverrides {
            royalty: merged_royalty,
            app_id: app_id.clone(),
            transferable: Some(transferable),
            burnable: Some(burnable),
            paid_price: 0,
        };
        self.mint(token_id.clone(), ctx, metadata, Some(ovr))?;

        let bytes_used = self.storage_usage_flushed().saturating_sub(before);
        // Storage/accounting invariant: rollback token if storage charge fails.
        if let Err(e) = self.charge_storage_waterfall(actor_id, bytes_used, app_id.as_deref()) {
            if let Some(app) = self.resolve_token_app_id(&token_id, app_id.as_deref()) {
                self.untrack_app_owner(&app, actor_id);
            }
            self.scarces_by_id.remove(&token_id).map(|stored| stored.0);
            self.remove_token_from_owner(actor_id, &token_id);
            return Err(e);
        }

        let metadata = self
            .scarces_by_id
            .get(&token_id)
            .expect("token just minted")
            .metadata
            .clone();
        crate::events::emit_quick_mint(actor_id, &token_id, &metadata);
        Ok(token_id)
    }

    /// `seat_indices[i]` is the collection-wide 0-based seat of `token_ids[i]`.
    /// Template placeholders like `{seat_number}` must interpolate the token's
    /// global seat, not its offset within one purchase — otherwise a second
    /// buyer's tokens would repeat the first buyer's seat numbers (and media,
    /// for variation drops). Random-assignment collections pass non-contiguous
    /// seats drawn from the unminted pool.
    pub(crate) fn batch_mint(
        &mut self,
        ctx: &crate::MintContext,
        token_ids: Vec<String>,
        seat_indices: &[u32],
        metadata_template: &str,
        collection_id: &str,
        overrides: Option<crate::ScarceOverrides>,
    ) -> Result<Vec<String>, MarketplaceError> {
        if token_ids.is_empty() {
            return Err(MarketplaceError::InvalidInput(
                "Batch must contain at least one token".into(),
            ));
        }
        if token_ids.len() as u32 > MAX_BATCH_MINT {
            return Err(MarketplaceError::InvalidInput(format!(
                "Cannot mint more than {} tokens at once",
                MAX_BATCH_MINT
            )));
        }
        if token_ids.len() != seat_indices.len() {
            return Err(MarketplaceError::InternalError(
                "Seat indices must match token IDs".into(),
            ));
        }

        let mut minted_tokens = Vec::new();

        for (offset, token_id) in token_ids.iter().enumerate() {
            let metadata = self.generate_metadata_from_template(
                metadata_template,
                token_id,
                seat_indices[offset],
                &ctx.owner_id,
                collection_id,
            )?;

            let minted_id =
                self.mint(token_id.clone(), ctx.clone(), metadata, overrides.clone())?;
            minted_tokens.push(minted_id);
        }

        Ok(minted_tokens)
    }

    pub(crate) fn generate_metadata_from_template(
        &self,
        template: &str,
        token_id: &str,
        index: u32,
        owner: &AccountId,
        collection_id: &str,
    ) -> Result<TokenMetadata, MarketplaceError> {
        let mut metadata: TokenMetadata = serde_json::from_str(template)
            .map_err(|_| MarketplaceError::InvalidInput("Invalid metadata template".into()))?;

        let seat_number = index + 1;
        let timestamp = crate::time::now_ms();

        let index_str = index.to_string();
        let seat_str = seat_number.to_string();
        let timestamp_str = timestamp.to_string();

        let app_id = self
            .collections
            .get(collection_id)
            .and_then(|c| c.app_id.clone());
        let (app_id_str, app_name, app_icon) = match app_id.as_deref() {
            Some(app) => {
                let pool_meta = self.app_pools.get(app).and_then(|p| p.metadata.clone());
                (
                    app.to_string(),
                    Self::extract_metadata_string(pool_meta.as_deref(), "name").unwrap_or_default(),
                    Self::extract_metadata_string(pool_meta.as_deref(), "icon").unwrap_or_default(),
                )
            }
            None => (String::new(), String::new(), String::new()),
        };

        let apply = |s: &mut String| {
            *s = s
                .replace("{token_id}", token_id)
                .replace("{index}", &index_str)
                .replace("{seat_number}", &seat_str)
                .replace("{collection_id}", collection_id)
                .replace("{app_id}", &app_id_str)
                .replace("{app_name}", &app_name)
                .replace("{app_icon}", &app_icon);
        };

        if let Some(ref mut title) = metadata.title {
            apply(title);
        }

        if let Some(ref mut description) = metadata.description {
            apply(description);
            *description = description.replace("{owner}", owner.as_str());
        }

        if let Some(ref mut media) = metadata.media {
            apply(media);
        }

        if let Some(ref mut reference) = metadata.reference {
            apply(reference);
        }

        if let Some(ref mut extra) = metadata.extra {
            apply(extra);
            *extra = extra
                .replace("{owner}", owner.as_str())
                .replace("{minted_at}", &timestamp_str);
        }

        metadata.issued_at = Some(timestamp);

        if metadata.copies.is_none()
            && let Some(collection) = self.collections.get(collection_id)
        {
            metadata.copies = Some(collection.total_supply as u64);
        }

        crate::validation::validate_token_metadata(&metadata)?;
        Ok(metadata)
    }

    fn extract_metadata_string(metadata_json: Option<&str>, field: &str) -> Option<String> {
        metadata_json
            .and_then(|s| near_sdk::serde_json::from_str::<near_sdk::serde_json::Value>(s).ok())
            .and_then(|v| v.get(field)?.as_str().map(|s| s.to_string()))
    }
}
