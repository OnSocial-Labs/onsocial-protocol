/** @vitest-environment jsdom */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearPublicProfileFaceCacheForTests,
  hydratePublicProfileFacesFromIdb,
  peekPublicProfileFace,
  seedPublicProfileFace,
} from '@/lib/public-profile-face-seed';
import { readPersistedPublicProfileFaces } from '@/lib/public-profile-face-idb';
import { resolveProfilePlaceSeed } from '@/lib/profile-place-open';
import { resetViewerScopedClientState } from '@/lib/viewer-scoped-client-state';

type FaceRecord = {
  accountId: string;
  savedAt: number;
  seed: { accountId: string; displayName: string };
};

function installFakeIndexedDb(): { records: Map<string, FaceRecord> } {
  const records = new Map<string, FaceRecord>();

  class FakeRequest<T> {
    result!: T;
    error: DOMException | null = null;
    onsuccess: ((event: { target: FakeRequest<T> }) => void) | null = null;
    onerror: ((event: { target: FakeRequest<T> }) => void) | null = null;
    onupgradeneeded: ((event: { target: FakeRequest<T> }) => void) | null =
      null;
    onblocked: ((event: { target: FakeRequest<T> }) => void) | null = null;
    succeed(value: T) {
      this.result = value;
      queueMicrotask(() => this.onsuccess?.({ target: this }));
    }
  }

  const store = {
    index() {
      return {
        openCursor() {
          const req = new FakeRequest<null>();
          req.succeed(null);
          return req;
        },
        openKeyCursor() {
          const req = new FakeRequest<null>();
          req.succeed(null);
          return req;
        },
      };
    },
    put(record: FaceRecord) {
      records.set(record.accountId, record);
    },
    getAll() {
      const req = new FakeRequest<FaceRecord[]>();
      req.succeed(Array.from(records.values()));
      return req;
    },
    count() {
      const req = new FakeRequest<number>();
      req.succeed(records.size);
      return req;
    },
    delete(key: string) {
      records.delete(key);
    },
    clear() {
      records.clear();
    },
  };

  const db = {
    objectStoreNames: { contains: (name: string) => name === 'faces' },
    createObjectStore() {
      return {
        createIndex() {
          return undefined;
        },
      };
    },
    transaction() {
      const tx = {
        objectStore() {
          return store;
        },
        oncomplete: null as (() => void) | null,
        onerror: null as (() => void) | null,
        onabort: null as (() => void) | null,
      };
      queueMicrotask(() => tx.oncomplete?.());
      return tx;
    },
    close() {},
    onversionchange: null as (() => void) | null,
  };

  const indexedDB = {
    open() {
      const req = new FakeRequest<typeof db>();
      queueMicrotask(() => {
        req.result = db;
        req.onupgradeneeded?.({ target: req });
        req.onsuccess?.({ target: req });
      });
      return req;
    },
  };

  Object.defineProperty(window, 'indexedDB', {
    configurable: true,
    value: indexedDB,
  });
  Object.defineProperty(globalThis, 'indexedDB', {
    configurable: true,
    value: indexedDB,
  });
  Object.defineProperty(window, 'IDBKeyRange', {
    configurable: true,
    value: { upperBound: () => ({}) },
  });

  return { records };
}

async function persistVisitedFace(displayName: string): Promise<void> {
  seedPublicProfileFace({
    accountId: 'visited.near',
    displayName,
    moodId: 'broadsheet',
  });
  await vi.advanceTimersByTimeAsync(250);
  await Promise.resolve();
  await Promise.resolve();
}

describe('public profile face sign-out', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    installFakeIndexedDb();
    clearPublicProfileFaceCacheForTests();
  });

  afterEach(() => {
    void resetViewerScopedClientState({
      previousAccountId: null,
      nextAccountId: 'viewer-a.near',
    });
    clearPublicProfileFaceCacheForTests();
    vi.useRealTimers();
  });

  it('does not paint the previous viewer saved face after sign-out', async () => {
    await persistVisitedFace('Saved Face Name');
    expect(peekPublicProfileFace('visited.near')?.displayName).toBe(
      'Saved Face Name'
    );
    expect(
      (await readPersistedPublicProfileFaces()).map((row) => row.displayName)
    ).toEqual(['Saved Face Name']);

    await resetViewerScopedClientState({
      previousAccountId: 'viewer-a.near',
      nextAccountId: null,
    });

    expect(peekPublicProfileFace('visited.near')).toBeUndefined();
    expect(resolveProfilePlaceSeed('visited.near').displayName).not.toBe(
      'Saved Face Name'
    );
    expect(await readPersistedPublicProfileFaces()).toEqual([]);
  });

  it('drops a face still waiting on the 250 ms write debounce', async () => {
    seedPublicProfileFace({
      accountId: 'visited.near',
      displayName: 'Debounced Face',
      moodId: 'broadsheet',
    });

    await resetViewerScopedClientState({
      previousAccountId: 'viewer-a.near',
      nextAccountId: null,
    });
    await vi.advanceTimersByTimeAsync(250);
    await Promise.resolve();
    await Promise.resolve();

    expect(peekPublicProfileFace('visited.near')).toBeUndefined();
    expect(await readPersistedPublicProfileFaces()).toEqual([]);
  });

  it('drops a face whose IndexedDB flush is already in flight', async () => {
    seedPublicProfileFace({
      accountId: 'visited.near',
      displayName: 'Flushing Face',
      moodId: 'broadsheet',
    });
    const flushStarted = vi.advanceTimersByTimeAsync(250);

    await resetViewerScopedClientState({
      previousAccountId: 'viewer-a.near',
      nextAccountId: null,
    });
    await flushStarted;
    await Promise.resolve();
    await Promise.resolve();

    expect(peekPublicProfileFace('visited.near')).toBeUndefined();
    expect(await readPersistedPublicProfileFaces()).toEqual([]);
  });

  it('keeps the saved face across a reload while the same viewer stays signed in', async () => {
    await persistVisitedFace('Saved Face Name');
    clearPublicProfileFaceCacheForTests();

    await hydratePublicProfileFacesFromIdb();

    expect(peekPublicProfileFace('visited.near')?.displayName).toBe(
      'Saved Face Name'
    );
    expect(resolveProfilePlaceSeed('visited.near').displayName).toBe(
      'Saved Face Name'
    );
  });
});
