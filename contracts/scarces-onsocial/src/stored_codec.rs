//! Versioned Borsh envelopes for scarces state.
//!
//! New writes prefix a magic so future upgrades can change layouts. Reads
//! accept both the envelope and the current on-chain layout byte for byte.

use crate::app_pool::AppPool;
use crate::collections::LazyCollection;
use crate::lazy_listing::LazyListingRecord;
use crate::offer::{CollectionOffer, Offer};
use crate::sale::Sale;
use crate::scarce::types::Scarce;
use crate::storage::UserStorageBalance;
use near_sdk::borsh::io::{Read, Result, Write};
use near_sdk::borsh::{BorshDeserialize, BorshSerialize};

pub const STATE_VERSION: u32 = 1;

pub const MAGIC_SALE: &[u8; 8] = b"SCSAL001";
pub const MAGIC_SCARCE: &[u8; 8] = b"SCSCR001";
pub const MAGIC_COLLECTION: &[u8; 8] = b"SCCOL001";
pub const MAGIC_APP_POOL: &[u8; 8] = b"SCAPP001";
pub const MAGIC_OFFER: &[u8; 8] = b"SCOFF001";
pub const MAGIC_COLLECTION_OFFER: &[u8; 8] = b"SCCOF001";
pub const MAGIC_LAZY_LISTING: &[u8; 8] = b"SCLZY001";
pub const MAGIC_USER_STORAGE: &[u8; 8] = b"SCUSR001";

pub fn read_all<R: Read>(reader: &mut R) -> Result<Vec<u8>> {
    let mut buf = Vec::new();
    let mut chunk = [0u8; 512];
    loop {
        let n = reader.read(&mut chunk)?;
        if n == 0 {
            break;
        }
        buf.extend_from_slice(&chunk[..n]);
    }
    Ok(buf)
}

pub fn write_magic<W: Write>(writer: &mut W, magic: &[u8; 8]) -> Result<()> {
    writer.write_all(magic)
}

fn slice_reader_mut<R: Read>(reader: &mut R) -> Option<&mut &[u8]> {
    let name = std::any::type_name::<R>();
    if name != std::any::type_name::<&[u8]>() && name != "&[u8]" {
        return None;
    }
    // SAFETY: guarded by type_name; storage and try_from_slice use &mut &[u8].
    Some(unsafe { &mut *(reader as *mut R as *mut &[u8]) })
}

fn deserialize_versioned<T, R, F>(reader: &mut R, magic: &[u8; 8], decode: F) -> Result<T>
where
    R: Read,
    F: FnOnce(&mut &[u8]) -> Result<T>,
{
    if let Some(slice) = slice_reader_mut(reader) {
        if slice.starts_with(magic) {
            *slice = &slice[magic.len()..];
        }
        let mut view: &[u8] = slice;
        let value = decode(&mut view)?;
        *slice = view;
        return Ok(value);
    }

    let buf = read_all(reader)?;
    let mut slice = if buf.starts_with(magic) {
        &buf[magic.len()..]
    } else {
        buf.as_slice()
    };
    decode(&mut slice)
}

fn ser_sale_legacy<W: Write>(sale: &Sale, writer: &mut W) -> Result<()> {
    BorshSerialize::serialize(&sale.owner_id, writer)?;
    BorshSerialize::serialize(&sale.sale_conditions, writer)?;
    BorshSerialize::serialize(&sale.sale_type, writer)?;
    BorshSerialize::serialize(&sale.expires_at, writer)?;
    BorshSerialize::serialize(&sale.auction, writer)?;
    Ok(())
}

fn de_sale_legacy(reader: &mut &[u8]) -> Result<Sale> {
    Ok(Sale {
        owner_id: BorshDeserialize::deserialize_reader(reader)?,
        sale_conditions: BorshDeserialize::deserialize_reader(reader)?,
        sale_type: BorshDeserialize::deserialize_reader(reader)?,
        expires_at: BorshDeserialize::deserialize_reader(reader)?,
        auction: BorshDeserialize::deserialize_reader(reader)?,
    })
}

impl BorshSerialize for Sale {
    fn serialize<W: Write>(&self, writer: &mut W) -> Result<()> {
        write_magic(writer, MAGIC_SALE)?;
        ser_sale_legacy(self, writer)
    }
}

impl BorshDeserialize for Sale {
    fn deserialize_reader<R: Read>(reader: &mut R) -> Result<Self> {
        deserialize_versioned(reader, MAGIC_SALE, de_sale_legacy)
    }
}

