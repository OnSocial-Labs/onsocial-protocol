use crate::*;

#[near(serializers = [json])]
pub struct ContractInfo {
    pub owner: AccountId,
    pub version: String,
    pub fee_recipient: AccountId,
    pub fee_recipient_secondary: Option<AccountId>,
    pub fee_config: FeeConfig,
    pub approved_nft_contracts: Vec<AccountId>,
    pub wnear_account_id: Option<AccountId>,
    pub platform_storage_balance: U128,
}

#[near]
impl Contract {
    #[init]
    #[payable]
    pub fn new(
        owner_id: AccountId,
        contract_metadata: Option<external::ScarceContractMetadata>,
    ) -> Self {
        let deposit = env::attached_deposit().as_yoctonear();
        assert!(
            deposit >= PLATFORM_STORAGE_MIN_RESERVE,
            "Init requires at least {} yoctoNEAR ({} NEAR) to seed the platform storage pool",
            PLATFORM_STORAGE_MIN_RESERVE,
            PLATFORM_STORAGE_MIN_RESERVE / 1_000_000_000_000_000_000_000_000,
        );
        let contract_metadata =
            crate::validation::normalize_contract_metadata(contract_metadata.unwrap_or_default())
                .unwrap_or_else(|err| env::panic_str(&err.to_string()));
        Self {
            version: env!("CARGO_PKG_VERSION").to_string(),
            fee_recipient: owner_id.clone(),
            owner_id,
            sales: IterableMap::new(StorageKey::Sales),
            by_owner_id: LookupMap::new(StorageKey::ByOwnerId),
            by_scarce_contract_id: LookupMap::new(StorageKey::ByScarceContractId),
            scarces_per_owner: LookupMap::new(StorageKey::ScarcesPerOwner),
            scarces_by_id: IterableMap::new(StorageKey::ScarcesById),
            next_approval_id: 0,
            next_token_id: 0,
            collections: IterableMap::new(StorageKey::Collections),
            collections_by_creator: LookupMap::new(StorageKey::CollectionsByCreator),
            fee_config: FeeConfig::default(),
            app_pools: LookupMap::new(StorageKey::AppPools),
            app_pool_ids: IterableSet::new(StorageKey::AppPoolIds),
            app_user_usage: LookupMap::new(StorageKey::AppUserUsage),
            app_creators: LookupMap::new(StorageKey::AppCreators),
            app_creator_collection_counts: LookupMap::new(StorageKey::AppCreatorCounts),
            app_owners: LookupMap::new(StorageKey::AppOwners),
            app_owner_token_counts: LookupMap::new(StorageKey::AppOwnerCounts),
            platform_storage_balance: deposit,
            user_storage: LookupMap::new(StorageKey::UserStorage),
            collection_mint_counts: LookupMap::new(StorageKey::CollectionMintCounts),
            collection_allowlist: LookupMap::new(StorageKey::CollectionAllowlist),
            offers: IterableMap::new(StorageKey::Offers),
            collection_offers: IterableMap::new(StorageKey::CollectionOffers),
            lazy_listings: IterableMap::new(StorageKey::LazyListings),
            contract_metadata,
            approved_nft_contracts: IterableSet::new(StorageKey::ApprovedNftContracts),
            wnear_account_id: None,
            fee_recipient_secondary: None,
            publish_requests: LookupMap::new(StorageKey::PublishRequests),
            publish_request_accounts: LookupMap::new(StorageKey::PublishRequestAccounts),
            pending_attached_balance: 0,
            dollar_unit_override: None,
            state_version: crate::stored_codec::STATE_VERSION,
            offer_index_ready: true,
        }
    }

    #[payable]
    #[handle_result]
    pub fn transfer_ownership(&mut self, new_owner: AccountId) -> Result<(), MarketplaceError> {
        crate::guards::check_one_yocto()?;
        self.check_contract_owner(&env::predecessor_account_id())?;
        if new_owner == self.owner_id {
            return Err(MarketplaceError::InvalidInput(
                "New owner must differ from current owner".to_string(),
            ));
        }
        let old_owner = self.owner_id.clone();
        self.owner_id = new_owner;
        events::emit_owner_transferred(&old_owner, &self.owner_id);
        Ok(())
    }

    #[payable]
    #[handle_result]
    pub fn set_fee_recipient(&mut self, fee_recipient: AccountId) -> Result<(), MarketplaceError> {
        crate::guards::check_one_yocto()?;
        self.check_contract_owner(&env::predecessor_account_id())?;
        let old_recipient = self.fee_recipient.clone();
        self.fee_recipient = fee_recipient;
        events::emit_fee_recipient_changed(&self.owner_id, &old_recipient, &self.fee_recipient);
        Ok(())
    }

