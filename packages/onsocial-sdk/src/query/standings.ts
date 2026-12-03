// ---------------------------------------------------------------------------
// Standing graph queries.
// Accessed as `os.query.standings.<method>()`.
// ---------------------------------------------------------------------------

import type { QueryModule } from './index.js';
import { hasuraTimestamp } from './hasura-numeric.js';
import {
  applyProfileSearchKinds,
  positiveReputationByAccount,
  profileKindsFromCurrentRows,
  withPositiveReputation,
  type ProfileSearchRow,
} from './profiles.js';

export interface StandingListItem {
  accountId: string;
  targetAccount: string;
  since: number | null;
  blockHeight: number;
  blockTimestamp: string | number;
}

export interface StandingPageOptions {
  limit?: number;
  offset?: number;
}

export interface StandingFilteredPage {
  rows: StandingListItem[];
  total: number;
}

export interface StandingListPageOptions {
  accountId: string;
  direction: 'incoming' | 'outgoing' | 'mutual';
  limit?: number;
  offset?: number;
  /** When true and offset is 0, include inbound/outbound/mutual totals for tab rails. */
  includeCounts?: boolean;
}

export interface StandingListPageResult {
  rows: StandingListItem[];
  total: number;
  counts?: { incoming: number; outgoing: number; mutual: number };
}

export interface StandingViewerLines {
  viewerOutgoingPeerIds: string[];
  viewerIncomingPeerIds: string[];
  /** Peers in the set who currently endorse the viewer. */
  viewerEndorsementIssuerIds: string[];
  /** Peers in the set the viewer currently endorses. */
  viewerEndorsementTargetIds: string[];
}

export interface StandingPeerEnrichment extends StandingViewerLines {
  profiles: ProfileSearchRow[];
}

export interface StandingNetworkSampleOptions {
  accountId: string;
  viewerAccountId?: string | null;
  mutualLimit?: number;
  incomingLimit?: number;
  outgoingLimit?: number;
  /**
   * Also fetch the subject's connections the viewer stands with, so callers
   * can rank recognized accounts ahead of the recency sample. Skipped when
   * the viewer is logged out or is the subject. Costs one extra round-trip.
   */
  includeViewerKnown?: boolean;
  /** Cap per direction for the viewer-known intersection (default 12). */
  viewerKnownLimit?: number;
  /**
   * Also fetch the subject's given endorsements, so callers can rank the
   * subject's chosen accounts ahead of pure recency. Endorsements already
   * in the recency sample need no extra query; one intersection round-trip
   * fires only for endorsed connections missing from the sample.
   */
  includeSubjectEndorsed?: boolean;
  /** Cap on given endorsements considered (default 24, newest first). */
  subjectEndorsedLimit?: number;
}

export interface StandingNetworkSampleResult {
  accountId: string;
  viewerAccountId: string | null;
  counts: { incoming: number; outgoing: number; mutual: number };
  mutual: StandingListItem[];
  incoming: StandingListItem[];
  outgoing: StandingListItem[];
  /** Subject's connections the viewer also stands with (empty unless opted in). */
  viewerKnown: {
    mutual: StandingListItem[];
    incoming: StandingListItem[];
    outgoing: StandingListItem[];
  };
  /**
   * Endorsements the subject gave that overlap their standing network —
   * rows for endorsed connections missing from the recency sample.
   * Accounts already in the sample appear only via `subjectEndorsedIds`.
   */
  subjectEndorsed: {
    mutual: StandingListItem[];
    incoming: StandingListItem[];
    outgoing: StandingListItem[];
  };
  /** Connected accounts the subject endorses (the boost set). */
  subjectEndorsedIds: string[];
  peers: ProfileSearchRow[];
  viewerOutgoingPeerIds: string[];
  viewerIncomingPeerIds: string[];
}

const STANDING_VIEWER_LINE_SELECTION = `
  viewerOutgoing: standingsCurrent(
    where: {accountId: {_eq: $viewer}, targetAccount: {_in: $peerIds}}
  ) {
    targetAccount
  }
  viewerIncoming: standingsCurrent(
    where: {targetAccount: {_eq: $viewer}, accountId: {_in: $peerIds}}
  ) {
    accountId
  }
  endorsementIssuers: endorsementsCurrent(
    where: {
      target: {_eq: $viewer},
      issuer: {_in: $peerIds},
      operation: {_eq: "set"}
    }
  ) {
    issuer
  }
  endorsementTargets: endorsementsCurrent(
    where: {
      issuer: {_eq: $viewer},
      target: {_in: $peerIds},
      operation: {_eq: "set"}
    }
  ) {
    target
  }
`;

type StandingViewerLineRows = {
  viewerOutgoing?: Array<{ targetAccount: string }>;
  viewerIncoming?: Array<{ accountId: string }>;
  endorsementIssuers?: Array<{ issuer: string }>;
  endorsementTargets?: Array<{ target: string }>;
};

function emptyViewerLines(): StandingViewerLines {
  return {
    viewerOutgoingPeerIds: [],
    viewerIncomingPeerIds: [],
    viewerEndorsementIssuerIds: [],
    viewerEndorsementTargetIds: [],
  };
}

function viewerLinesFromRows(
  rows: StandingViewerLineRows | undefined,
  viewer: string
): StandingViewerLines {
  const keep = (id: string) => id !== viewer;
  return {
    viewerOutgoingPeerIds: (rows?.viewerOutgoing ?? [])
      .map((row) => row.targetAccount)
      .filter(keep),
    viewerIncomingPeerIds: (rows?.viewerIncoming ?? [])
      .map((row) => row.accountId)
      .filter(keep),
    viewerEndorsementIssuerIds: (rows?.endorsementIssuers ?? [])
      .map((row) => row.issuer)
      .filter(keep),
    viewerEndorsementTargetIds: (rows?.endorsementTargets ?? [])
      .map((row) => row.target)
      .filter(keep),
  };
}