fn ser_scarce_legacy<W: Write>(token: &Scarce, writer: &mut W) -> Result<()> {
    BorshSerialize::serialize(&token.owner_id, writer)?;
    BorshSerialize::serialize(&token.creator_id, writer)?;
    BorshSerialize::serialize(&token.minter_id, writer)?;
    BorshSerialize::serialize(&token.metadata, writer)?;
    BorshSerialize::serialize(&token.approved_account_ids, writer)?;
    BorshSerialize::serialize(&token.royalty, writer)?;
    BorshSerialize::serialize(&token.revoked_at, writer)?;
    BorshSerialize::serialize(&token.revocation_memo, writer)?;
    BorshSerialize::serialize(&token.redeemed_at, writer)?;
    BorshSerialize::serialize(&token.redeem_count, writer)?;
    BorshSerialize::serialize(&token.paid_price, writer)?;
    BorshSerialize::serialize(&token.refunded, writer)?;
    BorshSerialize::serialize(&token.transferable, writer)?;
    BorshSerialize::serialize(&token.burnable, writer)?;
    BorshSerialize::serialize(&token.app_id, writer)?;
    Ok(())
}

fn de_scarce_legacy(reader: &mut &[u8]) -> Result<Scarce> {
    Ok(Scarce {
        owner_id: BorshDeserialize::deserialize_reader(reader)?,
        creator_id: BorshDeserialize::deserialize_reader(reader)?,
        minter_id: BorshDeserialize::deserialize_reader(reader)?,
        metadata: BorshDeserialize::deserialize_reader(reader)?,
        approved_account_ids: BorshDeserialize::deserialize_reader(reader)?,
        royalty: BorshDeserialize::deserialize_reader(reader)?,
        revoked_at: BorshDeserialize::deserialize_reader(reader)?,
        revocation_memo: BorshDeserialize::deserialize_reader(reader)?,
        redeemed_at: BorshDeserialize::deserialize_reader(reader)?,
        redeem_count: BorshDeserialize::deserialize_reader(reader)?,
        paid_price: BorshDeserialize::deserialize_reader(reader)?,
        refunded: BorshDeserialize::deserialize_reader(reader)?,
        transferable: BorshDeserialize::deserialize_reader(reader)?,
        burnable: BorshDeserialize::deserialize_reader(reader)?,
        app_id: BorshDeserialize::deserialize_reader(reader)?,
    })
}

impl BorshSerialize for Scarce {
    fn serialize<W: Write>(&self, writer: &mut W) -> Result<()> {
        write_magic(writer, MAGIC_SCARCE)?;
        ser_scarce_legacy(self, writer)
    }
}

impl BorshDeserialize for Scarce {
    fn deserialize_reader<R: Read>(reader: &mut R) -> Result<Self> {
        deserialize_versioned(reader, MAGIC_SCARCE, de_scarce_legacy)
    }
}

fn ser_collection_legacy<W: Write>(collection: &LazyCollection, writer: &mut W) -> Result<()> {
    BorshSerialize::serialize(&collection.creator_id, writer)?;
    BorshSerialize::serialize(&collection.collection_id, writer)?;
    BorshSerialize::serialize(&collection.total_supply, writer)?;
    BorshSerialize::serialize(&collection.minted_count, writer)?;
    BorshSerialize::serialize(&collection.metadata_template, writer)?;
    BorshSerialize::serialize(&collection.price_near, writer)?;
    BorshSerialize::serialize(&collection.start_price, writer)?;
    BorshSerialize::serialize(&collection.start_time, writer)?;
    BorshSerialize::serialize(&collection.end_time, writer)?;
    BorshSerialize::serialize(&collection.created_at, writer)?;
    BorshSerialize::serialize(&collection.app_id, writer)?;
    BorshSerialize::serialize(&collection.royalty, writer)?;
    BorshSerialize::serialize(&collection.renewable, writer)?;
    BorshSerialize::serialize(&collection.revocation_mode, writer)?;
    BorshSerialize::serialize(&collection.max_redeems, writer)?;
    BorshSerialize::serialize(&collection.redeemed_count, writer)?;
    BorshSerialize::serialize(&collection.fully_redeemed_count, writer)?;
    BorshSerialize::serialize(&collection.burnable, writer)?;
    BorshSerialize::serialize(&collection.mint_mode, writer)?;
    BorshSerialize::serialize(&collection.max_per_wallet, writer)?;
    BorshSerialize::serialize(&collection.transferable, writer)?;
    BorshSerialize::serialize(&collection.paused, writer)?;
    BorshSerialize::serialize(&collection.cancelled, writer)?;
    BorshSerialize::serialize(&collection.refund_pool, writer)?;
    BorshSerialize::serialize(&collection.refund_per_token, writer)?;
    BorshSerialize::serialize(&collection.refunded_count, writer)?;
    BorshSerialize::serialize(&collection.refund_deadline, writer)?;
    BorshSerialize::serialize(&collection.total_revenue, writer)?;
    BorshSerialize::serialize(&collection.allowlist_price, writer)?;
    BorshSerialize::serialize(&collection.banned, writer)?;
    BorshSerialize::serialize(&collection.metadata, writer)?;
    BorshSerialize::serialize(&collection.app_metadata, writer)?;
    BorshSerialize::serialize(&collection.max_per_purchase, writer)?;
    BorshSerialize::serialize(&collection.app_commission_bps, writer)?;
    BorshSerialize::serialize(&collection.random_assignment, writer)?;
    BorshSerialize::serialize(&collection.redeemers, writer)?;
    BorshSerialize::serialize(&collection.event_ends_at, writer)?;
    BorshSerialize::serialize(&collection.uncancellable, writer)?;
    Ok(())
}

