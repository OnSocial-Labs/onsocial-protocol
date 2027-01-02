use super::{Offer, offer_key};
use crate::storage::storage_byte_cost;
use crate::*;
use near_sdk::json_types::U128;
use near_sdk::store::LookupMap;

fn token_offer_prefix(token_id: &str) -> String {
    format!("{}\0", token_id)
}

fn offer_is_expired(expires_at: Option<u64>, now: u64) -> bool {
    matches!(expires_at, Some(exp) if now > exp)
}

#[near]
impl Contract {
    pub fn get_offer(&self, token_id: String, buyer_id: AccountId) -> Option<Offer> {
        let key = offer_key(&token_id, &buyer_id);
        self.offers.get(&key).map(|stored| stored.0.clone())
    }

    /// Expired offers stay in the map until cancel, a later make, or accept/sale cleanup.
    pub fn get_offers_for_token(
        &self,
        token_id: String,
        from_index: Option<u64>,
        limit: Option<u64>,
    ) -> Vec<Offer> {
        let prefix = token_offer_prefix(&token_id);
        let start = from_index.unwrap_or(0) as usize;
        let limit = limit.unwrap_or(50).min(100) as usize;

        if self.offer_index_ready {
            let Some(buyers) = self.token_offer_index(&token_id) else {
                return Vec::new();
            };
            return buyers
                .into_iter()
                .skip(start)
                .take(limit)
                .filter_map(|buyer| {
                    self.offers
                        .get(&offer_key(&token_id, &buyer))
                        .map(|stored| stored.0.clone())
                })
                .collect();
        }
        self.offers
            .iter()
            .filter(|(k, _)| k.starts_with(&prefix))
            .skip(start)
            .take(limit)
            .map(|(_, o)| o.0.clone())
            .collect()
    }
}

impl Contract {
    fn token_offer_count_store() -> LookupMap<String, u32> {
        LookupMap::new(StorageKey::TokenOfferCounts)
    }

    fn token_offer_index_store() -> LookupMap<String, Vec<AccountId>> {
        LookupMap::new(StorageKey::TokenOffers)
    }

    fn token_offer_index(&self, token_id: &str) -> Option<Vec<AccountId>> {
        Self::token_offer_index_store()
            .get(&token_id.to_string())
            .cloned()
    }

    fn set_token_offer_index(&self, token_id: &str, buyers: Vec<AccountId>) {
        let mut store = Self::token_offer_index_store();
        if buyers.is_empty() {
            store.remove(&token_id.to_string());
        } else {
            store.insert(token_id.to_string(), buyers);
        }
    }

    fn add_token_offer_index(&self, token_id: &str, buyer_id: &AccountId) {
        let mut buyers = self.token_offer_index(token_id).unwrap_or_default();
        if !buyers.iter().any(|id| id == buyer_id) {
            buyers.push(buyer_id.clone());
        }
        self.set_token_offer_index(token_id, buyers);
    }

    pub(crate) fn remove_token_offer_index(&self, token_id: &str, buyer_id: &AccountId) {
        let Some(mut buyers) = self.token_offer_index(token_id) else {
            return;
        };
        buyers.retain(|id| id != buyer_id);
        self.set_token_offer_index(token_id, buyers);
    }

    fn ensure_token_offer_index(&mut self, token_id: &str) -> Vec<AccountId> {
        if self.offer_index_ready {
            return self.token_offer_index(token_id).unwrap_or_default();
        }
        let prefix = token_offer_prefix(token_id);
        let buyers: Vec<AccountId> = self
            .offers
            .iter()
            .filter(|(k, _)| k.starts_with(&prefix))
            .map(|(_, offer)| offer.buyer_id.clone())
            .collect();
        self.set_token_offer_index(token_id, buyers.clone());
        buyers
    }

    fn offer_index_cursor_store() -> LookupMap<String, u64> {
        LookupMap::new(StorageKey::TokenOfferBackfill)
    }

    pub(crate) fn offer_index_cursor(&self) -> u64 {
        Self::offer_index_cursor_store()
            .get(&"cursor".to_string())
            .copied()
            .unwrap_or(0)
    }

    pub(crate) fn set_offer_index_cursor(&self, cursor: u64) {
        let mut store = Self::offer_index_cursor_store();
        store.insert("cursor".to_string(), cursor);
    }

    fn offer_backfill_dirty(&self) -> bool {
        Self::offer_index_cursor_store()
            .get(&"dirty".to_string())
            .copied()
            .unwrap_or(0)
            != 0
    }

    pub(crate) fn set_offer_backfill_dirty(&self, dirty: bool) {
        let mut store = Self::offer_index_cursor_store();
        store.insert("dirty".to_string(), u64::from(dirty));
    }