function parseStandingSince(raw: string | null | undefined): number | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { since?: unknown };
    return typeof parsed.since === 'number' ? parsed.since : null;
  } catch {
    return null;
  }
}

export class StandingsQuery {
  constructor(private _q: QueryModule) {}

  /**
   * Accounts this account stands with (outbound graph).
   *
   * ```ts
   * const list = await os.query.standings.outgoing('alice.near');
   * // list → ['bob.near', 'carol.near']
   * ```
   */
  async outgoing(
    accountId: string,
    opts: StandingPageOptions = {}
  ): Promise<string[]> {
    const rows = await this.outgoingDetailed(accountId, opts);
    return rows.map((r) => r.targetAccount);
  }

  async outgoingDetailed(
    accountId: string,
    opts: StandingPageOptions = {}
  ): Promise<StandingListItem[]> {
    const limit = opts.limit ?? 100;
    const offset = opts.offset ?? 0;
    const res = await this._q.graphql<{
      standingsCurrent: Array<{
        accountId: string;
        targetAccount: string;
        value: string | null;
        blockHeight: number;
        blockTimestamp: string | number;
      }>;
    }>({
      query: `query Standings($id: String!, $limit: Int!, $offset: Int!) {
        standingsCurrent(
          where: {accountId: {_eq: $id}},
          limit: $limit,
          offset: $offset,
          orderBy: [{blockTimestamp: DESC}]
        ) {
          accountId targetAccount value blockHeight blockTimestamp
        }
      }`,
      variables: { id: accountId, limit, offset },
    });
    return (res.data?.standingsCurrent ?? []).map((r) => ({
      accountId: r.accountId,
      targetAccount: r.targetAccount,
      since: parseStandingSince(r.value),
      blockHeight: Number(r.blockHeight) || 0,
      blockTimestamp: hasuraTimestamp(r.blockTimestamp),
    }));
  }

  /**
   * Accounts that stand with this account (inbound graph).
   *
   * ```ts
   * const list = await os.query.standings.incoming('alice.near');
   * // list → ['dave.near', 'eve.near']
   * ```
   */
  async incoming(
    accountId: string,
    opts: StandingPageOptions = {}
  ): Promise<string[]> {
    const rows = await this.incomingDetailed(accountId, opts);
    return rows.map((r) => r.accountId);
  }

  async incomingDetailed(
    accountId: string,
    opts: StandingPageOptions = {}
  ): Promise<StandingListItem[]> {
    const limit = opts.limit ?? 100;
    const offset = opts.offset ?? 0;
    const res = await this._q.graphql<{
      standingsCurrent: Array<{
        accountId: string;
        targetAccount: string;
        value: string | null;
        blockHeight: number;
        blockTimestamp: string | number;
      }>;
    }>({
      query: `query Standers($id: String!, $limit: Int!, $offset: Int!) {
        standingsCurrent(
          where: {targetAccount: {_eq: $id}},
          limit: $limit,
          offset: $offset,
          orderBy: [{blockTimestamp: DESC}]
        ) {
          accountId targetAccount value blockHeight blockTimestamp
        }
      }`,
      variables: { id: accountId, limit, offset },
    });
    return (res.data?.standingsCurrent ?? []).map((r) => ({
      accountId: r.accountId,
      targetAccount: r.targetAccount,
      since: parseStandingSince(r.value),
      blockHeight: Number(r.blockHeight) || 0,
      blockTimestamp: hasuraTimestamp(r.blockTimestamp),
    }));
  }

  /**
   * Standing counts (inbound + outbound) for an account.
   *
   * ```ts
   * const { incoming, outgoing } = await os.query.standings.counts('alice.near');
   * ```
   */
  async counts(
    accountId: string
  ): Promise<{ incoming: number; outgoing: number }> {
    const res = await this._q.graphql<{
      standingCounts: Array<{
        accountId: string;
        standingWithCount: number;
        lastStandingBlock: number;
      }>;
      standingOutCounts: Array<{
        accountId: string;
        standingWithOthersCount: number;
        lastStandingBlock: number;
      }>;
    }>({
      query: `query StandingCounts($id: String!) {
        standingCounts(where: {accountId: {_eq: $id}}) {
          accountId standingWithCount lastStandingBlock
        }
        standingOutCounts(where: {accountId: {_eq: $id}}) {
          accountId standingWithOthersCount lastStandingBlock
        }
      }`,
      variables: { id: accountId },
    });
    const inbound = res.data?.standingCounts?.[0];
    const outbound = res.data?.standingOutCounts?.[0];
    return {
      incoming: inbound ? Number(inbound.standingWithCount) : 0,
      outgoing: outbound ? Number(outbound.standingWithOthersCount) : 0,
    };
  }

  /**
   * True when `viewerAccountId` has an outbound stand with `targetAccountId`.
   */
  async viewerStandsWith(
    viewerAccountId: string,
    targetAccountId: string
  ): Promise<boolean> {
    const res = await this._q.graphql<{
      standingsCurrent: Array<{ accountId: string }>;
    }>({
      query: `query ViewerStandsWith($viewer: String!, $target: String!) {
        standingsCurrent(
          where: {
            accountId: {_eq: $viewer},
            targetAccount: {_eq: $target}
          },
          limit: 1
        ) {
          accountId
        }
      }`,
      variables: { viewer: viewerAccountId, target: targetAccountId },
    });
    return (res.data?.standingsCurrent?.length ?? 0) > 0;
  }

