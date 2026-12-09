import type { Page } from '@playwright/test';
import {
  E2E_GUILD_FEED_TEXT,
  E2E_GUILD_ID,
  E2E_GUILD_OWNER,
  E2E_GUILD_STORED_NAME,
  E2E_GUILD_TITLE,
  e2eGuildBannedRows,
  e2eGuildCurrentRows,
  e2eGuildFeedStubRows,
  e2eGuildMemberCountRows,
  e2eGuildMemberRows,
  e2eGuildMembershipRows,
  type E2eGraphGuild,
} from '../../src/lib/e2e-graph-stubs';
import { setE2eGraphGuildFeed } from './e2e-graph';

export const GUILD_E2E_ID = E2E_GUILD_ID;
export const GUILD_E2E_TITLE = E2E_GUILD_TITLE;
/** Stored name embeds a raw id so the hero must clean it. */
export const GUILD_E2E_STORED_NAME = E2E_GUILD_STORED_NAME;
export const GUILD_E2E_OWNER = E2E_GUILD_OWNER;
export const GUILD_E2E_PATH = `/groups/${encodeURIComponent(GUILD_E2E_ID)}`;
export const GUILD_E2E_EMPTY_FEED = 'No guild posts yet.';
export const GUILD_E2E_BANNED_HINT =
  "This guild banned you. You can't join or post.";
export const GUILD_E2E_FEED_TEXT = E2E_GUILD_FEED_TEXT;
export const GUILD_E2E_FEED_ROWS = e2eGuildFeedStubRows();

const CREATED_AT_NS = 1_700_000_000_000_000_000;

function guildFixture(opts?: {
  rows?: 'empty' | 'missing';
  ownerId?: string;
  memberId?: string;
  bannedId?: string;
}): E2eGraphGuild {
  if (opts?.rows === 'missing') return 'missing';
  if (opts?.bannedId) return 'banned';
  if (opts?.ownerId) return 'owner';
  if (opts?.memberId) return 'member';
  return 'empty';
}

type GuildE2eStructureSpace = {
  id: string;
  title: string;
  kind: string;
  enabled: boolean;
  order: number;
  audience: string;
  postPolicy: string;
};

const GUILD_E2E_DEFAULT_SPACES: GuildE2eStructureSpace[] = [
  {
    id: 'general',
    title: 'General',
    kind: 'discussion',
    enabled: true,
    order: 0,
    audience: 'members',
    postPolicy: 'members',
  },
];

function groupConfig(
  opts?: {
    ownerId?: string;
    accessGated?: boolean;
    bannerCid?: string;
    badgeCid?: string;
    /** Collaborative governance — plain members may open Settings → Proposals. */
    memberDriven?: boolean;
  },
  spaces: readonly GuildE2eStructureSpace[] = GUILD_E2E_DEFAULT_SPACES
) {
  const ownerId = opts?.ownerId ?? GUILD_E2E_OWNER;
  return {
    name: GUILD_E2E_STORED_NAME,
    description: 'A stub guild for e2e.',
    owner: ownerId,
    isPublic: !opts?.accessGated,
    memberDriven: Boolean(opts?.memberDriven),
    topics: ['builders'],
    x: {
      onsocial: {
        /* RPC config wins on reconciliation — hero media must match the
         * indexed row or the painted banner unmounts. */
        ...(opts?.bannerCid ? { banner: { cid: opts.bannerCid } } : {}),
        ...(opts?.badgeCid ? { badge: { cid: opts.badgeCid } } : {}),
        structure: {
          v: 1,
          defaultSpaceId: 'general',
          spaces: [...spaces],
        },
      },
    },
  };
}

function json(data: unknown) {
  return {
    status: 200,
    contentType: 'application/json',
    body: JSON.stringify(data),
  };
}

async function e2eMockSignerWroteGuildStructure(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const calls = window.__onsocialE2eSignerCalls ?? [];
    return calls.some((call) => {
      try {
        return JSON.stringify(call.args ?? null).includes(
          'update_group_metadata'
        );
      } catch {
        return false;
      }
    });
  });
}

