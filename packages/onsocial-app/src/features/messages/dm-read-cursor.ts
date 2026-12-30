'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { createAppCache } from '@/lib/app-cache';

const STORAGE_PREFIX = 'onsocial.dm.read-cursor.v1:';

const cursorCache = createAppCache<DmReadCursorRecord>({
  name: 'dm-read-cursor',
  max: 8,
  idleMs: null,
  viewer: true,
});

export interface DmPeerMessage {
  id: string;
  conversationId: string;
  senderAccountId: string;
  createdAt: string;
}

export interface DmReadCursorRecord {
  accountId: string;
  /** conversation id → newest createdAt the viewer has opened. */
  readAt: Record<string, string>;
  /** conversation id → peer message times, oldest first. */
  peerAt: Record<string, string[]>;
}

const SERVER_RECORD: DmReadCursorRecord = {
  accountId: '',
  readAt: {},
  peerAt: {},
};

function accountKey(accountId: string): string {
  return accountId.trim().toLowerCase();
}

function storageKey(accountId: string): string {
  return `${STORAGE_PREFIX}${accountKey(accountId)}`;
}

function emptyRecord(accountId: string): DmReadCursorRecord {
  return { accountId: accountKey(accountId), readAt: {}, peerAt: {} };
}

/** `localStorage` access itself can throw (blocked storage, missing window). */
function safeLocalStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function sameTimes(
  left: Record<string, string[]>,
  right: Record<string, string[]>
): boolean {
  const leftKeys = Object.keys(left);
  if (leftKeys.length !== Object.keys(right).length) return false;
  for (const key of leftKeys) {
    const a = left[key];
    const b = right[key];
    if (!a || !b || a.length !== b.length) return false;
    for (let index = 0; index < a.length; index += 1) {
      if (a[index] !== b[index]) return false;
    }
  }
  return true;
}

function readRecord(accountId: string): DmReadCursorRecord {
  const id = accountKey(accountId);
  if (!id) return SERVER_RECORD;
  const hit = cursorCache.peek(id);
  if (hit) return hit;
  const loaded = loadRecord(id);
  cursorCache.set(id, loaded, { notify: false });
  return loaded;
}

function loadRecord(id: string): DmReadCursorRecord {
  const storage = safeLocalStorage();
  if (!storage) return emptyRecord(id);
  try {
    const raw = storage.getItem(storageKey(id));
    if (!raw) return emptyRecord(id);
    const parsed = JSON.parse(raw) as Partial<DmReadCursorRecord>;
    const readAt =
      parsed.readAt && typeof parsed.readAt === 'object' ? parsed.readAt : {};
    const peerAt =
      parsed.peerAt && typeof parsed.peerAt === 'object' ? parsed.peerAt : {};
    return {
      accountId: id,
      readAt: { ...readAt },
      peerAt: Object.fromEntries(
        Object.entries(peerAt).flatMap(([key, times]) =>
          Array.isArray(times)
            ? [[key, times.filter((time) => typeof time === 'string')]]
            : []
        )
      ),
    };
  } catch {
    return emptyRecord(id);
  }
}

function writeRecord(next: DmReadCursorRecord): void {
  cursorCache.set(next.accountId, next);
  const storage = safeLocalStorage();
  if (storage) {
    try {
      storage.setItem(
        storageKey(next.accountId),
        JSON.stringify({ readAt: next.readAt, peerAt: next.peerAt })
      );
    } catch {
      // QuotaExceededError / SecurityError: keep the in-memory cursor.
    }
  }
}

export function subscribeDmReadCursor(listener: () => void): () => void {
  return cursorCache.subscribe(listener);
}

export function getDmReadCursor(accountId: string | null): DmReadCursorRecord {
  if (!accountId) return SERVER_RECORD;
  return readRecord(accountId);
}

/** Peer messages only. Own sends never count as unread. */
export function peerMessageTimes(
  messages: readonly DmPeerMessage[],
  accountId: string
): Record<string, string[]> {
  const viewer = accountKey(accountId);
  const byThread = new Map<string, Map<string, string>>();
  for (const message of messages) {
    if (accountKey(message.senderAccountId) === viewer) continue;
    const times = byThread.get(message.conversationId) ?? new Map();
    times.set(message.id, message.createdAt);
    byThread.set(message.conversationId, times);
  }
  const out: Record<string, string[]> = {};
  for (const [id, times] of byThread) {
    out[id] = [...times.values()].sort();
  }
  return out;
}

