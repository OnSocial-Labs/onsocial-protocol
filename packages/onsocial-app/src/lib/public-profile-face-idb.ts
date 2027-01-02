import type { PublicProfileFaceSeed } from '@/lib/public-profile-face-seed';

const DB_NAME = 'onsocial-public-faces-v1';
const DB_VERSION = 1;
const STORE_NAME = 'faces';
const SAVED_AT_INDEX = 'savedAt';
export const PUBLIC_FACE_IDB_MAX_ENTRIES = 300;
export const PUBLIC_FACE_IDB_TTL_MS = 24 * 60 * 60 * 1000;
const WRITE_DEBOUNCE_MS = 250;

interface PersistedFaceRecord {
  accountId: string;
  savedAt: number;
  seed: PublicProfileFaceSeed;
}

let dbPromise: Promise<IDBDatabase | null> | null = null;
const pendingWrites = new Map<string, PublicProfileFaceSeed>();
let flushTimer: ReturnType<typeof setTimeout> | null = null;
let disabled = false;
let persistEpoch = 0;
let writeChain: Promise<void> = Promise.resolve();
let clearInFlight: Promise<void> | null = null;
let memoryClear: (() => void) | null = null;

/** Seed module registers the in-memory drop so this file stays type-only. */
export function registerPublicProfileFaceMemoryClear(clear: () => void): void {
  memoryClear = clear;
}

function enqueueWrite(work: () => Promise<void>): Promise<void> {
  const run = writeChain.then(work, work);
  writeChain = run.then(
    () => undefined,
    () => undefined
  );
  return run;
}

function dropQueuedWrites(): void {
  if (flushTimer != null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  pendingWrites.clear();
}

function hasIndexedDb(): boolean {
  return (
    !disabled &&
    typeof window !== 'undefined' &&
    typeof indexedDB !== 'undefined'
  );
}

function openFaceDb(): Promise<IDBDatabase | null> {
  if (!hasIndexedDb()) return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase | null>((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, {
            keyPath: 'accountId',
          });
          store.createIndex(SAVED_AT_INDEX, 'savedAt', { unique: false });
        }
      };
      request.onsuccess = () => {
        const db = request.result;
        db.onversionchange = () => {
          db.close();
          dbPromise = null;
        };
        // A blocked open can still succeed after the other tab closes.
        // If this attempt already gave up, close the late handle.
        if (dbPromise == null) {
          db.close();
          return;
        }
        resolve(db);
      };
      request.onerror = () => {
        disabled = true;
        resolve(null);
      };
      request.onblocked = () => {
        // Do not pin the session to a failed open. The next read retries.
        dbPromise = null;
        resolve(null);
      };
    } catch {
      disabled = true;
      resolve(null);
    }
  });
  return dbPromise;
}

function shouldPersistFace(seed: PublicProfileFaceSeed): boolean {
  return Boolean(
    seed.moodId != null ||
      seed.avatarMode != null ||
      seed.bannerMedia != null ||
      seed.avatarMedia != null ||
      seed.aboutKnown
  );
}

/**
 * Keep only the lean frame-0 layout shell on disk (~150–300 bytes per face).
 * Mutable depth fields (`offers`, `about`, `photos`, `links`, `memberships`)
 * and viewer pin holds stay memory-only so disk never flashes stale offers
 * or edited essays after a restart.
 */
export function sanitizePersistedFace(
  seed: PublicProfileFaceSeed
): PublicProfileFaceSeed {
  return {
    accountId: seed.accountId,
    displayName: seed.displayName,
    avatarUrl: seed.avatarUrl,
    bio: seed.bio,
    kind: seed.kind,
    isDao: seed.isDao,
    moodId: seed.moodId,
    avatarMode: seed.avatarMode,
    heroSource: seed.heroSource,
    countsKnown: seed.countsKnown,
    standingCount: seed.standingCount,
    standingWithCount: seed.standingWithCount,
    mutualStandingCount: seed.mutualStandingCount,
    endorsementsReceivedCount: seed.endorsementsReceivedCount,
    endorsementsGivenCount: seed.endorsementsGivenCount,
    postCount: seed.postCount,
    reputation: seed.reputation,
    reputationRank: seed.reputationRank,
    bannerUrl: seed.bannerUrl,
    bannerMedia: seed.bannerMedia,
    avatarMedia: seed.avatarMedia,
    links: null,
    linksKnown: false,
    linkNotes: null,
    linkLines: null,
    linkImages: null,
    location: seed.location,
    industry: seed.industry,
    about: null,
    lead: null,
    aboutAlign: null,
    tags: null,
    photoCount: null,
    photos: null,
    offers: null,
    offersKnown: false,
    articlePresence: seed.articlePresence,
    aboutKnown: false,
    memberships: null,
    songId: seed.songId,
    songStart: seed.songStart,
    bookId: seed.bookId,
    pinsKnown: seed.pinsKnown,
    songHoldsCopy: null,
    bookHoldsCopy: null,
  };
}

