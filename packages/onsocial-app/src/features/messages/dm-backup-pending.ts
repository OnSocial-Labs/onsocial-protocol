const DB_NAME = 'onsocial-dm-backup';
const STORE = 'pending';
const SESSION_PREFIX = 'onsocial.dm.backup.pending.';

interface PendingRow {
  accountId: string;
  iv: string;
  ciphertext: string;
}

function sessionKeyName(accountId: string): string {
  return `${SESSION_PREFIX}${accountId.trim().toLowerCase()}`;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: 'accountId' });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () =>
      reject(request.error ?? new Error('Backup store failed'));
  });
}

/** Phrase stays wrapped in IndexedDB until the 3-word check is acknowledged. */
export async function writePendingPhrase(
  accountId: string,
  phrase: string
): Promise<void> {
  const id = accountId.trim().toLowerCase();
  const raw = crypto.getRandomValues(new Uint8Array(32));
  const key = await crypto.subtle.importKey(
    'raw',
    asBuffer(raw),
    'AES-GCM',
    false,
    ['encrypt']
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv: asBuffer(iv) },
      key,
      asBuffer(new TextEncoder().encode(phrase))
    )
  );
  sessionStorage.setItem(sessionKeyName(id), bytesToBase64(raw));
  const db = await openDb();
  try {
    await put(db, {
      accountId: id,
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(ciphertext),
    });
  } finally {
    db.close();
  }
}

export async function readPendingPhrase(
  accountId: string
): Promise<string | null> {
  const id = accountId.trim().toLowerCase();
  const raw = sessionStorage.getItem(sessionKeyName(id));
  if (!raw) return null;
  const db = await openDb();
  try {
    const row = await get(db, id);
    if (!row) return null;
    const keyBytes = base64ToBytes(raw);
    const iv = base64ToBytes(row.iv);
    const ciphertext = base64ToBytes(row.ciphertext);
    if (!keyBytes || !iv || !ciphertext) return null;
    const key = await crypto.subtle.importKey(
      'raw',
      asBuffer(keyBytes),
      'AES-GCM',
      false,
      ['decrypt']
    );
    const opened = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: asBuffer(iv) },
      key,
      asBuffer(ciphertext)
    );
    return new TextDecoder().decode(opened);
  } catch {
    return null;
  } finally {
    db.close();
  }
}

export async function clearPendingPhrase(accountId: string): Promise<void> {
  const id = accountId.trim().toLowerCase();
  sessionStorage.removeItem(sessionKeyName(id));
  if (typeof indexedDB === 'undefined') return;
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('Backup store failed'));
    });
  } finally {
    db.close();
  }
}

function put(db: IDBDatabase, row: PendingRow): Promise<void> {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(row);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('Backup store failed'));
  });
}

function get(db: IDBDatabase, accountId: string): Promise<PendingRow | null> {
  return new Promise((resolve, reject) => {
    const request = db
      .transaction(STORE, 'readonly')
      .objectStore(STORE)
      .get(accountId);
    request.onsuccess = () =>
      resolve((request.result as PendingRow | undefined) ?? null);
    request.onerror = () =>
      reject(request.error ?? new Error('Backup store failed'));
  });
}

function asBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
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
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}
