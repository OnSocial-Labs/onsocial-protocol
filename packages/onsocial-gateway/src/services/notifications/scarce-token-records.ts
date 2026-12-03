/**
 * Current owner and collection for a set of token ids, from scarces_events
 * rows already limited by `token_id = ANY(...)` or by mint operation.
 * Same transitions as `scarces_token_owners`, without scanning that view.
 */

import { compareHasuraInt } from '@onsocial/sdk';

export interface ScarceTokenEvent {
  id: string;
  /** Postgres bigint. Hasura and node-pg both surface it as a digit string. */
  blockHeight: string | number;
  eventType: string;
  operation: string;
  tokenId: string | null;
  collectionId: string | null;
  ownerId: string | null;
  buyerId: string | null;
  receiverId: string | null;
  winnerId: string | null;
  tokenIds: string | null;
  receivers: string | null;
}

export interface ResolvedScarceToken {
  ownerId: string | null;
  collectionId: string | null;
}

/** Token directory failed. The scarces cursor stays put and other sources continue. */
export class ScarceDirectoryError extends Error {
  readonly tokenIds: string[];

  constructor(tokenIds: readonly string[], cause: unknown) {
    super(`scarces token lookup failed for ${tokenIds.join(', ') || '(none)'}`);
    this.name = 'ScarceDirectoryError';
    this.tokenIds = [...tokenIds];
    this.cause = cause;
  }
}

interface Transition {
  tokenId: string;
  ownerId: string | null;
  burned: boolean;
  collectionId: string | null;
  blockHeight: string | number;
  id: string;
}

function clean(value: string | null | undefined): string | null {
  const text = value?.trim();
  return text ? text : null;
}

function parseJsonStrings(value: string | null): string[] {
  const raw = clean(value);
  if (!raw || !raw.startsWith('[')) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item) => (typeof item === 'string' ? item.trim() : ''))
      .filter((item) => item.length > 0);
  } catch {
    return [];
  }
}

function singleOwner(event: ScarceTokenEvent): {
  ownerId: string | null;
  burned: boolean;
} | null {
  const tokenId = clean(event.tokenId);
  if (!tokenId) return null;
  if (event.eventType === 'SCARCE_UPDATE' && event.operation === 'quick_mint') {
    return { ownerId: clean(event.ownerId), burned: false };
  }
  if (event.eventType === 'SCARCE_UPDATE' && event.operation === 'transfer') {
    return { ownerId: clean(event.receiverId), burned: false };
  }
  if (event.eventType === 'SCARCE_UPDATE' && event.operation === 'purchase') {
    return { ownerId: clean(event.buyerId), burned: false };
  }
  if (
    event.eventType === 'SCARCE_UPDATE' &&
    event.operation === 'auction_settled'
  ) {
    return {
      ownerId: clean(event.winnerId) ?? clean(event.buyerId),
      burned: false,
    };
  }
  if (
    event.eventType === 'OFFER_UPDATE' &&
    (event.operation === 'offer_accepted' ||
      event.operation === 'collection_offer_accepted')
  ) {
    return { ownerId: clean(event.buyerId), burned: false };
  }
  if (
    event.eventType === 'LAZY_LISTING_UPDATE' &&
    event.operation === 'purchased' &&
    !clean(event.tokenIds)?.startsWith('[')
  ) {
    return { ownerId: clean(event.buyerId), burned: false };
  }
  if (event.eventType === 'SCARCE_UPDATE' && event.operation === 'burn') {
    return { ownerId: null, burned: true };
  }
  return null;
}

function pushTransition(
  into: Transition[],
  event: ScarceTokenEvent,
  tokenId: string,
  ownerId: string | null,
  burned: boolean
): void {
  const id = clean(tokenId);
  if (!id) return;
  into.push({
    tokenId: id,
    ownerId,
    burned,
    collectionId: clean(event.collectionId),
    blockHeight: event.blockHeight,
    id: event.id,
  });
}

function transitionsFor(event: ScarceTokenEvent): Transition[] {
  const into: Transition[] = [];
  const single = singleOwner(event);
  if (single && event.tokenId) {
    pushTransition(into, event, event.tokenId, single.ownerId, single.burned);
  }

  const tokenIds = parseJsonStrings(event.tokenIds);
  const arrayMint =
    (event.eventType === 'COLLECTION_UPDATE' &&
      (event.operation === 'purchase' || event.operation === 'creator_mint')) ||
    (event.eventType === 'LAZY_LISTING_UPDATE' &&
      event.operation === 'purchased' &&
      tokenIds.length > 0);
  if (arrayMint) {
    const owner =
      event.eventType === 'COLLECTION_UPDATE' &&
      event.operation === 'creator_mint'
        ? clean(event.receiverId)
        : clean(event.buyerId);
    for (const tokenId of tokenIds) {
      pushTransition(into, event, tokenId, owner, false);
    }
  }

  if (
    event.eventType === 'COLLECTION_UPDATE' &&
    event.operation === 'airdrop'
  ) {
    const receivers = parseJsonStrings(event.receivers);
    const pairs = Math.min(tokenIds.length, receivers.length);
    for (let index = 0; index < pairs; index += 1) {
      pushTransition(
        into,
        event,
        tokenIds[index] ?? '',
        clean(receivers[index]),
        false
      );
    }
  }

  return into;
}