function pruneFaceStore(store: IDBObjectStore, now: number): void {
  const cutoff = now - PUBLIC_FACE_IDB_TTL_MS;
  const index = store.index(SAVED_AT_INDEX);
  const expired = index.openCursor(IDBKeyRange.upperBound(cutoff, true));
  expired.onsuccess = () => {
    const cursor = expired.result;
    if (!cursor) {
      trimFaceStore(store);
      return;
    }
    cursor.delete();
    cursor.continue();
  };
}

function trimFaceStore(store: IDBObjectStore): void {
  const countReq = store.count();
  countReq.onsuccess = () => {
    const overflow = countReq.result - PUBLIC_FACE_IDB_MAX_ENTRIES;
    if (overflow <= 0) return;
    const index = store.index(SAVED_AT_INDEX);
    let removed = 0;
    const cursorReq = index.openKeyCursor();
    cursorReq.onsuccess = () => {
      const cursor = cursorReq.result;
      if (!cursor || removed >= overflow) return;
      store.delete(cursor.primaryKey);
      removed += 1;
      cursor.continue();
    };
  };
}

async function flushPendingWrites(): Promise<void> {
  flushTimer = null;
  const epoch = persistEpoch;
  await enqueueWrite(async () => {
    if (epoch !== persistEpoch) {
      if (pendingWrites.size > 0 && flushTimer == null) {
        flushTimer = setTimeout(() => {
          void flushPendingWrites();
        }, WRITE_DEBOUNCE_MS);
      }
      return;
    }
    if (pendingWrites.size === 0) return;
    const batch = Array.from(pendingWrites.values());
    pendingWrites.clear();

    const db = await openFaceDb();
    if (!db || epoch !== persistEpoch) return;

    try {
      await new Promise<void>((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const now = Date.now();

        for (const seed of batch) {
          const record: PersistedFaceRecord = {
            accountId: seed.accountId,
            savedAt: now,
            seed: sanitizePersistedFace(seed),
          };
          store.put(record);
        }

        pruneFaceStore(store, now);

        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
        tx.onabort = () => resolve();
      });
    } catch {
      // Quota or private-browsing errors stay silent.
    }
  });
}

async function clearFaceStore(): Promise<void> {
  const db = await openFaceDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Quota or private-browsing errors stay silent.
  }
}

/**
 * Drop queued writes, the hydrated memory copy, and the on-disk faces.
 * Repeated calls share one in-flight clear so a later sign-out reset cannot
 * erase seeds written after the first clear finished.
 */
export function clearPersistedPublicProfileFaces(): Promise<void> {
  if (clearInFlight) return clearInFlight;
  persistEpoch += 1;
  dropQueuedWrites();
  try {
    memoryClear?.();
  } catch {
    // Memory drop stays best-effort; disk clear still runs.
  }
  clearInFlight = enqueueWrite(() => clearFaceStore()).finally(() => {
    clearInFlight = null;
  });
  return clearInFlight;
}

export function queuePublicProfileFacePersist(
  seed: PublicProfileFaceSeed
): void {
  if (!hasIndexedDb() || !shouldPersistFace(seed)) return;
  pendingWrites.set(seed.accountId, seed);
  if (flushTimer != null) return;
  flushTimer = setTimeout(() => {
    void flushPendingWrites();
  }, WRITE_DEBOUNCE_MS);
}

export function queuePublicProfileFacesPersist(
  seeds: readonly PublicProfileFaceSeed[]
): void {
  if (!hasIndexedDb()) return;
  let queued = false;
  for (const seed of seeds) {
    if (!shouldPersistFace(seed)) continue;
    pendingWrites.set(seed.accountId, seed);
    queued = true;
  }
  if (!queued || flushTimer != null) return;
  flushTimer = setTimeout(() => {
    void flushPendingWrites();
  }, WRITE_DEBOUNCE_MS);
}

export async function readPersistedPublicProfileFaces(
  now = Date.now()
): Promise<PublicProfileFaceSeed[]> {
  const db = await openFaceDb();
  if (!db) return [];

  try {
    return await new Promise<PublicProfileFaceSeed[]>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const records = Array.isArray(req.result)
          ? (req.result as PersistedFaceRecord[])
          : [];
        const cutoff = now - PUBLIC_FACE_IDB_TTL_MS;
        const fresh: PublicProfileFaceSeed[] = [];
        for (const rec of records) {
          if (
            rec &&
            typeof rec.accountId === 'string' &&
            typeof rec.savedAt === 'number' &&
            rec.savedAt >= cutoff &&
            rec.seed &&
            typeof rec.seed === 'object'
          ) {
            fresh.push(rec.seed);
          }
        }
        resolve(fresh);
        void pruneExpiredPublicProfileFaces(now);
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

async function pruneExpiredPublicProfileFaces(now: number): Promise<void> {
  const db = await openFaceDb();
  if (!db) return;
  try {
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      pruneFaceStore(tx.objectStore(STORE_NAME), now);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
      tx.onabort = () => resolve();
    });
  } catch {
    // Quota or private-browsing errors stay silent.
  }
}

export function resetPublicProfileFaceIdbForTests(): void {
  if (flushTimer != null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  pendingWrites.clear();
  dbPromise = null;
  disabled = false;
  persistEpoch = 0;
  writeChain = Promise.resolve();
  clearInFlight = null;
}
