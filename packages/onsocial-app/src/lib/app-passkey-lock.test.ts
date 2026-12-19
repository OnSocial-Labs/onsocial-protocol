/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest';
import {
  generateEd25519Key,
  sessionId,
  type StoredSession,
} from '@onsocial/sdk/advanced';
import {
  APP_PASSKEY_LOCK_SESSION_KEY,
  APP_PASSKEY_LOCK_STORAGE_KEY,
  APP_PASSKEY_LOCK_UNAVAILABLE,
  appPasskeyLockActive,
  appPasskeyLockEnabled,
  disableAppPasskeyLock,
  enableAppPasskeyLock,
  enableAppPasskeyLockFromDevice,
  readAppPasskeyLockRecord,
  resetAppPasskeyLockMemory,
  unlockAppPasskeyLock,
} from '@/lib/app-passkey-lock';
import { getAppSocialSessionStore } from '@/lib/app-social-session';
import { resetBrowserStorageMemory } from '@/lib/browser-storage';
import {
  DM_DEVICE_DB,
  DM_DEVICE_STORE,
  readDmDevice,
  rewriteDmDevicesForPasskeyLock,
  writeDmDevice,
} from '@/features/messages/dm-device-store';
import { bytesToBase64, generateDmDevice } from '@onsocial/sdk';

const accountId = 'alice.testnet';

function readIndexedDbFactory(): IDBFactory | null {
  try {
    return window.indexedDB ?? null;
  } catch {
    return null;
  }
}

async function readIndexedDmDeviceRecord(
  id: string
): Promise<Record<string, unknown> | null> {
  const indexedDB = readIndexedDbFactory();
  if (!indexedDB) return null;
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open(DM_DEVICE_DB, 1);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Device store failed'));
  });
  try {
    if (!db.objectStoreNames.contains(DM_DEVICE_STORE)) return null;
    return await new Promise<Record<string, unknown> | null>(
      (resolve, reject) => {
        const tx = db.transaction(DM_DEVICE_STORE, 'readonly');
        const request = tx
          .objectStore(DM_DEVICE_STORE)
          .get(id.trim().toLowerCase());
        request.onsuccess = () =>
          resolve((request.result as Record<string, unknown>) ?? null);
        request.onerror = () =>
          reject(request.error ?? new Error('Device store failed'));
      }
    );
  } finally {
    db.close();
  }
}

async function readStoredDmDeviceRecord(
  id: string
): Promise<Record<string, unknown>> {
  const indexed = await readIndexedDmDeviceRecord(id);
  if (indexed) return indexed;
  const raw = window.localStorage.getItem(
    `onsocial.dm.device.${id.trim().toLowerCase()}`
  );
  expect(raw).toBeTruthy();
  return JSON.parse(raw ?? '{}') as Record<string, unknown>;
}

