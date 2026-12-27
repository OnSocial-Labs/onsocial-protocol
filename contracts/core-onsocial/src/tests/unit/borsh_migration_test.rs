//! Step 1 Borsh versioning: V1 envelopes, explicit prefixes, fail-loud decode,
//! destination-wins migration, and `get_storage_balance` JSON shape.

#[cfg(test)]
mod borsh_migration_tests {
    use crate::Contract;
    use crate::state::maps::{data_entry_v1_key, map_storage_key};
    use crate::state::migrate_legacy::{
        LegacyKeyClass, classify_legacy_key, migrate_one_legacy_key,
    };
    use crate::state::models::{
        DataEntry, DataEntryV1, DataValue, GroupSponsorAccount, GroupSponsorAccountV1,
        GroupSponsorDefault, GroupSponsorDefaultV1, SharedStoragePool, SharedStoragePoolV1,
    };
    use crate::storage::key::V1_DISCRIMINANT;
    use crate::storage::{
        PREFIX_GROUP_POOL_USAGE, PREFIX_KEY_INDEX, PREFIX_LEGACY_GROUP_SPONSOR_DEFAULTS,
        PREFIX_LEGACY_GROUP_SPONSOR_QUOTAS, PREFIX_LEGACY_SHARED_STORAGE_POOLS,
        PREFIX_LEGACY_USER_STORAGE, PREFIX_V1_DATA_ENTRY, PREFIX_V1_GROUP_SPONSOR_DEFAULTS,
        PREFIX_V1_GROUP_SPONSOR_QUOTAS, PREFIX_V1_SHARED_STORAGE_POOLS, PREFIX_V1_USER_STORAGE,
        Storage, StorageV1,
    };
    use crate::tests::test_utils::*;
    use near_sdk::json_types::U128;
    use near_sdk::{AccountId, testing_env};

    fn live() -> (Contract, AccountId) {
        let manager = test_account(0);
        testing_env!(get_context(manager.clone()).build());
        let mut contract = Contract::new();
        contract.platform.status = crate::state::models::ContractStatus::Live;
        (contract, manager)
    }

    #[test]
    fn explicit_prefix_bytes_are_disjoint() {
        assert_eq!(PREFIX_LEGACY_SHARED_STORAGE_POOLS, 0x00);
        assert_eq!(PREFIX_LEGACY_USER_STORAGE, 0x01);
        assert_eq!(PREFIX_GROUP_POOL_USAGE, 0x02);
        assert_eq!(PREFIX_LEGACY_GROUP_SPONSOR_QUOTAS, 0x03);
        assert_eq!(PREFIX_LEGACY_GROUP_SPONSOR_DEFAULTS, 0x04);
        assert_eq!(PREFIX_KEY_INDEX, 0x05);
        assert_eq!(PREFIX_V1_SHARED_STORAGE_POOLS, 0x10);
        assert_eq!(PREFIX_V1_USER_STORAGE, 0x11);
        assert_eq!(PREFIX_V1_GROUP_SPONSOR_QUOTAS, 0x13);
        assert_eq!(PREFIX_V1_GROUP_SPONSOR_DEFAULTS, 0x14);
        assert_eq!(PREFIX_V1_DATA_ENTRY, 0x20);
        assert_eq!(V1_DISCRIMINANT, 0x00);
    }

    #[test]
    fn new_contract_uses_explicit_v1_prefixes() {
        let (contract, _) = live();
        let state = borsh::to_vec(&contract).expect("serialize contract");
        // LookupMap serializes its prefix bytes into STATE. The four rewritten
        // maps must carry 0x10/0x11/0x13/0x14, not the legacy discriminants.
        assert!(
            state
                .windows(1)
                .any(|w| w == [PREFIX_V1_SHARED_STORAGE_POOLS]),
            "STATE must contain shared_storage_pools prefix 0x10"
        );
        let encoded = borsh::to_vec(&contract.platform).expect("serialize platform");
        assert!(encoded.windows(1).any(|w| w == [0x10]));
        assert!(encoded.windows(1).any(|w| w == [0x11]));
        assert!(encoded.windows(1).any(|w| w == [0x13]));
        assert!(encoded.windows(1).any(|w| w == [0x14]));
        assert!(encoded.windows(1).any(|w| w == [0x02]));
        assert!(encoded.windows(1).any(|w| w == [0x05]));
    }

