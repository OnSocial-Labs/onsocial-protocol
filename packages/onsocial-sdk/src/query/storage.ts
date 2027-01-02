// ---------------------------------------------------------------------------
// Storage event queries.
// Accessed as `os.query.storage.<method>()`.
//
// Backed by the `storage_updates` table populated by substreams. Returns
// historical balance/tip/sponsor/withdraw events emitted by the core
// contract.  For *current* on-chain balances use `os.storageAccount.*`.
// ---------------------------------------------------------------------------

import type { QueryModule } from './index.js';

/** A single storage event as recorded by the indexer. */
export interface StorageEventRow {
  operation: string;
  actorId: string;
  targetId: string;
  amount: string;
  blockHeight: number;
  blockTimestamp: string | number;
  groupId: string | null;
  poolId: string | null;
  reason: string | null;
}

/** Share-allocation event emitted when a pool owner sponsors a target. */
export interface StorageShareGrantEventRow {
  targetId: string;
  maxBytes: string;
  blockHeight: number;
}

export type PendingSharedStorageOffers = {
  offers: Array<{ poolId: string; maxBytes: bigint; offeredAtNs: string }>;
  truncated: boolean;
};

export type SentSharedStorageOffers = {
  offers: Array<{ targetId: string; maxBytes: bigint; offeredAtNs: string }>;
  truncated: boolean;
};

const OFFER_EVENT_CAP = 100;
const CHAIN_KEY_CAP = 100;

type StorageOfferEventRow = {
  operation: string;
  author: string;
  targetId: string;
  poolId: string;
  maxBytes: string;
  extraData: string | null;
  blockHeight: number;
};

function offerStatus(extraData: string | null): string | null {
  if (!extraData?.trim()) return null;
  try {
    const parsed = JSON.parse(extraData) as { status?: unknown };
    return typeof parsed.status === 'string' ? parsed.status : null;
  } catch {
    return null;
  }
}