  /**
   * True when `sourceAccountId` stands with `viewerAccountId` (inbound to viewer).
   */
  async standsWithViewer(
    sourceAccountId: string,
    viewerAccountId: string
  ): Promise<boolean> {
    const res = await this._q.graphql<{
      standingsCurrent: Array<{ accountId: string }>;
    }>({
      query: `query StandsWithViewer($source: String!, $viewer: String!) {
        standingsCurrent(
          where: {
            accountId: {_eq: $source},
            targetAccount: {_eq: $viewer}
          },
          limit: 1
        ) {
          accountId
        }
      }`,
      variables: { source: sourceAccountId, viewer: viewerAccountId },
    });
    return (res.data?.standingsCurrent?.length ?? 0) > 0;
  }

  /**
   * Subset of `targetAccountIds` that `viewerAccountId` stands with (batch, O(page size)).
   */
  async outgoingTargetsAmong(
    viewerAccountId: string,
    targetAccountIds: string[]
  ): Promise<StandingListItem[]> {
    const targets = [
      ...new Set(targetAccountIds.map((id) => id.trim()).filter(Boolean)),
    ];
    if (targets.length === 0) return [];

    const res = await this._q.graphql<{
      standingsCurrent: Array<{
        accountId: string;
        targetAccount: string;
        value: string | null;
        blockHeight: number;
        blockTimestamp: string | number;
      }>;
    }>({
      query: `query OutgoingTargetsAmong($viewer: String!, $targets: [String!]!) {
        standingsCurrent(
          where: {
            accountId: {_eq: $viewer},
            targetAccount: {_in: $targets}
          }
        ) {
          accountId targetAccount value blockHeight blockTimestamp
        }
      }`,
      variables: { viewer: viewerAccountId, targets },
    });
    return (res.data?.standingsCurrent ?? []).map((r) => ({
      accountId: r.accountId,
      targetAccount: r.targetAccount,
      since: parseStandingSince(r.value),
      blockHeight: Number(r.blockHeight) || 0,
      blockTimestamp: hasuraTimestamp(r.blockTimestamp),
    }));
  }

  /**
   * Account ids from `sourceAccountIds` that stand with `viewerAccountId`.
   */
  async incomingSourcesAmong(
    viewerAccountId: string,
    sourceAccountIds: string[]
  ): Promise<string[]> {
    const sources = [
      ...new Set(sourceAccountIds.map((id) => id.trim()).filter(Boolean)),
    ];
    if (sources.length === 0) return [];

    const res = await this._q.graphql<{
      standingsCurrent: Array<{ accountId: string }>;
    }>({
      query: `query IncomingSourcesAmong($viewer: String!, $sources: [String!]!) {
        standingsCurrent(
          where: {
            targetAccount: {_eq: $viewer},
            accountId: {_in: $sources}
          }
        ) {
          accountId
        }
      }`,
      variables: { viewer: viewerAccountId, sources },
    });
    return (res.data?.standingsCurrent ?? []).map((r) => r.accountId);
  }

  /**
   * @deprecated Use `os.query.endorsements.issuersAmong`.
   */
  async endorsementIssuersAmong(
    viewerAccountId: string,
    issuerAccountIds: string[]
  ): Promise<string[]> {
    return this._q.endorsements.issuersAmong(viewerAccountId, issuerAccountIds);
  }

  /**
   * Paginated inbound stands limited to a participant set (profile search).
   */
  async incomingFilteredPage(
    accountId: string,
    participantAccountIds: string[],
    opts: StandingPageOptions = {}
  ): Promise<StandingFilteredPage> {
    return this.filteredPage(
      accountId,
      'incoming',
      participantAccountIds,
      opts
    );
  }

  /**
   * Paginated outbound stands limited to a participant set (profile search).
   */
  async outgoingFilteredPage(
    accountId: string,
    participantAccountIds: string[],
    opts: StandingPageOptions = {}
  ): Promise<StandingFilteredPage> {
    return this.filteredPage(
      accountId,
      'outgoing',
      participantAccountIds,
      opts
    );
  }

  private async filteredPage(
    accountId: string,
    direction: 'incoming' | 'outgoing',
    participantAccountIds: string[],
    opts: StandingPageOptions
  ): Promise<StandingFilteredPage> {
    const participants = [
      ...new Set(participantAccountIds.map((id) => id.trim()).filter(Boolean)),
    ];
    if (participants.length === 0) {
      return { rows: [], total: 0 };
    }

    const limit = opts.limit ?? 100;
    const offset = opts.offset ?? 0;
    const participantField =
      direction === 'incoming' ? 'accountId' : 'targetAccount';
    const anchorField =
      direction === 'incoming' ? 'targetAccount' : 'accountId';

    const [pageRes, countRes] = await Promise.all([
      this._q.graphql<{
        standingsCurrent: Array<{
          accountId: string;
          targetAccount: string;
          value: string | null;
          blockHeight: number;
          blockTimestamp: string | number;
        }>;
      }>({
        query: `query FilteredStandingRows($anchor: String!, $ids: [String!]!, $limit: Int!, $offset: Int!) {
          standingsCurrent(
            where: {${anchorField}: {_eq: $anchor}, ${participantField}: {_in: $ids}},
            limit: $limit,
            offset: $offset,
            orderBy: [{blockTimestamp: DESC}]
          ) {
            accountId targetAccount value blockHeight blockTimestamp
          }
        }`,
        variables: {
          anchor: accountId,
          ids: participants,
          limit,
          offset,
        },
      }),
      this._q.graphql<{
        standingsCurrentAggregate: { aggregate?: { count?: number } };
      }>({
        query: `query FilteredStandingCount($anchor: String!, $ids: [String!]!) {
          standingsCurrentAggregate(
            where: {${anchorField}: {_eq: $anchor}, ${participantField}: {_in: $ids}}
          ) {
            aggregate {
              count
            }
          }
        }`,
        variables: { anchor: accountId, ids: participants },
      }),
    ]);

    return {
      rows: (pageRes.data?.standingsCurrent ?? []).map((r) => ({
        accountId: r.accountId,
        targetAccount: r.targetAccount,
        since: parseStandingSince(r.value),
        blockHeight: Number(r.blockHeight) || 0,
        blockTimestamp: hasuraTimestamp(r.blockTimestamp),
      })),
      total: Number(
        countRes.data?.standingsCurrentAggregate?.aggregate?.count ?? 0
      ),
    };
  }

