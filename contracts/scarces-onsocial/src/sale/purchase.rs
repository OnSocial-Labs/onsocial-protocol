use crate::external::*;
use crate::*;
use near_sdk::json_types::U128;

#[near]
impl Contract {
    #[payable]
    #[handle_result]
    pub fn offer(
        &mut self,
        scarce_contract_id: AccountId,
        token_id: String,
        max_len_payout: Option<u32>,
        scarce_transfer_gas_tgas: Option<u64>,
        resolve_purchase_gas_tgas: Option<u64>,
    ) -> Result<Promise, MarketplaceError> {
        let sale_id = Contract::make_sale_id(&scarce_contract_id, &token_id);
        let sale = self
            .sales
            .get(&sale_id)
            .ok_or_else(|| MarketplaceError::NotFound("No sale found".into()))?;

        if let Some(expiration) = sale.expires_at
            && env::block_timestamp() > expiration
        {
            return Err(MarketplaceError::InvalidState("Sale has expired".into()));
        }

        let (contract_id, tok_id, approval_id) = match &sale.sale_type {
            SaleType::External {
                scarce_contract_id,
                token_id,
                approval_id,
            } => (scarce_contract_id.clone(), token_id.clone(), *approval_id),
            SaleType::NativeScarce { .. } => {
                return Err(MarketplaceError::InvalidInput(
                    "Use purchase_native_scarce() for native scarce listings".into(),
                ));
            }
        };

        let buyer_id = env::predecessor_account_id();
        if buyer_id == sale.owner_id {
            return Err(MarketplaceError::InvalidInput(
                "Cannot purchase your own listing".into(),
            ));
        }
        let price = sale.sale_conditions.0;
        let deposit = env::attached_deposit().as_yoctonear();

        if deposit < price {
            return Err(MarketplaceError::InsufficientDeposit(format!(
                "Attached deposit {} is less than price {}",
                deposit, price
            )));
        }

        let owner_id = sale.owner_id.clone();

        let max_payout_recipients = max_len_payout.unwrap_or(10).clamp(10, 20);
        let min_resolve_gas = if max_payout_recipients <= 10 {
            MIN_RESOLVE_PURCHASE_GAS
        } else {
            MAX_RESOLVE_PURCHASE_GAS
        };
        if let Some(tgas) = scarce_transfer_gas_tgas {
            if tgas < MIN_SCARCE_TRANSFER_GAS {
                return Err(MarketplaceError::InvalidInput(format!(
                    "scarce_transfer_gas_tgas is below minimum of {}",
                    MIN_SCARCE_TRANSFER_GAS
                )));
            }
            if tgas > MAX_PURCHASE_GAS_TGAS {
                return Err(MarketplaceError::InvalidInput(
                    "scarce_transfer_gas_tgas exceeds maximum of 300".into(),
                ));
            }
        }
        if let Some(tgas) = resolve_purchase_gas_tgas {
            if tgas < min_resolve_gas {
                return Err(MarketplaceError::InvalidInput(format!(
                    "resolve_purchase_gas_tgas is below minimum of {}",
                    min_resolve_gas
                )));
            }
            if tgas > MAX_PURCHASE_GAS_TGAS {
                return Err(MarketplaceError::InvalidInput(
                    "resolve_purchase_gas_tgas exceeds maximum of 300".into(),
                ));
            }
        }

        // Security boundary: remove sale before XCC; failed resolution refunds buyer.
        let before_remove = self.storage_usage_flushed();
        self.remove_sale(scarce_contract_id.clone(), token_id.clone())?;
        let bytes_freed = before_remove.saturating_sub(self.storage_usage_flushed());
        self.release_storage_waterfall(&owner_id, bytes_freed, None);

        let transfer_gas = scarce_transfer_gas_tgas.unwrap_or(DEFAULT_SCARCE_TRANSFER_GAS);
        let default_resolve_gas = if max_payout_recipients <= 10 {
            DEFAULT_RESOLVE_PURCHASE_GAS
        } else {
            MAX_RESOLVE_PURCHASE_GAS
        };
        let resolve_gas = resolve_purchase_gas_tgas.unwrap_or(default_resolve_gas);
        let (total_fee, _, _, _) = self.calculate_fee_split(price, None)?;
        let payout_balance = price.saturating_sub(total_fee);

        Ok(ext_scarce_contract::ext(contract_id.clone())
            .with_static_gas(Gas::from_tgas(transfer_gas))
            .with_attached_deposit(ONE_YOCTO)
            .nft_transfer_payout(
                buyer_id.clone(),
                tok_id.clone(),
                Some(approval_id),
                Some("Purchased from OnSocial Marketplace".to_string()),
                U128(payout_balance),
                Some(max_payout_recipients),
            )
            .then(
                ext_self::ext(env::current_account_id())
                    .with_static_gas(Gas::from_tgas(resolve_gas))
                    .resolve_purchase(
                        buyer_id,
                        PurchasePayoutContext {
                            price: U128(price),
                            payout_balance: U128(payout_balance),
                            max_len_payout: max_payout_recipients,
                        },
                        U128(deposit),
                        contract_id,
                        tok_id,
                        owner_id,
                    ),
            ))
    }