function installMemoryIndexedDb(): void {
  const databases = new Map<
    string,
    {
      stores: Map<string, { keyPath: string; rows: Map<string, unknown> }>;
    }
  >();

  function request<T>(run: () => T) {
    const req: {
      result: T | undefined;
      error: Error | null;
      onsuccess: ((event: { target: typeof req }) => void) | null;
      onerror: ((event: { target: typeof req }) => void) | null;
      onupgradeneeded: ((event: { target: typeof req }) => void) | null;
    } = {
      result: undefined,
      error: null,
      onsuccess: null,
      onerror: null,
      onupgradeneeded: null,
    };
    queueMicrotask(() => {
      try {
        req.result = run();
        req.onsuccess?.({ target: req });
      } catch (error) {
        req.error = error instanceof Error ? error : new Error('idb');
        req.onerror?.({ target: req });
      }
    });
    return req;
  }

  const factory = {
    open(name: string) {
      const req = request(() => {
        let dbState = databases.get(name);
        const created = !dbState;
        if (!dbState) {
          dbState = { stores: new Map() };
          databases.set(name, dbState);
        }
        const db = {
          objectStoreNames: {
            contains: (storeName: string) => dbState!.stores.has(storeName),
          },
          createObjectStore(storeName: string, opts: { keyPath: string }) {
            dbState!.stores.set(storeName, {
              keyPath: opts.keyPath,
              rows: new Map(),
            });
            return {};
          },
          close() {},
          transaction(storeName: string) {
            const store = dbState!.stores.get(storeName);
            if (!store) throw new Error('Device store failed');
            const tx: {
              oncomplete: (() => void) | null;
              onerror: (() => void) | null;
              error: Error | null;
              objectStore: () => {
                get: (key: string) => ReturnType<typeof request>;
                getAll: () => ReturnType<typeof request>;
                put: (
                  value: Record<string, unknown>
                ) => ReturnType<typeof request>;
                delete: (key: string) => ReturnType<typeof request>;
              };
            } = {
              oncomplete: null,
              onerror: null,
              error: null,
              objectStore: () => ({
                get: (key: string) =>
                  request(() => store.rows.get(key) ?? undefined),
                getAll: () => request(() => [...store.rows.values()]),
                put: (value: Record<string, unknown>) =>
                  request(() => {
                    store.rows.set(String(value[store.keyPath]), value);
                    queueMicrotask(() => tx.oncomplete?.());
                    return undefined;
                  }),
                delete: (key: string) =>
                  request(() => {
                    store.rows.delete(key);
                    queueMicrotask(() => tx.oncomplete?.());
                    return undefined;
                  }),
              }),
            };
            return tx;
          },
        };
        req.result = db as never;
        if (created) {
          req.onupgradeneeded?.({ target: req });
        }
        return db;
      });
      return req;
    },
    deleteDatabase(name: string) {
      return request(() => {
        databases.delete(name);
        return undefined;
      });
    },
  };

  Object.defineProperty(window, 'indexedDB', {
    configurable: true,
    value: factory,
  });
}

async function clearIndexedDmDevices(): Promise<void> {
  const indexedDB = readIndexedDbFactory();
  if (!indexedDB) return;
  await new Promise<void>((resolve, reject) => {
    const request = indexedDB.deleteDatabase(DM_DEVICE_DB);
    request.onsuccess = () => resolve();
    request.onerror = () =>
      reject(request.error ?? new Error('Device store failed'));
    request.onblocked = () => resolve();
  });
}

async function storeSession(): Promise<StoredSession> {
  const key = await generateEd25519Key();
  const stored: StoredSession = {
    v: 2,
    accountId,
    contract: 'core',
    contractId: 'core.onsocial.testnet',
    network: 'testnet',
    publicKey: key.publicKey,
    secretSeedB64u: key.secretSeedB64u,
    path: `${accountId}/`,
    lastNonce: 1,
    methodNames: ['execute_session'],
  };
  await getAppSocialSessionStore().set(
    sessionId(accountId, 'core', `${accountId}/`),
    stored
  );
  return stored;
}

