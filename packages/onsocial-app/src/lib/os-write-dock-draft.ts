import { createAppCache } from '@/lib/app-cache';

export type WriteDockDraft = {
  text: string;
  files: File[];
  hideLinkPreview?: boolean;
};

export const WRITE_DOCK_DRAFT_STORAGE_PREFIX = 'os-write-dock:';
/** Reply drafts kept. The oldest go first. */
export const WRITE_DOCK_REPLY_DRAFT_LIMIT = 30;
const ORDER_STORAGE_KEY = 'os-write-dock-order';
const STORED_DRAFT_MARK = 1;

const replyDrafts = createAppCache<WriteDockDraft>({
  name: 'write-dock-reply-drafts',
  max: WRITE_DOCK_REPLY_DRAFT_LIMIT,
  idleMs: null,
  viewer: true,
});
const otherDrafts = createAppCache<WriteDockDraft>({
  name: 'write-dock-drafts',
  max: WRITE_DOCK_REPLY_DRAFT_LIMIT,
  idleMs: null,
  viewer: true,
});
/** Text only — survives memory drop when localStorage is missing (tests / private). */
const storedTexts = new Map<string, string>();

function draftCache(key: string) {
  return key.startsWith('post:') ? replyDrafts : otherDrafts;
}

export function emptyWriteDockDraft(): WriteDockDraft {
  return { text: '', files: [] };
}

export function writeDockDraftIsDirty(draft: WriteDockDraft): boolean {
  return Boolean(draft.text.trim() || draft.files.length > 0);
}

export function writeDockDraftStorageKey(key: string): string {
  return `${WRITE_DOCK_DRAFT_STORAGE_PREFIX}${key}`;
}

function parseStoredDraft(stored: string): {
  text: string;
  hideLinkPreview: boolean;
} {
  const trimmed = stored.trim();
  if (trimmed.startsWith('{')) {
    try {
      const parsed = JSON.parse(stored) as {
        osWriteDock?: unknown;
        text?: unknown;
        hideLinkPreview?: unknown;
      };
      if (
        parsed?.osWriteDock === STORED_DRAFT_MARK &&
        typeof parsed.text === 'string'
      ) {
        return {
          text: parsed.text,
          hideLinkPreview: parsed.hideLinkPreview === true,
        };
      }
    } catch {
      // Plain text that happens to start with `{`.
    }
  }
  return { text: stored, hideLinkPreview: false };
}

function serializeStoredDraft(draft: WriteDockDraft): string {
  if (!draft.hideLinkPreview) return draft.text;
  return JSON.stringify({
    osWriteDock: STORED_DRAFT_MARK,
    text: draft.text,
    hideLinkPreview: true,
  });
}

function readStoredDraft(key: string): {
  text: string;
  hideLinkPreview: boolean;
} {
  if (!key) return { text: '', hideLinkPreview: false };
  if (typeof window !== 'undefined') {
    try {
      const stored = window.localStorage.getItem(writeDockDraftStorageKey(key));
      if (stored != null) return parseStoredDraft(stored);
    } catch {
      // fall through to the process map
    }
  }
  const stored = storedTexts.get(key);
  return stored != null
    ? parseStoredDraft(stored)
    : { text: '', hideLinkPreview: false };
}

function writeStoredDraft(key: string, draft: WriteDockDraft): void {
  if (!key) return;
  const trimmed = draft.text.trim();
  const serialized = serializeStoredDraft(draft);
  if (!trimmed) {
    storedTexts.delete(key);
  } else {
    storedTexts.set(key, serialized);
  }
  if (typeof window === 'undefined') return;
  try {
    const storageKey = writeDockDraftStorageKey(key);
    if (!trimmed) {
      window.localStorage.removeItem(storageKey);
      return;
    }
    window.localStorage.setItem(storageKey, serialized);
  } catch {
    // Private mode / quota — process map still holds the line.
  }
}

export function readWriteDockDraft(key: string): WriteDockDraft {
  if (!key) return emptyWriteDockDraft();
  const memory = draftCache(key).get(key);
  if (memory) return memory;
  const stored = readStoredDraft(key);
  if (!stored.text.trim()) return emptyWriteDockDraft();
  return {
    text: stored.text,
    files: [],
    ...(stored.hideLinkPreview ? { hideLinkPreview: true } : {}),
  };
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
  draftCache(key).delete(key);
  writeStoredDraft(key, emptyWriteDockDraft());
}

function capReplyDrafts(key: string): void {
  if (!isReplyDraft(key)) return;
  const memory = replyDrafts.keys();
  for (const old of memory.slice(
    0,
    Math.max(0, memory.length - WRITE_DOCK_REPLY_DRAFT_LIMIT)
  )) {
    dropDraft(old);
  }
  const stored = [...storedTexts.keys()].filter(isReplyDraft);
  for (const old of stored.slice(
    0,
    Math.max(0, stored.length - WRITE_DOCK_REPLY_DRAFT_LIMIT)
  )) {
    if (old !== key) dropDraft(old);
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
    ...(draft.hideLinkPreview ? { hideLinkPreview: true } : {}),
  };
  if (!writeDockDraftIsDirty(normalized)) {
    clearWriteDockDraft(key);
    return;
  }
  draftCache(key).delete(key);
  draftCache(key).set(key, normalized);
  writeStoredDraft(key, normalized);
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
  draftCache(key).delete(key);
}

export function writeDockToComposerSeed(draft: WriteDockDraft): {
  initialText: string;
  initialFiles: File[];
  initialHideLinkPreview: boolean;
} {
  return {
    initialText: draft.text,
    initialFiles: [...draft.files],
    initialHideLinkPreview: Boolean(draft.hideLinkPreview),
  };
}

export function writeDockDraftFromComposer(payload: {
  text: string;
  files: File[];
  hideLinkPreview?: boolean;
}): WriteDockDraft {
  return {
    text: payload.text,
    files: [...payload.files],
    ...(payload.hideLinkPreview ? { hideLinkPreview: true } : {}),
  };
}

/** Hand the full composer's draft back to the dock. */
export function returnComposerDraft(
  key: string,
  payload: { text: string; files: File[]; hideLinkPreview?: boolean }
): void {
  writeWriteDockDraft(key, writeDockDraftFromComposer(payload));
  for (const listener of listeners) listener(key);
}

/** Live dock payload wins for media; draft fills text when the field is empty. */
export function writeDockExpandSeed(
  key: string,
  payload: { text: string; files: File[]; hideLinkPreview?: boolean }
): {
  initialText: string;
  initialFiles: File[];
  initialHideLinkPreview: boolean;
} {
  const draft = readWriteDockDraft(key);
  const files =
    payload.files.length > 0
      ? [...payload.files]
      : draft.files.length > 0
        ? [...draft.files]
        : [];
  const text = payload.text.trim() ? payload.text : draft.text;
  const hideLinkPreview = payload.text.trim()
    ? Boolean(payload.hideLinkPreview)
    : Boolean(draft.hideLinkPreview);
  return {
    initialText: text,
    initialFiles: files,
    initialHideLinkPreview: hideLinkPreview,
  };
}
