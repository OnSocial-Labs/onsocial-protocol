use crate::*;
use near_sdk::json_types::U128;

impl Contract {
    pub(crate) fn list_native_scarce_auction(
        &mut self,
        owner_id: &AccountId,
        token_id: &str,
        params: AuctionListing,
    ) -> Result<(), MarketplaceError> {
        let AuctionListing {
            reserve_price,
            min_bid_increment,
            expires_at,
            auction_duration_ns,
            anti_snipe_extension_ns,
            buy_now_price,
        } = params;
        let reserve_price = reserve_price.0;
        let min_bid_increment = min_bid_increment.0;
        let buy_now_price = buy_now_price.map(|p| p.0);

        if min_bid_increment == 0 {
            return Err(MarketplaceError::InvalidInput(
                "min_bid_increment must be greater than zero".into(),
            ));
        }

        let token = self
            .scarces_by_id
            .get(token_id)
            .ok_or_else(|| MarketplaceError::NotFound("Token not found".into()))?;
        if &token.owner_id != owner_id {
            return Err(MarketplaceError::Unauthorized(
                "Only the token owner can list".into(),
            ));
        }
        if token.revoked_at.is_some() {
            return Err(MarketplaceError::InvalidState(
                "Cannot auction a revoked token".into(),
            ));
        }

        self.check_transferable(token, token_id, "auction")?;

        let token_app_id = token.app_id.clone();
        let creator_id = token.creator_id.clone();
        let title = token.metadata.title.clone();
        let media = token.metadata.media.clone();
        let extra = token.metadata.extra.clone();

        let sale_id = Contract::make_sale_id(&env::current_account_id(), token_id);
        if self.sales.contains_key(&sale_id) {
            return Err(MarketplaceError::InvalidState(
                "Token is already listed".into(),
            ));
        }

        if expires_at.is_none() && auction_duration_ns.is_none() {
            return Err(MarketplaceError::InvalidInput(
                "Auction needs either expires_at or auction_duration_ns".into(),
            ));
        }
        if let Some(exp) = expires_at
            && exp <= env::block_timestamp()
        {
            return Err(MarketplaceError::InvalidInput(
                "expires_at must be in the future".into(),
            ));
        }
        if let Some(bnp) = buy_now_price
            && bnp <= reserve_price
        {
            return Err(MarketplaceError::InvalidInput(
                "buy_now_price must exceed reserve_price".into(),
            ));
        }

        let auction = AuctionState {
            reserve_price: U128(reserve_price),
            min_bid_increment: U128(min_bid_increment),
            highest_bid: U128(0),
            highest_bidder: None,
            bid_count: 0,
            auction_duration_ns,
            anti_snipe_extension_ns,
            buy_now_price: buy_now_price.map(U128),
        };

        let app_id = self.resolve_token_app_id(token_id, token_app_id.as_deref());
        events::emit_auction_created(
            owner_id,
            token_id,
            &auction,
            expires_at,
            events::ListingBrowseMeta {
                title: title.as_deref(),
                media: media.as_deref(),
                extra: extra.as_deref(),
            },
            app_id.as_deref(),
            &creator_id,
        );

        let sale = Sale {
            owner_id: owner_id.clone(),
            sale_conditions: U128(reserve_price),
            sale_type: SaleType::NativeScarce {
                token_id: token_id.to_string(),
            },
            expires_at,
            auction: Some(auction),
        };

        let before = self.storage_usage_flushed();
        self.add_sale(sale);
        let after = self.storage_usage_flushed();
        let bytes_used = after.saturating_sub(before);

        if let Err(e) = self.charge_storage_waterfall(owner_id, bytes_used, app_id.as_deref()) {
            let _ = self.remove_sale(env::current_account_id(), token_id.to_string());
            return Err(e);
        }

        Ok(())
    }

    pub(crate) fn settle_auction(
        &mut self,
        _actor_id: &AccountId,
        token_id: &str,
    ) -> Result<(), MarketplaceError> {
        self.settle_auction_impl(_actor_id, token_id, false)
    }

    pub(crate) fn settle_auction_buynow(
        &mut self,
        actor_id: &AccountId,
        token_id: &str,
    ) -> Result<(), MarketplaceError> {
        self.settle_auction_impl(actor_id, token_id, true)
    }