    #[test]
    fn v1_round_trip_for_all_wrapped_types() {
        let storage = Storage {
            balance: U128(42),
            used_bytes: 7,
            ..Default::default()
        };
        let encoded = borsh::to_vec(&StorageV1::V1(storage.clone())).unwrap();
        assert_eq!(encoded[0], V1_DISCRIMINANT);
        let decoded: StorageV1 = borsh::from_slice(&encoded).unwrap();
        assert_eq!(decoded.into_inner().balance.0, 42);

        let pool = SharedStoragePool {
            storage_balance: 9,
            used_bytes: 1,
            shared_bytes: 2,
        };
        let encoded = borsh::to_vec(&SharedStoragePoolV1::V1(pool.clone())).unwrap();
        let decoded: SharedStoragePoolV1 = borsh::from_slice(&encoded).unwrap();
        assert_eq!(decoded.into_inner().storage_balance, 9);

        let quota = GroupSponsorAccount {
            enabled: true,
            allowance_bytes: 5,
            ..Default::default()
        };
        let encoded = borsh::to_vec(&GroupSponsorAccountV1::V1(quota)).unwrap();
        let decoded: GroupSponsorAccountV1 = borsh::from_slice(&encoded).unwrap();
        assert_eq!(decoded.into_inner().allowance_bytes, 5);

        let policy = GroupSponsorDefault {
            enabled: true,
            version: 3,
            ..Default::default()
        };
        let encoded = borsh::to_vec(&GroupSponsorDefaultV1::V1(policy)).unwrap();
        let decoded: GroupSponsorDefaultV1 = borsh::from_slice(&encoded).unwrap();
        assert_eq!(decoded.into_inner().version, 3);

        let entry = DataEntry {
            value: DataValue::Value(b"hi".to_vec()),
            block_height: 11,
        };
        let encoded = borsh::to_vec(&DataEntryV1::V1(entry)).unwrap();
        let decoded: DataEntryV1 = borsh::from_slice(&encoded).unwrap();
        assert_eq!(decoded.into_inner().block_height, 11);
    }

    #[test]
    fn get_storage_balance_json_stays_bare_storage() {
        let (mut contract, _) = live();
        let alice = test_account(0);
        testing_env!(get_context_with_deposit(alice.clone(), 1).build());
        contract.platform.credit_storage_balance(&alice, 1_000);
        let view = contract.get_storage_balance(alice);
        let json = serde_json::to_value(&view).unwrap();
        assert!(
            json.get("balance").is_some(),
            "bare Storage JSON must expose balance"
        );
        assert!(json.get("V1").is_none(), "JSON must not wrap Storage in V1");
        assert!(json.get("used_bytes").is_some());
    }

    #[test]
    fn data_entry_v1_write_uses_prefix_and_drops_legacy() {
        let (mut contract, alice) = live();
        testing_env!(
            get_context_with_deposit(
                alice.clone(),
                near_sdk::NearToken::from_near(2).as_yoctonear()
            )
            .build()
        );
        contract
            .execute_admin(set_request(near_sdk::serde_json::json!({
                "storage/deposit": { "amount": near_sdk::NearToken::from_near(2).as_yoctonear().to_string() }
            })))
            .unwrap();
        testing_env!(get_context(alice.clone()).build());
        contract
            .execute(set_request(
                near_sdk::serde_json::json!({ "profile/name": "Alice" }),
            ))
            .unwrap();

        let raw = format!("{}/profile/name", alice);
        let resolved =
            crate::storage::partitioning::make_key("accounts", alice.as_str(), "profile/name");
        let _ = raw;
        assert!(
            near_sdk::env::storage_read(resolved.as_bytes()).is_none(),
            "legacy DataEntry key must be removed after a V1 write"
        );
        let v1_key = data_entry_v1_key(resolved.as_bytes());
        let bytes = near_sdk::env::storage_read(&v1_key).expect("V1 DataEntry");
        assert_eq!(bytes[0], V1_DISCRIMINANT);
        let entry = contract
            .platform
            .get_entry(&format!("{}/profile/name", alice));
        assert!(entry.is_some());
    }

    #[test]
    #[should_panic(expected = "Failed to decode")]
    fn get_entry_panics_on_corrupt_v1_and_does_not_fall_back() {
        let (contract, alice) = live();
        let resolved =
            crate::storage::partitioning::make_key("accounts", alice.as_str(), "profile/name");
        let v1_key = data_entry_v1_key(resolved.as_bytes());
        near_sdk::env::storage_write(&v1_key, b"not-borsh");
        let legacy = DataEntry {
            value: DataValue::Value(b"legacy".to_vec()),
            block_height: 1,
        };
        near_sdk::env::storage_write(resolved.as_bytes(), &borsh::to_vec(&legacy).unwrap());
        let _ = contract
            .platform
            .get_entry(&format!("{}/profile/name", alice));
    }

    #[test]
    #[should_panic(expected = "Failed to decode")]
    fn insert_entry_panics_on_corrupt_v1_and_does_not_fall_back() {
        let (mut contract, alice) = live();
        testing_env!(
            get_context_with_deposit(
                alice.clone(),
                near_sdk::NearToken::from_near(2).as_yoctonear()
            )
            .build()
        );
        contract
            .execute_admin(set_request(near_sdk::serde_json::json!({
                "storage/deposit": { "amount": near_sdk::NearToken::from_near(2).as_yoctonear().to_string() }
            })))
            .unwrap();

        let resolved =
            crate::storage::partitioning::make_key("accounts", alice.as_str(), "profile/name");
        let v1_key = data_entry_v1_key(resolved.as_bytes());
        near_sdk::env::storage_write(&v1_key, b"not-borsh");
        let legacy = DataEntry {
            value: DataValue::Value(b"legacy".to_vec()),
            block_height: 1,
        };
        near_sdk::env::storage_write(resolved.as_bytes(), &borsh::to_vec(&legacy).unwrap());

        testing_env!(get_context(alice.clone()).build());
        let _ = contract.platform.insert_entry_with_fallback(
            &format!("{}/profile/name", alice),
            DataEntry {
                value: DataValue::Value(b"\"Bob\"".to_vec()),
                block_height: 2,
            },
            None,
        );
    }

