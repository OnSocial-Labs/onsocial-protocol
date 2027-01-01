import type { Notification } from '@onsocial/sdk';
import { accountIdsEqual } from '@/lib/account-match';
import { createAppCache } from '@/lib/app-cache';

/** In-tab memory only — hard refresh starts cold. */
export const ACTIVITY_INBOX_SESSION_TTL_MS = 30 * 60 * 1000;

export type ActivityInboxSessionSnapshot = {
  accountId: string;
  items: Notification[];
  nextCursor: string | null;
  scrollTop: number;
  savedAt: number;
};

const ACTIVITY_INBOX_KEY = 'inbox';

const inboxCache = createAppCache<ActivityInboxSessionSnapshot>({
  name: 'activity-inbox-session',
  max: 2,
  ttlMs: ACTIVITY_INBOX_SESSION_TTL_MS,
  idleMs: ACTIVITY_INBOX_SESSION_TTL_MS,
  viewer: true,
});

export function clearActivityInboxSession(): void {
  inboxCache.clear();
}

function copyItems(items: readonly Notification[]): Notification[] {
  return items.map((item) => ({ ...item }));
}

export function writeActivityInboxSession(input: {
  accountId: string | null;
  items: readonly Notification[] | null;
  nextCursor: string | null;
  scrollTop: number;
  now?: number;
}): void {
  const accountId = input.accountId?.trim();
  if (!accountId || input.items == null) return;
  inboxCache.set(ACTIVITY_INBOX_KEY, {
    accountId,
    items: copyItems(input.items),
    nextCursor: input.nextCursor,
    scrollTop: Math.max(0, input.scrollTop),
    savedAt: input.now ?? Date.now(),
  });
}

export function peekActivityInboxSession(
  now: number = Date.now()
): ActivityInboxSessionSnapshot | null {
  const snapshot = inboxCache.peek(ACTIVITY_INBOX_KEY);
  if (!snapshot) return null;
  if (now - snapshot.savedAt > ACTIVITY_INBOX_SESSION_TTL_MS) {
    inboxCache.delete(ACTIVITY_INBOX_KEY);
    return null;
  }
  return {
    ...snapshot,
    items: copyItems(snapshot.items),
  };
}

export function readActivityInboxSession(
  accountId: string | null,
  now: number = Date.now()
): ActivityInboxSessionSnapshot | null {
  if (!accountId?.trim()) return null;
  const peeked = peekActivityInboxSession(now);
  if (!peeked || !accountIdsEqual(peeked.accountId, accountId)) return null;
  return peeked;
}