    fn remove_offer(&mut self, key: &str) -> Option<Offer> {
        let removed = self.offers.remove(&key.to_string()).map(|stored| stored.0);
        if removed.is_some() && !self.offer_index_ready {
            self.set_offer_backfill_dirty(true);
        }
        removed
    }

    #[cfg(test)]
    pub(crate) fn rebuild_token_offer_index(&mut self) {
        let mut by_token: std::collections::HashMap<String, Vec<AccountId>> =
            std::collections::HashMap::new();
        for (key, offer) in self.offers.iter() {
            if let Some((token_id, _)) = key.split_once('\0') {
                by_token
                    .entry(token_id.to_string())
                    .or_default()
                    .push(offer.buyer_id.clone());
            }
        }
        let mut store = Self::token_offer_index_store();
        for (token_id, buyers) in by_token {
            store.insert(token_id, buyers);
        }
        self.offer_index_ready = true;
    }

    pub(crate) fn backfill_offer_index_page(
        &mut self,
        from_index: u64,
        limit: u64,
    ) -> Result<(), MarketplaceError> {
        if self.offer_index_ready {
            return Ok(());
        }
        if from_index != self.offer_index_cursor() {
            return Err(MarketplaceError::InvalidInput(format!(
                "backfill must resume at offer index {}",
                self.offer_index_cursor()
            )));
        }
        let limit = limit.min(50) as usize;
        let page: Vec<(String, AccountId)> = self
            .offers
            .iter()
            .skip(from_index as usize)
            .take(limit)
            .filter_map(|(key, offer)| {
                key.split_once('\0')
                    .map(|(token_id, _)| (token_id.to_string(), offer.buyer_id.clone()))
            })
            .collect();
        let processed = page.len() as u64;
        for (token_id, buyer_id) in page {
            self.add_token_offer_index(&token_id, &buyer_id);
        }
        let next = from_index.saturating_add(processed);
        if next >= self.offers.len() as u64 {
            if self.offer_backfill_dirty() {
                // A removal swap-moved an unindexed offer into an already walked slot.
                self.set_offer_backfill_dirty(false);
                self.set_offer_index_cursor(0);
            } else {
                self.set_offer_index_cursor(next);
                self.offer_index_ready = true;
            }
        } else {
            self.set_offer_index_cursor(next);
        }
        Ok(())
    }

    fn token_offer_count(&self, token_id: &str) -> Option<u32> {
        Self::token_offer_count_store()
            .get(&token_id.to_string())
            .copied()
    }

    fn set_token_offer_count(&self, token_id: &str, count: u32) {
        let mut store = Self::token_offer_count_store();
        store.insert(token_id.to_string(), count);
    }

    fn refund_offer(&self, token_id: &str, offer: Offer) {
        events::emit_offer_cancelled(&offer.buyer_id, token_id, offer.amount.0);
        let _ = Promise::new(offer.buyer_id).transfer(NearToken::from_yoctonear(offer.amount.0));
    }

    /// First touch prefix-scans once and stores live count. Later calls sweep expired.
    fn touch_token_offer_book(&mut self, token_id: &str) -> u32 {
        let now = env::block_timestamp();
        let buyers = self.ensure_token_offer_index(token_id);
        let mut live_buyers = Vec::new();
        let mut live = 0u32;
        for buyer in buyers {
            let key = offer_key(token_id, &buyer);
            match self.offers.get(&key).map(|stored| stored.0.clone()) {
                Some(offer) if offer_is_expired(offer.expires_at, now) => {
                    self.remove_offer(&key);
                    self.refund_offer(token_id, offer);
                }
                Some(_) => {
                    live += 1;
                    live_buyers.push(buyer);
                }
                None => {}
            }
        }
        self.set_token_offer_index(token_id, live_buyers);
        self.set_token_offer_count(token_id, live);
        live
    }

    fn decrement_live_token_offer_count(&self, token_id: &str) {
        if let Some(count) = self.token_offer_count(token_id) {
            self.set_token_offer_count(token_id, count.saturating_sub(1));
        }
    }

    pub(crate) fn refund_remaining_token_offers(&mut self, token_id: &str) {
        let buyers = self.ensure_token_offer_index(token_id);
        for buyer in buyers {
            let key = offer_key(token_id, &buyer);
            if let Some(offer) = self.remove_offer(&key) {
                self.refund_offer(token_id, offer);
            }
        }
        self.set_token_offer_index(token_id, Vec::new());
        self.set_token_offer_count(token_id, 0);
    }