fn de_collection_legacy(reader: &mut &[u8]) -> Result<LazyCollection> {
    Ok(LazyCollection {
        creator_id: BorshDeserialize::deserialize_reader(reader)?,
        collection_id: BorshDeserialize::deserialize_reader(reader)?,
        total_supply: BorshDeserialize::deserialize_reader(reader)?,
        minted_count: BorshDeserialize::deserialize_reader(reader)?,
        metadata_template: BorshDeserialize::deserialize_reader(reader)?,
        price_near: BorshDeserialize::deserialize_reader(reader)?,
        start_price: BorshDeserialize::deserialize_reader(reader)?,
        start_time: BorshDeserialize::deserialize_reader(reader)?,
        end_time: BorshDeserialize::deserialize_reader(reader)?,
        created_at: BorshDeserialize::deserialize_reader(reader)?,
        app_id: BorshDeserialize::deserialize_reader(reader)?,
        royalty: BorshDeserialize::deserialize_reader(reader)?,
        renewable: BorshDeserialize::deserialize_reader(reader)?,
        revocation_mode: BorshDeserialize::deserialize_reader(reader)?,
        max_redeems: BorshDeserialize::deserialize_reader(reader)?,
        redeemed_count: BorshDeserialize::deserialize_reader(reader)?,
        fully_redeemed_count: BorshDeserialize::deserialize_reader(reader)?,
        burnable: BorshDeserialize::deserialize_reader(reader)?,
        mint_mode: BorshDeserialize::deserialize_reader(reader)?,
        max_per_wallet: BorshDeserialize::deserialize_reader(reader)?,
        transferable: BorshDeserialize::deserialize_reader(reader)?,
        paused: BorshDeserialize::deserialize_reader(reader)?,
        cancelled: BorshDeserialize::deserialize_reader(reader)?,
        refund_pool: BorshDeserialize::deserialize_reader(reader)?,
        refund_per_token: BorshDeserialize::deserialize_reader(reader)?,
        refunded_count: BorshDeserialize::deserialize_reader(reader)?,
        refund_deadline: BorshDeserialize::deserialize_reader(reader)?,
        total_revenue: BorshDeserialize::deserialize_reader(reader)?,
        allowlist_price: BorshDeserialize::deserialize_reader(reader)?,
        banned: BorshDeserialize::deserialize_reader(reader)?,
        metadata: BorshDeserialize::deserialize_reader(reader)?,
        app_metadata: BorshDeserialize::deserialize_reader(reader)?,
        max_per_purchase: crate::deserialize_max_per_purchase_collection(reader)?,
        app_commission_bps: crate::deserialize_trailing_commission_bps(reader)?,
        random_assignment: crate::deserialize_trailing_bool(reader)?,
        redeemers: crate::deserialize_trailing_account_vec_before_map_index(reader)?,
        event_ends_at: crate::deserialize_trailing_option_u64(reader)?,
        uncancellable: crate::deserialize_trailing_bool(reader)?,
    })
}

impl BorshSerialize for LazyCollection {
    fn serialize<W: Write>(&self, writer: &mut W) -> Result<()> {
        write_magic(writer, MAGIC_COLLECTION)?;
        ser_collection_legacy(self, writer)
    }
}

