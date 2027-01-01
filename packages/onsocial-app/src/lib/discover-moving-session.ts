import { createAppCache } from '@/lib/app-cache';
import type { MovingBoard } from '@/lib/discover-moving-board';

export type DiscoverMovingSession = {
  board: MovingBoard;
  lockedActiveIds: string[] | null;
  standingIds: string[] | null;
};

const discoverMovingSessionCache = createAppCache<DiscoverMovingSession>({
  name: 'discover-moving-session',
  max: 4,
  staleMs: 60_000,
  viewer: true,
});

function sessionKey(viewerAccountId: string | null | undefined): string {
  return viewerAccountId?.trim().toLowerCase() || '__anon__';
}

export function readDiscoverMovingSession(
  viewerAccountId: string | null | undefined
): DiscoverMovingSession | undefined {
  return discoverMovingSessionCache.get(sessionKey(viewerAccountId));
}

export function isDiscoverMovingSessionStale(
  viewerAccountId: string | null | undefined
): boolean {
  return discoverMovingSessionCache.stale(sessionKey(viewerAccountId));
}

export function writeDiscoverMovingSession(
  viewerAccountId: string | null | undefined,
  session: DiscoverMovingSession
): void {
  discoverMovingSessionCache.set(sessionKey(viewerAccountId), session);
}

export function clearDiscoverMovingSession(
  viewerAccountId?: string | null
): void {
  if (viewerAccountId === undefined) {
    discoverMovingSessionCache.clear();
    return;
  }
  discoverMovingSessionCache.delete(sessionKey(viewerAccountId));
}
