import { createAppCache } from '@/lib/app-cache';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { dedupeDropFanIds } from '@/lib/scarce-drop-love';

const PAGE_SIZE = 80;
const MAX_PAGES = 5;
const LOVE_KIND = 'love';
/** Drop fan rosters warmed or written through this session. */
const DROP_FAN_IDS_LIMIT = 48;

const fanIds = createAppCache<string[]>({
  name: 'drop-fan-ids',
  max: DROP_FAN_IDS_LIMIT,
});

function dropFanIdsCacheKey(creatorId: string, collectionId: string): string {
  return `${creatorId.trim()}\0${collectionId.trim()}`;
}

/**
 * Love / unlove owns this seat — write the face roster into the warm cache so
 * the fans drawer opens on the same people the count just painted.
 */
export function rememberDropFanIds(
  creatorId: string,
  collectionId: string,
  ids: readonly string[]
): void {
  const owner = creatorId.trim();
  const id = collectionId.trim();
  if (!owner || !id) return;
  fanIds.set(dropFanIdsCacheKey(owner, id), [...ids]);
}

/**
 * Face love state vs a warm peek. Prefer the face when lengths disagree so a
 * just-loved (or unloved) seat is not stuck on a stale empty warm read.
 */
export function coalesceDropFanIds(
  peeked: readonly string[] | null | undefined,
  live: readonly string[] | null | undefined
): string[] {
  const warm = peeked == null ? null : [...peeked];
  const face = live == null ? null : [...live];
  if (face == null) return warm ?? [];
  if (warm == null) return face;
  if (face.length !== warm.length) return face;
  return face.length > 0 ? face : warm;
}

/** Track love or a love on the drop itself. The creator is not a fan. */
export function isDropListFanPath(collectionId: string, path: string): boolean {
  const id = collectionId.trim();
  const value = path.trim();
  if (!id || !value) return false;
  const content = `scarce/${id}`;
  if (
    value === content ||
    value === `${content}/` ||
    value.startsWith(`${content}/track/`)
  ) {
    return true;
  }
  const marker = `/${content}`;
  const at = value.lastIndexOf(marker);
  if (at < 0) return false;
  const after = value.slice(at + marker.length);
  return after === '' || after === '/' || after.startsWith('/track/');
}

/** First-seen fans for one drop. Blank ids, the creator, and other drops drop out. */
export function dropFanIdsFromReactions(
  rows: ReadonlyArray<{ accountId?: string | null; path?: string | null }>,
  collectionId: string,
  creatorId: string
): string[] {
  return dedupeDropFanIds(
    rows.filter((row) => isDropListFanPath(collectionId, row.path ?? '')),
    creatorId
  );
}

/** Sync hit from a prior warm / open — null when nothing settled yet. */
export function peekDropFanIds(
  creatorId: string,
  collectionId: string
): string[] | null {
  const ids = fanIds.peek(dropFanIdsCacheKey(creatorId, collectionId));
  return ids ? [...ids] : null;
}

/** pointerdown warm — drop fans sheet opens with ids already in flight. */
export function warmDropFanIds(creatorId: string, collectionId: string): void {
  void loadDropFanIds(creatorId, collectionId);
}

async function fetchDropFanIds(
  creatorId: string,
  collectionId: string
): Promise<string[]> {
  const owner = creatorId.trim();
  const id = collectionId.trim();
  if (!owner || !id) return [];
  const client = createReadOnlyOnSocialClient();
  const rows: Array<{ accountId?: string | null; path?: string | null }> = [];
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const res = await client.query.graphql<{
      reactionsCurrent: Array<{
        accountId?: string | null;
        path?: string | null;
      }>;
    }>({
      query: `
        query DropListFans($owner: String!, $like: String!, $kind: String!, $limit: Int!, $offset: Int!) {
          reactionsCurrent(
            where: {
              postOwner: { _eq: $owner }
              reactionKind: { _eq: $kind }
              operation: { _eq: "set" }
              path: { _like: $like }
            }
            orderBy: [{ blockHeight: DESC }]
            limit: $limit
            offset: $offset
          ) {
            accountId
            path
          }
        }
      `,
      variables: {
        owner,
        like: `%/scarce/${id}%`,
        kind: LOVE_KIND,
        limit: PAGE_SIZE,
        offset: page * PAGE_SIZE,
      },
    });
    const pageRows = res.data?.reactionsCurrent ?? [];
    rows.push(...pageRows);
    if (pageRows.length < PAGE_SIZE) break;
  }
  return dropFanIdsFromReactions(rows, id, owner);
}

/** People who loved this drop or one of its tracks. */
export async function loadDropFanIds(
  creatorId: string,
  collectionId: string
): Promise<string[]> {
  const key = dropFanIdsCacheKey(creatorId, collectionId);
  if (!creatorId.trim() || !collectionId.trim()) return [];
  const done = fanIds.peek(key);
  if (done) return [...done];
  return fanIds
    .load(key, () => fetchDropFanIds(creatorId, collectionId))
    .then((ids) => [...(fanIds.peek(key) ?? ids)]);
}

/** Test helper — drop warm + in-flight drop-fan id reads. */
export function clearDropFanIdsCache(): void {
  fanIds.clear();
}
