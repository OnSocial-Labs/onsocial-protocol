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
  readDmDevice,
  rewriteDmDevicesForPasskeyLock,
  writeDmDevice,
} from '@/features/messages/dm-device-store';
import { generateDmDevice } from '@onsocial/sdk';

const accountId = 'alice.testnet';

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
  afterEach(() => {
    resetAppPasskeyLockMemory();
    resetBrowserStorageMemory();
    window.localStorage.clear();
    window.sessionStorage.clear();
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

    const deviceRaw = window.localStorage.getItem(
      `onsocial.dm.device.${accountId}`
    );
    if (deviceRaw) {
      expect(deviceRaw).not.toContain(
        Buffer.from(device.ed25519SecretKey).toString('base64')
      );
    }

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
