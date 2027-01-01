use super::{CollectionOffer, collection_offer_key};
use crate::storage::storage_byte_cost;
use crate::*;
use near_sdk::json_types::U128;

#[near]
impl Contract {
    pub fn get_collection_offer(
        &self,
        collection_id: String,
        buyer_id: AccountId,
    ) -> Option<CollectionOffer> {
        let key = collection_offer_key(&collection_id, &buyer_id);
        self.collection_offers
            .get(&key)
            .map(|stored| stored.0.clone())
    }

    /// Persistence guarantee: expired offers remain queryable until explicit cancellation or acceptance path cleanup.
    pub fn get_collection_offers(
        &self,
        collection_id: String,
        from_index: Option<u64>,
        limit: Option<u64>,
    ) -> Vec<CollectionOffer> {
        let prefix = format!("{}\0", collection_id);
        let start = from_index.unwrap_or(0) as usize;
        let limit = limit.unwrap_or(50).min(100) as usize;

        self.collection_offers
            .iter()
            .filter(|(k, _)| k.starts_with(&prefix))
            .skip(start)
            .take(limit)
            .map(|(_, o)| o.0.clone())
            .collect()
    }
}

impl Contract {
    pub(crate) fn make_collection_offer(
        &mut self,
        buyer_id: &AccountId,
        collection_id: &str,
        amount: u128,
        expires_at: Option<u64>,
    ) -> Result<(), MarketplaceError> {
        if !self.collections.contains_key(collection_id) {
            return Err(MarketplaceError::NotFound("Collection not found".into()));
        }

        if let Some(exp) = expires_at
            && exp <= env::block_timestamp()
        {
            return Err(MarketplaceError::InvalidInput(
                "Offer expiry must be in the future".into(),
            ));
        }

        let key = collection_offer_key(collection_id, buyer_id);

        if let Some(old_offer) = self.collection_offers.remove(&key).map(|stored| stored.0) {
            events::emit_collection_offer_cancelled(buyer_id, collection_id, old_offer.amount.0);
            let _ = Promise::new(old_offer.buyer_id)
                .transfer(NearToken::from_yoctonear(old_offer.amount.0));
        }

        let offer = CollectionOffer {
            buyer_id: buyer_id.clone(),
            amount: U128(amount),
            expires_at,
            created_at: env::block_timestamp(),
        };

        // Token accounting invariant: offer amount must exceed its storage footprint.
        let before = self.storage_usage_flushed();
        self.collection_offers.insert(key.clone(), (offer).into());
        let bytes_used = self.storage_usage_flushed().saturating_sub(before);
        let storage_cost = (bytes_used as u128) * storage_byte_cost();
        if amount <= storage_cost {
            let removed = self.collection_offers.remove(&key).map(|stored| stored.0);
            if let Some(o) = removed {
                let _ = Promise::new(o.buyer_id).transfer(NearToken::from_yoctonear(o.amount.0));
            }
            return Err(MarketplaceError::InsufficientDeposit(format!(
                "Offer amount must exceed storage cost of {} yoctoNEAR",
                storage_cost
            )));
        }

        events::emit_collection_offer_made(buyer_id, collection_id, amount, expires_at);
        Ok(())
    }

    pub(crate) fn cancel_collection_offer(
        &mut self,
        buyer_id: &AccountId,
        collection_id: &str,
    ) -> Result<(), MarketplaceError> {
        let key = collection_offer_key(collection_id, buyer_id);
        let offer = self
            .collection_offers
            .remove(&key)
            .map(|stored| stored.0)
            .ok_or_else(|| MarketplaceError::NotFound("Collection offer not found".into()))?;

        let _ = Promise::new(offer.buyer_id.clone())
            .transfer(NearToken::from_yoctonear(offer.amount.0));

        events::emit_collection_offer_cancelled(buyer_id, collection_id, offer.amount.0);
        Ok(())
    }

    pub(crate) fn accept_collection_offer(
        &mut self,
        owner_id: &AccountId,
        collection_id: &str,
        token_id: &str,
        buyer_id: &AccountId,
    ) -> Result<(), MarketplaceError> {
        check_token_in_collection(token_id, collection_id)?;

        let token = self
            .scarces_by_id
            .get(token_id)
            .ok_or_else(|| MarketplaceError::NotFound("Token not found".into()))?;
        if &token.owner_id != owner_id {
            return Err(MarketplaceError::Unauthorized(
                "Only the token owner can accept collection offers".into(),
            ));
        }

        if buyer_id == owner_id {
            return Err(MarketplaceError::InvalidInput(
                "Cannot accept your own collection offer".into(),
            ));
        }

        let key = collection_offer_key(collection_id, buyer_id);
        let offer = self
            .collection_offers
            .remove(&key)
            .map(|stored| stored.0)
            .ok_or_else(|| MarketplaceError::NotFound("Collection offer not found".into()))?;

        if let Some(exp) = offer.expires_at
            && env::block_timestamp() > exp
        {
            let _ = Promise::new(offer.buyer_id.clone())
                .transfer(NearToken::from_yoctonear(offer.amount.0));
            events::emit_collection_offer_cancelled(buyer_id, collection_id, offer.amount.0);
            // Persist cleanup: returning Err would roll the refund and removal back.
            return Ok(());
        }

        let amount = offer.amount.0;

        self.transfer(
            owner_id,
            buyer_id,
            token_id,
            None,
            Some("Collection offer accepted on OnSocial Marketplace".to_string()),
        )?;

        let result = self.settle_secondary_sale(token_id, amount, owner_id, buyer_id)?;

        events::emit_collection_offer_accepted(
            buyer_id,
            owner_id,
            collection_id,
            token_id,
            amount,
            &result,
        );
        Ok(())
    }
}