  /**
   * Mutual standing count — prefers `profile_search`, falls back to
   * `mutual_standings_current` aggregate for org faces without profile rows.
   */
  async mutualCount(accountId: string): Promise<number> {
    const res = await this._q.graphql<{
      profileSearch: Array<{ mutualStandingCount: number }>;
    }>({
      query: `query ProfileMutualCount($id: String!) {
        profileSearch(where: {accountId: {_eq: $id}}, limit: 1) {
          mutualStandingCount
        }
      }`,
      variables: { id: accountId },
    });
    const row = res.data?.profileSearch?.[0];
    if (row) {
      return Number(row.mutualStandingCount) || 0;
    }

    const aggregate = await this._q.graphql<{
      mutualStandingsCurrentAggregate: { aggregate?: { count?: number } };
    }>({
      query: `query MutualStandingCountAggregate($id: String!) {
        mutualStandingsCurrentAggregate(where: {accountId: {_eq: $id}}) {
          aggregate {
            count
          }
        }
      }`,
      variables: { id: accountId },
    });
    return Number(
      aggregate.data?.mutualStandingsCurrentAggregate?.aggregate?.count ?? 0
    );
  }

  /**
   * Paginated mutual standing edges for an account (uses `mutual_standings_current`).
   */
  async mutualDetailed(
    accountId: string,
    opts: StandingPageOptions = {}
  ): Promise<StandingListItem[]> {
    const limit = opts.limit ?? 100;
    const offset = opts.offset ?? 0;
    const res = await this._q.graphql<{
      mutualStandingsCurrent: Array<{
        accountId: string;
        mutualAccount: string;
        value: string | null;
        blockHeight: number;
        blockTimestamp: string | number;
      }>;
    }>({
      query: `query MutualStandings($id: String!, $limit: Int!, $offset: Int!) {
        mutualStandingsCurrent(
          where: {accountId: {_eq: $id}},
          limit: $limit,
          offset: $offset,
          orderBy: [{blockTimestamp: DESC}]
        ) {
          accountId mutualAccount value blockHeight blockTimestamp
        }
      }`,
      variables: { id: accountId, limit, offset },
    });
    return (res.data?.mutualStandingsCurrent ?? []).map((r) => ({
      accountId: r.mutualAccount,
      targetAccount: r.accountId,
      since: parseStandingSince(r.value),
      blockHeight: Number(r.blockHeight) || 0,
      blockTimestamp: hasuraTimestamp(r.blockTimestamp),
    }));
  }

  /**
   * Paginated mutual stands limited to a participant set (network search).
   */
  async mutualFilteredDetailed(
    accountId: string,
    mutualAccountIds: string[],
    opts: StandingPageOptions = {}
  ): Promise<StandingListItem[]> {
    const participants = [
      ...new Set(mutualAccountIds.map((id) => id.trim()).filter(Boolean)),
    ];
    if (participants.length === 0) return [];

    const limit = opts.limit ?? 100;
    const offset = opts.offset ?? 0;
    const res = await this._q.graphql<{
      mutualStandingsCurrent: Array<{
        accountId: string;
        mutualAccount: string;
        value: string | null;
        blockHeight: number;
        blockTimestamp: string | number;
      }>;
    }>({
      query: `query MutualFiltered($id: String!, $participants: [String!]!, $limit: Int!, $offset: Int!) {
        mutualStandingsCurrent(
          where: {
            accountId: {_eq: $id},
            mutualAccount: {_in: $participants}
          },
          limit: $limit,
          offset: $offset,
          orderBy: [{blockTimestamp: DESC}]
        ) {
          accountId mutualAccount value blockHeight blockTimestamp
        }
      }`,
      variables: { id: accountId, participants, limit, offset },
    });
    return (res.data?.mutualStandingsCurrent ?? []).map((r) => ({
      accountId: r.mutualAccount,
      targetAccount: r.accountId,
      since: parseStandingSince(r.value),
      blockHeight: Number(r.blockHeight) || 0,
      blockTimestamp: hasuraTimestamp(r.blockTimestamp),
    }));
  }

  async mutualFilteredCount(
    accountId: string,
    mutualAccountIds: string[]
  ): Promise<number> {
    const participants = [
      ...new Set(mutualAccountIds.map((id) => id.trim()).filter(Boolean)),
    ];
    if (participants.length === 0) return 0;

    const res = await this._q.graphql<{
      mutualStandingsCurrentAggregate: { aggregate?: { count?: number } };
    }>({
      query: `query MutualFilteredCount($id: String!, $participants: [String!]!) {
        mutualStandingsCurrentAggregate(
          where: {
            accountId: {_eq: $id},
            mutualAccount: {_in: $participants}
          }
        ) {
          aggregate {
            count
          }
        }
      }`,
      variables: { id: accountId, participants },
    });
    return Number(
      res.data?.mutualStandingsCurrentAggregate?.aggregate?.count ?? 0
    );
  }

