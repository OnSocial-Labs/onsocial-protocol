export type WriteDockDraft = {
  text: string;
  files: File[];
};

export const WRITE_DOCK_DRAFT_STORAGE_PREFIX = 'os-write-dock:';
/** Reply drafts kept. The oldest go first. */
export const WRITE_DOCK_REPLY_DRAFT_LIMIT = 30;
const ORDER_STORAGE_KEY = 'os-write-dock-order';

const drafts = new Map<string, WriteDockDraft>();
/** Text only — survives memory drop when localStorage is missing (tests / private). */
const storedTexts = new Map<string, string>();

export function emptyWriteDockDraft(): WriteDockDraft {
  return { text: '', files: [] };
}

export function writeDockDraftIsDirty(draft: WriteDockDraft): boolean {
  return Boolean(draft.text.trim() || draft.files.length > 0);
}

export function writeDockDraftStorageKey(key: string): string {
  return `${WRITE_DOCK_DRAFT_STORAGE_PREFIX}${key}`;
}

function readStoredText(key: string): string {
  if (!key) return '';
  if (typeof window !== 'undefined') {
    try {
      const stored = window.localStorage.getItem(writeDockDraftStorageKey(key));
      if (stored != null) return stored;
    } catch {
      // fall through to the process map
    }
  }
  return storedTexts.get(key) ?? '';
}

function writeStoredText(key: string, text: string): void {
  if (!key) return;
  const trimmed = text.trim();
  if (!trimmed) {
    storedTexts.delete(key);
  } else {
    storedTexts.set(key, text);
  }
  if (typeof window === 'undefined') return;
  try {
    const storageKey = writeDockDraftStorageKey(key);
    if (!trimmed) {
      window.localStorage.removeItem(storageKey);
      return;
    }
    window.localStorage.setItem(storageKey, text);
  } catch {
    // Private mode / quota — process map still holds the line.
  }
}

export function readWriteDockDraft(key: string): WriteDockDraft {
  if (!key) return emptyWriteDockDraft();
  const memory = drafts.get(key);
  if (memory) return memory;
  const stored = readStoredText(key);
  if (!stored.trim()) return emptyWriteDockDraft();
  return { text: stored, files: [] };
}

const listeners = new Set<(key: string) => void>();

/** Hear drafts written from outside the dock, such as the full composer. */
export function subscribeWriteDockDraft(
  listener: (key: string) => void
): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

const isReplyDraft = (key: string) => key.startsWith('post:');

function readOrder(): string[] {
  try {
    const parsed: unknown = JSON.parse(
      window.localStorage.getItem(ORDER_STORAGE_KEY) ?? '[]'
    );
    return Array.isArray(parsed)
      ? parsed.filter((key): key is string => typeof key === 'string')
      : [];
  } catch {
    return [];
  }
}

function writeOrder(order: string[]): void {
  try {
    window.localStorage.setItem(ORDER_STORAGE_KEY, JSON.stringify(order));
  } catch {
    // Private mode / quota — the memory cap still holds.
  }
}

function dropDraft(key: string): void {
  drafts.delete(key);
  writeStoredText(key, '');
}

function capReplyDrafts(key: string): void {
  if (!isReplyDraft(key)) return;
  const memory = [...drafts.keys()].filter(isReplyDraft);
  for (const old of memory.slice(
    0,
    Math.max(0, memory.length - WRITE_DOCK_REPLY_DRAFT_LIMIT)
  )) {
    dropDraft(old);
  }
  if (typeof window === 'undefined') return;
  const order = readOrder();
  if (order[order.length - 1] === key) return;
  const next = order.filter((item) => item !== key);
  if (order.length === 0) {
    try {
      const prefix = writeDockDraftStorageKey('post:');
      for (let index = 0; index < window.localStorage.length; index += 1) {
        const stored = window.localStorage.key(index);
        if (!stored?.startsWith(prefix)) continue;
        const item = stored.slice(WRITE_DOCK_DRAFT_STORAGE_PREFIX.length);
        if (item !== key) next.push(item);
      }
    } catch {
      // Storage is unavailable.
    }
  }
  next.push(key);
  const extra = next.length - WRITE_DOCK_REPLY_DRAFT_LIMIT;
  for (const old of next.splice(0, Math.max(0, extra))) dropDraft(old);
  writeOrder(next);
}

function forgetOrder(key: string): void {
  if (!isReplyDraft(key) || typeof window === 'undefined') return;
  const order = readOrder();
  if (order.includes(key)) writeOrder(order.filter((item) => item !== key));
}

export function writeWriteDockDraft(key: string, draft: WriteDockDraft): void {
  if (!key) return;
  const normalized: WriteDockDraft = {
    text: draft.text,
    files: draft.files,
  };
  if (!writeDockDraftIsDirty(normalized)) {
    clearWriteDockDraft(key);
    return;
  }
  drafts.delete(key);
  drafts.set(key, normalized);
  writeStoredText(key, normalized.text);
  capReplyDrafts(key);
}

export function clearWriteDockDraft(key: string): void {
  if (!key) return;
  dropDraft(key);
  forgetOrder(key);
  for (const listener of listeners) listener(key);
}

/** Drop the in-memory row only — simulates a reload. Storage stays. */
export function dropWriteDockDraftMemory(key: string): void {
  if (!key) return;
  drafts.delete(key);
}

export function writeDockToComposerSeed(draft: WriteDockDraft): {
  initialText: string;
  initialFiles: File[];
} {
  return {
    initialText: draft.text,
    initialFiles: [...draft.files],
  };
}

export function writeDockDraftFromComposer(payload: {
  text: string;
  files: File[];
}): WriteDockDraft {
  return { text: payload.text, files: [...payload.files] };
}

/** Hand the full composer's draft back to the dock. */
export function returnComposerDraft(
  key: string,
  payload: { text: string; files: File[] }
): void {
  writeWriteDockDraft(key, writeDockDraftFromComposer(payload));
  for (const listener of listeners) listener(key);
}

/** Live dock payload wins for media; draft fills text when the field is empty. */
export function writeDockExpandSeed(
  key: string,
  payload: { text: string; files: File[] }
): { initialText: string; initialFiles: File[] } {
  const draft = readWriteDockDraft(key);
  const files =
    payload.files.length > 0
      ? [...payload.files]
      : draft.files.length > 0
        ? [...draft.files]
        : [];
  const text = payload.text.trim() ? payload.text : draft.text;
  return { initialText: text, initialFiles: files };
}
