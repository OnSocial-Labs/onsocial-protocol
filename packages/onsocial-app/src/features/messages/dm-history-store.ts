import type { DmDeviceKeys, DmMailboxMessage } from '@onsocial/sdk';

const DB_NAME = 'onsocial-dm-history';
const STORE = 'restored';
const INFO = 'onsocial-dm-v1/local-history';

let restoreNotice: string | null = null;

export function setRestoreNotice(text: string): void {
  restoreNotice = text;
}

export function takeRestoreNotice(): string | null {
  const notice = restoreNotice;
  restoreNotice = null;
  return notice;
}

export interface RestoredHistoryItem {
  id: string;
  conversationId: string;
  senderAccountId: string;
  recipientAccountId: string;
  createdAt: string;
  text: string;
}

interface StoredHistory {
  accountId: string;
  items: Array<{
    id: string;
    conversationId: string;
    senderAccountId: string;
    recipientAccountId: string;
    createdAt: string;
    iv: string;
    ciphertext: string;
  }>;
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
      reject(request.error ?? new Error('History store failed'));
  });
}

function asBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
}

async function wrappingKey(device: DmDeviceKeys): Promise<CryptoKey> {
  const base = await crypto.subtle.importKey(
    'raw',
    asBuffer(device.ed25519SecretKey),
    'HKDF',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: new Uint8Array(32),
      info: new TextEncoder().encode(INFO),
    },
    base,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
}

/** Re-wrap restored plaintext under this device so a refresh can open it. */
export async function writeRestoredHistory(
  accountId: string,
  device: DmDeviceKeys,
  items: readonly RestoredHistoryItem[]
): Promise<void> {
  const key = await wrappingKey(device);
  const stored: StoredHistory['items'] = [];
  for (const item of items) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const ciphertext = new Uint8Array(
      await crypto.subtle.encrypt(
        { name: 'AES-GCM', iv: asBuffer(iv) },
        key,
        asBuffer(new TextEncoder().encode(item.text))
      )
    );
    stored.push({
      id: item.id,
      conversationId: item.conversationId,
      senderAccountId: item.senderAccountId,
      recipientAccountId: item.recipientAccountId,
      createdAt: item.createdAt,
      iv: bytesToBase64(iv),
      ciphertext: bytesToBase64(ciphertext),
    });
  }
  const db = await openDb();
  try {
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE, 'readwrite');
      tx.objectStore(STORE).put({
        accountId: accountId.trim().toLowerCase(),
        items: stored,
      });
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('History store failed'));
    });
  } finally {
    db.close();
  }
}

export async function readRestoredHistory(
  accountId: string,
  device: DmDeviceKeys
): Promise<RestoredHistoryItem[]> {
  if (typeof indexedDB === 'undefined') return [];
  const db = await openDb();
  try {
    const row = await new Promise<StoredHistory | null>((resolve, reject) => {
      const request = db
        .transaction(STORE, 'readonly')
        .objectStore(STORE)
        .get(accountId.trim().toLowerCase());
      request.onsuccess = () =>
        resolve((request.result as StoredHistory | undefined) ?? null);
      request.onerror = () =>
        reject(request.error ?? new Error('History store failed'));
    });
    if (!row) return [];
    const key = await wrappingKey(device);
    const opened: RestoredHistoryItem[] = [];
    for (const item of row.items) {
      const iv = base64ToBytes(item.iv);
      const ciphertext = base64ToBytes(item.ciphertext);
      if (!iv || !ciphertext) continue;
      try {
        const text = new TextDecoder().decode(
          await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: asBuffer(iv) },
            key,
            asBuffer(ciphertext)
          )
        );
        opened.push({
          id: item.id,
          conversationId: item.conversationId,
          senderAccountId: item.senderAccountId,
          recipientAccountId: item.recipientAccountId,
          createdAt: item.createdAt,
          text,
        });
      } catch {
        continue;
      }
    }
    return opened;
  } catch {
    return [];
  } finally {
    db.close();
  }
}

export async function importBackupMailbox(input: {
  list: (cursor?: string) => Promise<{
    messages: DmMailboxMessage[];
    nextCursor: string | null;
  }>;
  openText: (message: DmMailboxMessage) => Promise<string>;
}): Promise<{ items: RestoredHistoryItem[]; skipped: number }> {
  const items: RestoredHistoryItem[] = [];
  let skipped = 0;
  let cursor: string | undefined;
  do {
    const page = await input.list(cursor);
    for (const message of page.messages) {
      try {
        items.push({
          id: message.id,
          conversationId: message.conversationId,
          senderAccountId: message.senderAccountId,
          recipientAccountId: message.recipientAccountId,
          createdAt: message.createdAt,
          text: await input.openText(message),
        });
      } catch {
        skipped += 1;
      }
    }
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return { items, skipped };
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