export function unreadCountForTimes(
  times: readonly string[],
  readAt: string | null
): number {
  if (!readAt) return times.length;
  let count = 0;
  for (const at of times) {
    if (at > readAt) count += 1;
  }
  return count;
}

export function totalDmUnread(record: DmReadCursorRecord): number {
  let total = 0;
  for (const [id, times] of Object.entries(record.peerAt)) {
    total += unreadCountForTimes(times, record.readAt[id] ?? null);
  }
  return total;
}

export function threadIsUnread(
  record: DmReadCursorRecord,
  conversationId: string,
  liveTimes?: readonly string[]
): boolean {
  const times = liveTimes ?? record.peerAt[conversationId] ?? [];
  return unreadCountForTimes(times, record.readAt[conversationId] ?? null) > 0;
}

/** Remember which peer messages this browser has loaded. No network. */
export function publishDmPeerTimes(
  accountId: string,
  peerAt: Record<string, readonly string[]>
): void {
  const current = readRecord(accountId);
  const nextPeer: Record<string, string[]> = {};
  for (const [id, times] of Object.entries(peerAt)) {
    nextPeer[id] = [...times].sort();
  }
  if (sameTimes(current.peerAt, nextPeer)) return;
  writeRecord({ ...current, peerAt: nextPeer });
}

/** Add newly seen peer times without dropping threads this page did not load. */
export function mergeDmPeerTimes(
  accountId: string,
  peerAt: Record<string, readonly string[]>
): void {
  const current = readRecord(accountId);
  const nextPeer: Record<string, string[]> = { ...current.peerAt };
  let changed = false;
  for (const [id, times] of Object.entries(peerAt)) {
    const merged = [...new Set([...(nextPeer[id] ?? []), ...times])].sort();
    const prev = nextPeer[id] ?? [];
    if (
      prev.length !== merged.length ||
      prev.some((time, index) => time !== merged[index])
    ) {
      changed = true;
    }
    nextPeer[id] = merged;
  }
  if (!changed) return;
  writeRecord({ ...current, peerAt: nextPeer });
}

export function markDmThreadRead(
  accountId: string,
  conversationId: string,
  at: string
): void {
  const current = readRecord(accountId);
  const prev = current.readAt[conversationId];
  if (prev && prev >= at) return;
  writeRecord({
    ...current,
    readAt: { ...current.readAt, [conversationId]: at },
  });
}

/** Visible cap. The accessible name keeps the full count. */
export function formatPortfolioUnreadBadge(count: number): string {
  if (count > 9) return '9+';
  return String(count);
}

export function portfolioMessagesAriaLabel(count: number): string {
  if (count <= 0) return 'Messages';
  return `Messages, ${count} unread`;
}

export function useDmReadCursor(accountId: string | null): DmReadCursorRecord {
  return useSyncExternalStore(
    subscribeDmReadCursor,
    () => getDmReadCursor(accountId),
    () => SERVER_RECORD
  );
}

export function useDmUnreadCount(accountId: string | null): number {
  const unread = totalDmUnread(useDmReadCursor(accountId));
  // Match the server paint (0), then show the device cursor after mount.
  const [shown, setShown] = useState(0);
  useEffect(() => {
    setShown(unread);
  }, [unread]);
  return shown;
}

/** Test isolation. Drops the in-memory snapshot and this origin's cursors. */
export function resetDmReadCursorStore(): void {
  cursorCache.clear();
  const storage = safeLocalStorage();
  if (storage) {
    try {
      const keys: string[] = [];
      for (let index = 0; index < storage.length; index += 1) {
        const key = storage.key(index);
        if (key?.startsWith(STORAGE_PREFIX)) keys.push(key);
      }
      for (const key of keys) storage.removeItem(key);
    } catch {
      // A blocked store must not crash reset.
    }
  }
}
