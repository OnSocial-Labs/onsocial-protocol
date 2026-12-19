import {
  listLocalKeys,
  readLocalItem,
  readSessionItem,
  removeLocalItem,
  removeSessionItem,
  writeLocalItem,
  writeSessionItem,
} from '@/lib/browser-storage';

export const APP_PASSKEY_LOCK_STORAGE_KEY = 'onsocial.app.passkey-lock';
export const APP_PASSKEY_LOCK_SESSION_KEY = 'onsocial.app.passkey-lock.session';
export const APP_PASSKEY_LOCK_EVENT = 'onsocial:passkeylockchange';
export const APP_PASSKEY_LOCK_ATTR = 'data-app-passkey-locked';
export const APP_PASSKEY_LOCK_UNAVAILABLE =
  "This device can't lock with a passkey.";
export const APP_SESSION_STORAGE_PREFIX = 'onsocial.app.session.';
export const DM_DEVICE_STORAGE_PREFIX = 'onsocial.dm.device.';

const LOCK_WRAP_INFO = 'onsocial-app-v1/passkey-lock';
const WRAP_KEY_BYTES = 32;

export interface AppPasskeyLockRecord {
  enabled: true;
  accountId: string;
  credentialId: string;
}

export interface AppPasskeyLockEnvelope {
  osLock: 1;
  nonce: string;
  ciphertext: string;
}

type LockListener = () => void;

const listeners = new Set<LockListener>();
let memoryWrapKey: Uint8Array | null = null;

function emitLockChange(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(APP_PASSKEY_LOCK_EVENT));
  }
  for (const listener of listeners) listener();
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array | null {
  try {
    const binary = atob(value);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function asBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
}

export function isPasskeyLockEnvelope(
  value: unknown
): value is AppPasskeyLockEnvelope {
  if (!value || typeof value !== 'object') return false;
  const row = value as Partial<AppPasskeyLockEnvelope>;
  return (
    row.osLock === 1 &&
    typeof row.nonce === 'string' &&
    typeof row.ciphertext === 'string'
  );
}

export function readAppPasskeyLockRecord(): AppPasskeyLockRecord | null {
  const raw = readLocalItem(APP_PASSKEY_LOCK_STORAGE_KEY);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<AppPasskeyLockRecord>;
    if (
      parsed.enabled === true &&
      typeof parsed.accountId === 'string' &&
      parsed.accountId.trim() &&
      typeof parsed.credentialId === 'string' &&
      parsed.credentialId.trim()
    ) {
      return {
        enabled: true,
        accountId: parsed.accountId.trim().toLowerCase(),
        credentialId: parsed.credentialId.trim(),
      };
    }
  } catch {
    return null;
  }
  return null;
}

export function appPasskeyLockEnabled(): boolean {
  return readAppPasskeyLockRecord() != null;
}

function readSessionWrapKey(): Uint8Array | null {
  const raw = readSessionItem(APP_PASSKEY_LOCK_SESSION_KEY);
  if (!raw) return null;
  const bytes = base64ToBytes(raw);
  if (!bytes || bytes.length !== WRAP_KEY_BYTES) return null;
  return bytes;
}

export function appPasskeyLockUnlocked(): boolean {
  if (!appPasskeyLockEnabled()) return true;
  if (memoryWrapKey) return true;
  const stored = readSessionWrapKey();
  if (!stored) return false;
  memoryWrapKey = stored;
  return true;
}

export function appPasskeyLockActive(): boolean {
  return appPasskeyLockEnabled() && !appPasskeyLockUnlocked();
}

function currentWrapKey(): Uint8Array | null {
  if (memoryWrapKey) return memoryWrapKey;
  const stored = readSessionWrapKey();
  if (stored) memoryWrapKey = stored;
  return memoryWrapKey;
}

async function deriveWrapKey(prf: Uint8Array): Promise<Uint8Array> {
  if (prf.byteLength < WRAP_KEY_BYTES) {
    throw new Error('Passkey PRF output is too short.');
  }
  const base = await crypto.subtle.importKey(
    'raw',
    asBuffer(prf),
    'HKDF',
    false,
    ['deriveBits']
  );
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new Uint8Array(),
      info: new TextEncoder().encode(LOCK_WRAP_INFO),
    },
    base,
    WRAP_KEY_BYTES * 8
  );
  return new Uint8Array(bits);
}

async function importAesKey(raw: Uint8Array): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', asBuffer(raw), 'AES-GCM', false, [
    'encrypt',
    'decrypt',
  ]);
}