    /// Set or clear the secondary marketplace revenue recipient.
    /// When set, revenue transfers split 50/50 with `fee_recipient`.
    #[payable]
    #[handle_result]
    pub fn set_fee_recipient_secondary(
        &mut self,
        fee_recipient_secondary: Option<AccountId>,
    ) -> Result<(), MarketplaceError> {
        crate::guards::check_one_yocto()?;
        self.check_contract_owner(&env::predecessor_account_id())?;
        if let Some(ref secondary) = fee_recipient_secondary
            && secondary == &self.fee_recipient
        {
            return Err(MarketplaceError::InvalidInput(
                "Secondary fee recipient must differ from primary".to_string(),
            ));
        }
        let old = self.fee_recipient_secondary.clone();
        self.fee_recipient_secondary = fee_recipient_secondary;
        events::emit_fee_recipient_secondary_changed(
            &self.owner_id,
            old.as_ref(),
            self.fee_recipient_secondary.as_ref(),
        );
        Ok(())
    }

    #[payable]
    #[handle_result]
    pub fn set_wnear_account(
        &mut self,
        wnear_account_id: Option<AccountId>,
    ) -> Result<(), MarketplaceError> {
        crate::guards::check_one_yocto()?;
        self.check_contract_owner(&env::predecessor_account_id())?;
        self.wnear_account_id = wnear_account_id.clone();
        events::emit_wnear_account_set(&self.owner_id, self.wnear_account_id.as_ref());
        Ok(())
    }

    #[payable]
    #[handle_result]
    pub fn set_contract_metadata(
        &mut self,
        name: Option<String>,
        symbol: Option<String>,
        icon: Option<Option<String>>,
        base_uri: Option<Option<String>>,
        reference: Option<Option<String>>,
        reference_hash: Option<Option<near_sdk::json_types::Base64VecU8>>,
    ) -> Result<(), MarketplaceError> {
        crate::guards::check_one_yocto()?;
        self.check_contract_owner(&env::predecessor_account_id())?;
        let mut metadata = self.contract_metadata.clone();
        if let Some(n) = name {
            metadata.name = n;
        }
        if let Some(s) = symbol {
            metadata.symbol = s;
        }
        if let Some(v) = icon {
            metadata.icon = v;
        }
        if let Some(v) = base_uri {
            metadata.base_uri = v;
        }
        if let Some(v) = reference {
            metadata.reference = v;
        }
        if let Some(v) = reference_hash {
            metadata.reference_hash = v;
        }
        crate::validation::validate_contract_metadata(&metadata)?;
        self.contract_metadata = metadata;
        events::emit_contract_metadata_updated(
            &self.owner_id,
            &self.contract_metadata.name,
            &self.contract_metadata.symbol,
            self.contract_metadata.icon.as_deref(),
            self.contract_metadata.base_uri.as_deref(),
            self.contract_metadata.reference.as_deref(),
        );
        Ok(())
    }

    #[payable]
    #[handle_result]
    pub fn add_approved_nft_contract(
        &mut self,
        nft_contract_id: AccountId,
    ) -> Result<(), MarketplaceError> {
        crate::guards::check_one_yocto()?;
        self.check_contract_owner(&env::predecessor_account_id())?;
        self.approved_nft_contracts.insert(nft_contract_id.clone());
        events::emit_approved_nft_contract_added(&self.owner_id, &nft_contract_id);
        Ok(())
    }

    #[payable]
    #[handle_result]
    pub fn remove_approved_nft_contract(
        &mut self,
        nft_contract_id: AccountId,
    ) -> Result<(), MarketplaceError> {
        crate::guards::check_one_yocto()?;
        self.check_contract_owner(&env::predecessor_account_id())?;
        self.approved_nft_contracts.remove(&nft_contract_id);
        events::emit_approved_nft_contract_removed(&self.owner_id, &nft_contract_id);
        Ok(())
    }
    #[payable]
    #[handle_result]
    pub fn update_fee_config(&mut self, update: FeeConfigUpdate) -> Result<(), MarketplaceError> {
        crate::guards::check_one_yocto()?;
        self.check_contract_owner(&env::predecessor_account_id())?;
        self.fee_config.validate_patch(&update)?;
        self.fee_config.apply_patch(&update);
        events::emit_fee_config_updated(
            &self.owner_id,
            self.fee_config.total_fee_bps,
            self.fee_config.app_pool_fee_bps,
            self.fee_config.platform_storage_fee_bps,
        );
        Ok(())
    }
    #[payable]
    #[handle_result]
    pub fn fund_platform_storage(&mut self) -> Result<(), MarketplaceError> {
        self.check_contract_owner(&env::predecessor_account_id())?;
        let deposit = env::attached_deposit().as_yoctonear();
        if deposit == 0 {
            return Err(MarketplaceError::InsufficientDeposit(
                "Must attach NEAR to fund platform storage".into(),
            ));
        }
        self.platform_storage_balance = self.platform_storage_balance.saturating_add(deposit);
        events::emit_platform_storage_funded(
            &self.owner_id,
            deposit,
            self.platform_storage_balance,
        );
        Ok(())
    }

    pub fn get_contract_info(&self) -> ContractInfo {
        ContractInfo {
            owner: self.owner_id.clone(),
            version: self.version.clone(),
            fee_recipient: self.fee_recipient.clone(),
            fee_recipient_secondary: self.fee_recipient_secondary.clone(),
            fee_config: self.fee_config.clone(),
            approved_nft_contracts: self.approved_nft_contracts.iter().cloned().collect(),
            wnear_account_id: self.wnear_account_id.clone(),
            platform_storage_balance: U128(self.platform_storage_balance),
        }
    }
}