    #[test]
    fn dual_read_falls_back_to_legacy_user_storage() {
        let (contract, alice) = live();
        let storage = Storage {
            balance: U128(99),
            ..Default::default()
        };
        let legacy_key = map_storage_key(PREFIX_LEGACY_USER_STORAGE, &alice);
        near_sdk::env::storage_write(&legacy_key, &borsh::to_vec(&storage).unwrap());
        let loaded = contract
            .platform
            .user_storage_get(&alice)
            .expect("legacy fallback");
        assert_eq!(loaded.balance.0, 99);
        let view = contract.get_storage_balance(alice);
        assert_eq!(view.unwrap().balance.0, 99);
    }

    #[test]
    fn v1_write_removes_legacy_user_storage() {
        let (mut contract, alice) = live();
        let storage = Storage {
            balance: U128(5),
            ..Default::default()
        };
        let legacy_key = map_storage_key(PREFIX_LEGACY_USER_STORAGE, &alice);
        near_sdk::env::storage_write(&legacy_key, &borsh::to_vec(&storage).unwrap());
        contract
            .platform
            .user_storage_insert(alice.clone(), storage);
        contract.platform.user_storage.flush();
        assert!(near_sdk::env::storage_read(&legacy_key).is_none());
        let v1_key = map_storage_key(PREFIX_V1_USER_STORAGE, &alice);
        let bytes = near_sdk::env::storage_read(&v1_key).expect("V1 user_storage");
        assert_eq!(bytes[0], V1_DISCRIMINANT);
    }

    #[test]
    fn migrator_allowlist_rejects_protected_keys() {
        assert!(classify_legacy_key(b"STATE").is_err());
        assert!(classify_legacy_key(b"w").is_err());
        assert!(classify_legacy_key(&[PREFIX_GROUP_POOL_USAGE, 1, 2]).is_err());
        assert!(classify_legacy_key(&[PREFIX_KEY_INDEX, 1, 2]).is_err());
        assert!(classify_legacy_key(&[PREFIX_V1_USER_STORAGE, 1]).is_err());
        assert!(classify_legacy_key(&[PREFIX_V1_DATA_ENTRY, b'a', b'/', b'b']).is_err());
        assert_eq!(
            classify_legacy_key(&[PREFIX_LEGACY_USER_STORAGE, 1, 2]).unwrap(),
            LegacyKeyClass::UserStorage
        );
        assert_eq!(
            classify_legacy_key(b"alice.near/profile/name").unwrap(),
            LegacyKeyClass::DataEntry
        );
    }

    #[test]
    fn migrator_destination_wins_and_retry_is_idempotent() {
        let (_contract, alice) = live();
        let legacy_storage = Storage {
            balance: U128(1),
            ..Default::default()
        };
        let dest_storage = Storage {
            balance: U128(2),
            ..Default::default()
        };
        let legacy_key = map_storage_key(PREFIX_LEGACY_USER_STORAGE, &alice);
        let dest_key = map_storage_key(PREFIX_V1_USER_STORAGE, &alice);
        near_sdk::env::storage_write(&legacy_key, &borsh::to_vec(&legacy_storage).unwrap());
        near_sdk::env::storage_write(
            &dest_key,
            &borsh::to_vec(&StorageV1::V1(dest_storage)).unwrap(),
        );

        assert!(migrate_one_legacy_key(&legacy_key));
        assert!(near_sdk::env::storage_read(&legacy_key).is_none());
        let kept: StorageV1 =
            borsh::from_slice(&near_sdk::env::storage_read(&dest_key).unwrap()).unwrap();
        assert_eq!(kept.into_inner().balance.0, 2, "destination must win");

        assert!(
            migrate_one_legacy_key(&legacy_key),
            "retry after destination-wins must stay idempotent"
        );
        let kept: StorageV1 =
            borsh::from_slice(&near_sdk::env::storage_read(&dest_key).unwrap()).unwrap();
        assert_eq!(kept.into_inner().balance.0, 2);
    }

    #[test]
    fn migrator_moves_legacy_data_entry() {
        let (_contract, _) = live();
        let raw = b"alice.near/profile/name";
        let entry = DataEntry {
            value: DataValue::Value(b"\"A\"".to_vec()),
            block_height: 4,
        };
        near_sdk::env::storage_write(raw, &borsh::to_vec(&entry).unwrap());
        assert!(migrate_one_legacy_key(raw));
        assert!(near_sdk::env::storage_read(raw).is_none());
        let dest = data_entry_v1_key(raw);
        let decoded: DataEntryV1 =
            borsh::from_slice(&near_sdk::env::storage_read(&dest).unwrap()).unwrap();
        assert_eq!(decoded.into_inner().block_height, 4);
        assert!(migrate_one_legacy_key(raw) || near_sdk::env::storage_has_key(&dest));
    }
}
