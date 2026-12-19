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
  appPasskeyLockActive,
  appPasskeyLockEnabled,
  disableAppPasskeyLock,
  enableAppPasskeyLock,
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
});
