import { createAppCache } from '@/lib/app-cache';

export type DmPeerFace = { name: string | null; avatarUrl: string | null };

/** Inbox and open threads share one capped viewer map of public faces. */
export const DM_PEER_FACE_CACHE_LIMIT = 200;

const dmPeerFaceCache = createAppCache<DmPeerFace>({
  name: 'dm-peer-faces',
  max: DM_PEER_FACE_CACHE_LIMIT,
  idleMs: null,
  viewer: true,
});

function faceKey(accountId: string): string {
  return accountId.trim().toLowerCase();
}

export function peekDmPeerFace(accountId: string): DmPeerFace | undefined {
  return dmPeerFaceCache.peek(faceKey(accountId));
}

export function rememberDmPeerFace(accountId: string, face: DmPeerFace): void {
  dmPeerFaceCache.set(faceKey(accountId), face);
}

export function dmPeerFaceCacheKeys(): string[] {
  return dmPeerFaceCache.keys();
}

/** Test hook — module state must not leak between specs. */
export function clearDmPeerFaceCache(): void {
  dmPeerFaceCache.clear();
}