export async function sealPasskeyLockPayload(
  plaintext: string,
  wrapKey = currentWrapKey()
): Promise<AppPasskeyLockEnvelope> {
  if (!wrapKey) throw new Error('Passkey lock is locked.');
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const key = await importAesKey(wrapKey);
  const ciphertext = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: nonce },
    key,
    new TextEncoder().encode(plaintext)
  );
  return {
    osLock: 1,
    nonce: bytesToBase64(nonce),
    ciphertext: bytesToBase64(new Uint8Array(ciphertext)),
  };
}

export async function openPasskeyLockPayload(
  envelope: AppPasskeyLockEnvelope,
  wrapKey = currentWrapKey()
): Promise<string | null> {
  if (!wrapKey) return null;
  const nonce = base64ToBytes(envelope.nonce);
  const ciphertext = base64ToBytes(envelope.ciphertext);
  if (!nonce || !ciphertext) return null;
  try {
    const key = await importAesKey(wrapKey);
    const opened = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: asBuffer(nonce) },
      key,
      asBuffer(ciphertext)
    );
    return new TextDecoder().decode(opened);
  } catch {
    return null;
  }
}

export async function sealSecretJson(value: unknown): Promise<string> {
  return JSON.stringify(await sealPasskeyLockPayload(JSON.stringify(value)));
}

export async function openSecretJson(raw: string): Promise<unknown | null> {
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isPasskeyLockEnvelope(parsed)) return parsed;
    const opened = await openPasskeyLockPayload(parsed);
    if (opened == null) return null;
    return JSON.parse(opened) as unknown;
  } catch {
    return null;
  }
}

function persistWrapKey(wrapKey: Uint8Array): void {
  memoryWrapKey = wrapKey;
  writeSessionItem(APP_PASSKEY_LOCK_SESSION_KEY, bytesToBase64(wrapKey));
}

function clearWrapKey(): void {
  memoryWrapKey = null;
  removeSessionItem(APP_PASSKEY_LOCK_SESSION_KEY);
}

function writeLockRecord(record: AppPasskeyLockRecord): void {
  writeLocalItem(APP_PASSKEY_LOCK_STORAGE_KEY, JSON.stringify(record));
}

async function rewriteStoredSecrets(encrypt: boolean): Promise<void> {
  for (const key of listLocalKeys()) {
    if (
      !key.startsWith(APP_SESSION_STORAGE_PREFIX) &&
      !key.startsWith(DM_DEVICE_STORAGE_PREFIX)
    ) {
      continue;
    }
    const raw = readLocalItem(key);
    if (!raw) continue;
    if (encrypt) {
      if (isPasskeyLockEnvelope(safeParse(raw))) continue;
      writeLocalItem(key, await sealSecretJson(safeParse(raw) ?? raw));
    } else {
      const opened = await openSecretJson(raw);
      if (opened == null) {
        throw new Error('Passkey lock could not open a stored secret.');
      }
      writeLocalItem(
        key,
        typeof opened === 'string' ? opened : JSON.stringify(opened)
      );
    }
  }
}

function safeParse(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return raw;
  }
}

function storedSecretsRemainSealed(): boolean {
  for (const key of listLocalKeys()) {
    if (
      !key.startsWith(APP_SESSION_STORAGE_PREFIX) &&
      !key.startsWith(DM_DEVICE_STORAGE_PREFIX)
    ) {
      continue;
    }
    const raw = readLocalItem(key);
    if (raw && isPasskeyLockEnvelope(safeParse(raw))) return true;
  }
  return false;
}

export async function rememberPasskeyLockPrf(prf: Uint8Array): Promise<void> {
  persistWrapKey(await deriveWrapKey(prf));
}

export type AppPasskeyLockPrfRequest = (input: {
  accountId: string;
  mode: 'create' | 'get';
  credentialId?: string | null;
}) => Promise<{ prf: Uint8Array; credentialId: string }>;