/**
 * Latest owner per wanted token. A burn clears the owner. Collection is the
 * latest non-empty collection id on that token's transitions.
 */
export function resolveScarceTokenRecords(
  events: readonly ScarceTokenEvent[],
  wanted: readonly string[]
): Map<string, ResolvedScarceToken> {
  const wantedSet = new Set(wanted.map((id) => id.trim()).filter(Boolean));
  const grouped = new Map<string, Transition[]>();
  for (const event of events) {
    for (const transition of transitionsFor(event)) {
      if (!wantedSet.has(transition.tokenId)) continue;
      const list = grouped.get(transition.tokenId) ?? [];
      list.push(transition);
      grouped.set(transition.tokenId, list);
    }
  }

  const resolved = new Map<string, ResolvedScarceToken>();
  for (const tokenId of wantedSet) {
    const list = grouped.get(tokenId);
    if (!list?.length) continue;
    list.sort((left, right) => {
      const height = compareHasuraInt(right.blockHeight, left.blockHeight);
      if (height !== 0) return height;
      return right.id < left.id ? -1 : right.id > left.id ? 1 : 0;
    });
    const latest = list[0];
    if (!latest) continue;
    let collectionId: string | null = null;
    for (const transition of list) {
      if (transition.collectionId) {
        collectionId = transition.collectionId;
        break;
      }
    }
    resolved.set(tokenId, {
      ownerId: latest.burned ? null : latest.ownerId,
      collectionId,
    });
  }
  return resolved;
}

/** Indexed single-token read. `$1` is `text[]` of token ids. */
export const SCARCE_TOKEN_EVENT_SQL = `
  SELECT id, block_height, event_type, operation, token_id, collection_id,
         owner_id, buyer_id, receiver_id, winner_id, token_ids, receivers
  FROM scarces_events
  WHERE token_id = ANY($1::text[])
`;

/**
 * Mint rows that only name tokens inside `token_ids`. Limited to those
 * operations (type/op index), then to the wanted ids.
 */
export const SCARCE_TOKEN_ARRAY_SQL = `
  SELECT id, block_height, event_type, operation, token_id, collection_id,
         owner_id, buyer_id, receiver_id, winner_id, token_ids, receivers
  FROM scarces_events
  WHERE token_ids LIKE '[%'
    AND (
      (event_type = 'COLLECTION_UPDATE'
        AND operation = ANY($2::text[]))
      OR (event_type = 'LAZY_LISTING_UPDATE' AND operation = 'purchased')
    )
    AND EXISTS (
      SELECT 1
      FROM jsonb_array_elements_text(token_ids::jsonb) AS tok(value)
      WHERE tok.value = ANY($1::text[])
    )
`;

export const SCARCE_ARRAY_OPERATIONS = [
  'purchase',
  'creator_mint',
  'airdrop',
] as const;

function stringField(
  record: Record<string, unknown> | null,
  key: string
): string | null {
  const value = record?.[key];
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed || null;
}

/**
 * `list_native` stores NEP-177 `extra` on the event JSON. Post scarces
 * (`s:{id}`) point at the source post from that blob, same fields the
 * indexer writes to `source_post_path`.
 */
export function sourcePostPathFromScarceExtra(
  extraData: string | null | undefined
): string | null {
  const raw = extraData?.trim();
  if (!raw) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const event = data as Record<string, unknown>;
  const extraRaw = event.extra;
  let extra: Record<string, unknown> | null = null;
  if (typeof extraRaw === 'string' && extraRaw.trim()) {
    try {
      const parsed = JSON.parse(extraRaw) as unknown;
      if (parsed && typeof parsed === 'object') {
        extra = parsed as Record<string, unknown>;
      }
    } catch {
      extra = null;
    }
  } else if (extraRaw && typeof extraRaw === 'object') {
    extra = extraRaw as Record<string, unknown>;
  }
  if (!extra) return null;
  const direct =
    stringField(extra, 'postPath') ?? stringField(extra, 'sourcePostPath');
  if (direct) return direct;
  const nested = extra.sourcePost;
  if (!nested || typeof nested !== 'object') return null;
  const source = nested as Record<string, unknown>;
  const path = stringField(source, 'path');
  if (path) return path;
  const author = stringField(source, 'author');
  const postId = stringField(source, 'postId');
  if (author && postId) return `${author}/post/${postId}`;
  return null;
}