    pub(crate) fn make_offer(
        &mut self,
        buyer_id: &AccountId,
        token_id: &str,
        amount: u128,
        expires_at: Option<u64>,
    ) -> Result<(), MarketplaceError> {
        let token = self
            .scarces_by_id
            .get(token_id)
            .ok_or_else(|| MarketplaceError::NotFound("Token not found".into()))?;

        if &token.owner_id == buyer_id {
            return Err(MarketplaceError::InvalidInput(
                "Cannot make an offer on your own token".into(),
            ));
        }

        if token.revoked_at.is_some() {
            return Err(MarketplaceError::InvalidState(
                "Cannot offer on a revoked token".into(),
            ));
        }

        if let Some(exp) = expires_at
            && exp <= env::block_timestamp()
        {
            return Err(MarketplaceError::InvalidInput(
                "Offer expiry must be in the future".into(),
            ));
        }

        let live = self.touch_token_offer_book(token_id);
        let key = offer_key(token_id, buyer_id);
        let replacing = self.offers.get(&key).is_some();
        if !replacing && live >= MAX_TOKEN_OFFERS {
            return Err(MarketplaceError::InvalidState(format!(
                "This scarce already has {} offers.",
                MAX_TOKEN_OFFERS
            )));
        }

        if let Some(old_offer) = self.remove_offer(&key) {
            self.refund_offer(token_id, old_offer);
            self.remove_token_offer_index(token_id, buyer_id);
        }

        let offer = Offer {
            buyer_id: buyer_id.clone(),
            amount: U128(amount),
            expires_at,
            created_at: env::block_timestamp(),
        };

        // Token accounting invariant: offer amount must exceed its storage footprint,
        // including the per-token offer index written with the offer.
        let before = self.storage_usage_flushed();
        self.offers.insert(key.clone(), (offer).into());
        self.add_token_offer_index(token_id, buyer_id);
        let bytes_used = self.storage_usage_flushed().saturating_sub(before);
        let storage_cost = (bytes_used as u128) * storage_byte_cost();
        if amount <= storage_cost {
            let removed = self.remove_offer(&key);
            self.remove_token_offer_index(token_id, buyer_id);
            if let Some(o) = removed {
                let _ = Promise::new(o.buyer_id).transfer(NearToken::from_yoctonear(o.amount.0));
            }
            if replacing {
                self.decrement_live_token_offer_count(token_id);
            }
            return Err(MarketplaceError::InsufficientDeposit(format!(
                "Offer amount must exceed storage cost of {} yoctoNEAR",
                storage_cost
            )));
        }

        if !replacing {
            self.set_token_offer_count(token_id, live.saturating_add(1));
        }

        events::emit_offer_made(buyer_id, token_id, amount, expires_at);
        Ok(())
    }

    pub(crate) fn cancel_offer(
        &mut self,
        buyer_id: &AccountId,
        token_id: &str,
    ) -> Result<(), MarketplaceError> {
        let key = offer_key(token_id, buyer_id);
        let offer = self
            .remove_offer(&key)
            .ok_or_else(|| MarketplaceError::NotFound("Offer not found".into()))?;

        if !offer_is_expired(offer.expires_at, env::block_timestamp()) {
            self.decrement_live_token_offer_count(token_id);
        }
        self.remove_token_offer_index(token_id, buyer_id);

        self.refund_offer(token_id, offer);
        Ok(())
    }

    pub(crate) fn accept_offer(
        &mut self,
        owner_id: &AccountId,
        token_id: &str,
        buyer_id: &AccountId,
    ) -> Result<(), MarketplaceError> {
        let token = self
            .scarces_by_id
            .get(token_id)
            .ok_or_else(|| MarketplaceError::NotFound("Token not found".into()))?;
        if &token.owner_id != owner_id {
            return Err(MarketplaceError::Unauthorized(
                "Only the token owner can accept offers".into(),
            ));
        }

        let key = offer_key(token_id, buyer_id);
        let offer = self
            .remove_offer(&key)
            .ok_or_else(|| MarketplaceError::NotFound("Offer not found".into()))?;
        self.remove_token_offer_index(token_id, buyer_id);

        if let Some(exp) = offer.expires_at
            && env::block_timestamp() > exp
        {
            self.refund_offer(token_id, offer);
            self.decrement_live_token_offer_count(token_id);
            // Persist cleanup: returning Err would roll the refund and removal back.
            return Ok(());
        }

        let amount = offer.amount.0;
        self.refund_remaining_token_offers(token_id);

        self.transfer(
            owner_id,
            buyer_id,
            token_id,
            None,
            Some("Offer accepted on OnSocial Marketplace".to_string()),
        )?;

        let result = self.settle_secondary_sale(token_id, amount, owner_id, buyer_id)?;

        events::emit_offer_accepted(buyer_id, owner_id, token_id, amount, &result);
        Ok(())
    }
}
