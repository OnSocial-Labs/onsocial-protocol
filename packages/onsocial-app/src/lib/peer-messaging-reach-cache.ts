import { createAppCache } from '@/lib/app-cache';

export type SettledPeerMessagingReach = 'ready' | 'unreachable';

const reach = createAppCache<{ reach: SettledPeerMessagingReach }>({
  name: 'peer-messaging-reach',
  max: 200,
  idleMs: null,
  staleMs: 60_000,
});

function reachKey(accountId: string): string {
  return accountId.trim().toLowerCase();
}

export function peekPeerMessagingReach(
  accountId: string
): SettledPeerMessagingReach | undefined {
  return reach.peek(reachKey(accountId))?.reach;
}

export function writePeerMessagingReach(
  accountId: string,
  next: SettledPeerMessagingReach
): void {
  const key = reachKey(accountId);
  if (!key) return;
  reach.set(key, { reach: next });
}

export function clearPeerMessagingReachCacheForTests(): void {
  reach.clear();
}