    fn settle_auction_impl(
        &mut self,
        _actor_id: &AccountId,
        token_id: &str,
        force_settle: bool,
    ) -> Result<(), MarketplaceError> {
        let sale_id = Contract::make_sale_id(&env::current_account_id(), token_id);
        let sale = self
            .sales
            .get(&sale_id)
            .map(|stored| stored.0.clone())
            .ok_or_else(|| MarketplaceError::NotFound("No sale found".into()))?;
        let auction = sale
            .auction
            .as_ref()
            .ok_or_else(|| MarketplaceError::InvalidState("Not an auction listing".into()))?;

        if !force_settle {
            let expires = sale.expires_at.ok_or_else(|| {
                MarketplaceError::InvalidState("Auction has no expiry yet (no bids placed)".into())
            })?;
            if env::block_timestamp() < expires {
                return Err(MarketplaceError::InvalidState(
                    "Auction has not ended yet".into(),
                ));
            }
        }

        let seller_id = sale.owner_id.clone();
        let created_at = self.sale_created_at(&sale_id);
        let winning_bid = auction.highest_bid.0;
        let winner = auction.highest_bidder.clone();
        let reserve_price = auction.reserve_price.0;
        let meets_reserve = winning_bid >= reserve_price && winning_bid > 0;

        // Validate winning settlement before delisting so failure leaves the auction intact.
        let winner_id = if meets_reserve {
            let winner_id = winner.clone().ok_or_else(|| {
                MarketplaceError::InternalError("highest_bid > 0 but no bidder".into())
            })?;
            match self
                .scarces_by_id
                .get(token_id)
                .map(|stored| stored.0.clone())
            {
                Some(token) if !self.auction_token_undeliverable(&token, token_id, &seller_id) => {
                    let (total_fee, _, _, _) = self.calculate_fee_split(
                        winning_bid,
                        self.resolve_token_app_id(token_id, token.app_id.as_deref())
                            .as_deref(),
                    )?;
                    let amount_after_fee = winning_bid.saturating_sub(total_fee);
                    let _ = self.compute_payout(&token, &seller_id, amount_after_fee, Some(10))?;
                    Some(winner_id)
                }
                _ => None,
            }
        } else {
            None
        };

        self.remove_sale(env::current_account_id(), token_id.to_string())?;

        if let Some(winner_id) = winner_id {
            if let Err(err) = self.transfer(
                &seller_id,
                &winner_id,
                token_id,
                None,
                Some("Auction settled on OnSocial Marketplace".to_string()),
            ) {
                self.add_sale(sale);
                if let Some(created_at) = created_at {
                    self.set_sale_created_at(&sale_id, created_at);
                }
                return Err(err);
            }

            let result =
                self.settle_secondary_sale(token_id, winning_bid, &seller_id, &winner_id)?;

            events::emit_auction_settled(
                &winner_id,
                &seller_id,
                token_id,
                winning_bid,
                result.revenue,
                result.app_pool_amount,
                result.app_id.as_deref(),
            );
            self.refund_remaining_token_offers(token_id);
        } else {
            if let Some(bidder) = winner
                && winning_bid > 0
            {
                let _ =
                    Promise::new(bidder.clone()).transfer(NearToken::from_yoctonear(winning_bid));
            }
            let reason = if meets_reserve {
                "token_undeliverable"
            } else {
                "reserve_not_met"
            };
            events::emit_auction_cancelled(&seller_id, token_id, reason);
        }
        Ok(())
    }

    pub(crate) fn cancel_auction(
        &mut self,
        actor_id: &AccountId,
        token_id: &str,
    ) -> Result<(), MarketplaceError> {
        let sale_id = Contract::make_sale_id(&env::current_account_id(), token_id);
        let sale = self
            .sales
            .get(&sale_id)
            .map(|stored| stored.0.clone())
            .ok_or_else(|| MarketplaceError::NotFound("No sale found".into()))?;

        if sale.owner_id != *actor_id {
            return Err(MarketplaceError::Unauthorized(
                "Only the seller can cancel".into(),
            ));
        }
        let auction = sale
            .auction
            .clone()
            .ok_or_else(|| MarketplaceError::InvalidState("Not an auction listing".into()))?;
        let locked = self
            .scarces_by_id
            .get(token_id)
            .map(|token| self.auction_token_undeliverable(token, token_id, &sale.owner_id))
            .unwrap_or(true);
        if auction.bid_count != 0 && !locked {
            return Err(MarketplaceError::InvalidState(
                "Cannot cancel auction with active bids".into(),
            ));
        }

        let refund_bidder = auction.highest_bidder.clone();
        let refund_bid = auction.highest_bid.0;
        self.remove_sale(env::current_account_id(), token_id.to_string())?;
        if auction.bid_count != 0
            && let Some(bidder) = refund_bidder
            && refund_bid > 0
        {
            let _ = Promise::new(bidder).transfer(NearToken::from_yoctonear(refund_bid));
        }
        events::emit_auction_cancelled(actor_id, token_id, "seller_cancelled");
        Ok(())
    }