function readOfferValue(value: unknown): {
  maxBytes: bigint;
  offeredAtNs: string;
} | null {
  let parsed = value;
  if (typeof parsed === 'string') {
    try {
      parsed = JSON.parse(parsed) as unknown;
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const record = parsed as { max_bytes?: unknown; offered_at?: unknown };
  const maxBytes =
    typeof record.max_bytes === 'number'
      ? record.max_bytes
      : typeof record.max_bytes === 'string'
        ? Number(record.max_bytes)
        : NaN;
  if (!Number.isFinite(maxBytes) || maxBytes <= 0) return null;
  const offeredAtNs =
    typeof record.offered_at === 'string' ? record.offered_at : '';
  if (!offeredAtNs) return null;
  return { maxBytes: BigInt(Math.trunc(maxBytes)), offeredAtNs };
}

/**
 * Group sponsor quota override event (`GROUP_UPDATE` /
 * `group_sponsor_quota_set`). Live allowance still lives on-chain; pair with
 * the latest enabled event per member for an active-grants list.
 */
export interface GroupSponsorQuotaEventRow {
  memberId: string;
  quotaBytes: string;
  dailyLimit: string;
  previouslyEnabled: boolean;
  extraData: string | null;
  blockHeight: number;
}

/** Group default sponsor policy event (`group_sponsor_default_set`). */
export interface GroupSponsorDefaultEventRow {
  quotaBytes: string;
  dailyLimit: string;
  previouslyEnabled: boolean;
  extraData: string | null;
  blockHeight: number;
}

/**
 * Group sponsor spend (`STORAGE_UPDATE` / `group_sponsor_spend`).
 * Latest row per payer gives remaining allowance after that write.
 */
export interface GroupSponsorSpendEventRow {
  payer: string;
  bytes: string;
  remainingAllowance: string;
  blockHeight: number;
}

const STORAGE_EVENT_FIELDS = `
  operation
  actorId
  targetId
  amount
  blockHeight
  blockTimestamp
  groupId
  poolId
  reason
`;

export class StorageQuery {
  constructor(private _q: QueryModule) {}

  /**
   * Tips sent by an account (operation = "storage_tip", actorId = sender).
   *
   * ```ts
   * const sent = await os.query.storage.tipsSent('alice.near', { limit: 20 });
   * ```
   */
  async tipsSent(
    senderId: string,
    opts: { limit?: number } = {}
  ): Promise<StorageEventRow[]> {
    const res = await this._q.graphql<{ storageUpdates: StorageEventRow[] }>({
      query: `query TipsSent($id: String!, $limit: Int!) {
        storageUpdates(
          where: { operation: {_eq: "storage_tip"}, actorId: {_eq: $id} },
          limit: $limit,
          orderBy: [{blockHeight: DESC}]
        ) { ${STORAGE_EVENT_FIELDS} }
      }`,
      variables: { id: senderId, limit: opts.limit ?? 50 },
    });
    return res.data?.storageUpdates ?? [];
  }

  /**
   * Tips received by an account (operation = "storage_tip", targetId = recipient).
   *
   * ```ts
   * const received = await os.query.storage.tipsReceived('bob.near');
   * ```
   */
  async tipsReceived(
    recipientId: string,
    opts: { limit?: number } = {}
  ): Promise<StorageEventRow[]> {
    const res = await this._q.graphql<{ storageUpdates: StorageEventRow[] }>({
      query: `query TipsReceived($id: String!, $limit: Int!) {
        storageUpdates(
          where: { operation: {_eq: "storage_tip"}, targetId: {_eq: $id} },
          limit: $limit,
          orderBy: [{blockHeight: DESC}]
        ) { ${STORAGE_EVENT_FIELDS} }
      }`,
      variables: { id: recipientId, limit: opts.limit ?? 50 },
    });
    return res.data?.storageUpdates ?? [];
  }

  /**
   * Full storage event history for an account — events where the account is
   * either the actor (e.g. tip/withdraw/deposit sender) or the target
   * (e.g. tip/sponsor recipient).
   *
   * ```ts
   * const events = await os.query.storage.history('alice.near', { limit: 100 });
   * ```
   */
  async history(
    accountId: string,
    opts: { limit?: number } = {}
  ): Promise<StorageEventRow[]> {
    const res = await this._q.graphql<{ storageUpdates: StorageEventRow[] }>({
      query: `query StorageHistory($id: String!, $limit: Int!) {
        storageUpdates(
          where: {
            _or: [
              { actorId: {_eq: $id} },
              { targetId: {_eq: $id} }
            ]
          },
          limit: $limit,
          orderBy: [{blockHeight: DESC}]
        ) { ${STORAGE_EVENT_FIELDS} }
      }`,
      variables: { id: accountId, limit: opts.limit ?? 100 },
    });
    return res.data?.storageUpdates ?? [];
  }

  /**
   * Recent events of a specific operation type across all accounts.
   * Useful for activity feeds (e.g. "recent tips on the network").
   *
   * ```ts
   * const recent = await os.query.storage.byOperation('storage_tip', { limit: 25 });
   * ```
   */
  async byOperation(
    operation: string,
    opts: { limit?: number } = {}
  ): Promise<StorageEventRow[]> {
    const res = await this._q.graphql<{ storageUpdates: StorageEventRow[] }>({
      query: `query StorageByOperation($op: String!, $limit: Int!) {
        storageUpdates(
          where: { operation: {_eq: $op} },
          limit: $limit,
          orderBy: [{blockHeight: DESC}]
        ) { ${STORAGE_EVENT_FIELDS} }
      }`,
      variables: { op: operation, limit: opts.limit ?? 50 },
    });
    return res.data?.storageUpdates ?? [];
  }

  /**
   * Active share grants for a pool owner. After #1079, `share_storage` is an
   * offer until the target accepts. This keeps accepted offers and pre-upgrade
   * direct grants, pages past newer offers, then applies `limit`.
   */
  async sharesGranted(
    poolOwnerId: string,
    opts: { limit?: number } = {}
  ): Promise<StorageShareGrantEventRow[]> {
    const limit = opts.limit ?? 100;
    const pageSize = Math.max(limit, 50);
    const kept: StorageShareGrantEventRow[] = [];
    let shareOffset = 0;
    let acceptOffset = 0;
    let shareDone = false;
    let acceptDone = false;

    while (kept.length < limit && (!shareDone || !acceptDone)) {
      const [shares, accepts] = await Promise.all([
        shareDone
          ? Promise.resolve([] as StorageOfferEventRow[])
          : this._offerEvents({
              operation: 'share_storage',
              author: poolOwnerId,
              limit: pageSize,
              offset: shareOffset,
            }),
        acceptDone
          ? Promise.resolve([] as StorageOfferEventRow[])
          : this._offerEvents({
              operation: 'accept_shared_storage',
              poolId: poolOwnerId,
              limit: pageSize,
              offset: acceptOffset,
            }),
      ]);
      if (shares.length < pageSize) shareDone = true;
      if (accepts.length < pageSize) acceptDone = true;
      shareOffset += shares.length;
      acceptOffset += accepts.length;

      for (const row of accepts) {
        if (!row.author || !row.maxBytes) continue;
        kept.push({
          targetId: row.author,
          maxBytes: row.maxBytes,
          blockHeight: row.blockHeight,
        });
      }
      for (const row of shares) {
        if (offerStatus(row.extraData) === 'offered') continue;
        if (!row.targetId || !row.maxBytes) continue;
        kept.push({
          targetId: row.targetId,
          maxBytes: row.maxBytes,
          blockHeight: row.blockHeight,
        });
      }
      kept.sort((a, b) => b.blockHeight - a.blockHeight);
    }

    return kept.slice(0, limit);
  }

  /** Incoming offers for `accountId`, confirmed on chain. */
  async pendingOffers(
    accountId?: string,
    opts: { limit?: number } = {}
  ): Promise<PendingSharedStorageOffers> {
    const account = accountId ?? this._q._http.actorId;
    if (!account) {
      throw new Error('pendingOffers requires accountId');
    }
    const limit = opts.limit ?? OFFER_EVENT_CAP;
    const events = await this._offerEvents({
      operation: 'share_storage',
      targetId: account,
      limit: OFFER_EVENT_CAP,
      offset: 0,
    });
    const candidates = new Map<string, string>();
    for (const row of events) {
      if (!row.author) continue;
      candidates.set(row.author, account);
    }
    const confirmed = await this._confirmOffers([...candidates.entries()]);
    return {
      offers: confirmed
        .slice(0, limit)
        .map((row) => ({
          poolId: row.poolId,
          maxBytes: row.maxBytes,
          offeredAtNs: row.offeredAtNs,
        })),
      truncated: events.length >= OFFER_EVENT_CAP,
    };
  }

  /** Outgoing offers from `poolOwnerId`, confirmed on chain. */
  async sharesOffered(
    poolOwnerId: string,
    opts: { limit?: number; extraTargetIds?: string[] } = {}
  ): Promise<SentSharedStorageOffers> {
    const limit = opts.limit ?? OFFER_EVENT_CAP;
    const events = await this._offerEvents({
      operation: 'share_storage',
      author: poolOwnerId,
      limit: OFFER_EVENT_CAP,
      offset: 0,
    });
    const targets = new Set<string>();
    for (const row of events) {
      if (row.targetId) targets.add(row.targetId);
    }
    for (const targetId of opts.extraTargetIds ?? []) {
      if (targetId.trim()) targets.add(targetId.trim());
    }
    const pairs = [...targets].map(
      (targetId) => [poolOwnerId, targetId] as const
    );
    const confirmed = await this._confirmOffers(pairs);
    return {
      offers: confirmed.slice(0, limit).map((row) => ({
        targetId: row.targetId,
        maxBytes: row.maxBytes,
        offeredAtNs: row.offeredAtNs,
      })),
      truncated:
        events.length >= OFFER_EVENT_CAP || targets.size > CHAIN_KEY_CAP,
    };
  }

  private async _offerEvents(filter: {
    operation: string;
    author?: string;
    targetId?: string;
    poolId?: string;
    limit: number;
    offset: number;
  }): Promise<StorageOfferEventRow[]> {
    const clauses = ['{ operation: {_eq: $op} }'];
    if (filter.author) clauses.push('{ author: {_eq: $author} }');
    if (filter.targetId) clauses.push('{ targetId: {_eq: $targetId} }');
    if (filter.poolId) clauses.push('{ poolId: {_eq: $poolId} }');
    const res = await this._q.graphql<{
      storageUpdates: StorageOfferEventRow[];
    }>({
      query: `query StorageOfferEvents($op: String!, $author: String, $targetId: String, $poolId: String, $limit: Int!, $offset: Int!) {
        storageUpdates(
          where: { _and: [${clauses.join(', ')}] },
          limit: $limit,
          offset: $offset,
          orderBy: [{blockHeight: DESC}]
        ) { operation author targetId poolId maxBytes extraData blockHeight }
      }`,
      variables: {
        op: filter.operation,
        author: filter.author ?? null,
        targetId: filter.targetId ?? null,
        poolId: filter.poolId ?? null,
        limit: filter.limit,
        offset: filter.offset,
      },
    });
    return res.data?.storageUpdates ?? [];
  }

  private async _confirmOffers(
    pairs: ReadonlyArray<readonly [string, string]>
  ): Promise<
    Array<{
      poolId: string;
      targetId: string;
      maxBytes: bigint;
      offeredAtNs: string;
    }>
  > {
    const bounded = pairs.slice(0, CHAIN_KEY_CAP);
    if (bounded.length === 0) return [];
    const keys = bounded.map(
      ([poolId, targetId]) => `${poolId}/shared_storage_offers/${targetId}`
    );
    const params = new URLSearchParams({ keys: keys.join(',') });
    const entries = await this._q._http.get<
      Array<{
        deleted?: boolean;
        corrupted?: boolean;
        value?: unknown;
      }>
    >(`/data/get?${params}`);
    const confirmed: Array<{
      poolId: string;
      targetId: string;
      maxBytes: bigint;
      offeredAtNs: string;
    }> = [];
    bounded.forEach(([poolId, targetId], index) => {
      const entry = entries[index];
      if (!entry || entry.deleted || entry.corrupted) return;
      const offer = readOfferValue(entry.value);
      if (!offer) return;
      confirmed.push({ poolId, targetId, ...offer });
    });
    return confirmed;
  }

  /**
   * Per-member group sponsor quota sets for a guild (operation =
   * `group_sponsor_quota_set` on `groupUpdates`). Newest first.
   */
  async groupSponsorQuotasGranted(
    groupId: string,
    opts: { limit?: number } = {}
  ): Promise<GroupSponsorQuotaEventRow[]> {
    const res = await this._q.graphql<{
      groupUpdates: GroupSponsorQuotaEventRow[];
    }>({
      query: `query GroupSponsorQuotasGranted($groupId: String!, $limit: Int!) {
        groupUpdates(
          where: {
            operation: {_eq: "group_sponsor_quota_set"},
            groupId: {_eq: $groupId}
          },
          limit: $limit,
          orderBy: [{blockHeight: DESC}]
        ) {
          memberId
          quotaBytes
          dailyLimit
          previouslyEnabled
          extraData
          blockHeight
        }
      }`,
      variables: { groupId, limit: opts.limit ?? 100 },
    });
    return res.data?.groupUpdates ?? [];
  }

  /**
   * Default group sponsor policy events (operation =
   * `group_sponsor_default_set`). Newest first — take `[0]` for current.
   */
  async groupSponsorDefaults(
    groupId: string,
    opts: { limit?: number } = {}
  ): Promise<GroupSponsorDefaultEventRow[]> {
    const res = await this._q.graphql<{
      groupUpdates: GroupSponsorDefaultEventRow[];
    }>({
      query: `query GroupSponsorDefaults($groupId: String!, $limit: Int!) {
        groupUpdates(
          where: {
            operation: {_eq: "group_sponsor_default_set"},
            groupId: {_eq: $groupId}
          },
          limit: $limit,
          orderBy: [{blockHeight: DESC}]
        ) {
          quotaBytes
          dailyLimit
          previouslyEnabled
          extraData
          blockHeight
        }
      }`,
      variables: { groupId, limit: opts.limit ?? 20 },
    });
    return res.data?.groupUpdates ?? [];
  }

  /**
   * Group sponsor spend events for a guild (operation =
   * `group_sponsor_spend` on `storageUpdates`). Newest first — take the
   * latest row per `payer` for remaining allowance.
   */
  async groupSponsorSpends(
    groupId: string,
    opts: { limit?: number } = {}
  ): Promise<GroupSponsorSpendEventRow[]> {
    const res = await this._q.graphql<{
      storageUpdates: GroupSponsorSpendEventRow[];
    }>({
      query: `query GroupSponsorSpends($groupId: String!, $limit: Int!) {
        storageUpdates(
          where: {
            operation: {_eq: "group_sponsor_spend"},
            groupId: {_eq: $groupId}
          },
          limit: $limit,
          orderBy: [{blockHeight: DESC}]
        ) {
          payer
          bytes
          remainingAllowance
          blockHeight
        }
      }`,
      variables: { groupId, limit: opts.limit ?? 200 },
    });
    return res.data?.storageUpdates ?? [];
  }
}