export async function enableAppPasskeyLockFromDevice(input: {
  accountId: string;
  passkeyAvailable: boolean;
  readBackupCredentialId: () => Promise<string | null>;
  requestPrf: AppPasskeyLockPrfRequest;
  rewriteDevices: (encrypt: boolean) => Promise<void>;
}): Promise<{ ok: true } | { ok: false; message: string }> {
  if (!input.passkeyAvailable) {
    return { ok: false, message: APP_PASSKEY_LOCK_UNAVAILABLE };
  }
  let backupCredentialId: string | null = null;
  try {
    backupCredentialId = (await input.readBackupCredentialId())?.trim() || null;
  } catch {
    return { ok: false, message: 'Passkey lock stayed off.' };
  }
  try {
    const prf = backupCredentialId
      ? await input.requestPrf({
          accountId: input.accountId,
          mode: 'get',
          credentialId: backupCredentialId,
        })
      : await input.requestPrf({
          accountId: input.accountId,
          mode: 'create',
        });
    await enableAppPasskeyLock({
      accountId: input.accountId,
      credentialId: prf.credentialId,
      prf: prf.prf,
      rewriteDevices: () => input.rewriteDevices(true),
      restoreDevices: () => input.rewriteDevices(false),
    });
    return { ok: true };
  } catch (caught) {
    const message =
      caught instanceof Error ? caught.message : APP_PASSKEY_LOCK_UNAVAILABLE;
    if (
      /cannot use a passkey/i.test(message) ||
      /does not support history backup/i.test(message) ||
      /Unlock the passkey again to show the recovery words/i.test(message) ||
      /PRF output is too short/i.test(message)
    ) {
      return { ok: false, message: APP_PASSKEY_LOCK_UNAVAILABLE };
    }
    return { ok: false, message };
  }
}

export async function enableAppPasskeyLock(input: {
  accountId: string;
  credentialId: string;
  prf: Uint8Array;
  rewriteDevices: () => Promise<void>;
  restoreDevices?: () => Promise<void>;
}): Promise<void> {
  await rememberPasskeyLockPrf(input.prf);
  try {
    await rewriteStoredSecrets(true);
    await input.rewriteDevices();
    writeLockRecord({
      enabled: true,
      accountId: input.accountId.trim().toLowerCase(),
      credentialId: input.credentialId.trim(),
    });
    emitLockChange();
  } catch (error) {
    let restored = true;
    try {
      await rewriteStoredSecrets(false);
    } catch {
      restored = false;
    }
    try {
      await input.restoreDevices?.();
    } catch {
      restored = false;
    }
    if (!restored || storedSecretsRemainSealed()) {
      try {
        await rewriteStoredSecrets(true);
      } catch {
        // Keep the wrap key so leftover ciphertext can still be opened.
      }
      try {
        await input.rewriteDevices();
      } catch {
        // Keep the lock record and wrap key even if device re-seal fails.
      }
      writeLockRecord({
        enabled: true,
        accountId: input.accountId.trim().toLowerCase(),
        credentialId: input.credentialId.trim(),
      });
      emitLockChange();
      throw error;
    }
    removeLocalItem(APP_PASSKEY_LOCK_STORAGE_KEY);
    clearWrapKey();
    emitLockChange();
    throw error;
  }
}

export async function disableAppPasskeyLock(input: {
  prf?: Uint8Array;
  rewriteDevices: () => Promise<void>;
  resealDevices?: () => Promise<void>;
}): Promise<void> {
  if (input.prf) await rememberPasskeyLockPrf(input.prf);
  if (!currentWrapKey()) throw new Error('Passkey lock is locked.');
  try {
    await rewriteStoredSecrets(false);
    await input.rewriteDevices();
  } catch (error) {
    try {
      await rewriteStoredSecrets(true);
    } catch {
      // Keep the lock record and wrap key even if re-sealing fails.
    }
    try {
      await input.resealDevices?.();
    } catch {
      // Same as above.
    }
    throw error;
  }
  removeLocalItem(APP_PASSKEY_LOCK_STORAGE_KEY);
  clearWrapKey();
  emitLockChange();
}

export async function unlockAppPasskeyLock(prf: Uint8Array): Promise<void> {
  if (!appPasskeyLockEnabled()) return;
  await rememberPasskeyLockPrf(prf);
  emitLockChange();
}

export function subscribeAppPasskeyLock(onChange: LockListener): () => void {
  listeners.add(onChange);
  if (typeof window === 'undefined') {
    return () => {
      listeners.delete(onChange);
    };
  }
  window.addEventListener(APP_PASSKEY_LOCK_EVENT, onChange);
  window.addEventListener('storage', onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener(APP_PASSKEY_LOCK_EVENT, onChange);
    window.removeEventListener('storage', onChange);
  };
}

export function syncAppPasskeyLockDocument(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  if (appPasskeyLockActive()) {
    root.setAttribute(APP_PASSKEY_LOCK_ATTR, '1');
  } else {
    root.removeAttribute(APP_PASSKEY_LOCK_ATTR);
  }
}

/** Test-only: drop in-memory wrap key without touching storage. */
export function resetAppPasskeyLockMemory(): void {
  memoryWrapKey = null;
}