    pub(crate) fn auction_token_undeliverable(
        &self,
        token: &Scarce,
        token_id: &str,
        seller_id: &AccountId,
    ) -> bool {
        if token.owner_id != *seller_id {
            return true;
        }
        if token.revoked_at.is_some() {
            return true;
        }
        if self.token_door_closed(token, token_id) && !Contract::held_before_door(token) {
            return true;
        }
        self.check_transferable(token, token_id, "auction settle")
            .is_err()
    }

    pub(crate) fn native_auction_has_bids(&self, token_id: &str) -> bool {
        let sale_id = Contract::make_sale_id(&env::current_account_id(), token_id);
        self.sales
            .get(&sale_id)
            .and_then(|sale| sale.auction.as_ref())
            .is_some_and(|auction| auction.bid_count != 0)
    }
}

impl Contract {
    pub(crate) fn place_bid(
        &mut self,
        bidder: &AccountId,
        token_id: String,
        bid: u128,
    ) -> Result<(), MarketplaceError> {
        let sale_id = Contract::make_sale_id(&env::current_account_id(), &token_id);
        let mut sale = self
            .sales
            .get(&sale_id)
            .map(|stored| stored.0.clone())
            .ok_or_else(|| MarketplaceError::NotFound("No sale found".into()))?;
        let mut auction = sale
            .auction
            .clone()
            .ok_or_else(|| MarketplaceError::InvalidState("Not an auction listing".into()))?;

        if bidder == &sale.owner_id {
            return Err(MarketplaceError::InvalidInput(
                "Seller cannot bid on own auction".into(),
            ));
        }

        if sale.expires_at.is_none() {
            let duration = auction.auction_duration_ns.ok_or_else(|| {
                MarketplaceError::InvalidState("Auction has no expiry and no duration".into())
            })?;
            if bid < auction.reserve_price.0 {
                return Err(MarketplaceError::InsufficientDeposit(
                    "First bid must meet the reserve price".into(),
                ));
            }
            sale.expires_at = Some(env::block_timestamp() + duration);
        }

        let expires = sale.expires_at.unwrap();
        if env::block_timestamp() >= expires {
            return Err(MarketplaceError::InvalidState("Auction has ended".into()));
        }

        let min_required = if auction.highest_bid.0 == 0 {
            auction.reserve_price.0.max(auction.min_bid_increment.0)
        } else {
            auction.highest_bid.0 + auction.min_bid_increment.0
        };
        if bid < min_required {
            return Err(MarketplaceError::InsufficientDeposit(format!(
                "Bid too low: minimum {} yoctoNEAR required",
                min_required
            )));
        }

        let prev_bidder = auction.highest_bidder.clone();
        let prev_bid = auction.highest_bid.0;
        if let Some(ref prev) = prev_bidder
            && prev_bid > 0
        {
            let _ = Promise::new(prev.clone()).transfer(NearToken::from_yoctonear(prev_bid));
        }

        auction.highest_bid = U128(bid);
        auction.highest_bidder = Some(bidder.clone());
        auction.bid_count = auction.bid_count.saturating_add(1);

        if auction.anti_snipe_extension_ns > 0 {
            let time_left = expires.saturating_sub(env::block_timestamp());
            if time_left < auction.anti_snipe_extension_ns {
                sale.expires_at = Some(expires.saturating_add(auction.anti_snipe_extension_ns));
            }
        }

        sale.auction = Some(auction.clone());

        let new_expires_at = sale.expires_at;

        self.sales.insert(sale_id, (sale).into());

        events::emit_auction_bid(bidder, &token_id, bid, auction.bid_count, new_expires_at);

        if let Some(bnp) = auction.buy_now_price
            && bid >= bnp.0
        {
            self.settle_auction_buynow(bidder, &token_id)?;
        }
        Ok(())
    }
}
