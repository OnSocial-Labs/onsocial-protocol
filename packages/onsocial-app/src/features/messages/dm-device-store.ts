import {
  base64ToBytes,
  bytesToBase64,
  bytesToHex,
  ML_DSA_65_PUBLIC_KEY_BYTES,
  ML_DSA_65_SECRET_KEY_BYTES,
  type DmDeviceKeys,
} from '@onsocial/sdk';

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

function readLocal(accountId: string): DmDeviceKeys | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(storageKey(accountId));
    if (!raw) return null;
    return deserializeDmDevice(JSON.parse(raw) as StoredDmDevice);
  } catch {
    return null;
  }
}

function writeLocal(accountId: string, device: DmDeviceKeys): void {
  if (typeof localStorage === 'undefined') {
    throw new Error('This browser cannot store a messaging device.');
  }
  localStorage.setItem(
    storageKey(accountId),
    JSON.stringify(serializeDmDevice(accountId, device))
  );
}

function openDb(): Promise<IDBDatabase> {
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

async function readIndexed(accountId: string): Promise<DmDeviceKeys | null> {
  const db = await openDb();
  try {
    const stored = await new Promise<StoredDmDevice | undefined>(
      (resolve, reject) => {
        const tx = db.transaction(DM_DEVICE_STORE, 'readonly');
        const request = tx
          .objectStore(DM_DEVICE_STORE)
          .get(accountId.trim().toLowerCase());
        request.onsuccess = () =>
          resolve(request.result as StoredDmDevice | undefined);
        request.onerror = () =>
          reject(request.error ?? new Error('Device store failed'));
      }
    );
    return stored ? deserializeDmDevice(stored) : null;
  } finally {
    db.close();
  }
}

async function writeIndexed(
  accountId: string,
  device: DmDeviceKeys
): Promise<void> {
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(DM_DEVICE_STORE, 'readwrite');
      tx.objectStore(DM_DEVICE_STORE).put(serializeDmDevice(accountId, device));
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Device store failed'));
    });
  } finally {
    db.close();
  }
}

function indexedAvailable(): boolean {
  return typeof indexedDB !== 'undefined';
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
  if (typeof localStorage !== 'undefined') {
    localStorage.removeItem(storageKey(id));
  }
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
      writeLocal(accountId, device);
      return;
    }
  }
  writeLocal(accountId, device);
}
