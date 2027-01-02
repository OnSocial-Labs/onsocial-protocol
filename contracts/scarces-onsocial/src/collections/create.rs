use crate::*;
use near_sdk::serde_json;

impl Contract {
    pub(crate) fn create_collection(
        &mut self,
        creator_id: &AccountId,
        params: CollectionConfig,
    ) -> Result<(), MarketplaceError> {
        let CollectionConfig {
            collection_id,
            total_supply,
            metadata_template,
            price_near,
            start_time,
            end_time,
            options:
                crate::ScarceOptions {
                    royalty,
                    app_id,
                    transferable,
                    burnable,
                },
            renewable,
            revocation_mode,
            max_redeems,
            mint_mode,
            metadata,
            max_per_wallet,
            start_price,
            allowlist_price,
            max_per_purchase,
            random_assignment,
            uncancellable,
        } = params;

        if collection_id.is_empty() || collection_id.len() > 64 {
            return Err(MarketplaceError::InvalidInput(
                "Collection ID must be 1-64 characters".into(),
            ));
        }
        // Storage key invariant: reject separators used in composite keys to prevent keyspace collisions.
        if collection_id.contains(':')
            || collection_id.contains('\0')
            || collection_id.contains('.')
        {
            return Err(MarketplaceError::InvalidInput(
                "Collection ID cannot contain ':', '.', or null characters".into(),
            ));
        }
        // Storage key invariant: reserve standalone and lazy-listing key prefixes.
        if collection_id == "s" || collection_id == "ll" {
            return Err(MarketplaceError::InvalidInput(
                "Collection ID 's' and 'll' are reserved".into(),
            ));
        }
        if total_supply == 0 || total_supply > MAX_COLLECTION_SUPPLY {
            return Err(MarketplaceError::InvalidInput(format!(
                "Total supply must be 1-{}",
                MAX_COLLECTION_SUPPLY
            )));
        }
        if metadata_template.len() > MAX_METADATA_LEN {
            return Err(MarketplaceError::InvalidInput(format!(
                "Metadata template exceeds max length of {}",
                MAX_METADATA_LEN
            )));
        }

        let parsed_template: TokenMetadata = serde_json::from_str(&metadata_template)
            .map_err(|_| MarketplaceError::InvalidInput("Invalid metadata template JSON".into()))?;
        crate::validation::validate_token_metadata(&parsed_template)?;

        if let (Some(start), Some(end)) = (start_time, end_time)
            && end <= start
        {
            return Err(MarketplaceError::InvalidInput(
                "End time must be after start time".into(),
            ));
        }

        let merged_royalty = self.merge_royalties(app_id.as_deref(), royalty)?;
        if let Some(ref r) = merged_royalty
            && r.is_empty()
        {
            return Err(MarketplaceError::InvalidInput(
                "Royalty map cannot be empty if provided".into(),
            ));
        }

        if let Some(ref m) = metadata {
            crate::validation::validate_metadata_json(m)?;
        }

        if let Some(max) = max_per_wallet
            && max == 0
        {
            return Err(MarketplaceError::InvalidInput(
                "max_per_wallet must be > 0".into(),
            ));
        }

        let max_per_purchase = match max_per_purchase {
            None | Some(0) => MAX_BATCH_MINT,
            Some(n) if n > MAX_BATCH_MINT => {
                return Err(MarketplaceError::InvalidInput(format!(
                    "max_per_purchase must be between 1 and {}",
                    MAX_BATCH_MINT
                )));
            }
            Some(n) => n,
        };

        if let Some(sp) = &start_price {
            if sp.0 <= price_near.0 {
                return Err(MarketplaceError::InvalidInput(
                    "start_price must be greater than price_near (floor) for Dutch auction".into(),
                ));
            }
            if start_time.is_none() || end_time.is_none() {
                return Err(MarketplaceError::InvalidInput(
                    "Dutch auction requires both start_time and end_time".into(),
                ));
            }
        }

        if let Some(alp) = &allowlist_price {
            if start_time.is_none() {
                return Err(MarketplaceError::InvalidInput(
                    "allowlist_price requires start_time (WL phase = before start_time)".into(),
                ));
            }
            if alp.0 == 0 && price_near.0 != 0 {
                return Err(MarketplaceError::InvalidInput(
                    "allowlist_price must be > 0 unless collection is free".into(),
                ));
            }
        }

        let app_commission_bps = if let Some(ref app) = app_id {
            let pool = self.app_pools.get(app).ok_or_else(|| {
                MarketplaceError::NotFound(format!("App pool not found: {}", app))
            })?;
            if !pool.can_create_collection(creator_id) {
                return Err(MarketplaceError::Unauthorized(
                    "This app restricts who can create collections".into(),
                ));
            }
            pool.primary_sale_bps
        } else {
            0
        };

        if self.collections.contains_key(&collection_id) {
            return Err(MarketplaceError::InvalidState(
                "Collection ID already exists".into(),
            ));
        }

        let title = parsed_template.title.clone();
        let media = parsed_template.media.clone();
        let description = parsed_template.description.clone();
        let kind = events::kind_from_extra(parsed_template.extra.as_deref());
        let royalty_json = merged_royalty
            .as_ref()
            .and_then(|r| serde_json::to_string(r).ok());
        let created_at = env::block_timestamp();
        let mint_mode_str = events::mint_mode_label(&mint_mode);

        let collection = LazyCollection {
            creator_id: creator_id.clone(),
            collection_id: collection_id.clone(),
            total_supply,
            minted_count: 0,
            metadata_template,
            price_near,
            start_price,
            start_time,
            end_time,
            created_at,
            app_id: app_id.clone(),
            royalty: merged_royalty,
            renewable,
            revocation_mode,
            max_redeems,
            burnable,
            mint_mode,
            max_per_wallet,
            transferable,
            paused: false,
            redeemed_count: 0,
            fully_redeemed_count: 0,
            cancelled: false,
            refund_pool: U128(0),
            refund_per_token: U128(0),
            refunded_count: 0,
            refund_deadline: None,
            total_revenue: U128(0),
            allowlist_price,
            banned: false,
            metadata,
            app_metadata: None,
            max_per_purchase,
            app_commission_bps,
            random_assignment,
            redeemers: Vec::new(),
            event_ends_at: None,
            uncancellable,
        };

        let before = self.storage_usage_flushed();

        self.collections
            .insert(collection_id.clone(), (collection).into());

        if !self.collections_by_creator.contains_key(creator_id) {
            self.collections_by_creator.insert(
                creator_id.clone(),
                IterableSet::new(StorageKey::CollectionsByCreatorInner {
                    account_id_hash: env::sha256(creator_id.as_bytes()),
                }),
            );
        }
        self.collections_by_creator
            .get_mut(creator_id)
            .unwrap()
            .insert(collection_id.clone());

        let after = self.storage_usage_flushed();
        let bytes_used = after.saturating_sub(before);

        // Storage/accounting invariant: rollback collection if storage charge fails.
        if let Err(e) = self.charge_storage_waterfall(creator_id, bytes_used, app_id.as_deref()) {
            if let Some(set) = self.collections_by_creator.get_mut(creator_id) {
                set.remove(&collection_id);
            }
            self.collections
                .remove(&collection_id)
                .map(|stored| stored.0);
            return Err(e);
        }

        if let Some(ref app) = app_id {
            self.track_app_creator(app, creator_id);
        }

        // Re-read after insert so emit uses the stored shell (template / metadata).
        let stored = self
            .collections
            .get(&collection_id)
            .expect("collection just inserted");
        events::emit_collection_created(&events::CollectionCreated {
            creator_id,
            collection_id: &collection_id,
            total_supply: stored.total_supply,
            price_near: stored.price_near,
            allowlist_price: stored.allowlist_price,
            start_time: stored.start_time,
            end_time: stored.end_time,
            created_at: stored.created_at,
            mint_mode: mint_mode_str,
            max_per_wallet: stored.max_per_wallet,
            transferable: stored.transferable,
            renewable: stored.renewable,
            max_redeems: stored.max_redeems,
            random_assignment: stored.random_assignment,
            uncancellable: stored.uncancellable,
            burnable: stored.burnable,
            minted_count: 0,
            remaining: stored.total_supply,
            app_id: stored.app_id.as_deref(),
            app_commission_bps,
            browse: events::CollectionBrowseMeta {
                title: title.as_deref(),
                media: media.as_deref(),
                description: description.as_deref(),
                kind: kind.as_deref(),
                metadata_template: Some(stored.metadata_template.as_str()),
                metadata: stored.metadata.as_deref(),
                royalty_json: royalty_json.as_deref(),
            },
        });
        Ok(())
    }
}
