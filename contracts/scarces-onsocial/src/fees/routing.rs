use super::PrimarySaleResult;
use crate::*;

impl Contract {
    // Token accounting guarantee: storage charges are settled via storage waterfall, not deducted from sale price.
    pub(crate) fn route_primary_sale(
        &mut self,
        price: u128,
        bytes_used: u64,
        creator_id: &AccountId,
        payer_id: &AccountId,
        app_id: Option<&str>,
        commission_bps: Option<u16>,
    ) -> Result<PrimarySaleResult, MarketplaceError> {
        self.charge_storage_waterfall(payer_id, bytes_used, app_id)?;

        if price > 0 {
            let (rev, app_amt) = self.route_fee(price, app_id)?;

            let app_commission = self.calculate_app_commission(price, app_id, commission_bps)?;
            if app_commission > 0
                && let Some(aid) = app_id
                && let Some(pool) = self.app_pools.get(aid)
            {
                let _ = Promise::new(pool.owner_id.clone())
                    .transfer(NearToken::from_yoctonear(app_commission));
            }

            let total_deductions = rev + app_amt + app_commission;
            let creator_payment = price.saturating_sub(total_deductions);
            if creator_payment > 0 {
                let _ = Promise::new(creator_id.clone())
                    .transfer(NearToken::from_yoctonear(creator_payment));
            } else {
                env::log_str(&format!(
                    "WARN: creator '{}' payment is 0 (price={}, fees={}, app_commission={})",
                    creator_id,
                    price,
                    rev + app_amt,
                    app_commission
                ));
            }

            Ok(PrimarySaleResult {
                revenue: rev,
                app_pool_amount: app_amt,
                app_commission,
                creator_payment,
                app_id: app_id.map(|s| s.to_string()),
            })
        } else {
            Ok(PrimarySaleResult {
                revenue: 0,
                app_pool_amount: 0,
                app_commission: 0,
                creator_payment: 0,
                app_id: app_id.map(|s| s.to_string()),
            })
        }
    }

    // Cross-function assumption: caller validates sale eligibility (including expiry) before settlement.
    pub(crate) fn settle_secondary_sale(
        &mut self,
        token_id: &str,
        sale_price: u128,
        seller_id: &AccountId,
        buyer_id: &AccountId,
    ) -> Result<PrimarySaleResult, MarketplaceError> {
        let token_clone = self
            .scarces_by_id
            .get(token_id)
            .map(|stored| stored.0.clone());
        let app_id = self.resolve_token_app_id(
            token_id,
            token_clone.as_ref().and_then(|t| t.app_id.as_deref()),
        );

        let (total_fee, _, _, _) = self.calculate_fee_split(sale_price, app_id.as_deref())?;
        let (revenue, app_pool_amount) = self.route_fee(sale_price, app_id.as_deref())?;
        let amount_after_fee = sale_price.saturating_sub(total_fee);

        if let Some(ref token) = token_clone {
            let royalty_shares = Self::royalty_amounts(token, amount_after_fee)?;
            let current_contract = env::current_account_id();
            for (recipient_id, amount) in &royalty_shares {
                events::emit_royalty_paid(&events::RoyaltyPaid {
                    recipient_id,
                    buyer_id,
                    seller_id,
                    scarce_contract_id: &current_contract,
                    token_id,
                    sale_price: U128(sale_price),
                    amount: U128(*amount),
                });
            }

            let payout = self.compute_payout(token, seller_id, amount_after_fee, Some(10))?;
            self.distribute_payout(&payout, amount_after_fee, seller_id);
        } else if amount_after_fee > 0 {
            let _ = Promise::new(seller_id.clone())
                .transfer(NearToken::from_yoctonear(amount_after_fee));
        }

        Ok(PrimarySaleResult {
            revenue,
            app_pool_amount,
            app_commission: 0,
            creator_payment: 0,
            app_id,
        })
    }

    pub(crate) fn bps_amount(price: u128, bps: u16) -> Result<u128, MarketplaceError> {
        price
            .checked_mul(bps as u128)
            .and_then(|scaled| scaled.checked_div(BASIS_POINTS as u128))
            .ok_or_else(|| MarketplaceError::InvalidInput("Fee calculation overflow".into()))
    }

