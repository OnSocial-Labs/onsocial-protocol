use crate::errors::SocialError;
use crate::state::models::{DataEntry, SocialPlatform};

#[derive(Clone, Copy)]
enum KeyIndexCharge {
    Skip,
    Insert,
    Remove,
}

impl SocialPlatform {
    /// Soft-deleted entries are returned; filtering happens at higher layers.
    pub fn get_entry(&self, full_path: &str) -> Option<DataEntry> {
        let key = self.resolve_storage_key(full_path)?;

        self.read_data_entry_raw(&key)
    }

    pub fn insert_entry(
        &mut self,
        full_path: &str,
        entry: DataEntry,
    ) -> Result<Option<DataEntry>, SocialError> {
        Ok(self.insert_entry_with_fallback(full_path, entry, None)?.0)
    }

    pub(crate) fn insert_indexed_entry_with_fallback(
        &mut self,
        full_path: &str,
        entry: DataEntry,
        attached_balance: Option<&mut u128>,
    ) -> Result<(Option<DataEntry>, Option<super::SponsorOutcome>), SocialError> {
        self.insert_entry_charging(full_path, entry, attached_balance, KeyIndexCharge::Insert)
    }

    /// Soft-delete a key and drop it from `key_index` inside the same storage window.
    pub(crate) fn soft_delete_indexed_entry(
        &mut self,
        key: &str,
        entry: DataEntry,
    ) -> Result<bool, SocialError> {
        if matches!(entry.value, crate::state::models::DataValue::Deleted(_)) {
            return Ok(false);
        }

        let mut updated_entry = entry;
        let deleted_at = near_sdk::env::block_height();
        updated_entry.value = crate::state::models::DataValue::Deleted(deleted_at);
        updated_entry.block_height = deleted_at;
        self.insert_entry_charging(key, updated_entry, None, KeyIndexCharge::Remove)?;
        Ok(true)
    }

    /// Hard-delete a key: remove the record, drop it from `key_index`, and refund storage.
    pub(crate) fn hard_delete_indexed_entry(
        &mut self,
        full_path: &str,
        entry: DataEntry,
    ) -> Result<bool, SocialError> {
        let _ = entry;
        let key = self
            .resolve_storage_key(full_path)
            .ok_or_else(|| SocialError::InvalidInput("Invalid path format".to_string()))?;
        if self.read_data_entry_raw(&key).is_none() {
            return Ok(false);
        }

        let account_id = self.resolve_payer_account(full_path)?;
        self.flush_accounting_maps();
        let mut storage = self.user_storage_get(&account_id).unwrap_or_default();

        storage.storage_tracker.start_tracking();
        self.remove_data_entry_raw(&key);
        self.key_index_remove(full_path);
        self.persist_user_storage(account_id.clone(), &storage);
        storage.storage_tracker.stop_tracking();

        let delta = storage.storage_tracker.delta();
        if delta < 0 {
            storage.used_bytes = storage
                .used_bytes
                .saturating_sub(delta.unsigned_abs() as u64);
            self.deallocate_storage_to_pools(
                &mut storage,
                full_path,
                &account_id,
                delta.unsigned_abs() as u64,
            );
        }
        storage.storage_tracker.reset();
        self.persist_user_storage(account_id, &storage);
        Ok(true)
    }

    /// Storage payment priority:
    /// 1. Platform Pool (rate-limited free tier)
    /// 2. Group Pool (path-driven for group content)
    /// 3. Personal Sponsor (shared_storage allocation)
    /// 4. Personal Balance
    /// 5. Attached Deposit (final fallback if provided)
    pub fn insert_entry_with_fallback(
        &mut self,
        full_path: &str,
        entry: DataEntry,
        attached_balance: Option<&mut u128>,
    ) -> Result<(Option<DataEntry>, Option<super::SponsorOutcome>), SocialError> {
        self.insert_entry_charging(full_path, entry, attached_balance, KeyIndexCharge::Skip)
    }

    fn insert_entry_charging(
        &mut self,
        full_path: &str,
        entry: DataEntry,
        mut attached_balance: Option<&mut u128>,
        key_index: KeyIndexCharge,
    ) -> Result<(Option<DataEntry>, Option<super::SponsorOutcome>), SocialError> {
        let key = self
            .resolve_storage_key(full_path)
            .ok_or_else(|| SocialError::InvalidInput("Invalid path format".to_string()))?;

        let existing_entry = self.read_data_entry_raw(&key);

        let account_id = self.resolve_payer_account(full_path)?;
        // Persist earlier buffered writes so they are not billed to this payer.
        self.flush_accounting_maps();
        let mut storage = self.user_storage_get(&account_id).unwrap_or_default();

        storage.storage_tracker.start_tracking();
        self.write_data_entry_raw(&key, &entry);
        match key_index {
            KeyIndexCharge::Insert => {
                self.key_index_insert(full_path, near_sdk::env::block_height());
            }
            KeyIndexCharge::Remove => {
                self.key_index_remove(full_path);
            }
            KeyIndexCharge::Skip => {}
        }
        self.persist_user_storage(account_id.clone(), &storage);
        storage.storage_tracker.stop_tracking();

        let delta = storage.storage_tracker.delta();

        let mut sponsor_outcome: Option<super::SponsorOutcome> = None;
        match delta.cmp(&0) {
            std::cmp::Ordering::Greater => {
                storage.used_bytes = storage.used_bytes.saturating_add(delta as u64);
                sponsor_outcome = self.allocate_storage_from_pools(
                    &mut storage,
                    full_path,
                    &account_id,
                    delta as u64,
                );
            }
            std::cmp::Ordering::Less => {
                storage.used_bytes = storage
                    .used_bytes
                    .saturating_sub(delta.unsigned_abs() as u64);
                self.deallocate_storage_to_pools(
                    &mut storage,
                    full_path,
                    &account_id,
                    delta.unsigned_abs() as u64,
                );
            }
            std::cmp::Ordering::Equal => {}
        }

        storage.storage_tracker.reset();

        self.ensure_storage_covered(&mut storage, &mut attached_balance)?;

        self.persist_user_storage(account_id, &storage);
        Ok((existing_entry, sponsor_outcome))
    }