  /**
   * Paginated standing list plus optional tab counts — one graph round-trip.
   * Enrich rows with {@link enrichPeers} (profiles + viewer context).
   */
  async listPage(
    opts: StandingListPageOptions
  ): Promise<StandingListPageResult> {
    const accountId = opts.accountId.trim();
    const direction = opts.direction;
    const limit = opts.limit ?? 100;
    const offset = opts.offset ?? 0;
    const includeCounts = Boolean(opts.includeCounts && offset === 0);

    if (direction === 'mutual') {
      const res = await this._q.graphql<{
        profileSearch: Array<{ mutualStandingCount: number }>;
        standingCounts: Array<{ standingWithCount: number }>;
        standingOutCounts: Array<{ standingWithOthersCount: number }>;
        mutualStandingsCurrent: Array<{
          accountId: string;
          mutualAccount: string;
          value: string | null;
          blockHeight: number;
          blockTimestamp: string | number;
        }>;
      }>({
        query: `query StandingMutualListPage(
          $accountId: String!
          $limit: Int!
          $offset: Int!
          $withCounts: Boolean!
        ) {
          profileSearch(where: {accountId: {_eq: $accountId}}, limit: 1) {
            mutualStandingCount
          }
          standingCounts(where: {accountId: {_eq: $accountId}}) @include(if: $withCounts) {
            standingWithCount
          }
          standingOutCounts(where: {accountId: {_eq: $accountId}}) @include(if: $withCounts) {
            standingWithOthersCount
          }
          mutualStandingsCurrent(
            where: {accountId: {_eq: $accountId}}
            limit: $limit
            offset: $offset
            orderBy: [{blockTimestamp: DESC}]
          ) {
            accountId mutualAccount value blockHeight blockTimestamp
          }
        }`,
        variables: {
          accountId,
          limit,
          offset,
          withCounts: includeCounts,
        },
      });

      const rows = (res.data?.mutualStandingsCurrent ?? []).map((r) => ({
        accountId: r.mutualAccount,
        targetAccount: r.accountId,
        since: parseStandingSince(r.value),
        blockHeight: Number(r.blockHeight) || 0,
        blockTimestamp: hasuraTimestamp(r.blockTimestamp),
      }));
      const mutualRow = res.data?.profileSearch?.[0];
      const total = Number(mutualRow?.mutualStandingCount ?? 0);

      return {
        rows,
        total,
        ...(includeCounts
          ? {
              counts: {
                incoming: Number(
                  res.data?.standingCounts?.[0]?.standingWithCount ?? 0
                ),
                outgoing: Number(
                  res.data?.standingOutCounts?.[0]?.standingWithOthersCount ?? 0
                ),
                mutual: total,
              },
            }
          : {}),
      };
    }

    const anchorField =
      direction === 'incoming' ? 'targetAccount' : 'accountId';
    const res = await this._q.graphql<{
      profileSearch: Array<{ mutualStandingCount: number }>;
      standingCounts: Array<{ standingWithCount: number }>;
      standingOutCounts: Array<{ standingWithOthersCount: number }>;
      standingsCurrent: Array<{
        accountId: string;
        targetAccount: string;
        value: string | null;
        blockHeight: number;
        blockTimestamp: string | number;
      }>;
    }>({
      query: `query StandingDirectionListPage(
        $accountId: String!
        $limit: Int!
        $offset: Int!
        $withCounts: Boolean!
      ) {
        profileSearch(where: {accountId: {_eq: $accountId}}, limit: 1) @include(if: $withCounts) {
          mutualStandingCount
        }
        standingCounts(where: {accountId: {_eq: $accountId}}) {
          standingWithCount
        }
        standingOutCounts(where: {accountId: {_eq: $accountId}}) {
          standingWithOthersCount
        }
        standingsCurrent(
          where: {${anchorField}: {_eq: $accountId}}
          limit: $limit
          offset: $offset
          orderBy: [{blockTimestamp: DESC}]
        ) {
          accountId targetAccount value blockHeight blockTimestamp
        }
      }`,
      variables: {
        accountId,
        limit,
        offset,
        withCounts: includeCounts,
      },
    });

    const rows = (res.data?.standingsCurrent ?? []).map((r) => ({
      accountId: r.accountId,
      targetAccount: r.targetAccount,
      since: parseStandingSince(r.value),
      blockHeight: Number(r.blockHeight) || 0,
      blockTimestamp: hasuraTimestamp(r.blockTimestamp),
    }));

    const incoming = Number(
      res.data?.standingCounts?.[0]?.standingWithCount ?? 0
    );
    const outgoing = Number(
      res.data?.standingOutCounts?.[0]?.standingWithOthersCount ?? 0
    );
    const mutual = includeCounts
      ? Number(res.data?.profileSearch?.[0]?.mutualStandingCount ?? 0)
      : 0;
    const total = direction === 'incoming' ? incoming : outgoing;

    return {
      rows,
      total,
      ...(includeCounts
        ? {
            counts: {
              incoming,
              outgoing,
              mutual,
            },
          }
        : {}),
    };
  }

