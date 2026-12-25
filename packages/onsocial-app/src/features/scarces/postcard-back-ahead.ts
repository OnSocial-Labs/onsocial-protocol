import { createAppCache } from '@/lib/app-cache';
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
const POSTCARD_BACK_AHEAD_LIMIT = 48;

const backs = createAppCache<PostcardBack>({
  name: 'postcard-backs',
  max: POSTCARD_BACK_AHEAD_LIMIT,
});

/** Note already loaded for this copy, if the card finished early. */
export function peekPostcardBack(tokenId: string): PostcardBack | null {
  const id = tokenId.trim();
  if (!id) return null;
  return backs.peek(id) ?? null;
}

/** One note load per copy. A holding on screen and a tap share it. */
export function prefetchPostcardBack(tokenId: string): Promise<PostcardBack> {
  const id = tokenId.trim();
  if (!id) return Promise.resolve({ kind: 'unavailable' });
  const done = backs.peek(id);
  if (done) return Promise.resolve(done);
  return backs
    .load(id, () =>
      createReadOnlyOnSocialClient()
        .query.scarces.tokenHistory(id, { newestFirst: true, limit: 40 })
        .then((rows) => postcardBackFromHistory(rows))
    )
    .catch(() => {
      // A failed read is not a settled back. The next open or Try again
      // asks again instead of painting the error from cache.
      return { kind: 'unavailable' } as const;
    });
}

/** Drop a failed load so the back can ask again. Settled notes stay. */
export function retryPostcardBack(tokenId: string): Promise<PostcardBack> {
  const id = tokenId.trim();
  if (id && !backs.has(id)) backs.delete(id);
  return prefetchPostcardBack(tokenId);
}

/** Test helper — empty the ahead cache between cases. */
export function clearPostcardBackAhead(): void {
  backs.clear();
}