describe('app passkey lock', () => {
  afterEach(async () => {
    resetAppPasskeyLockMemory();
    resetBrowserStorageMemory();
    window.localStorage.clear();
    window.sessionStorage.clear();
    await clearIndexedDmDevices();
  });

  it('stays off until a passkey backup enables it', () => {
    expect(appPasskeyLockEnabled()).toBe(false);
    expect(appPasskeyLockActive()).toBe(false);
  });

  it('creates a local lock passkey when no DM backup exists', async () => {
    const calls: Array<{ mode: string; credentialId?: string | null }> = [];
    const prf = crypto.getRandomValues(new Uint8Array(32));
    const result = await enableAppPasskeyLockFromDevice({
      accountId,
      passkeyAvailable: true,
      readBackupCredentialId: async () => null,
      requestPrf: async (input) => {
        calls.push({ mode: input.mode, credentialId: input.credentialId });
        return { prf, credentialId: 'local-lock-cred' };
      },
      rewriteDevices: async () => undefined,
    });
    expect(result).toEqual({ ok: true });
    expect(calls).toEqual([{ mode: 'create', credentialId: undefined }]);
    expect(readAppPasskeyLockRecord()).toEqual({
      enabled: true,
      accountId,
      credentialId: 'local-lock-cred',
    });
  });

  it('reuses an existing DM backup passkey', async () => {
    const calls: Array<{ mode: string; credentialId?: string | null }> = [];
    const prf = crypto.getRandomValues(new Uint8Array(32));
    const result = await enableAppPasskeyLockFromDevice({
      accountId,
      passkeyAvailable: true,
      readBackupCredentialId: async () => 'backup-cred',
      requestPrf: async (input) => {
        calls.push({ mode: input.mode, credentialId: input.credentialId });
        return { prf, credentialId: 'backup-cred' };
      },
      rewriteDevices: async () => undefined,
    });
    expect(result).toEqual({ ok: true });
    expect(calls).toEqual([{ mode: 'get', credentialId: 'backup-cred' }]);
    expect(readAppPasskeyLockRecord()?.credentialId).toBe('backup-cred');
  });

  it('leaves the lock off when backup lookup throws', async () => {
    const calls: Array<{ mode: string; credentialId?: string | null }> = [];
    const result = await enableAppPasskeyLockFromDevice({
      accountId,
      passkeyAvailable: true,
      readBackupCredentialId: async () => {
        throw new Error('backup lookup failed');
      },
      requestPrf: async (input) => {
        calls.push({ mode: input.mode, credentialId: input.credentialId });
        return {
          prf: crypto.getRandomValues(new Uint8Array(32)),
          credentialId: 'should-not-create',
        };
      },
      rewriteDevices: async () => undefined,
    });
    expect(result).toEqual({
      ok: false,
      message: 'Passkey lock stayed off.',
    });
    expect(calls).toEqual([]);
    expect(appPasskeyLockEnabled()).toBe(false);
    expect(readAppPasskeyLockRecord()).toBeNull();
  });

  it('leaves the lock off when the device cannot use a passkey', async () => {
    const requestPrf = async () => {
      throw new Error('requestPrf should not run');
    };
    const result = await enableAppPasskeyLockFromDevice({
      accountId,
      passkeyAvailable: false,
      readBackupCredentialId: async () => 'backup-cred',
      requestPrf,
      rewriteDevices: async () => undefined,
    });
    expect(result).toEqual({
      ok: false,
      message: APP_PASSKEY_LOCK_UNAVAILABLE,
    });
    expect(appPasskeyLockEnabled()).toBe(false);
    expect(readAppPasskeyLockRecord()).toBeNull();
  });

  it('encrypts the session secret and DM device keys at rest', async () => {
    const stored = await storeSession();
    const device = generateDmDevice();
    await writeDmDevice(accountId, device);
    const prf = crypto.getRandomValues(new Uint8Array(32));

    await enableAppPasskeyLock({
      accountId,
      credentialId: 'cred-1',
      prf,
      rewriteDevices: () => rewriteDmDevicesForPasskeyLock(true),
    });

    const sessionRaw = window.localStorage.getItem(
      `onsocial.app.session.${sessionId(accountId, 'core', `${accountId}/`)}`
    );
    expect(sessionRaw).toBeTruthy();
    expect(sessionRaw).not.toContain(stored.secretSeedB64u);
    expect(JSON.parse(sessionRaw ?? '{}').osLock).toBe(1);

    const deviceRecord = await readStoredDmDeviceRecord(accountId);
    expect(deviceRecord).toBeTruthy();
    expect(JSON.stringify(deviceRecord)).not.toContain(
      bytesToBase64(device.ed25519SecretKey)
    );
    expect(deviceRecord.osLock).toBe(1);

    const opened = await getAppSocialSessionStore().get(
      sessionId(accountId, 'core', `${accountId}/`)
    );
    expect(opened?.secretSeedB64u).toBe(stored.secretSeedB64u);
    const restoredDevice = await readDmDevice(accountId);
    expect(restoredDevice?.id).toBe(device.id);
  });

  it('locks after the session wrap key is gone and unlocks with the same PRF', async () => {
    const stored = await storeSession();
    const prf = crypto.getRandomValues(new Uint8Array(32));
    await enableAppPasskeyLock({
      accountId,
      credentialId: 'cred-1',
      prf,
      rewriteDevices: () => rewriteDmDevicesForPasskeyLock(true),
    });

    window.sessionStorage.removeItem(APP_PASSKEY_LOCK_SESSION_KEY);
    resetBrowserStorageMemory();
    resetAppPasskeyLockMemory();
    expect(appPasskeyLockActive()).toBe(true);
    await expect(
      getAppSocialSessionStore().get(
        sessionId(accountId, 'core', `${accountId}/`)
      )
    ).resolves.toBeNull();

    await unlockAppPasskeyLock(prf);
    expect(appPasskeyLockActive()).toBe(false);
    const opened = await getAppSocialSessionStore().get(
      sessionId(accountId, 'core', `${accountId}/`)
    );
    expect(opened?.secretSeedB64u).toBe(stored.secretSeedB64u);
  });

  it('keeps the wrap key in sessionStorage so a reload stays unlocked', async () => {
    const prf = crypto.getRandomValues(new Uint8Array(32));
    await enableAppPasskeyLock({
      accountId,
      credentialId: 'cred-1',
      prf,
      rewriteDevices: async () => undefined,
    });
    expect(
      window.sessionStorage.getItem(APP_PASSKEY_LOCK_SESSION_KEY)
    ).toBeTruthy();
    resetAppPasskeyLockMemory();
    expect(appPasskeyLockActive()).toBe(false);
  });

  it('writes plaintext secrets again when the lock turns off', async () => {
    const stored = await storeSession();
    const prf = crypto.getRandomValues(new Uint8Array(32));
    await enableAppPasskeyLock({
      accountId,
      credentialId: 'cred-1',
      prf,
      rewriteDevices: () => rewriteDmDevicesForPasskeyLock(true),
    });
    await disableAppPasskeyLock({
      prf,
      rewriteDevices: () => rewriteDmDevicesForPasskeyLock(false),
    });
    expect(
      window.localStorage.getItem(APP_PASSKEY_LOCK_STORAGE_KEY)
    ).toBeNull();
    const raw = window.localStorage.getItem(
      `onsocial.app.session.${sessionId(accountId, 'core', `${accountId}/`)}`
    );
    expect(raw).toContain(stored.secretSeedB64u);
  });

  it('keeps the lock record when disable cannot open a stored secret', async () => {
    await storeSession();
    const prf = crypto.getRandomValues(new Uint8Array(32));
    await enableAppPasskeyLock({
      accountId,
      credentialId: 'cred-1',
      prf,
      rewriteDevices: () => rewriteDmDevicesForPasskeyLock(true),
      restoreDevices: () => rewriteDmDevicesForPasskeyLock(false),
    });
    const sessionKey = `onsocial.app.session.${sessionId(accountId, 'core', `${accountId}/`)}`;
    const sealed = JSON.parse(
      window.localStorage.getItem(sessionKey) ?? '{}'
    ) as {
      osLock: 1;
      nonce: string;
      ciphertext: string;
    };
    window.localStorage.setItem(
      sessionKey,
      JSON.stringify({ ...sealed, ciphertext: 'AAAA' })
    );
    await expect(
      disableAppPasskeyLock({
        prf,
        rewriteDevices: () => rewriteDmDevicesForPasskeyLock(false),
      })
    ).rejects.toThrow(/could not open a stored secret/);
    expect(readAppPasskeyLockRecord()?.credentialId).toBe('cred-1');
    expect(appPasskeyLockEnabled()).toBe(true);
  });

  it('leaves the lock off when device rewrite fails during enable', async () => {
    const stored = await storeSession();
    const prf = crypto.getRandomValues(new Uint8Array(32));
    await expect(
      enableAppPasskeyLock({
        accountId,
        credentialId: 'cred-1',
        prf,
        rewriteDevices: async () => {
          throw new Error('device rewrite failed');
        },
        restoreDevices: () => rewriteDmDevicesForPasskeyLock(false),
      })
    ).rejects.toThrow(/device rewrite failed/);
    expect(appPasskeyLockEnabled()).toBe(false);
    expect(readAppPasskeyLockRecord()).toBeNull();
    const raw = window.localStorage.getItem(
      `onsocial.app.session.${sessionId(accountId, 'core', `${accountId}/`)}`
    );
    expect(raw).toContain(stored.secretSeedB64u);
  });

  it('re-seals session secrets when disable fails after unwrapping', async () => {
    const stored = await storeSession();
    const prf = crypto.getRandomValues(new Uint8Array(32));
    await enableAppPasskeyLock({
      accountId,
      credentialId: 'cred-1',
      prf,
      rewriteDevices: () => rewriteDmDevicesForPasskeyLock(true),
      restoreDevices: () => rewriteDmDevicesForPasskeyLock(false),
    });
    await expect(
      disableAppPasskeyLock({
        prf,
        rewriteDevices: async () => {
          throw new Error('device rewrite failed');
        },
      })
    ).rejects.toThrow(/device rewrite failed/);
    const raw = window.localStorage.getItem(
      `onsocial.app.session.${sessionId(accountId, 'core', `${accountId}/`)}`
    );
    expect(raw).toBeTruthy();
    expect(raw).not.toContain(stored.secretSeedB64u);
    expect(JSON.parse(raw ?? '{}').osLock).toBe(1);
    expect(readAppPasskeyLockRecord()?.credentialId).toBe('cred-1');
    expect(appPasskeyLockEnabled()).toBe(true);
    expect(
      window.sessionStorage.getItem(APP_PASSKEY_LOCK_SESSION_KEY)
    ).toBeTruthy();
  });

  it('keeps the lock on when enable rollback fails', async () => {
    const stored = await storeSession();
    const prf = crypto.getRandomValues(new Uint8Array(32));
    await expect(
      enableAppPasskeyLock({
        accountId,
        credentialId: 'cred-1',
        prf,
        rewriteDevices: async () => {
          throw new Error('device rewrite failed');
        },
        restoreDevices: async () => {
          throw new Error('device restore failed');
        },
      })
    ).rejects.toThrow(/device rewrite failed/);
    const raw = window.localStorage.getItem(
      `onsocial.app.session.${sessionId(accountId, 'core', `${accountId}/`)}`
    );
    expect(raw).toBeTruthy();
    expect(raw).not.toContain(stored.secretSeedB64u);
    expect(JSON.parse(raw ?? '{}').osLock).toBe(1);
    expect(readAppPasskeyLockRecord()?.credentialId).toBe('cred-1');
    expect(appPasskeyLockEnabled()).toBe(true);
    expect(
      window.sessionStorage.getItem(APP_PASSKEY_LOCK_SESSION_KEY)
    ).toBeTruthy();
    const opened = await getAppSocialSessionStore().get(
      sessionId(accountId, 'core', `${accountId}/`)
    );
    expect(opened?.secretSeedB64u).toBe(stored.secretSeedB64u);
    resetAppPasskeyLockMemory();
    window.sessionStorage.removeItem(APP_PASSKEY_LOCK_SESSION_KEY);
    expect(appPasskeyLockActive()).toBe(true);
    await expect(
      getAppSocialSessionStore().get(
        sessionId(accountId, 'core', `${accountId}/`)
      )
    ).resolves.toBeNull();
  });

  it('re-seals an IndexedDB device when disable fails after a plaintext row', async () => {
    installMemoryIndexedDb();
    const device = generateDmDevice();
    await writeDmDevice(accountId, device);
    const prf = crypto.getRandomValues(new Uint8Array(32));
    await enableAppPasskeyLock({
      accountId,
      credentialId: 'cred-1',
      prf,
      rewriteDevices: () => rewriteDmDevicesForPasskeyLock(true),
      restoreDevices: () => rewriteDmDevicesForPasskeyLock(false),
    });
    await expect(
      disableAppPasskeyLock({
        prf,
        rewriteDevices: async () => {
          await rewriteDmDevicesForPasskeyLock(false);
          throw new Error('device rewrite failed');
        },
        resealDevices: () => rewriteDmDevicesForPasskeyLock(true),
      })
    ).rejects.toThrow(/device rewrite failed/);
    const record = await readIndexedDmDeviceRecord(accountId);
    expect(record).toBeTruthy();
    expect(record?.osLock).toBe(1);
    expect(JSON.stringify(record)).not.toContain(
      bytesToBase64(device.ed25519SecretKey)
    );
    expect(readAppPasskeyLockRecord()?.credentialId).toBe('cred-1');
    expect(appPasskeyLockEnabled()).toBe(true);
  });

  it('re-seals an IndexedDB device when enable rollback keeps the lock on', async () => {
    installMemoryIndexedDb();
    const device = generateDmDevice();
    await writeDmDevice(accountId, device);
    const prf = crypto.getRandomValues(new Uint8Array(32));
    await expect(
      enableAppPasskeyLock({
        accountId,
        credentialId: 'cred-1',
        prf,
        rewriteDevices: async () => {
          await rewriteDmDevicesForPasskeyLock(true);
          throw new Error('device rewrite failed');
        },
        restoreDevices: async () => {
          await rewriteDmDevicesForPasskeyLock(false);
          throw new Error('device restore failed');
        },
      })
    ).rejects.toThrow(/device rewrite failed/);
    const record = await readIndexedDmDeviceRecord(accountId);
    expect(record).toBeTruthy();
    expect(record?.osLock).toBe(1);
    expect(JSON.stringify(record)).not.toContain(
      bytesToBase64(device.ed25519SecretKey)
    );
    expect(readAppPasskeyLockRecord()?.credentialId).toBe('cred-1');
    expect(appPasskeyLockEnabled()).toBe(true);
  });

  it('maps a missing passkey PRF to the lock unavailable hint', async () => {
    const result = await enableAppPasskeyLockFromDevice({
      accountId,
      passkeyAvailable: true,
      readBackupCredentialId: async () => null,
      requestPrf: async () => {
        throw new Error('This passkey does not support history backup.');
      },
      rewriteDevices: async () => undefined,
    });
    expect(result).toEqual({
      ok: false,
      message: APP_PASSKEY_LOCK_UNAVAILABLE,
    });
    expect(appPasskeyLockEnabled()).toBe(false);
  });

  it('drops a memory-fallback session on delete', async () => {
    const stored = await storeSession();
    const prf = crypto.getRandomValues(new Uint8Array(32));
    await enableAppPasskeyLock({
      accountId,
      credentialId: 'cred-1',
      prf,
      rewriteDevices: async () => undefined,
    });
    const id = sessionId(accountId, 'core', `${accountId}/`);
    const descriptor = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('denied');
      },
    });
    try {
      await getAppSocialSessionStore().set(id, stored);
      expect(await getAppSocialSessionStore().get(id)).toEqual(
        expect.objectContaining({ secretSeedB64u: stored.secretSeedB64u })
      );
      await getAppSocialSessionStore().delete(id);
      expect(await getAppSocialSessionStore().get(id)).toBeNull();
    } finally {
      if (descriptor) Object.defineProperty(window, 'localStorage', descriptor);
    }
  });
});
