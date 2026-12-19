/** Guarded browser storage. The getter itself can throw in private mode. */

type StorageKind = 'localStorage' | 'sessionStorage';

const memoryLocal = new Map<string, string>();
const memorySession = new Map<string, string>();
const memoryOnlyLocal = new Set<string>();
const memoryOnlySession = new Set<string>();

function readStorage(kind: StorageKind): Storage | null {
  if (typeof window === 'undefined') return null;
  try {
    return window[kind] ?? null;
  } catch {
    return null;
  }
}

function memoryFor(kind: StorageKind): Map<string, string> {
  return kind === 'localStorage' ? memoryLocal : memorySession;
}

function memoryOnlyFor(kind: StorageKind): Set<string> {
  return kind === 'localStorage' ? memoryOnlyLocal : memoryOnlySession;
}

function readItem(kind: StorageKind, key: string): string | null {
  const memory = memoryFor(kind);
  const memoryOnly = memoryOnlyFor(kind);
  const storage = readStorage(kind);
  if (!storage) return memory.get(key) ?? null;
  try {
    const value = storage.getItem(key);
    if (value != null) {
      memory.set(key, value);
      memoryOnly.delete(key);
      return value;
    }
    if (memoryOnly.has(key)) return memory.get(key) ?? null;
    memory.delete(key);
    return null;
  } catch {
    return memory.get(key) ?? null;
  }
}

function writeItem(kind: StorageKind, key: string, value: string): void {
  const memory = memoryFor(kind);
  const memoryOnly = memoryOnlyFor(kind);
  memory.set(key, value);
  const storage = readStorage(kind);
  if (!storage) {
    memoryOnly.add(key);
    return;
  }
  try {
    storage.setItem(key, value);
    memoryOnly.delete(key);
  } catch {
    memoryOnly.add(key);
  }
}

function removeItem(kind: StorageKind, key: string): void {
  memoryFor(kind).delete(key);
  memoryOnlyFor(kind).delete(key);
  const storage = readStorage(kind);
  if (!storage) return;
  try {
    storage.removeItem(key);
  } catch {
    // ignore
  }
}

function listKeys(kind: StorageKind): string[] {
  const keys = new Set(memoryOnlyFor(kind));
  const storage = readStorage(kind);
  if (!storage) {
    for (const key of memoryFor(kind).keys()) keys.add(key);
    return [...keys];
  }
  try {
    for (let index = 0; index < storage.length; index += 1) {
      const key = storage.key(index);
      if (key) keys.add(key);
    }
  } catch {
    for (const key of memoryFor(kind).keys()) keys.add(key);
  }
  return [...keys];
}

export function readLocalItem(key: string): string | null {
  return readItem('localStorage', key);
}

export function writeLocalItem(key: string, value: string): void {
  writeItem('localStorage', key, value);
}

export function removeLocalItem(key: string): void {
  removeItem('localStorage', key);
}

export function listLocalKeys(): string[] {
  return listKeys('localStorage');
}

export function readSessionItem(key: string): string | null {
  return readItem('sessionStorage', key);
}

export function writeSessionItem(key: string, value: string): void {
  writeItem('sessionStorage', key, value);
}

export function removeSessionItem(key: string): void {
  removeItem('sessionStorage', key);
}

export function browserIndexedDb(): IDBFactory | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.indexedDB ?? null;
  } catch {
    return null;
  }
}

/** Test-only: drop the in-memory fallback maps. */
export function resetBrowserStorageMemory(): void {
  memoryLocal.clear();
  memorySession.clear();
  memoryOnlyLocal.clear();
  memoryOnlySession.clear();
}