impl BorshDeserialize for LazyCollection {
    fn deserialize_reader<R: Read>(reader: &mut R) -> Result<Self> {
        deserialize_versioned(reader, MAGIC_COLLECTION, de_collection_legacy)
    }
}

fn ser_app_pool_legacy<W: Write>(pool: &AppPool, writer: &mut W) -> Result<()> {
    BorshSerialize::serialize(&pool.owner_id, writer)?;
    BorshSerialize::serialize(&pool.balance, writer)?;
    BorshSerialize::serialize(&pool.used_bytes, writer)?;
    BorshSerialize::serialize(&pool.max_user_bytes, writer)?;
    BorshSerialize::serialize(&pool.default_royalty, writer)?;
    BorshSerialize::serialize(&pool.primary_sale_bps, writer)?;
    BorshSerialize::serialize(&pool.moderators, writer)?;
    BorshSerialize::serialize(&pool.curated, writer)?;
    BorshSerialize::serialize(&pool.metadata, writer)?;
    BorshSerialize::serialize(&pool.creator_access, writer)?;
    BorshSerialize::serialize(&pool.approved_creators, writer)?;
    Ok(())
}

fn de_app_pool_legacy(reader: &mut &[u8]) -> Result<AppPool> {
    Ok(AppPool {
        owner_id: BorshDeserialize::deserialize_reader(reader)?,
        balance: BorshDeserialize::deserialize_reader(reader)?,
        used_bytes: BorshDeserialize::deserialize_reader(reader)?,
        max_user_bytes: BorshDeserialize::deserialize_reader(reader)?,
        default_royalty: BorshDeserialize::deserialize_reader(reader)?,
        primary_sale_bps: BorshDeserialize::deserialize_reader(reader)?,
        moderators: BorshDeserialize::deserialize_reader(reader)?,
        curated: BorshDeserialize::deserialize_reader(reader)?,
        metadata: BorshDeserialize::deserialize_reader(reader)?,
        creator_access: crate::deserialize_trailing_creator_access(reader)?,
        approved_creators: crate::deserialize_trailing_account_vec(reader)?,
    })
}

impl BorshSerialize for AppPool {
    fn serialize<W: Write>(&self, writer: &mut W) -> Result<()> {
        write_magic(writer, MAGIC_APP_POOL)?;
        ser_app_pool_legacy(self, writer)
    }
}

impl BorshDeserialize for AppPool {
    fn deserialize_reader<R: Read>(reader: &mut R) -> Result<Self> {
        deserialize_versioned(reader, MAGIC_APP_POOL, de_app_pool_legacy)
    }
}

fn ser_offer_legacy<W: Write>(offer: &Offer, writer: &mut W) -> Result<()> {
    BorshSerialize::serialize(&offer.buyer_id, writer)?;
    BorshSerialize::serialize(&offer.amount, writer)?;
    BorshSerialize::serialize(&offer.expires_at, writer)?;
    BorshSerialize::serialize(&offer.created_at, writer)?;
    Ok(())
}

fn de_offer_legacy(reader: &mut &[u8]) -> Result<Offer> {
    Ok(Offer {
        buyer_id: BorshDeserialize::deserialize_reader(reader)?,
        amount: BorshDeserialize::deserialize_reader(reader)?,
        expires_at: BorshDeserialize::deserialize_reader(reader)?,
        created_at: BorshDeserialize::deserialize_reader(reader)?,
    })
}

impl BorshSerialize for Offer {
    fn serialize<W: Write>(&self, writer: &mut W) -> Result<()> {
        write_magic(writer, MAGIC_OFFER)?;
        ser_offer_legacy(self, writer)
    }
}

impl BorshDeserialize for Offer {
    fn deserialize_reader<R: Read>(reader: &mut R) -> Result<Self> {
        deserialize_versioned(reader, MAGIC_OFFER, de_offer_legacy)
    }
}

impl BorshSerialize for CollectionOffer {
    fn serialize<W: Write>(&self, writer: &mut W) -> Result<()> {
        write_magic(writer, MAGIC_COLLECTION_OFFER)?;
        BorshSerialize::serialize(&self.buyer_id, writer)?;
        BorshSerialize::serialize(&self.amount, writer)?;
        BorshSerialize::serialize(&self.expires_at, writer)?;
        BorshSerialize::serialize(&self.created_at, writer)?;
        Ok(())
    }
}

