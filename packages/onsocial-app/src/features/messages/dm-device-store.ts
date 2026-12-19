import {
  base64ToBytes,
  bytesToBase64,
  bytesToHex,
  ML_DSA_65_PUBLIC_KEY_BYTES,
  ML_DSA_65_SECRET_KEY_BYTES,
  type DmDeviceKeys,
} from '@onsocial/sdk';
import {
  appPasskeyLockEnabled,
  appPasskeyLockUnlocked,
  isPasskeyLockEnvelope,
  openSecretJson,
  sealSecretJson,
  type AppPasskeyLockEnvelope,
} from '@/lib/app-passkey-lock';
import {
  browserIndexedDb,
  listLocalKeys,
  readLocalItem,
  removeLocalItem,
  writeLocalItem,
} from '@/lib/browser-storage';

export const DM_DEVICE_DB = 'onsocial-dm';
export const DM_DEVICE_STORE = 'devices';

interface StoredDmDevice {
  accountId: string;
  id: string;
  ed25519PublicKey: string;
  ed25519SecretKey: string;
  mlKemPublicKey: string;
  mlKemSecretKey: string;
  mldsaPublicKey?: string;
  mldsaSecretKey?: string;
}

type StoredDmDeviceRecord =
  | StoredDmDevice
  | (AppPasskeyLockEnvelope & {
      accountId: string;
    });

function storageKey(accountId: string): string {
  return `onsocial.dm.device.${accountId.trim().toLowerCase()}`;
}

export function serializeDmDevice(
  accountId: string,
  device: DmDeviceKeys
): StoredDmDevice {
  const pq = storedPq(device);
  return {
    accountId: accountId.trim().toLowerCase(),
    id: device.id,
    ed25519PublicKey: bytesToBase64(device.ed25519PublicKey),
    ed25519SecretKey: bytesToBase64(device.ed25519SecretKey),
    mlKemPublicKey: bytesToBase64(device.mlKemPublicKey),
    mlKemSecretKey: bytesToBase64(device.mlKemSecretKey),
    ...(pq ?? {}),
  };
}

function storedPq(
  device: DmDeviceKeys
): { mldsaPublicKey: string; mldsaSecretKey: string } | null {
  if (device.mldsaPublicKey == null && device.mldsaSecretKey == null) {
    return null;
  }
  if (
    !device.mldsaPublicKey ||
    !device.mldsaSecretKey ||
    device.mldsaPublicKey.length !== ML_DSA_65_PUBLIC_KEY_BYTES ||
    device.mldsaSecretKey.length !== ML_DSA_65_SECRET_KEY_BYTES
  ) {
    throw new Error('ML-DSA-65 device key is invalid.');
  }
  return {
    mldsaPublicKey: bytesToBase64(device.mldsaPublicKey),
    mldsaSecretKey: bytesToBase64(device.mldsaSecretKey),
  };
}

export function deserializeDmDevice(
  stored: StoredDmDevice
): DmDeviceKeys | null {
  const ed25519PublicKey = base64ToBytes(stored.ed25519PublicKey);
  const ed25519SecretKey = base64ToBytes(stored.ed25519SecretKey);
  const mlKemPublicKey = base64ToBytes(stored.mlKemPublicKey);
  const mlKemSecretKey = base64ToBytes(stored.mlKemSecretKey);
  if (
    !ed25519PublicKey ||
    !ed25519SecretKey ||
    !mlKemPublicKey ||
    !mlKemSecretKey
  ) {
    return null;
  }
  if (stored.id !== bytesToHex(ed25519PublicKey)) return null;
  const pq = readPq(stored);
  if (pq === 'invalid') return null;
  return {
    id: stored.id,
    ed25519PublicKey,
    ed25519SecretKey,
    mlKemPublicKey,
    mlKemSecretKey,
    ...(pq ?? {}),
  };
}

function readPq(
  stored: StoredDmDevice
):
  | { mldsaPublicKey: Uint8Array; mldsaSecretKey: Uint8Array }
  | null
  | 'invalid' {
  const pub = stored.mldsaPublicKey;
  const sec = stored.mldsaSecretKey;
  if (pub == null && sec == null) return null;
  if (typeof pub !== 'string' || typeof sec !== 'string') return 'invalid';
  const mldsaPublicKey = base64ToBytes(pub);
  const mldsaSecretKey = base64ToBytes(sec);
  if (
    !mldsaPublicKey ||
    !mldsaSecretKey ||
    mldsaPublicKey.length !== ML_DSA_65_PUBLIC_KEY_BYTES ||
    mldsaSecretKey.length !== ML_DSA_65_SECRET_KEY_BYTES
  ) {
    return 'invalid';
  }
  return { mldsaPublicKey, mldsaSecretKey };
}

async function decodeStoredDevice(
  stored: StoredDmDeviceRecord | null
): Promise<StoredDmDevice | null> {
  if (!stored) return null;
  if (isPasskeyLockEnvelope(stored)) {
    if (!appPasskeyLockUnlocked()) return null;
    const opened = await openSecretJson(JSON.stringify(stored));
    if (
      !opened ||
      typeof opened !== 'object' ||
      isPasskeyLockEnvelope(opened)
    ) {
      return null;
    }
    return opened as StoredDmDevice;
  }
  if (appPasskeyLockEnabled() && !appPasskeyLockUnlocked()) return null;
  return stored;
}

async function encodeStoredDevice(
  stored: StoredDmDevice,
  encrypt = appPasskeyLockEnabled()
): Promise<StoredDmDeviceRecord> {
  if (!encrypt) return stored;
  if (appPasskeyLockEnabled() && !appPasskeyLockUnlocked()) {
    throw new Error('Passkey lock is locked.');
  }
  const envelope = JSON.parse(
    await sealSecretJson(stored)
  ) as AppPasskeyLockEnvelope;
  return { ...envelope, accountId: stored.accountId };
}