  /**
   * Batch profile search rows plus viewer standing and endorsement lines
   * (one round-trip).
   */
  async enrichPeers(
    viewerAccountId: string | null | undefined,
    peerAccountIds: string[]
  ): Promise<StandingPeerEnrichment> {
    const peers = [
      ...new Set(peerAccountIds.map((id) => id.trim()).filter(Boolean)),
    ];
    if (peers.length === 0) {
      return {
        profiles: [],
        ...emptyViewerLines(),
      };
    }

    const viewer = viewerAccountId?.trim();
    if (!viewer) {
      const res = await this._q.graphql<{
        profileSearch: ProfileSearchRow[];
        profileKinds: Array<{ accountId: string; value: string }>;
        reputationScores?: Array<{
          accountId?: string | null;
          reputation?: number | string | null;
        }>;
      }>({
        query: `query StandingPeerProfiles($ids: [String!]!, $limit: Int!) {
          profileSearch(where: {accountId: {_in: $ids}}, limit: $limit) {
            accountId name bio avatar banner
            standingCount standingWithCount mutualStandingCount
            endorsementsReceivedCount endorsementsGivenCount
            firstProfileTimestamp
            lastProfileBlock lastProfileTimestamp lastActivityBlock
          }
          profileKinds: profilesCurrent(
            where: {accountId: {_in: $ids}, field: {_eq: "kind"}}
            limit: $limit
          ) {
            accountId value
          }
          reputationScores(where: {accountId: {_in: $ids}}, limit: $limit) {
            accountId
            reputation
          }
        }`,
        variables: { ids: peers, limit: peers.length },
      });
      return {
        profiles: withPositiveReputation(
          applyProfileSearchKinds(
            res.data?.profileSearch ?? [],
            profileKindsFromCurrentRows(res.data?.profileKinds)
          ),
          positiveReputationByAccount(res.data?.reputationScores)
        ),
        ...emptyViewerLines(),
      };
    }

    const res = await this._q.graphql<
      {
        profileSearch: ProfileSearchRow[];
        profileKinds: Array<{ accountId: string; value: string }>;
        reputationScores?: Array<{
          accountId?: string | null;
          reputation?: number | string | null;
        }>;
      } & StandingViewerLineRows
    >({
      query: `query StandingPeerEnrichment($viewer: String!, $peerIds: [String!]!, $limit: Int!) {
        profileSearch(where: {accountId: {_in: $peerIds}}, limit: $limit) {
          accountId name bio avatar banner
          standingCount standingWithCount mutualStandingCount
          endorsementsReceivedCount endorsementsGivenCount
          firstProfileTimestamp
          lastProfileBlock lastProfileTimestamp lastActivityBlock
        }
        profileKinds: profilesCurrent(
          where: {accountId: {_in: $peerIds}, field: {_eq: "kind"}}
          limit: $limit
        ) {
          accountId value
        }
        reputationScores(where: {accountId: {_in: $peerIds}}, limit: $limit) {
          accountId
          reputation
        }
        ${STANDING_VIEWER_LINE_SELECTION}
      }`,
      variables: { viewer, peerIds: peers, limit: peers.length },
    });

    return {
      profiles: withPositiveReputation(
        applyProfileSearchKinds(
          res.data?.profileSearch ?? [],
          profileKindsFromCurrentRows(res.data?.profileKinds)
        ),
        positiveReputationByAccount(res.data?.reputationScores)
      ),
      ...viewerLinesFromRows(res.data, viewer),
    };
  }

  /**
   * Standing and endorsement edges between one viewer and ids already listed.
   * Skips profile rows so the first screen can keep the page it already has.
   */
  async viewerLinesAmong(
    viewerAccountId: string | null | undefined,
    peerAccountIds: string[]
  ): Promise<StandingViewerLines> {
    const viewer = viewerAccountId?.trim() ?? '';
    const peers = [
      ...new Set(
        peerAccountIds
          .map((id) => id.trim())
          .filter((id) => id.length > 0 && id !== viewer)
      ),
    ];
    if (!viewer || peers.length === 0) return emptyViewerLines();

    const res = await this._q.graphql<StandingViewerLineRows>({
      query: `query StandingViewerLines($viewer: String!, $peerIds: [String!]!) {
        ${STANDING_VIEWER_LINE_SELECTION}
      }`,
      variables: { viewer, peerIds: peers },
    });
    return viewerLinesFromRows(res.data, viewer);
  }

