//! Versioned wrappers for scarces collection values.
//!
//! Each stored struct keeps its Borsh derive, so the current on-chain layout
//! stays byte-identical. New writes store `magic || legacy bytes`. Reads use
//! the wrapper, which sees one collection value and accepts either form.

use crate::app_pool::AppPool;
use crate::collections::LazyCollection;
use crate::lazy_listing::LazyListingRecord;
use crate::offer::{CollectionOffer, Offer};
use crate::sale::Sale;
use crate::scarce::types::Scarce;
use crate::storage::UserStorageBalance;
use near_sdk::borsh::io::{Error, ErrorKind, Read, Result, Write};
use near_sdk::borsh::{BorshDeserialize, BorshSerialize};
use std::ops::{Deref, DerefMut};

pub const STATE_VERSION: u32 = 1;

pub const MAGIC_SALE: &[u8; 8] = b"SCSAL001";
pub const MAGIC_SCARCE: &[u8; 8] = b"SCSCR001";
pub const MAGIC_COLLECTION: &[u8; 8] = b"SCCOL001";
pub const MAGIC_APP_POOL: &[u8; 8] = b"SCAPP001";
pub const MAGIC_OFFER: &[u8; 8] = b"SCOFF001";
pub const MAGIC_COLLECTION_OFFER: &[u8; 8] = b"SCCOF001";
pub const MAGIC_LAZY_LISTING: &[u8; 8] = b"SCLZY001";
pub const MAGIC_USER_STORAGE: &[u8; 8] = b"SCUSR001";

/// LookupMap stores one value as the whole buffer, so the wrapper may read it all.
/// IterableMap stores `ValueAndIndex { value, key_index }`, so the wrapper must
/// leave the trailing key index unread.
pub trait StoredRecord: BorshSerialize + BorshDeserialize + Clone {
    const MAGIC: &'static [u8; 8];
    const WHOLE_BUFFER: bool;
}

macro_rules! stored_record {
    ($ty:ty, $magic:expr, $whole:expr) => {
        impl StoredRecord for $ty {
            const MAGIC: &'static [u8; 8] = $magic;
            const WHOLE_BUFFER: bool = $whole;
        }
    };
}

stored_record!(Sale, MAGIC_SALE, false);
stored_record!(Scarce, MAGIC_SCARCE, false);
stored_record!(LazyCollection, MAGIC_COLLECTION, false);
stored_record!(Offer, MAGIC_OFFER, false);
stored_record!(CollectionOffer, MAGIC_COLLECTION_OFFER, false);
stored_record!(LazyListingRecord, MAGIC_LAZY_LISTING, false);
stored_record!(AppPool, MAGIC_APP_POOL, true);
stored_record!(UserStorageBalance, MAGIC_USER_STORAGE, true);

#[derive(Clone, Debug)]
pub struct Stored<T>(pub T);

impl<T> Deref for Stored<T> {
    type Target = T;
    fn deref(&self) -> &T {
        &self.0
    }
}

impl<T> DerefMut for Stored<T> {
    fn deref_mut(&mut self) -> &mut T {
        &mut self.0
    }
}

impl<T> From<T> for Stored<T> {
    fn from(value: T) -> Self {
        Self(value)
    }
}

impl<T: Default> Default for Stored<T> {
    fn default() -> Self {
        Self(T::default())
    }
}

impl<T> Stored<T> {
    pub fn into_inner(self) -> T {
        self.0
    }
}

impl<T: StoredRecord> BorshSerialize for Stored<T> {
    fn serialize<W: Write>(&self, writer: &mut W) -> Result<()> {
        writer.write_all(T::MAGIC)?;
        BorshSerialize::serialize(&self.0, writer)
    }
}

fn read_exact<R: Read>(reader: &mut R, buf: &mut [u8]) -> Result<usize> {
    let mut filled = 0;
    while filled < buf.len() {
        let n = reader.read(&mut buf[filled..])?;
        if n == 0 {
            break;
        }
        filled += n;
    }
    Ok(filled)
}

fn decode_legacy_after_prefix<T: BorshDeserialize, R: Read>(
    prefix: &[u8],
    reader: &mut R,
) -> Result<T> {
    // Re-feed the peeked prefix. IterableMap leaves a 4-byte key index after the
    // value, so this reader must not drain the rest of the buffer.
    let mut chained = PrefixReader {
        prefix,
        inner: reader,
    };
    T::deserialize_reader(&mut chained)
}

pub(crate) struct PrefixReader<'a, R> {
    pub(crate) prefix: &'a [u8],
    pub(crate) inner: &'a mut R,
}

impl<R: Read> Read for PrefixReader<'_, R> {
    fn read(&mut self, buf: &mut [u8]) -> Result<usize> {
        if !self.prefix.is_empty() {
            let n = self.prefix.len().min(buf.len());
            buf[..n].copy_from_slice(&self.prefix[..n]);
            self.prefix = &self.prefix[n..];
            return Ok(n);
        }
        self.inner.read(buf)
    }
}

impl<T: StoredRecord> BorshDeserialize for Stored<T> {
    fn deserialize_reader<R: Read>(reader: &mut R) -> Result<Self> {
        if T::WHOLE_BUFFER {
            let mut buf = Vec::new();
            let mut chunk = [0u8; 512];
            loop {
                let n = reader.read(&mut chunk)?;
                if n == 0 {
                    break;
                }
                buf.extend_from_slice(&chunk[..n]);
            }
            // LookupMap values are the whole buffer. A legacy UserStorageBalance
            // starts with a caller-chosen u128, so a prefix match is not proof of
            // an envelope. Accept the legacy layout only when it consumes every byte.
            if let Ok(value) = T::try_from_slice(&buf) {
                return Ok(Self(value));
            }
            if buf.starts_with(T::MAGIC) {
                let value = T::try_from_slice(&buf[T::MAGIC.len()..])?;
                return Ok(Self(value));
            }
            return Err(Error::new(
                ErrorKind::InvalidData,
                "stored record is neither the legacy layout nor a versioned envelope",
            ));
        }

        let mut peek = [0u8; 8];
        let filled = read_exact(reader, &mut peek)?;
        if filled == 8 && peek == *T::MAGIC {
            return Ok(Self(T::deserialize_reader(reader)?));
        }
        if filled == 0 {
            return Err(Error::new(ErrorKind::InvalidData, "empty stored record"));
        }
        Ok(Self(decode_legacy_after_prefix::<T, R>(
            &peek[..filled],
            reader,
        )?))
    }
}