    #[private]
    pub fn resolve_purchase(
        &mut self,
        buyer_id: AccountId,
        payout_context: PurchasePayoutContext,
        deposit: U128,
        scarce_contract_id: AccountId,
        token_id: String,
        seller_id: AccountId,
    ) -> U128 {
        // Security boundary: callback must not panic after transfer path; failures refund buyer to avoid fund loss.
        let payout_option = match env::promise_result_checked(0, 4096) {
            Ok(value) => {
                if let Ok(payout) = near_sdk::serde_json::from_slice::<Payout>(&value) {
                    if payout.payout.is_empty() {
                        env::log_str(
                            "Warning: empty payout from NFT contract, paying seller directly",
                        );
                        None
                    } else if payout.payout.len() > payout_context.max_len_payout as usize {
                        env::log_str(
                            "Warning: payout exceeds max_len_payout, paying seller directly",
                        );
                        None
                    } else {
                        match Self::payout_total(&payout) {
                            Some(total_payout)
                                if total_payout > payout_context.payout_balance.0 =>
                            {
                                env::log_str(
                                    "Warning: payout exceeds balance, paying seller directly",
                                );
                                None
                            }
                            Some(_) => Some(payout),
                            None => {
                                env::log_str(
                                    "Warning: payout sum overflow, paying seller directly",
                                );
                                None
                            }
                        }
                    }
                } else {
                    env::log_str("Warning: could not parse payout, paying seller directly");
                    None
                }
            }
            Err(_) => {
                events::emit_scarce_purchase_failed(
                    &buyer_id,
                    &seller_id,
                    &scarce_contract_id,
                    &token_id,
                    U128(payout_context.price.0),
                    "scarce_transfer_failed",
                );
                if deposit.0 > 0 {
                    let _ = Promise::new(buyer_id.clone())
                        .transfer(NearToken::from_yoctonear(deposit.0));
                }
                return U128(0);
            }
        };

        let (revenue, app_pool_amount) = self
            .route_fee(payout_context.price.0, None)
            .unwrap_or_else(|err| env::panic_str(&err.to_string()));
        let amount_after_fee = payout_context.payout_balance.0;

        if let Some(payout) = payout_option {
            for (recipient_id, amount) in payout.payout.iter() {
                if recipient_id != &seller_id && amount.0 > 0 {
                    events::emit_royalty_paid(&events::RoyaltyPaid {
                        recipient_id,
                        buyer_id: &buyer_id,
                        seller_id: &seller_id,
                        scarce_contract_id: &scarce_contract_id,
                        token_id: &token_id,
                        sale_price: U128(payout_context.price.0),
                        amount: *amount,
                    });
                }
            }
            self.distribute_payout(&payout, amount_after_fee, &seller_id);
        } else if amount_after_fee > 0 {
            let _ = Promise::new(seller_id.clone())
                .transfer(NearToken::from_yoctonear(amount_after_fee));
        }

        events::emit_scarce_purchase(&events::ScarcePurchase {
            buyer_id: &buyer_id,
            seller_id: &seller_id,
            scarce_contract_id: &scarce_contract_id,
            token_id: &token_id,
            price: U128(payout_context.price.0),
            marketplace_fee: revenue,
            app_pool_amount,
            app_id: None,
            usd_e6: None,
        });

        crate::fees::refund_excess(&buyer_id, deposit.0, payout_context.price.0);

        U128(payout_context.price.0)
    }
}