  /**
   * Network map sample — tab counts, three directional lists, and peer
   * enrichment in **two** graph round-trips (portal network graph pattern).
   * With `includeViewerKnown` (and a logged-in viewer who is not the
   * subject) two more round-trips — one parallel to the sample — fetch the
   * subject's connections the viewer also stands with, so maps can rank
   * recognized accounts first. With `includeSubjectEndorsed` the subject's
   * given endorsements (fetched parallel to the sample) boost endorsed
   * connections; only endorsed accounts missing from the sample cost one
   * extra intersection round-trip, parallel to the viewer-known one.
   */
  async networkSample(
    opts: StandingNetworkSampleOptions
  ): Promise<StandingNetworkSampleResult> {
    const accountId = opts.accountId.trim();
    const mutualLimit = opts.mutualLimit ?? 12;
    const incomingLimit = opts.incomingLimit ?? 24;
    const outgoingLimit = opts.outgoingLimit ?? 24;
    const viewerAccountId = opts.viewerAccountId?.trim() ?? null;
    const personalize = Boolean(
      opts.includeViewerKnown &&
        viewerAccountId &&
        viewerAccountId !== accountId
    );
    const viewerKnownLimit = opts.viewerKnownLimit ?? 12;
    // Newest viewer stands are enough for recognition — cap the id list.
    const VIEWER_OUT_CAP = 400;
    const includeSubjectEndorsed = opts.includeSubjectEndorsed === true;
    const subjectEndorsedLimit = Math.max(
      1,
      Math.min(opts.subjectEndorsedLimit ?? 24, 50)
    );

    const [res, viewerOutRes, endorsedRes] = await Promise.all([
      this._q.graphql<{
        standingCounts: Array<{ standingWithCount: number }>;
        standingOutCounts: Array<{ standingWithOthersCount: number }>;
        profileSearch: Array<{ mutualStandingCount: number }>;
        incomingSample: Array<{
          accountId: string;
          targetAccount: string;
          value: string | null;
          blockHeight: number;
          blockTimestamp: string | number;
        }>;
        outgoingSample: Array<{
          accountId: string;
          targetAccount: string;
          value: string | null;
          blockHeight: number;
          blockTimestamp: string | number;
        }>;
        mutualSample: Array<{
          accountId: string;
          mutualAccount: string;
          value: string | null;
          blockHeight: number;
          blockTimestamp: string | number;
        }>;
      }>({
        query: `query StandingNetworkSample(
        $accountId: String!
        $mutualLimit: Int!
        $incomingLimit: Int!
        $outgoingLimit: Int!
      ) {
        standingCounts(where: {accountId: {_eq: $accountId}}) {
          standingWithCount
        }
        standingOutCounts(where: {accountId: {_eq: $accountId}}) {
          standingWithOthersCount
        }
        profileSearch(where: {accountId: {_eq: $accountId}}, limit: 1) {
          mutualStandingCount
        }
        incomingSample: standingsCurrent(
          where: {targetAccount: {_eq: $accountId}}
          limit: $incomingLimit
          offset: 0
          orderBy: [{blockTimestamp: DESC}]
        ) {
          accountId targetAccount value blockHeight blockTimestamp
        }
        outgoingSample: standingsCurrent(
          where: {accountId: {_eq: $accountId}}
          limit: $outgoingLimit
          offset: 0
          orderBy: [{blockTimestamp: DESC}]
        ) {
          accountId targetAccount value blockHeight blockTimestamp
        }
        mutualSample: mutualStandingsCurrent(
          where: {accountId: {_eq: $accountId}}
          limit: $mutualLimit
          offset: 0
          orderBy: [{blockTimestamp: DESC}]
        ) {
          accountId mutualAccount value blockHeight blockTimestamp
        }
      }`,
        variables: { accountId, mutualLimit, incomingLimit, outgoingLimit },
      }),
      personalize
        ? this._q
            .graphql<{
              standingsCurrent: Array<{ targetAccount: string }>;
            }>({
              query: `query StandingViewerOutIds($viewerId: String!, $cap: Int!) {
              standingsCurrent(
                where: {accountId: {_eq: $viewerId}}
                limit: $cap
                offset: 0
                orderBy: [{blockTimestamp: DESC}]
              ) {
                targetAccount
              }
            }`,
              variables: { viewerId: viewerAccountId, cap: VIEWER_OUT_CAP },
            })
            .catch(() => null)
        : Promise.resolve(null),
      includeSubjectEndorsed
        ? this._q
            .graphql<{
              endorsementsCurrent: Array<{ target: string }>;
            }>({
              query: `query StandingSubjectEndorsements(
              $accountId: String!
              $limit: Int!
            ) {
              endorsementsCurrent(
                where: {issuer: {_eq: $accountId}, operation: {_eq: "set"}}
                limit: $limit
                offset: 0
                orderBy: [{blockHeight: DESC}]
              ) {
                target
              }
            }`,
              variables: { accountId, limit: subjectEndorsedLimit },
            })
            .catch(() => null)
        : Promise.resolve(null),
    ]);

    const mapStandingRow = (row: {
      accountId: string;
      targetAccount: string;
      value: string | null;
      blockHeight: number;
      blockTimestamp: string | number;
    }): StandingListItem => ({
      accountId: row.accountId,
      targetAccount: row.targetAccount,
      since: parseStandingSince(row.value),
      blockHeight: Number(row.blockHeight) || 0,
      blockTimestamp: hasuraTimestamp(row.blockTimestamp),
    });

    const mapMutualRow = (row: {
      accountId: string;
      mutualAccount: string;
      value: string | null;
      blockHeight: number;
      blockTimestamp: string | number;
    }): StandingListItem => ({
      accountId: row.mutualAccount,
      targetAccount: row.accountId,
      since: parseStandingSince(row.value),
      blockHeight: Number(row.blockHeight) || 0,
      blockTimestamp: hasuraTimestamp(row.blockTimestamp),
    });

    const incoming = (res.data?.incomingSample ?? []).map(mapStandingRow);
    const outgoing = (res.data?.outgoingSample ?? []).map(mapStandingRow);
    const mutual = (res.data?.mutualSample ?? []).map(mapMutualRow);

    const viewerOutIds = (viewerOutRes?.data?.standingsCurrent ?? []).map(
      (row) => row.targetAccount
    );
    const samplePeerIds = new Set([
      ...mutual.map((row) => row.accountId),
      ...incoming.map((row) => row.accountId),
      ...outgoing.map((row) => row.targetAccount),
    ]);
    const endorsedIds = includeSubjectEndorsed
      ? [
          ...new Set(
            (endorsedRes?.data?.endorsementsCurrent ?? [])
              .map((row) => row.target)
              .filter(Boolean)
          ),
        ]
      : [];
    // Endorsed accounts already in the recency sample boost in place — only
    // the missing ones need an intersection fetch.
    const missingEndorsedIds = endorsedIds.filter(
      (id) => !samplePeerIds.has(id)
    );

    const viewerKnownPromise =
      viewerOutIds.length > 0
        ? this._q
            .graphql<{
              knownIncoming: Array<{
                accountId: string;
                targetAccount: string;
                value: string | null;
                blockHeight: number;
                blockTimestamp: string | number;
              }>;
              knownOutgoing: Array<{
                accountId: string;
                targetAccount: string;
                value: string | null;
                blockHeight: number;
                blockTimestamp: string | number;
              }>;
              knownMutual: Array<{
                accountId: string;
                mutualAccount: string;
                value: string | null;
                blockHeight: number;
                blockTimestamp: string | number;
              }>;
            }>({
              query: `query StandingViewerKnown(
          $accountId: String!
          $viewerOut: [String!]!
          $limit: Int!
        ) {
          knownIncoming: standingsCurrent(
            where: {
              targetAccount: {_eq: $accountId}
              accountId: {_in: $viewerOut}
            }
            limit: $limit
            offset: 0
            orderBy: [{blockTimestamp: DESC}]
          ) {
            accountId targetAccount value blockHeight blockTimestamp
          }
          knownOutgoing: standingsCurrent(
            where: {
              accountId: {_eq: $accountId}
              targetAccount: {_in: $viewerOut}
            }
            limit: $limit
            offset: 0
            orderBy: [{blockTimestamp: DESC}]
          ) {
            accountId targetAccount value blockHeight blockTimestamp
          }
          knownMutual: mutualStandingsCurrent(
            where: {
              accountId: {_eq: $accountId}
              mutualAccount: {_in: $viewerOut}
            }
            limit: $limit
            offset: 0
            orderBy: [{blockTimestamp: DESC}]
          ) {
            accountId mutualAccount value blockHeight blockTimestamp
          }
        }`,
              variables: {
                accountId,
                viewerOut: viewerOutIds,
                limit: viewerKnownLimit,
              },
            })
            .catch(() => null)
        : Promise.resolve(null);

    const endorsedIntersectPromise =
      missingEndorsedIds.length > 0
        ? this._q
            .graphql<{
              endorsedIncoming: Array<{
                accountId: string;
                targetAccount: string;
                value: string | null;
                blockHeight: number;
                blockTimestamp: string | number;
              }>;
              endorsedOutgoing: Array<{
                accountId: string;
                targetAccount: string;
                value: string | null;
                blockHeight: number;
                blockTimestamp: string | number;
              }>;
              endorsedMutual: Array<{
                accountId: string;
                mutualAccount: string;
                value: string | null;
                blockHeight: number;
                blockTimestamp: string | number;
              }>;
            }>({
              query: `query StandingSubjectEndorsed(
              $accountId: String!
              $endorsed: [String!]!
              $limit: Int!
            ) {
              endorsedIncoming: standingsCurrent(
                where: {
                  targetAccount: {_eq: $accountId}
                  accountId: {_in: $endorsed}
                }
                limit: $limit
                offset: 0
                orderBy: [{blockTimestamp: DESC}]
              ) {
                accountId targetAccount value blockHeight blockTimestamp
              }
              endorsedOutgoing: standingsCurrent(
                where: {
                  accountId: {_eq: $accountId}
                  targetAccount: {_in: $endorsed}
                }
                limit: $limit
                offset: 0
                orderBy: [{blockTimestamp: DESC}]
              ) {
                accountId targetAccount value blockHeight blockTimestamp
              }
              endorsedMutual: mutualStandingsCurrent(
                where: {
                  accountId: {_eq: $accountId}
                  mutualAccount: {_in: $endorsed}
                }
                limit: $limit
                offset: 0
                orderBy: [{blockTimestamp: DESC}]
              ) {
                accountId mutualAccount value blockHeight blockTimestamp
              }
            }`,
              variables: {
                accountId,
                endorsed: missingEndorsedIds,
                limit: subjectEndorsedLimit,
              },
            })
            .catch(() => null)
        : Promise.resolve(null);

    const [knownRes, endorsedIntersectRes] = await Promise.all([
      viewerKnownPromise,
      endorsedIntersectPromise,
    ]);

    const viewerKnown: StandingNetworkSampleResult['viewerKnown'] = {
      mutual: (knownRes?.data?.knownMutual ?? []).map(mapMutualRow),
      incoming: (knownRes?.data?.knownIncoming ?? []).map(mapStandingRow),
      outgoing: (knownRes?.data?.knownOutgoing ?? []).map(mapStandingRow),
    };
    const subjectEndorsed: StandingNetworkSampleResult['subjectEndorsed'] = {
      mutual: (endorsedIntersectRes?.data?.endorsedMutual ?? []).map(
        mapMutualRow
      ),
      incoming: (endorsedIntersectRes?.data?.endorsedIncoming ?? []).map(
        mapStandingRow
      ),
      outgoing: (endorsedIntersectRes?.data?.endorsedOutgoing ?? []).map(
        mapStandingRow
      ),
    };
    const connectedEndorsedIds = new Set([
      ...subjectEndorsed.mutual.map((row) => row.accountId),
      ...subjectEndorsed.incoming.map((row) => row.accountId),
      ...subjectEndorsed.outgoing.map((row) => row.targetAccount),
    ]);
    const subjectEndorsedIds = endorsedIds.filter(
      (id) => samplePeerIds.has(id) || connectedEndorsedIds.has(id)
    );

    const peerAccountIds = [
      ...new Set([
        ...mutual.map((row) => row.accountId),
        ...incoming.map((row) => row.accountId),
        ...outgoing.map((row) => row.targetAccount),
        ...viewerKnown.mutual.map((row) => row.accountId),
        ...viewerKnown.incoming.map((row) => row.accountId),
        ...viewerKnown.outgoing.map((row) => row.targetAccount),
        ...subjectEndorsed.mutual.map((row) => row.accountId),
        ...subjectEndorsed.incoming.map((row) => row.accountId),
        ...subjectEndorsed.outgoing.map((row) => row.targetAccount),
      ]),
    ];

    const enrichment = await this.enrichPeers(viewerAccountId, peerAccountIds);

    return {
      accountId,
      viewerAccountId,
      counts: {
        incoming: Number(res.data?.standingCounts?.[0]?.standingWithCount ?? 0),
        outgoing: Number(
          res.data?.standingOutCounts?.[0]?.standingWithOthersCount ?? 0
        ),
        mutual: Number(res.data?.profileSearch?.[0]?.mutualStandingCount ?? 0),
      },
      incoming,
      outgoing,
      mutual,
      viewerKnown,
      subjectEndorsed,
      subjectEndorsedIds,
      peers: enrichment.profiles,
      viewerOutgoingPeerIds: enrichment.viewerOutgoingPeerIds,
      viewerIncomingPeerIds: enrichment.viewerIncomingPeerIds,
    };
  }
}
