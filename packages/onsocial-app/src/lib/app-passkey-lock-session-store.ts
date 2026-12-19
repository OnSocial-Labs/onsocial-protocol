import {
  MemoryKeyStore,
  localStorageKeyStore,
  type KeyStore,
  type StoredSession,
} from '@onsocial/sdk/advanced';
import {
  APP_SESSION_STORAGE_PREFIX,
  appPasskeyLockEnabled,
  appPasskeyLockUnlocked,
  isPasskeyLockEnvelope,
  openSecretJson,
  sealSecretJson,
} from '@/lib/app-passkey-lock';
import {
  readLocalItem,
  removeLocalItem,
  writeLocalItem,
} from '@/lib/browser-storage';

function plaintextSessionStore(): KeyStore {
  try {
    return localStorageKeyStore(APP_SESSION_STORAGE_PREFIX);
  } catch {
    return new MemoryKeyStore();
  }
}

function sessionStorageKey(id: string): string {
  return `${APP_SESSION_STORAGE_PREFIX}${id}`;
}

/** Session store that encrypts secrets at rest while Passkey lock is on. */
export function appPasskeyLockSessionStore(): KeyStore {
  const inner = plaintextSessionStore();
  return {
    async get(id) {
      if (!appPasskeyLockEnabled()) return inner.get(id);
      if (!appPasskeyLockUnlocked()) return null;
      const raw = readLocalItem(sessionStorageKey(id));
      if (!raw) return inner.get(id);
      const opened = await openSecretJson(raw);
      if (!opened || typeof opened !== 'object') return null;
      if (isPasskeyLockEnvelope(opened)) return null;
      return opened as StoredSession;
    },
    async set(id, value) {
      if (!appPasskeyLockEnabled()) {
        await inner.set(id, value);
        return;
      }
      if (!appPasskeyLockUnlocked()) {
        throw new Error('Passkey lock is locked.');
      }
      writeLocalItem(sessionStorageKey(id), await sealSecretJson(value));
    },
    async delete(id) {
      await inner.delete(id);
      removeLocalItem(sessionStorageKey(id));
    },
  };
}