impl Contract {
    /// Native fixed-price purchase. `deposit` is taken from `pending_attached_balance`
    /// by the dispatcher; unused funds (full deposit on failure, overpay on success)
    /// are always returned there for `execute` finalization.
    pub(crate) fn purchase_native_scarce(
        &mut self,
        buyer_id: &AccountId,
        token_id: String,
        deposit: u128,
    ) -> Result<(), MarketplaceError> {
        match self.try_purchase_native_scarce(buyer_id, token_id, deposit) {
            Ok(price) => {
                self.pending_attached_balance += deposit.saturating_sub(price);
                Ok(())
            }
            Err(err) => {
                self.pending_attached_balance += deposit;
                Err(err)
            }
        }
    }

    fn try_purchase_native_scarce(
        &mut self,
        buyer_id: &AccountId,
        token_id: String,
        deposit: u128,
    ) -> Result<u128, MarketplaceError> {
        let sale_id = Contract::make_sale_id(&env::current_account_id(), &token_id);
        let sale = self
            .sales
            .get(&sale_id)
            .map(|stored| stored.0.clone())
            .ok_or_else(|| MarketplaceError::NotFound("No sale found".into()))?;

        match &sale.sale_type {
            SaleType::NativeScarce { .. } => {}
            _ => {
                return Err(MarketplaceError::InvalidInput(
                    "This is not a native scarce listing — use offer() for externals".into(),
                ));
            }
        }

        if sale.auction.is_some() {
            return Err(MarketplaceError::InvalidInput(
                "This is an auction listing — use place_bid() to bid or wait for settlement".into(),
            ));
        }

        if let Some(expiration) = sale.expires_at
            && env::block_timestamp() > expiration
        {
            return Err(MarketplaceError::InvalidState("Sale has expired".into()));
        }

        let price = if let Some(unit) = self.dollar_unit_override {
            unit
        } else if self.dollar_price(DOLLAR_SCOPE_SALE, &token_id).is_some() {
            return Err(MarketplaceError::InvalidState(
                "This listing is priced in dollars".into(),
            ));
        } else {
            sale.sale_conditions.0
        };

        if deposit < price {
            return Err(MarketplaceError::InsufficientDeposit(format!(
                "Insufficient payment: required {}, got {}",
                price, deposit
            )));
        }
        if buyer_id == &sale.owner_id {
            return Err(MarketplaceError::InvalidInput(
                "Cannot purchase your own listing".into(),
            ));
        }

        let seller_id = sale.owner_id.clone();
        let created_at = self.sale_created_at(&sale_id);

        // Validate token state before delisting so failure leaves the listing intact
        // and deposit restore (in the caller) cannot strand buyer funds.
        let token = self
            .scarces_by_id
            .get(&token_id)
            .ok_or_else(|| MarketplaceError::NotFound("Token no longer exists".into()))?
            .clone();

        if token.owner_id != seller_id {
            return Err(MarketplaceError::InvalidState(
                "Token ownership changed — sale is stale".into(),
            ));
        }
        if token.revoked_at.is_some() {
            return Err(MarketplaceError::InvalidState(
                "Cannot purchase a revoked token".into(),
            ));
        }
        if self.token_door_closed(&token, &token_id) && !Contract::held_before_door(&token) {
            return Err(MarketplaceError::InvalidState(
                "Cannot purchase an expired token".into(),
            ));
        }
        self.check_transferable(&token, &token_id, "purchase")?;

        // Preflight payout so settlement cannot fail after the token has moved.
        let (total_fee, _, _, _) = self.calculate_fee_split(
            price,
            self.resolve_token_app_id(&token_id, token.app_id.as_deref())
                .as_deref(),
        )?;
        let amount_after_fee = price.saturating_sub(total_fee);
        let _ = self.compute_payout(&token, &seller_id, amount_after_fee, Some(10))?;

        let listing_app_id = self.resolve_token_app_id(&token_id, token.app_id.as_deref());

        // Security boundary: remove listing before transfer side effects.
        let before_remove = self.storage_usage_flushed();
        self.remove_sale(env::current_account_id(), token_id.clone())?;
        let bytes_freed = before_remove.saturating_sub(self.storage_usage_flushed());

        if let Err(err) = self.transfer(
            &seller_id,
            buyer_id,
            &token_id,
            None,
            Some("Purchased on OnSocial Marketplace".to_string()),
        ) {
            // Defense in depth: restore listing if transfer fails after remove_sale.
            self.add_sale(sale);
            if let Some(created_at) = created_at {
                self.set_sale_created_at(&sale_id, created_at);
            }
            return Err(err);
        }

        let result = match self.settle_secondary_sale(&token_id, price, &seller_id, buyer_id) {
            Ok(result) => result,
            Err(err) => {
                // Token already transferred; deposit restore still happens in the caller.
                // Preflight above makes this path unexpected.
                env::log_str(&format!(
                    "WARN: settle_secondary_sale failed after transfer for {token_id}: {err}"
                ));
                return Err(err);
            }
        };

        self.release_storage_waterfall(&seller_id, bytes_freed, listing_app_id.as_deref());
        let dollar_sticker = self.dollar_price(DOLLAR_SCOPE_SALE, &token_id);
        if self.dollar_unit_override.is_some() {
            self.clear_dollar(DOLLAR_SCOPE_SALE, &token_id, &seller_id);
        }
        self.refund_remaining_token_offers(&token_id);

        let current_contract = env::current_account_id();
        events::emit_scarce_purchase(&events::ScarcePurchase {
            buyer_id,
            seller_id: &seller_id,
            scarce_contract_id: &current_contract,
            token_id: &token_id,
            price: U128(price),
            marketplace_fee: result.revenue,
            app_pool_amount: result.app_pool_amount,
            app_id: result.app_id.as_deref(),
            usd_e6: dollar_sticker.map(|d| d.usd_e6.0),
        });
        Ok(price)
    }
}

#[near]
impl Contract {
    #[private]
    pub fn resolve_sale_with_metadata(
        &self,
        scarce_contract_id: AccountId,
        token_id: String,
    ) -> Option<crate::external::SaleWithMetadata> {
        let sale_id = Contract::make_sale_id(&scarce_contract_id, &token_id);
        let sale = self.sales.get(&sale_id).map(|stored| stored.0.clone())?;

        // Cross-contract assumption: oversized callback payload is logged and treated as missing metadata.
        let scarce_token = match env::promise_result_checked(0, MAX_METADATA_LEN) {
            Ok(value) => near_sdk::serde_json::from_slice::<Option<crate::external::Token>>(&value)
                .ok()
                .flatten(),
            Err(near_sdk::PromiseError::TooLong(len)) => {
                env::log_str(&format!("ERR_NFT_TOKEN_RESULT_TOO_LONG: {} bytes", len));
                None
            }
            Err(_) => None,
        };

        Some(crate::external::SaleWithMetadata { sale, scarce_token })
    }
}