    pub(crate) fn calculate_fee_split(
        &self,
        price: u128,
        app_id: Option<&str>,
    ) -> Result<(u128, u128, u128, u128), MarketplaceError> {
        let total_fee = Self::bps_amount(price, self.fee_config.total_fee_bps)?;

        if let Some(app) = app_id
            && self.app_pools.contains_key(app)
        {
            let app_amount = Self::bps_amount(price, self.fee_config.app_pool_fee_bps)?;
            let revenue = total_fee.saturating_sub(app_amount);
            return Ok((total_fee, app_amount, 0, revenue));
        }

        let platform_amount = Self::bps_amount(price, self.fee_config.platform_storage_fee_bps)?;
        let revenue = total_fee.saturating_sub(platform_amount);
        Ok((total_fee, 0, platform_amount, revenue))
    }

    // Token accounting guarantee: if app pool is unavailable at settlement, its fee share is redirected to platform storage.
    pub(crate) fn route_fee(
        &mut self,
        price: u128,
        app_id: Option<&str>,
    ) -> Result<(u128, u128), MarketplaceError> {
        let (_, app_amount, platform_amount, revenue) = self.calculate_fee_split(price, app_id)?;

        if app_amount > 0
            && let Some(app) = app_id
        {
            if let Some(mut pool) = self.app_pools.remove(app).map(|stored| stored.0) {
                pool.balance.0 = pool.balance.0.saturating_add(app_amount);
                self.app_pools.insert(app.to_string(), (pool).into());
            } else {
                env::log_str(&format!(
                    "WARN: app pool '{}' missing during route_fee; {} yN → platform pool",
                    app, app_amount
                ));
                self.platform_storage_balance =
                    self.platform_storage_balance.saturating_add(app_amount);
            }
        }

        if platform_amount > 0 {
            self.platform_storage_balance = self
                .platform_storage_balance
                .saturating_add(platform_amount);
        }

        if revenue > 0 {
            self.transfer_marketplace_revenue(revenue);
        }

        Ok((revenue, app_amount))
    }

    /// Pay marketplace revenue to `fee_recipient`, splitting 50/50 when a
    /// secondary recipient is configured (odd yocto stays with primary).
    pub(crate) fn transfer_marketplace_revenue(&self, revenue: u128) {
        if revenue == 0 {
            return;
        }
        if let Some(ref secondary) = self.fee_recipient_secondary {
            let half = revenue / 2;
            let primary_share = revenue.saturating_sub(half);
            if primary_share > 0 {
                let _ = Promise::new(self.fee_recipient.clone())
                    .transfer(NearToken::from_yoctonear(primary_share));
            }
            if half > 0 {
                let _ = Promise::new(secondary.clone()).transfer(NearToken::from_yoctonear(half));
            }
        } else {
            let _ = Promise::new(self.fee_recipient.clone())
                .transfer(NearToken::from_yoctonear(revenue));
        }
    }

    pub(crate) fn calculate_app_commission(
        &self,
        price: u128,
        app_id: Option<&str>,
        snapshot_bps: Option<u16>,
    ) -> Result<u128, MarketplaceError> {
        let bps = match snapshot_bps {
            Some(v) if v != u16::MAX => v,
            _ => {
                if let Some(app) = app_id {
                    if let Some(pool) = self.app_pools.get(app) {
                        pool.primary_sale_bps
                    } else {
                        return Ok(0);
                    }
                } else {
                    return Ok(0);
                }
            }
        };
        if bps > 0 {
            Self::bps_amount(price, bps)
        } else {
            Ok(0)
        }
    }

    // Token accounting guarantee: unallocated payout remainder is sent to fee recipient; zero-total payout falls back to seller.
    pub(crate) fn distribute_payout(
        &self,
        payout: &Payout,
        amount_after_fee: u128,
        fallback_recipient: &AccountId,
    ) {
        let Some(total_payout) = Self::payout_total(payout) else {
            if amount_after_fee > 0 {
                let _ = Promise::new(fallback_recipient.clone())
                    .transfer(NearToken::from_yoctonear(amount_after_fee));
            }
            return;
        };
        if total_payout > amount_after_fee {
            if amount_after_fee > 0 {
                let _ = Promise::new(fallback_recipient.clone())
                    .transfer(NearToken::from_yoctonear(amount_after_fee));
            }
            return;
        }
        if total_payout > 0 {
            let mut actual_distributed: u128 = 0;
            for (receiver, amount) in payout.payout.iter() {
                if amount.0 > 0 {
                    let _ = Promise::new(receiver.clone())
                        .transfer(NearToken::from_yoctonear(amount.0));
                    actual_distributed += amount.0;
                }
            }
            let remaining = amount_after_fee.saturating_sub(actual_distributed);
            if remaining > 0 {
                self.transfer_marketplace_revenue(remaining);
            }
        } else if amount_after_fee > 0 {
            let _ = Promise::new(fallback_recipient.clone())
                .transfer(NearToken::from_yoctonear(amount_after_fee));
        }
    }
}
