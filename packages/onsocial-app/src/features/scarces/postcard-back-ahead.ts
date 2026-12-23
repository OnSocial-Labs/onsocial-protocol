import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import {
  postcardBackFromHistory,
  type PostcardBack,
} from '@/features/scarces/postcard-inscription';

/**
 * Back of one held postcard — the latest transfer note. Warmed while the
 * card is on screen so the flip paints the note on open, not a beat later.
 * Keyed by token: each copy carries its own inscription.
 *
 * Same band as show-pass-ahead — warm recent holdings, not the whole vault.
 */
const MAX = 48;

const settled = new Map<string, PostcardBack>();
const inflight = new Map<string, Promise<PostcardBack>>();

function rememberLru(key: string, value: PostcardBack): void {
  if (settled.has(key)) settled.delete(key);
  settled.set(key, value);
  while (settled.size > MAX) {
    const oldest = settled.keys().next().value;
    if (oldest == null) break;
    settled.delete(oldest);
  }
}

/** Note already loaded for this copy, if the card finished early. */
export function peekPostcardBack(tokenId: string): PostcardBack | null {
  const id = tokenId.trim();
  if (!id) return null;
  return settled.get(id) ?? null;
}

/** One note load per copy. A holding on screen and a tap share it. */
export function prefetchPostcardBack(tokenId: string): Promise<PostcardBack> {
  const id = tokenId.trim();
  if (!id) return Promise.resolve({ kind: 'unavailable' });
  const done = settled.get(id);
  if (done) return Promise.resolve(done);
  const pending = inflight.get(id);
  if (pending) return pending;
  const promise = createReadOnlyOnSocialClient()
    .query.scarces.tokenHistory(id, { newestFirst: true, limit: 40 })
    .then((rows) => {
      const back = postcardBackFromHistory(rows);
      rememberLru(id, back);
      return back;
    })
    .catch(() => {
      // A failed read is not a settled back. The next open or Try again
      // asks again instead of painting the error from cache.
      return { kind: 'unavailable' } as const;
    })
    .finally(() => {
      inflight.delete(id);
    });
  inflight.set(id, promise);
  return promise;
}

/** Drop a failed load so the back can ask again. Settled notes stay. */
export function retryPostcardBack(tokenId: string): Promise<PostcardBack> {
  const id = tokenId.trim();
  if (id) inflight.delete(id);
  return prefetchPostcardBack(tokenId);
}

/** Test helper — empty the ahead maps between cases. */
export function clearPostcardBackAhead(): void {
  settled.clear();
  inflight.clear();
}