function readLocalRecord(accountId: string): StoredDmDeviceRecord | null {
  const raw = readLocalItem(storageKey(accountId));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as StoredDmDeviceRecord;
  } catch {
    return null;
  }
}

async function readLocal(accountId: string): Promise<DmDeviceKeys | null> {
  const stored = await decodeStoredDevice(readLocalRecord(accountId));
  return stored ? deserializeDmDevice(stored) : null;
}

async function writeLocal(
  accountId: string,
  device: DmDeviceKeys
): Promise<void> {
  const encoded = await encodeStoredDevice(
    serializeDmDevice(accountId, device)
  );
  writeLocalItem(storageKey(accountId), JSON.stringify(encoded));
}

function openDb(): Promise<IDBDatabase> {
  const indexedDB = browserIndexedDb();
  if (!indexedDB) {
    return Promise.reject(new Error('Device store failed'));
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DM_DEVICE_DB, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(DM_DEVICE_STORE)) {
        db.createObjectStore(DM_DEVICE_STORE, { keyPath: 'accountId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Device store failed'));
  });
}

async function readIndexedRecord(
  accountId: string
): Promise<StoredDmDeviceRecord | null> {
  const db = await openDb();
  try {
    const stored = await new Promise<StoredDmDeviceRecord | undefined>(
      (resolve, reject) => {
        const tx = db.transaction(DM_DEVICE_STORE, 'readonly');
        const request = tx
          .objectStore(DM_DEVICE_STORE)
          .get(accountId.trim().toLowerCase());
        request.onsuccess = () =>
          resolve(request.result as StoredDmDeviceRecord | undefined);
        request.onerror = () =>
          reject(request.error ?? new Error('Device store failed'));
      }
    );
    return stored ?? null;
  } finally {
    db.close();
  }
}

async function readIndexed(accountId: string): Promise<DmDeviceKeys | null> {
  const stored = await decodeStoredDevice(await readIndexedRecord(accountId));
  return stored ? deserializeDmDevice(stored) : null;
}

async function writeIndexed(
  accountId: string,
  device: DmDeviceKeys
): Promise<void> {
  const db = await openDb();
  try {
    const encoded = await encodeStoredDevice(
      serializeDmDevice(accountId, device)
    );
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(DM_DEVICE_STORE, 'readwrite');
      tx.objectStore(DM_DEVICE_STORE).put(encoded);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Device store failed'));
    });
  } finally {
    db.close();
  }
}

async function listIndexedRecords(): Promise<StoredDmDeviceRecord[]> {
  const db = await openDb();
  try {
    return await new Promise<StoredDmDeviceRecord[]>((resolve, reject) => {
      const tx = db.transaction(DM_DEVICE_STORE, 'readonly');
      const request = tx.objectStore(DM_DEVICE_STORE).getAll();
      request.onsuccess = () =>
        resolve((request.result as StoredDmDeviceRecord[]) ?? []);
      request.onerror = () =>
        reject(request.error ?? new Error('Device store failed'));
    });
  } finally {
    db.close();
  }
}

async function putIndexedRecord(record: StoredDmDeviceRecord): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(DM_DEVICE_STORE, 'readwrite');
      tx.objectStore(DM_DEVICE_STORE).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Device store failed'));
    });
  } finally {
    db.close();
  }
}

function indexedAvailable(): boolean {
  return browserIndexedDb() != null;
}

/** Re-seal or unwrap every stored device after the lock turns on or off. */
export async function rewriteDmDevicesForPasskeyLock(
  encrypt: boolean
): Promise<void> {
  if (indexedAvailable()) {
    const rows = await listIndexedRecords();
    for (const row of rows) {
      const plain = await decodeStoredDevice(row);
      if (!plain) {
        throw new Error('Passkey lock could not open a stored device.');
      }
      await putIndexedRecord(
        encrypt ? await encodeStoredDevice(plain, true) : plain
      );
    }
  }
  for (const key of listLocalKeys()) {
    if (!key.startsWith('onsocial.dm.device.')) continue;
    const accountId = key.slice('onsocial.dm.device.'.length);
    const record = readLocalRecord(accountId);
    if (!record) continue;
    const stored = await decodeStoredDevice(record);
    if (!stored) {
      throw new Error('Passkey lock could not open a stored device.');
    }
    const encoded = encrypt ? await encodeStoredDevice(stored, true) : stored;
    writeLocalItem(storageKey(accountId), JSON.stringify(encoded));
  }
}

/** Local device keys. IndexedDB when the browser has it, otherwise localStorage. */
export async function readDmDevice(
  accountId: string
): Promise<DmDeviceKeys | null> {
  if (indexedAvailable()) {
    try {
      const stored = await readIndexed(accountId);
      if (stored) return stored;
    } catch {
      return readLocal(accountId);
    }
  }
  return readLocal(accountId);
}

export async function deleteDmDevice(accountId: string): Promise<void> {
  const id = accountId.trim().toLowerCase();
  removeLocalItem(storageKey(id));
  if (!indexedAvailable()) return;
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(DM_DEVICE_STORE, 'readwrite');
      tx.objectStore(DM_DEVICE_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Device store failed'));
    });
  } finally {
    db.close();
  }
}

export async function writeDmDevice(
  accountId: string,
  device: DmDeviceKeys
): Promise<void> {
  if (indexedAvailable()) {
    try {
      await writeIndexed(accountId, device);
      return;
    } catch {
      await writeLocal(accountId, device);
      return;
    }
  }
  await writeLocal(accountId, device);
}