    pub(crate) fn read_grant_quota(&self, grant_key: &str) -> Option<(u64, u64)> {
        let raw = self.storage_get_string(&Self::grant_quota_key(grant_key))?;
        let (cap_str, used_str) = raw.split_once(':')?;
        Some((cap_str.parse().ok()?, used_str.parse().ok()?))
    }

    pub(crate) fn write_grant_quota(
        &mut self,
        grant_key: &str,
        cap: u64,
        used: u64,
        attached_balance: Option<&mut u128>,
    ) -> Result<(), SocialError> {
        let key = Self::grant_quota_key(grant_key);
        self.storage_write_string(&key, &format!("{cap}:{used}"), attached_balance)
    }

    pub(crate) fn clear_grant_quota(&mut self, grant_key: &str) -> Result<(), SocialError> {
        let key = Self::grant_quota_key(grant_key);
        if let Some(entry) = self.get_entry(&key) {
            self.hard_delete_indexed_entry(&key, entry)?;
        }
        Ok(())
    }

    /// Debit the verified app key quota for a `KeyGate::App` write.
    /// The caller's account grant is never consulted.
    pub(crate) fn debit_app_grant_byte_allowance(
        &mut self,
        owner: &str,
        app_pk: &near_sdk::PublicKey,
        path: &str,
        bytes: u64,
        attached_balance: Option<&mut u128>,
    ) -> Result<(), SocialError> {
        if bytes == 0 {
            return Ok(());
        }
        if let Some(grant_key) = self.find_key_grant_quota_key(owner, app_pk, path) {
            return self.debit_quota_key(&grant_key, bytes, attached_balance);
        }
        Ok(())
    }

    /// Debit the most specific matching grant quota for a delegated write.
    pub(crate) fn debit_grant_byte_allowance(
        &mut self,
        owner: &str,
        actor_id: &str,
        actor_pk: &near_sdk::PublicKey,
        path: &str,
        bytes: u64,
        attached_balance: Option<&mut u128>,
    ) -> Result<(), SocialError> {
        if bytes == 0 {
            return Ok(());
        }

        if let Some(grant_key) = self.find_account_grant_quota_key(owner, actor_id, path) {
            return self.debit_quota_key(&grant_key, bytes, attached_balance);
        }

        let key_grant_allowed = near_sdk::env::predecessor_account_id()
            == near_sdk::env::signer_account_id()
            || actor_id == owner;
        if key_grant_allowed
            && let Some(grant_key) = self.find_key_grant_quota_key(owner, actor_pk, path)
        {
            return self.debit_quota_key(&grant_key, bytes, attached_balance);
        }

        Ok(())
    }

    fn debit_quota_key(
        &mut self,
        grant_key: &str,
        bytes: u64,
        attached_balance: Option<&mut u128>,
    ) -> Result<(), SocialError> {
        let Some((cap, used)) = self.read_grant_quota(grant_key) else {
            return Ok(());
        };
        let next = used.saturating_add(bytes);
        if next > cap {
            return Err(crate::invalid_input!("Grant byte cap exhausted"));
        }
        self.write_grant_quota(grant_key, cap, next, attached_balance)
    }

    fn grant_entry_is_live(&self, grant_key: &str) -> bool {
        let Some(value) = self.storage_get_string(grant_key) else {
            return false;
        };
        let Some((_, expires_at)) =
            crate::domain::groups::permissions::kv::types::parse_permission_value(&value)
        else {
            return false;
        };
        expires_at == 0 || expires_at > near_sdk::env::block_timestamp()
    }

    fn find_account_grant_quota_key(
        &self,
        owner: &str,
        grantee: &str,
        path: &str,
    ) -> Option<String> {
        let mut current = path.to_string();
        loop {
            let key = crate::domain::groups::permissions::kv::keys::build_permission_key(
                owner, grantee, &current,
            );
            if self.grant_entry_is_live(&key) && self.read_grant_quota(&key).is_some() {
                return Some(key);
            }
            let slash = format!("{}/", current.trim_end_matches('/'));
            let slash_key = crate::domain::groups::permissions::kv::keys::build_permission_key(
                owner, grantee, &slash,
            );
            if self.grant_entry_is_live(&slash_key) && self.read_grant_quota(&slash_key).is_some() {
                return Some(slash_key);
            }
            current = crate::domain::groups::permissions::kv::types::get_parent_path(&current)?;
        }
    }

    fn find_key_grant_quota_key(
        &self,
        owner: &str,
        public_key: &near_sdk::PublicKey,
        path: &str,
    ) -> Option<String> {
        let mut current = path.to_string();
        loop {
            let key =
                crate::domain::groups::permissions::kv::key_permissions::build_key_permission_key(
                    owner, public_key, &current,
                );
            if self.grant_entry_is_live(&key) && self.read_grant_quota(&key).is_some() {
                return Some(key);
            }
            let slash = format!("{}/", current.trim_end_matches('/'));
            let slash_key =
                crate::domain::groups::permissions::kv::key_permissions::build_key_permission_key(
                    owner, public_key, &slash,
                );
            if self.grant_entry_is_live(&slash_key) && self.read_grant_quota(&slash_key).is_some() {
                return Some(slash_key);
            }
            current = crate::domain::groups::permissions::kv::types::get_parent_path(&current)?;
        }
    }
}