/**
 * Browser GraphQL + group data views for guild page settle.
 * Pair with `setE2eGraphGuild` for SSR. Omit the cookie for the SSR-miss
 * skeleton test. Viewer/ACL still depends on these data-view stubs.
 */
export async function stubGuildPage(
  page: Page,
  opts?: {
    rows?: 'empty' | 'missing';
    catalogDelayMs?: number;
    feedDelayMs?: number;
    feedRefreshDelayMs?: number;
    feedErrorOnce?: boolean;
    feedRows?: readonly unknown[];
    /** Indexer + RPC owner. Staff chrome when this is the seeded wallet. */
    ownerId?: string;
    /** Seeded wallet is a member (not owner) when this is set. */
    memberId?: string;
    /** Seeded wallet is banned (not a member) when this is set. */
    bannedId?: string;
    /** Collaborative governance — plain members may open Settings → Proposals. */
    memberDriven?: boolean;
    /** Marks the guild access-gated (isPublic: false) across stubs. */
    accessGated?: boolean;
    /** Banner / badge CIDs on the indexed group row (hero + cover art). */
    bannerCid?: string;
    badgeCid?: string;
    /** After a metadata relay, return an extra feed tab (feed add-room chain save). */
    persistFeedRoomOnRelay?: boolean;
  }
): Promise<void> {
  const rows = opts?.rows ?? 'empty';
  const catalogDelayMs = opts?.catalogDelayMs ?? 0;
  const feedDelayMs = opts?.feedDelayMs ?? 0;
  const feedRefreshDelayMs = opts?.feedRefreshDelayMs ?? 0;
  const feedRows = opts?.feedRows ?? [];
  if (feedRows.length > 0) {
    await setE2eGraphGuildFeed(page);
  }
  let feedCallCount = 0;
  const ownerId = opts?.ownerId?.trim() || GUILD_E2E_OWNER;
  const memberId = opts?.memberId?.trim() || null;
  const bannedId = opts?.bannedId?.trim() || null;
  const missing = rows === 'missing';
  const guild = guildFixture(opts);
  let structureSpaces: GuildE2eStructureSpace[] = [...GUILD_E2E_DEFAULT_SPACES];

  await page.route('**/api/onapi/graph/query', async (route) => {
    const raw = route.request().postData() ?? '';
    let query = '';
    try {
      query = String((JSON.parse(raw) as { query?: string }).query ?? '');
    } catch {
      query = raw;
    }

    const delayIfShell = async () => {
      if (catalogDelayMs > 0 && query.includes('GroupsByIds')) {
        await new Promise((resolve) => setTimeout(resolve, catalogDelayMs));
      }
    };

    if (query.includes('GroupsByIds')) {
      await delayIfShell();
      await route.fulfill(
        json({
          data: {
            groupsCurrent: e2eGuildCurrentRows(guild, {
              isPublic: !opts?.accessGated,
              bannerCid: opts?.bannerCid ?? null,
              badgeCid: opts?.badgeCid ?? null,
            }),
          },
        })
      );
      return;
    }

    if (query.includes('GroupFeed') || query.includes('FilteredGroupFeed')) {
      feedCallCount += 1;
      const delayMs = feedCallCount > 1 ? feedRefreshDelayMs : feedDelayMs;
      if (delayMs > 0) {
        await new Promise((resolve) => setTimeout(resolve, delayMs));
      }
      if (opts?.feedErrorOnce && feedCallCount > 1) {
        await route.fulfill({
          status: 503,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Guild feed unavailable' }),
        });
        return;
      }
      await route.fulfill(json({ data: { postsCurrent: feedRows } }));
      return;
    }

    if (query.includes('GroupMembershipFor')) {
      const viewerId = memberId ?? (opts?.ownerId ? ownerId : null);
      await route.fulfill(
        json({
          data: {
            groupMembersCurrent: e2eGuildMembershipRows(
              guild,
              viewerId ?? undefined
            ),
          },
        })
      );
      return;
    }

    if (query.includes('GroupBannedOf')) {
      await route.fulfill(
        json({
          data: { groupBlacklistCurrent: e2eGuildBannedRows(guild) },
        })
      );
      return;
    }

    if (query.includes('GroupMembersOf')) {
      await route.fulfill(
        json({
          data: { groupMembersCurrent: e2eGuildMemberRows(guild) },
        })
      );
      return;
    }

    if (query.includes('GroupMemberCounts')) {
      await route.fulfill(
        json({
          data: { groupMemberCounts: e2eGuildMemberCountRows(guild) },
        })
      );
      return;
    }

    if (query.includes('GroupPostCount')) {
      await route.fulfill(
        json({
          data: { postsCurrentAggregate: { aggregate: { count: 0 } } },
        })
      );
      return;
    }

    if (query.includes('ProfileStatsBatch') || query.includes('ProfileKinds')) {
      await route.fulfill(
        json({ data: { profileSearch: [], profileKinds: [] } })
      );
      return;
    }

    await route.continue();
  });

  await page.route('**/api/onapi/data/**', async (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    const userId =
      url.searchParams.get('userId') ??
      url.searchParams.get('memberId') ??
      url.searchParams.get('requesterId') ??
      '';
    const isOwnerViewer = Boolean(userId) && userId === ownerId;
    const isBannedViewer =
      Boolean(userId) && bannedId != null && userId === bannedId;
    const isMemberViewer =
      Boolean(userId) &&
      !isBannedViewer &&
      (userId === ownerId || (memberId != null && userId === memberId));

    if (path.endsWith('/data/group-config')) {
      if (
        opts?.persistFeedRoomOnRelay &&
        !structureSpaces.some((space) => space.id === 'shipping-room')
      ) {
        if (await e2eMockSignerWroteGuildStructure(page)) {
          structureSpaces = [
            ...structureSpaces,
            {
              id: 'shipping-room',
              title: 'Shipping Room',
              kind: 'discussion',
              enabled: true,
              order: structureSpaces.length,
              audience: 'members',
              postPolicy: 'moderators',
            },
          ];
        }
      }
      await route.fulfill(
        json(
          missing
            ? null
            : groupConfig(
                {
                  ownerId,
                  accessGated: opts?.accessGated,
                  bannerCid: opts?.bannerCid,
                  badgeCid: opts?.badgeCid,
                  memberDriven: opts?.memberDriven,
                },
                structureSpaces
              )
        )
      );
      return;
    }
    if (path.endsWith('/data/group-stats')) {
      await route.fulfill(
        json(
          missing
            ? null
            : {
                total_members: memberId && memberId !== ownerId ? 2 : 1,
                created_at: String(CREATED_AT_NS),
              }
        )
      );
      return;
    }
    if (path.endsWith('/data/group-is-member')) {
      await route.fulfill(json(isMemberViewer));
      return;
    }
    if (path.endsWith('/data/group-is-blacklisted')) {
      await route.fulfill(json(isBannedViewer));
      return;
    }
    if (path.endsWith('/data/group-is-owner')) {
      await route.fulfill(json(isOwnerViewer));
      return;
    }
    if (path.endsWith('/data/has-group-admin')) {
      await route.fulfill(json(isOwnerViewer));
      return;
    }
    if (path.endsWith('/data/has-group-moderate')) {
      await route.fulfill(json(isOwnerViewer));
      return;
    }
    if (path.endsWith('/data/group-join-request')) {
      await route.fulfill(json(null));
      return;
    }
    if (path.endsWith('/data/proposals')) {
      await route.fulfill(json([]));
      return;
    }
    if (path.endsWith('/data/proposal-count')) {
      await route.fulfill(json(0));
      return;
    }

    await route.continue();
  });
}