impl BorshDeserialize for CollectionOffer {
    fn deserialize_reader<R: Read>(reader: &mut R) -> Result<Self> {
        deserialize_versioned(reader, MAGIC_COLLECTION_OFFER, |reader| {
            Ok(CollectionOffer {
                buyer_id: BorshDeserialize::deserialize_reader(reader)?,
                amount: BorshDeserialize::deserialize_reader(reader)?,
                expires_at: BorshDeserialize::deserialize_reader(reader)?,
                created_at: BorshDeserialize::deserialize_reader(reader)?,
            })
        })
    }
}

fn ser_lazy_listing_legacy<W: Write>(listing: &LazyListingRecord, writer: &mut W) -> Result<()> {
    BorshSerialize::serialize(&listing.creator_id, writer)?;
    BorshSerialize::serialize(&listing.metadata, writer)?;
    BorshSerialize::serialize(&listing.price, writer)?;
    BorshSerialize::serialize(&listing.royalty, writer)?;
    BorshSerialize::serialize(&listing.app_id, writer)?;
    BorshSerialize::serialize(&listing.transferable, writer)?;
    BorshSerialize::serialize(&listing.burnable, writer)?;
    BorshSerialize::serialize(&listing.expires_at, writer)?;
    BorshSerialize::serialize(&listing.created_at, writer)?;
    BorshSerialize::serialize(&listing.minted_count, writer)?;
    BorshSerialize::serialize(&listing.max_per_purchase, writer)?;
    BorshSerialize::serialize(&listing.app_commission_bps, writer)?;
    Ok(())
}

fn de_lazy_listing_legacy(reader: &mut &[u8]) -> Result<LazyListingRecord> {
    Ok(LazyListingRecord {
        creator_id: BorshDeserialize::deserialize_reader(reader)?,
        metadata: BorshDeserialize::deserialize_reader(reader)?,
        price: BorshDeserialize::deserialize_reader(reader)?,
        royalty: BorshDeserialize::deserialize_reader(reader)?,
        app_id: BorshDeserialize::deserialize_reader(reader)?,
        transferable: BorshDeserialize::deserialize_reader(reader)?,
        burnable: BorshDeserialize::deserialize_reader(reader)?,
        expires_at: BorshDeserialize::deserialize_reader(reader)?,
        created_at: BorshDeserialize::deserialize_reader(reader)?,
        minted_count: crate::deserialize_minted_count(reader)?,
        max_per_purchase: crate::deserialize_max_per_purchase_listing(reader)?,
        app_commission_bps: crate::deserialize_trailing_commission_bps(reader)?,
    })
}

impl BorshSerialize for LazyListingRecord {
    fn serialize<W: Write>(&self, writer: &mut W) -> Result<()> {
        write_magic(writer, MAGIC_LAZY_LISTING)?;
        ser_lazy_listing_legacy(self, writer)
    }
}

impl BorshDeserialize for LazyListingRecord {
    fn deserialize_reader<R: Read>(reader: &mut R) -> Result<Self> {
        deserialize_versioned(reader, MAGIC_LAZY_LISTING, de_lazy_listing_legacy)
    }
}

fn ser_user_storage_legacy<W: Write>(user: &UserStorageBalance, writer: &mut W) -> Result<()> {
    BorshSerialize::serialize(&user.balance, writer)?;
    BorshSerialize::serialize(&user.used_bytes, writer)?;
    BorshSerialize::serialize(&user.tier2_used_bytes, writer)?;
    BorshSerialize::serialize(&user.spending_cap, writer)?;
    Ok(())
}

fn de_user_storage_legacy(reader: &mut &[u8]) -> Result<UserStorageBalance> {
    Ok(UserStorageBalance {
        balance: BorshDeserialize::deserialize_reader(reader)?,
        used_bytes: BorshDeserialize::deserialize_reader(reader)?,
        tier2_used_bytes: BorshDeserialize::deserialize_reader(reader)?,
        spending_cap: BorshDeserialize::deserialize_reader(reader)?,
    })
}

impl BorshSerialize for UserStorageBalance {
    fn serialize<W: Write>(&self, writer: &mut W) -> Result<()> {
        write_magic(writer, MAGIC_USER_STORAGE)?;
        ser_user_storage_legacy(self, writer)
    }
}

impl BorshDeserialize for UserStorageBalance {
    fn deserialize_reader<R: Read>(reader: &mut R) -> Result<Self> {
        deserialize_versioned(reader, MAGIC_USER_STORAGE, de_user_storage_legacy)
    }
}
