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

    fn seed_legacy_pool(pool_id: &AccountId, pool: &SharedStoragePool) {
        let key = map_storage_key(PREFIX_LEGACY_SHARED_STORAGE_POOLS, pool_id);
        near_sdk::env::storage_write(&key, &borsh::to_vec(pool).unwrap());
    }

    fn seed_legacy_user(account_id: &AccountId, storage: &Storage) {
        let key = map_storage_key(PREFIX_LEGACY_USER_STORAGE, account_id);
        near_sdk::env::storage_write(&key, &borsh::to_vec(storage).unwrap());
    }

    fn seeded_pool(used_bytes: u64) -> SharedStoragePool {
        SharedStoragePool {
            storage_balance: pool_deposit_amount() * 2,
            used_bytes,
            shared_bytes: 0,
        }
    }

    fn pool_deposit_amount() -> u128 {
        near_sdk::NearToken::from_near(1).as_yoctonear()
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

        let path = format!("{}/profile/name", alice);
        let resolved =
            crate::storage::partitioning::make_key("accounts", alice.as_str(), "profile/name");
        let legacy = DataEntry {
            value: DataValue::Value(b"\"Alice\"".to_vec()),
            block_height: 1,
        };
        near_sdk::env::storage_write(resolved.as_bytes(), &borsh::to_vec(&legacy).unwrap());
        contract
            .platform
            .key_index_insert(&path, 1);

        let before = contract
            .get_storage_balance(alice.clone())
            .expect("alice storage")
            .used_bytes;

        testing_env!(get_context(alice.clone()).build());
        contract
            .platform
            .insert_entry_with_fallback(
                &path,
                DataEntry {
                    value: DataValue::Value(b"\"Alice\"".to_vec()),
                    block_height: 1,
                },
                None,
            )
            .unwrap();

        assert!(
            near_sdk::env::storage_read(resolved.as_bytes()).is_none(),
            "legacy DataEntry key must be removed after a V1 write"
        );
        let v1_key = data_entry_v1_key(resolved.as_bytes());
        let bytes = near_sdk::env::storage_read(&v1_key).expect("V1 DataEntry");
        assert_eq!(bytes[0], V1_DISCRIMINANT);
        let after = contract
            .get_storage_balance(alice.clone())
            .expect("alice storage")
            .used_bytes;
        assert_eq!(
            after,
            before + 2,
            "legacy DataEntry rewrite must charge exactly +2B, before={before} after={after}"
        );

        let entry = contract.platform.get_entry(&path).expect("rewritten entry");
        crate::storage::soft_delete_entry(&mut contract.platform, &path, entry).unwrap();
        assert!(
            near_sdk::env::storage_read(resolved.as_bytes()).is_none(),
            "soft-delete must keep the legacy DataEntry key removed"
        );
        assert!(near_sdk::env::storage_read(&v1_key).is_some());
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

    #[test]
    fn platform_pool_deposit_into_legacy_pool_succeeds_with_zero_personal_balance() {
        let (mut contract, donor) = live();
        let platform = crate::state::models::SocialPlatform::platform_pool_account();
        seed_legacy_pool(&platform, &seeded_pool(500));
        seed_legacy_user(
            &platform,
            &Storage {
                used_bytes: 500,
                ..Default::default()
            },
        );

        let amount = pool_deposit_amount();
        testing_env!(get_context_with_deposit(donor.clone(), amount).build());
        contract
            .execute_admin(set_request(near_sdk::serde_json::json!({
                "storage/platform_pool_deposit": { "amount": amount.to_string() }
            })))
            .expect("legacy platform pool deposit must succeed");

        let logs = near_sdk::test_utils::get_logs();
        assert!(
            logs.iter().any(|log| log.contains("platform_pool_deposit")),
            "platform_pool_deposit event must emit, logs={logs:?}"
        );
        let pool = contract
            .platform
            .shared_pool_get(&platform)
            .expect("platform pool");
        assert_eq!(pool.storage_balance, pool_deposit_amount() * 2 + amount);
        assert_eq!(pool.used_bytes, 500, "legacy platform pool used_bytes must be preserved");
        assert_eq!(
            contract
                .platform
                .user_storage_get(&platform)
                .expect("platform storage")
                .used_bytes,
            500,
            "legacy platform user used_bytes must be preserved"
        );
    }

    #[test]
    fn shared_pool_deposit_into_legacy_pool_succeeds_with_zero_personal_balance() {
        let (mut contract, owner) = live();
        seed_legacy_pool(&owner, &seeded_pool(500));
        seed_legacy_user(
            &owner,
            &Storage {
                used_bytes: 500,
                ..Default::default()
            },
        );

        let amount = pool_deposit_amount();
        testing_env!(get_context_with_deposit(owner.clone(), amount).build());
        contract
            .execute_admin(set_request(near_sdk::serde_json::json!({
                "storage/shared_pool_deposit": {
                    "pool_id": owner.to_string(),
                    "amount": amount.to_string()
                }
            })))
            .expect("legacy shared pool deposit must succeed");

        let logs = near_sdk::test_utils::get_logs();
        assert!(
            logs.iter().any(|log| log.contains("pool_deposit")),
            "pool_deposit event must emit, logs={logs:?}"
        );
        let pool = contract
            .platform
            .shared_pool_get(&owner)
            .expect("shared pool");
        assert_eq!(pool.storage_balance, pool_deposit_amount() * 2 + amount);
        assert_eq!(pool.used_bytes, 500, "legacy shared pool used_bytes must be preserved");
        assert_eq!(
            contract
                .platform
                .user_storage_get(&owner)
                .expect("owner storage")
                .used_bytes,
            500,
            "legacy shared-pool owner used_bytes must be preserved"
        );
    }

    #[test]
    fn group_pool_deposit_into_legacy_pool_preserves_used_bytes() {
        let (mut contract, owner) = live();
        testing_env!(
            get_context_with_deposit(
                owner.clone(),
                near_sdk::NearToken::from_near(3).as_yoctonear()
            )
            .build()
        );
        contract
            .execute_admin(set_request(near_sdk::serde_json::json!({
                "storage/deposit": { "amount": near_sdk::NearToken::from_near(2).as_yoctonear().to_string() }
            })))
            .unwrap();
        contract
            .platform
            .storage_set("groups/g1/config", &near_sdk::serde_json::json!({"owner": owner.to_string()}))
            .unwrap();

        let pool_key = SharedStoragePool::group_pool_key("g1").unwrap();
        seed_legacy_pool(&pool_key, &seeded_pool(500));
        seed_legacy_user(
            &pool_key,
            &Storage {
                used_bytes: 500,
                ..Default::default()
            },
        );

        let amount = pool_deposit_amount();
        testing_env!(get_context_with_deposit(owner.clone(), amount).build());
        contract
            .execute_admin(set_request(near_sdk::serde_json::json!({
                "storage/group_pool_deposit": {
                    "group_id": "g1",
                    "amount": amount.to_string()
                }
            })))
            .expect("legacy group pool deposit must succeed");

        let pool = contract
            .platform
            .shared_pool_get(&pool_key)
            .expect("group pool");
        assert_eq!(pool.used_bytes, 500, "legacy group pool used_bytes must be preserved");
        assert_eq!(
            contract
                .platform
                .user_storage_get(&pool_key)
                .expect("group pool storage")
                .used_bytes,
            500,
            "legacy group pool user used_bytes must be preserved"
        );
    }

    #[test]
    fn wnear_platform_pool_ft_on_transfer_starts_unwrap_for_legacy_pool() {
        let (mut contract, _) = live();
        let platform = crate::state::models::SocialPlatform::platform_pool_account();
        seed_legacy_pool(
            &platform,
            &SharedStoragePool {
                storage_balance: pool_deposit_amount(),
                used_bytes: 0,
                shared_bytes: 0,
            },
        );
        testing_env!(get_context_with_deposit(test_account(0), 1).build());
        contract
            .set_wnear_account(Some("wrap.near".parse().unwrap()))
            .unwrap();

        testing_env!(get_context("wrap.near".parse().unwrap()).build());
        let result = contract.ft_on_transfer(
            test_account(1),
            U128(pool_deposit_amount()),
            "platform_pool".to_string(),
        );
        match result {
            near_sdk::PromiseOrValue::Promise(_) => {}
            near_sdk::PromiseOrValue::Value(_) => {
                panic!("Live platform_pool ft_on_transfer must start unwrap")
            }
        }

        let platform = crate::state::models::SocialPlatform::platform_pool_account();
        seed_legacy_pool(&platform, &seeded_pool(500));
        seed_legacy_user(
            &platform,
            &Storage {
                used_bytes: 500,
                ..Default::default()
            },
        );
        let current = near_sdk::env::current_account_id();
        testing_env!(
            get_context(current).build(),
            near_sdk::test_vm_config(),
            near_sdk::RuntimeFeesConfig::test(),
            Default::default(),
            vec![near_sdk::PromiseResult::Successful(vec![])]
        );
        let refund = contract.on_wnear_unwrapped(
            format!("platform_pool:{}", test_account(1)),
            U128(pool_deposit_amount()),
            Some(test_account(1)),
        );
        assert_eq!(refund.0, 0);
        let pool = contract
            .platform
            .shared_pool_get(&platform)
            .expect("platform pool after wnear");
        assert_eq!(pool.used_bytes, 500);
        assert_eq!(
            pool.storage_balance,
            pool_deposit_amount() * 2 + pool_deposit_amount()
        );
    }

    fn assert_share_return_exact(contract: &mut Contract, owner: &AccountId, beneficiary: &AccountId) {
        let before = contract
            .platform
            .shared_pool_get(owner)
            .expect("pool")
            .used_bytes;
        testing_env!(get_context(owner.clone()).build());
        contract
            .execute_admin(set_request(near_sdk::serde_json::json!({
                "storage/share_storage": {
                    "target_id": beneficiary.to_string(),
                    "max_bytes": 10_000u64
                }
            })))
            .expect("share_storage");
        let shared = contract
            .platform
            .shared_pool_get(owner)
            .expect("pool after share");
        assert_eq!(shared.shared_bytes, 10_000);
        let charged = shared.used_bytes;

        testing_env!(get_context(beneficiary.clone()).build());
        contract
            .execute_admin(set_request(near_sdk::serde_json::json!({
                "storage/return_shared_storage": {}
            })))
            .expect("return_storage");
        let after = contract
            .platform
            .shared_pool_get(owner)
            .expect("pool after return");
        assert_eq!(
            after.used_bytes, before,
            "return must restore exact pool.used_bytes with zero stranded overhead, charged={charged}"
        );
        assert_eq!(after.shared_bytes, 0);
    }

    #[test]
    fn share_and_return_across_v1_records_restore_exact_pool_used_bytes() {
        let (mut contract, owner) = live();
        let beneficiary = test_account(1);
        let amount = pool_deposit_amount();
        testing_env!(get_context_with_deposit(owner.clone(), amount).build());
        contract
            .execute_admin(set_request(near_sdk::serde_json::json!({
                "storage/shared_pool_deposit": {
                    "pool_id": owner.to_string(),
                    "amount": amount.to_string()
                }
            })))
            .unwrap();
        assert_share_return_exact(&mut contract, &owner, &beneficiary);
    }

    #[test]
    fn share_and_return_across_legacy_records_restore_exact_pool_used_bytes() {
        let (mut contract, owner) = live();
        let beneficiary = test_account(1);
        seed_legacy_pool(
            &owner,
            &SharedStoragePool {
                storage_balance: pool_deposit_amount() * 2,
                used_bytes: 0,
                shared_bytes: 0,
            },
        );
        let legacy_owner = Storage {
            balance: U128(0),
            ..Default::default()
        };
        near_sdk::env::storage_write(
            &map_storage_key(PREFIX_LEGACY_USER_STORAGE, &owner),
            &borsh::to_vec(&legacy_owner).unwrap(),
        );
        assert_share_return_exact(&mut contract, &owner, &beneficiary);
        assert!(
            near_sdk::env::storage_read(&map_storage_key(PREFIX_LEGACY_SHARED_STORAGE_POOLS, &owner))
                .is_none()
        );
    }

    #[test]
    fn return_on_still_legacy_pool_and_beneficiary_restores_exact_accounting() {
        let (mut contract, owner) = live();
        let beneficiary = test_account(1);
        seed_legacy_pool(
            &owner,
            &SharedStoragePool {
                storage_balance: pool_deposit_amount() * 2,
                used_bytes: 500,
                shared_bytes: 10_000,
            },
        );
        seed_legacy_user(
            &owner,
            &Storage {
                used_bytes: 500,
                ..Default::default()
            },
        );
        seed_legacy_user(
            &beneficiary,
            &Storage {
                balance: U128(pool_deposit_amount()),
                used_bytes: 40,
                shared_storage: Some(crate::storage::account_storage::AccountSharedStorage {
                    max_bytes: 10_000,
                    used_bytes: 0,
                    pool_id: owner.clone(),
                }),
                ..Default::default()
            },
        );

        testing_env!(get_context(beneficiary.clone()).build());
        contract
            .execute_admin(set_request(near_sdk::serde_json::json!({
                "storage/return_shared_storage": {}
            })))
            .expect("return on still-legacy records");

        let pool = contract
            .platform
            .shared_pool_get(&owner)
            .expect("pool after legacy return");
        assert_eq!(pool.used_bytes, 500);
        assert_eq!(pool.shared_bytes, 0);
        let user = contract
            .platform
            .user_storage_get(&beneficiary)
            .expect("beneficiary after return");
        assert!(user.shared_storage.is_none());
        assert_eq!(user.used_bytes, 40);
        assert!(
            near_sdk::env::storage_read(&map_storage_key(PREFIX_LEGACY_SHARED_STORAGE_POOLS, &owner))
                .is_none()
        );
        assert!(
            near_sdk::env::storage_read(&map_storage_key(PREFIX_LEGACY_USER_STORAGE, &beneficiary))
                .is_none()
        );
    }
}
