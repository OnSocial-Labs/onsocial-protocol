import { beforeEach, describe, it, expect, vi } from 'vitest';
import { OnSocial } from './client.js';
import { escapeLike, normalizeAppPrefix } from './query/raw.js';
import { resetThreadPageAvailabilityForTests } from './query/threads.js';

// ── Stub fetch ─────────────────────────────────────────────────────────────

function stubFetch(body: unknown) {
  return vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    headers: new Headers({ 'content-type': 'application/json' }),
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  });
}

function makeOs(body: unknown) {
  const fetch = stubFetch(body);
  const os = new OnSocial({
    gatewayUrl: 'https://g.test',
    fetch,
    apiKey: 'test-key',
  });
  return { os, fetch };
}

function makeOsWithGraph(handler: (body: Record<string, unknown>) => unknown) {
  const fetch = vi
    .fn()
    .mockImplementation((_input: unknown, init?: RequestInit) => {
      const rawBody = typeof init?.body === 'string' ? init.body : '{}';
      const body = JSON.parse(rawBody) as Record<string, unknown>;
      const responseBody = handler(body);
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: () => Promise.resolve(responseBody),
        text: () => Promise.resolve(JSON.stringify(responseBody)),
      });
    });
  const os = new OnSocial({
    gatewayUrl: 'https://g.test',
    fetch,
    apiKey: 'test-key',
  });
  return { os, fetch };
}

function replyRow(
  replyAuthor: string,
  replyId: string,
  parentPath: string,
  blockHeight: number,
  groupId?: string
) {
  return {
    replyAuthor,
    replyId,
    value: JSON.stringify({ v: 1, text: replyId }),
    blockHeight,
    blockTimestamp: blockHeight * 10,
    groupId,
    parentAuthor: parentPath.split('/')[0],
    parentPath,
    parentType: 'post',
  };
}

function quoteRow(
  quoteAuthor: string,
  quoteId: string,
  refPath: string,
  blockHeight: number,
  groupId?: string
) {
  return {
    quoteAuthor,
    quoteId,
    value: JSON.stringify({ v: 1, text: quoteId }),
    blockHeight,
    blockTimestamp: blockHeight * 10,
    groupId,
    refAuthor: refPath.split('/')[0],
    refPath,
    refType: 'quote',
  };
}

function makeThreadGraph(opts: {
  repliesByParent?: Record<string, Array<Record<string, unknown>>>;
  quotesByRef?: Record<string, Array<Record<string, unknown>>>;
}) {
  return makeOsWithGraph((body) => {
    const variables = body.variables as Record<string, unknown>;
    const offset = Number(variables.offset ?? 0);
    const limit = Number(variables.limit ?? 100);
    const query = String(body.query ?? '');

    if (query.includes('threadReplies')) {
      const rows = opts.repliesByParent?.[String(variables.parentPath)] ?? [];
      return { data: { threadReplies: rows.slice(offset, offset + limit) } };
    }

    if (query.includes('quotes')) {
      const rows = opts.quotesByRef?.[String(variables.refPath)] ?? [];
      return { data: { quotes: rows.slice(offset, offset + limit) } };
    }

    return { data: {} };
  });
}

/** Index of the `}` that closes the `{` at `openIndex`. */
function matchingBrace(source: string, openIndex: number): number {
  let depth = 0;
  for (let i = openIndex; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/** Index of the `]` that closes the `[` at `openIndex`. */
function matchingBracket(source: string, openIndex: number): number {
  let depth = 0;
  for (let i = openIndex; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === '[') depth += 1;
    else if (ch === ']') {
      depth -= 1;
      if (depth === 0) return i;
    }
  }
  return -1;
}

/**
 * Direct children of a GraphQL input object: a field binding (`name: value`)
 * or an anonymous object. A `{_or` beside `accountId: …` is an anonymous
 * sibling, which is not a valid input object.
 */
function whereDirectChildren(objectLiteral: string): Array<'field' | 'anon'> {
  const inner = objectLiteral.slice(1, -1);
  const children: Array<'field' | 'anon'> = [];
  let i = 0;
  const skipSpace = () => {
    while (i < inner.length && /\s/.test(inner[i] ?? '')) i += 1;
  };
  while (i < inner.length) {
    skipSpace();
    if (i >= inner.length) break;
    if (inner[i] === ',') {
      i += 1;
      continue;
    }
    if (inner[i] === '{') {
      children.push('anon');
      const close = matchingBrace(inner, i);
      if (close < 0) break;
      i = close + 1;
      continue;
    }
    const nameMatch = /^[_A-Za-z][_0-9A-Za-z]*/.exec(inner.slice(i));
    if (!nameMatch) break;
    children.push('field');
    i += nameMatch[0].length;
    skipSpace();
    if (inner[i] !== ':') break;
    i += 1;
    skipSpace();
    if (inner[i] === '{') {
      const close = matchingBrace(inner, i);
      if (close < 0) break;
      i = close + 1;
    } else if (inner[i] === '[') {
      const close = matchingBracket(inner, i);
      if (close < 0) break;
      i = close + 1;
    } else {
      while (i < inner.length && inner[i] !== ',') i += 1;
    }
  }
  return children;
}

/**
 * A keyset `where` is one input object: `_and: [ {field}, {_or: …} ]`.
 * `where: {{_or` and `where: {accountId: …, {_or` are the broken shapes.
 */
function expectValidKeysetWhere(query: string) {
  expect(query).not.toContain('where: {{');
  expect(query).not.toMatch(/where:\s*\{\s*\{/);
  const start = query.search(/where\s*:/);
  expect(start).toBeGreaterThanOrEqual(0);
  const brace = query.indexOf('{', start);
  const end = matchingBrace(query, brace);
  expect(end).toBeGreaterThan(brace);
  const where = query.slice(brace, end + 1);
  expect(whereDirectChildren(where)).not.toContain('anon');
  expect(where).toMatch(/^\{_and:\s*\[/);
  expect(where).toContain('{_or:');
  expect(where).toContain('contentPath: {_lt: $beforePostKey}');
}

// ── Tests ──────────────────────────────────────────────────────────────────

describe('QueryModule', () => {
  // The single-purpose raw GraphQL helpers (`profile()`, `posts()`,
  // `standingCounts()`, `reactions()`, `edgeCounts()`) were dropped in the
  // sub-namespace refactor. The typed sub-namespace methods below
  // (`profiles.get`, `feed.recent`, `standings.counts`, `stats.edges`, etc.)
  // are now the canonical accessors. Use `os.query.graphql({...})` for
  // anything else.

  // ── Typed read helpers ─────────────────────────────────────────────────

  describe('getProfile()', () => {
    it('merges profile rows into field→value map', async () => {
      const { os } = makeOs({
        data: {
          profilesCurrent: [
            {
              accountId: 'a.near',
              field: 'name',
              value: '{"v":1,"displayName":"Alice"}',
              blockHeight: 1,
              blockTimestamp: 2,
              operation: 'set',
            },
            {
              accountId: 'a.near',
              field: 'avatar',
              value: '{"v":1,"cid":"Qm..."}',
              blockHeight: 1,
              blockTimestamp: 2,
              operation: 'set',
            },
          ],
        },
      });

      const profile = await os.query.profiles.get('a.near');
      expect(profile).toEqual({
        name: '{"v":1,"displayName":"Alice"}',
        avatar: '{"v":1,"cid":"Qm..."}',
      });
    });

    it('returns null for unknown account', async () => {
      const { os } = makeOs({ data: { profilesCurrent: [] } });
      expect(await os.query.profiles.get('ghost.near')).toBeNull();
    });
  });

  describe('pages.getConfig()', () => {
    it('parses page/main JSON from pages_current', async () => {
      const { os } = makeOs({
        data: {
          pagesCurrent: [
            {
              accountId: 'alice.near',
              dataId: 'main',
              value: JSON.stringify({
                template: 'creator',
                mood: { id: 'protocol', since: 1 },
              }),
              blockHeight: 10,
              blockTimestamp: 20,
              operation: 'set',
            },
          ],
        },
      });

      await expect(os.query.pages.getConfig('alice.near')).resolves.toEqual({
        template: 'creator',
        mood: { id: 'protocol', since: 1 },
      });
    });

    it('returns null when latest row is a delete', async () => {
      const { os } = makeOs({
        data: {
          pagesCurrent: [
            {
              accountId: 'alice.near',
              dataId: 'main',
              value: '',
              blockHeight: 10,
              blockTimestamp: 20,
              operation: 'delete',
            },
          ],
        },
      });

      expect(await os.query.pages.getConfig('alice.near')).toBeNull();
    });

    it('returns null when account has no indexed page row', async () => {
      const { os } = makeOs({ data: { pagesCurrent: [] } });
      expect(await os.query.pages.getConfig('ghost.near')).toBeNull();
    });
  });

  describe('pages.getMoodIdsForAccounts()', () => {
    it('batch-reads mood ids from page/main rows', async () => {
      const { os } = makeOs({
        data: {
          pagesCurrent: [
            {
              accountId: 'alice.near',
              dataId: 'main',
              value: JSON.stringify({ mood: { id: 'build', since: 1 } }),
              blockHeight: 1,
              blockTimestamp: 1,
              operation: 'set',
            },
            {
              accountId: 'bob.near',
              dataId: 'main',
              value: JSON.stringify({ mood: { id: 'default', since: 2 } }),
              blockHeight: 2,
              blockTimestamp: 2,
              operation: 'set',
            },
            {
              accountId: 'carol.near',
              dataId: 'main',
              value: '',
              blockHeight: 3,
              blockTimestamp: 3,
              operation: 'delete',
            },
          ],
        },
      });

      await expect(
        os.query.pages.getMoodIdsForAccounts([
          'alice.near',
          'bob.near',
          'carol.near',
          'ghost.near',
        ])
      ).resolves.toEqual({
        'alice.near': 'build',
        'bob.near': 'protocol',
      });
    });

    it('returns an empty map for an empty id list', async () => {
      const { os, fetch } = makeOs({ data: { pagesCurrent: [] } });
      await expect(os.query.pages.getMoodIdsForAccounts([])).resolves.toEqual(
        {}
      );
      expect(fetch).not.toHaveBeenCalled();
    });

    it('falls back to dataUpdates when pagesCurrent is not in the schema', async () => {
      const { os, fetch } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        if (query.includes('pagesCurrent')) {
          return {
            errors: [
              {
                message: "field 'pagesCurrent' not found on type 'query_root'",
              },
            ],
            data: null,
          };
        }
        if (query.includes('PageMoodIdsFallback')) {
          return {
            data: {
              dataUpdates: [
                {
                  accountId: 'alice.near',
                  value: JSON.stringify({ mood: { id: 'journal' } }),
                  operation: 'set',
                },
              ],
            },
          };
        }
        return { data: {} };
      });

      await expect(
        os.query.pages.getMoodIdsForAccounts(['alice.near'])
      ).resolves.toEqual({ 'alice.near': 'journal' });
      expect(fetch).toHaveBeenCalledTimes(2);
    });
  });

  describe('getProfile — lookup and search', () => {
    it('looks up a profile search row by exact account id', async () => {
      const row = {
        accountId: 'alice.near',
        name: 'Alice',
        bio: 'Building on NEAR',
        avatar: 'ipfs://bafyAlice',
        banner: null,
        standingCount: 12,
        standingWithCount: 3,
        lastProfileBlock: 100,
        lastProfileTimestamp: 1000,
        lastActivityBlock: 120,
      };
      const { os, fetch } = makeOs({ data: { profileSearch: [row] } });

      await expect(os.query.profiles.lookup('alice.near')).resolves.toEqual(
        row
      );
      const body = JSON.parse(
        String((fetch.mock.calls[0]?.[1] as RequestInit | undefined)?.body)
      ) as { variables: Record<string, unknown>; query: string };
      expect(body.variables).toMatchObject({ id: 'alice.near' });
      expect(body.query).toContain('profileSearch');
      expect(body.query).toContain('accountId');
      expect(body.query).not.toContain('searchText');
    });

    it('returns null when profile search lookup misses', async () => {
      const { os } = makeOs({ data: { profileSearch: [] } });
      expect(await os.query.profiles.lookup('ghost.near')).toBeNull();
    });

    it('searches discoverable profile rows', async () => {
      const rows = [
        {
          accountId: 'alice.near',
          name: 'Alice',
          bio: 'Building on NEAR',
          avatar: 'ipfs://bafyAlice',
          banner: null,
          standingCount: 12,
          standingWithCount: 3,
          lastProfileBlock: 100,
          lastProfileTimestamp: 1000,
          lastActivityBlock: 120,
        },
      ];
      const { os, fetch } = makeOs({ data: { profileDiscover: rows } });

      await expect(
        os.query.profiles.search({ query: 'alice', limit: 10 })
      ).resolves.toEqual([{ ...rows[0], industry: null, openJobsCount: 0 }]);
      const body = JSON.parse(
        String((fetch.mock.calls[0]?.[1] as RequestInit | undefined)?.body)
      ) as { variables: Record<string, unknown>; query: string };
      expect(body.variables).toMatchObject({
        pattern: '%alice%',
        limit: 10,
        offset: 0,
      });
      expect(body.query).toContain('profileDiscover');
      expect(body.query).toContain('discoverScore');
      expect(body.query).toContain('searchText');
    });

    it('filters discover by person/org, industry, and hiring', async () => {
      const { os, fetch } = makeOs({ data: { profileDiscover: [] } });
      await os.query.profiles.search({
        kind: 'org',
        industry: 'Healthcare',
        hiring: true,
      });
      const body = JSON.parse(
        String((fetch.mock.calls[0]?.[1] as RequestInit | undefined)?.body)
      ) as { variables: Record<string, unknown>; query: string };
      expect(body.query).toContain('kind: {_eq: "org"}');
      expect(body.query).toContain('industry: {_eq: $industry}');
      expect(body.query).toContain('openJobsCount: {_gt: 0}');
      expect(body.variables.industry).toBe('Healthcare');
      expect(body.query).not.toContain('searchText');
    });

    it('treats omitted kind as person when filtering people', async () => {
      const { os, fetch } = makeOs({ data: { profileDiscover: [] } });
      await os.query.profiles.search({ kind: 'person' });
      const body = JSON.parse(
        String((fetch.mock.calls[0]?.[1] as RequestInit | undefined)?.body)
      ) as { query: string };
      expect(body.query).toContain(
        '{_or: [{kind: {_eq: "person"}}, {kind: {_isNull: true}}]}'
      );
    });

    it('attaches a positive reputation to profile stats', async () => {
      const { os, fetch } = makeOs({
        data: {
          profileSearch: [
            {
              accountId: 'alice.near',
              name: 'Alice',
              standingCount: 2,
              standingWithCount: 1,
              mutualStandingCount: 0,
              endorsementsReceivedCount: 0,
              endorsementsGivenCount: 0,
            },
          ],
          reputationScores: [
            { accountId: 'alice.near', reputation: 12.4 },
            { accountId: 'quiet.near', reputation: 0 },
          ],
        },
      });
      const rows = await os.query.profiles.statsForAccounts(['alice.near']);
      expect(rows[0]?.reputation).toBe(12.4);
      const body = JSON.parse(
        String((fetch.mock.calls[0]?.[1] as RequestInit | undefined)?.body)
      ) as { query: string };
      expect(body.query).toContain('reputationScores');
    });

    it('orders discover by last activity when requested', async () => {
      const { os, fetch } = makeOs({ data: { profileDiscover: [] } });
      await os.query.profiles.search({ order: 'activity', limit: 6 });
      const body = JSON.parse(
        String((fetch.mock.calls[0]?.[1] as RequestInit | undefined)?.body)
      ) as { query: string };
      expect(body.query).toContain('{lastActivityBlock: DESC}');
      expect(body.query).not.toContain('{discoverScore: DESC}');
    });

    it('loads one offer title per account', async () => {
      const { os, fetch } = makeOs({
        data: {
          offersSearch: [{ accountId: 'alice.near', title: 'Brand identity' }],
        },
      });
      await expect(
        os.query.offers.leadTitles(['alice.near', 'alice.near'])
      ).resolves.toEqual([
        { accountId: 'alice.near', title: 'Brand identity' },
      ]);
      const body = JSON.parse(
        String((fetch.mock.calls[0]?.[1] as RequestInit | undefined)?.body)
      ) as { query: string; variables: Record<string, unknown> };
      expect(body.query).toContain('distinctOn: [accountId]');
      expect(body.query).toContain('orderBy: [{accountId: ASC}, {since: ASC}]');
      expect(body.variables).toMatchObject({
        ids: ['alice.near'],
        limit: 1,
      });
    });

    it('searches open jobs by text, industry, and org', async () => {
      const row = {
        orgAccountId: 'studio.near',
        jobId: 'j-1',
        title: 'Designer',
        description: 'Brand',
        url: 'https://studio.example/apply',
        ends: 1_800_000_000_000,
        since: 1_700_000_000_000,
        orgName: 'Studio',
        orgKind: 'org',
        orgIndustry: 'Fashion',
        orgAvatar: null,
        blockHeight: 1,
        blockTimestamp: 2,
      };
      const { os, fetch } = makeOs({ data: { jobsSearch: [row] } });
      await expect(
        os.query.jobs.search({
          query: 'design',
          industry: 'Fashion',
          orgAccountId: 'studio.near',
        })
      ).resolves.toEqual([
        {
          ...row,
          searchText: null,
        },
      ]);
      const body = JSON.parse(
        String((fetch.mock.calls[0]?.[1] as RequestInit | undefined)?.body)
      ) as { variables: Record<string, unknown>; query: string };
      expect(body.query).toContain('jobsSearch');
      expect(body.variables).toMatchObject({
        pattern: '%design%',
        industry: 'Fashion',
        orgAccountId: 'studio.near',
      });
    });

    it('loads one open role title per org', async () => {
      const { os, fetch } = makeOs({
        data: {
          jobsSearch: [
            { orgAccountId: 'clinic.near', title: 'Nurse' },
            { orgAccountId: '  ', title: 'Skip' },
          ],
        },
      });
      await expect(
        os.query.jobs.leadTitles(['clinic.near', ''])
      ).resolves.toEqual([{ accountId: 'clinic.near', title: 'Nurse' }]);
      const body = JSON.parse(
        String((fetch.mock.calls[0]?.[1] as RequestInit | undefined)?.body)
      ) as { query: string; variables: Record<string, unknown> };
      expect(body.query).toContain('distinctOn: [orgAccountId]');
      expect(body.query).toContain(
        'orderBy: [{orgAccountId: ASC}, {ends: ASC}]'
      );
      expect(body.variables).toMatchObject({
        ids: ['clinic.near'],
        limit: 1,
      });
    });

    it('skips the jobs title query when no orgs are asked', async () => {
      const { os, fetch } = makeOs({ data: {} });
      await expect(os.query.jobs.leadTitles(['  '])).resolves.toEqual([]);
      expect(fetch).not.toHaveBeenCalled();
    });

    it('lists closed jobs for an account via jobsCurrent', async () => {
      const { os, fetch } = makeOs({
        data: {
          jobsCurrent: [
            {
              accountId: 'studio.near',
              jobId: 'j-old',
              valueJson: {
                title: 'Past role',
                ends: 1_000,
                description: 'Done',
              },
              blockHeight: 2,
              blockTimestamp: 3,
            },
            {
              accountId: 'studio.near',
              jobId: 'j-open',
              valueJson: {
                title: 'Open role',
                ends: Date.now() + 86_400_000,
              },
              blockHeight: 4,
              blockTimestamp: 5,
            },
          ],
        },
      });
      const jobs = await os.query.jobs.forAccount('studio.near', {
        includeClosed: true,
      });
      expect(jobs.map((job) => job.jobId)).toEqual(['j-open', 'j-old']);
      expect(jobs[1]?.title).toBe('Past role');
      const body = JSON.parse(
        String((fetch.mock.calls[0]?.[1] as RequestInit | undefined)?.body)
      ) as { query: string };
      expect(body.query).toContain('jobsCurrent');
    });

    it('discoverPage without viewer uses search (one round-trip)', async () => {
      const rows = [
        {
          accountId: 'alice.near',
          name: 'Alice',
          bio: null,
          avatar: null,
          banner: null,
          standingCount: 1,
          standingWithCount: 0,
          mutualStandingCount: 0,
          endorsementsReceivedCount: 0,
          endorsementsGivenCount: 0,
          firstProfileTimestamp: null,
          lastProfileBlock: 1,
          lastProfileTimestamp: 1,
          lastActivityBlock: 1,
        },
      ];
      const { os, fetch } = makeOs({ data: { profileDiscover: rows } });

      const page = await os.query.profiles.discoverPage({ limit: 10 });
      expect(page.profiles).toEqual([
        { ...rows[0], industry: null, openJobsCount: 0 },
      ]);
      expect(page.viewer).toBeNull();
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('discoverPage with viewer uses search plus one batched context query', async () => {
      const { os, fetch } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        if (query.includes('ProfileDiscoverViewerContext')) {
          return {
            data: {
              viewerOutgoing: [
                {
                  accountId: 'bob.near',
                  targetAccount: 'carol.near',
                  value: '{"since":42}',
                  blockHeight: 1,
                  blockTimestamp: 9,
                },
              ],
              viewerIncoming: [{ accountId: 'carol.near' }],
              viewerEndorsements: [{ issuer: 'carol.near' }],
              viewerOutgoingEndorsements: [{ target: 'carol.near' }],
            },
          };
        }
        return {
          data: {
            profileDiscover: [
              {
                accountId: 'carol.near',
                name: 'Carol',
                bio: null,
                avatar: null,
                banner: null,
                standingCount: 1,
                standingWithCount: 1,
                mutualStandingCount: 0,
                endorsementsReceivedCount: 0,
                endorsementsGivenCount: 0,
                firstProfileTimestamp: 1,
                lastProfileBlock: 1,
                lastProfileTimestamp: 1,
                lastActivityBlock: 1,
              },
            ],
          },
        };
      });

      const page = await os.query.profiles.discoverPage({
        viewerAccountId: 'bob.near',
        limit: 5,
      });

      expect(page.profiles).toHaveLength(1);
      expect(page.viewer?.outgoing[0]).toMatchObject({
        targetAccount: 'carol.near',
        since: 42,
        blockTimestamp: 9,
      });
      expect(page.viewer?.incomingAccountIds).toContain('carol.near');
      expect(page.viewer?.endorsementIssuers).toEqual(['carol.near']);
      expect(page.viewer?.endorsementTargets).toEqual(['carol.near']);
      expect(fetch).toHaveBeenCalledTimes(2);
      const contextBody = JSON.parse(
        String((fetch.mock.calls[1]?.[1] as RequestInit | undefined)?.body)
      ) as { query: string };
      expect(contextBody.query).toContain('ProfileDiscoverViewerContext');
      expect(contextBody.query).toContain(
        'viewerEndorsements: endorsementsCurrent'
      );
      expect(contextBody.query).toContain(
        'viewerOutgoingEndorsements: endorsementsCurrent'
      );
    });

    it('discoverPage with viewer skips context query when search is empty', async () => {
      const { os, fetch } = makeOs({ data: { profileDiscover: [] } });

      const page = await os.query.profiles.discoverPage({
        viewerAccountId: 'bob.near',
        limit: 5,
      });

      expect(page.profiles).toEqual([]);
      expect(page.viewer).toEqual({
        outgoing: [],
        incomingAccountIds: [],
        endorsementIssuers: [],
        endorsementTargets: [],
      });
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('socialPreview batches graph into two round-trips', async () => {
      const { os, fetch } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        if (query.includes('StandingPeerEnrichment')) {
          return {
            data: {
              profileSearch: [
                {
                  accountId: 'bob.near',
                  name: 'Bob',
                  bio: null,
                  avatar: 'ipfs://b',
                  banner: null,
                  standingCount: 2,
                  standingWithCount: 1,
                  mutualStandingCount: 0,
                  endorsementsReceivedCount: 0,
                  endorsementsGivenCount: 0,
                  firstProfileTimestamp: 1,
                  lastProfileBlock: 1,
                  lastProfileTimestamp: 1,
                  lastActivityBlock: 1,
                },
              ],
              viewerOutgoing: [{ targetAccount: 'bob.near' }],
              viewerIncoming: [],
            },
          };
        }
        if (query.includes('ProfileSocialPreviewWithViewer')) {
          return {
            data: {
              standingCounts: [{ standingWithCount: 3 }],
              standingOutCounts: [{ standingWithOthersCount: 2 }],
              profileSearch: [
                {
                  mutualStandingCount: 1,
                  endorsementsReceivedCount: 4,
                  endorsementsGivenCount: 2,
                },
              ],
              incomingPreview: [
                {
                  accountId: 'bob.near',
                  targetAccount: 'alice.near',
                  value: '{"since":1}',
                  blockHeight: 1,
                  blockTimestamp: 9,
                },
              ],
              outgoingPreview: [],
              mutualPreview: [],
              viewerToSubject: [{ accountId: 'carol.near' }],
              subjectToViewer: [],
            },
          };
        }
        return { data: {} };
      });

      const preview = await os.query.profiles.socialPreview({
        accountId: 'alice.near',
        viewerAccountId: 'carol.near',
        previewLimit: 8,
      });

      expect(preview.counts).toEqual({ incoming: 3, outgoing: 2, mutual: 1 });
      expect(preview.endorsementCounts).toEqual({ received: 4, given: 2 });
      expect(preview.incoming[0]?.accountId).toBe('bob.near');
      expect(preview.viewerStanding).toBe(true);
      expect(preview.peers[0]?.name).toBe('Bob');
      expect(preview.viewerOutgoingPeerIds).toEqual(['bob.near']);
      expect(fetch).toHaveBeenCalledTimes(2);
    });
  });

  describe('stats', () => {
    it('protocolTotals reads profile and group aggregates', async () => {
      const { os, fetch } = makeOs({
        data: {
          profilesTotal: { aggregate: { count: 42 } },
          discoverableProfilesTotal: { aggregate: { count: 15 } },
          groupsTotal: { aggregate: { count: 7 } },
        },
      });

      await expect(os.query.stats.protocolTotals()).resolves.toEqual({
        profiles: 42,
        discoverableProfiles: 15,
        groups: 7,
      });
      expect(fetch).toHaveBeenCalledTimes(1);
      const body = JSON.parse(
        String((fetch.mock.calls[0]?.[1] as RequestInit | undefined)?.body)
      ) as { query: string };
      expect(body.query).toContain('profilesCurrentAggregate');
      expect(body.query).toContain('profileSearchAggregate');
      expect(body.query).toContain('groupUpdatesAggregate');
    });

    it('protocolPulse fetches curated gateway snapshot', async () => {
      const pulse = {
        generatedAt: '2026-01-01T00:00:00.000Z',
        windowHours: 24,
        totals: { profiles: 10, discoverableProfiles: 8, groups: 2 },
        recent24h: { posts: 3, reactions: 12 },
      };
      const fetch = vi.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: () => Promise.resolve(pulse),
        text: () => Promise.resolve(JSON.stringify(pulse)),
      });
      const os = new OnSocial({
        gatewayUrl: 'https://g.test',
        fetch,
        apiKey: 'test-key',
      });

      await expect(os.query.stats.protocolPulse()).resolves.toEqual(pulse);
      expect(fetch).toHaveBeenCalledWith(
        'https://g.test/graph/protocol-pulse',
        expect.objectContaining({
          method: 'GET',
          headers: expect.objectContaining({ 'X-API-Key': 'test-key' }),
        })
      );
    });
  });

  describe('getPosts()', () => {
    it('returns a composite keyset (not nextOffset) on a full Recent page', async () => {
      const rows = Array.from({ length: 20 }, (_, i) => ({
        accountId: 'a.near',
        postId: `p${i}`,
        value: '{}',
        blockHeight: 100 - i,
        blockTimestamp: 0,
      }));
      const { os } = makeOs({ data: { postsFeed: rows } });

      const page = await os.query.feed.recent({ limit: 20 });
      expect(page.items).toHaveLength(20);
      expect(page.nextOffset).toBeUndefined();
      expect(page.nextBeforeBlockHeight).toBe(81);
      expect(page.nextBeforeEventKey).toBe('a.near/post/p19');
    });

    it('returns undefined nextOffset on last page', async () => {
      const { os } = makeOs({
        data: {
          postsFeed: [
            {
              accountId: 'a.near',
              postId: 'p1',
              value: '{}',
              blockHeight: 1,
              blockTimestamp: 0,
            },
          ],
        },
      });

      const page = await os.query.feed.recent({ limit: 20 });
      expect(page.items).toHaveLength(1);
      expect(page.nextOffset).toBeUndefined();
    });

    it('reads the hot page from feedHot, ranked before counts', async () => {
      const { os, fetch } = makeOs({ data: { postsFeed: [] } });
      await os.query.feed.recent({ limit: 24, offset: 0, sort: 'hot' });
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('feedHot');
      expect(body.query).toContain('postsFeed: feedHot');
      expect(body.query).toContain('row_limit: $limit');
      expect(body.query).toContain('row_offset: $offset');
      expect(body.query).toContain('amplifyHeat');
      expect(body.query).not.toContain('amplifyHeat: DESC');
      expect(body.query).not.toContain('orderBy:');
      expect(body.variables).toEqual({ limit: 24, offset: 0 });
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('returns a heat keyset cursor for a full hot page', async () => {
      const rows = Array.from({ length: 24 }, (_, i) => ({
        accountId: 'a.near',
        postId: `p${i}`,
        value: '{}',
        blockHeight: 1000 - i,
        blockTimestamp: 0,
        amplifyHeat: 50 - i,
      }));
      const { os } = makeOs({ data: { postsFeed: rows } });
      const page = await os.query.feed.recent({ limit: 24, sort: 'hot' });
      expect(page.nextOffset).toBeUndefined();
      expect(page.nextBeforeBlockHeight).toBe(1000 - 23);
      expect(page.nextBeforeHeat).toBe(50 - 23);
      expect(page.nextBeforeEventKey).toBe('a.near/post/p23');
    });

    it('passes hot keyset args into feedHot', async () => {
      const { os, fetch } = makeOs({ data: { postsFeed: [] } });
      await os.query.feed.recent({
        limit: 24,
        sort: 'hot',
        beforeBlockHeight: 900,
        beforeHeat: 12.5,
        beforePostKey: 'a.near/post/p9',
      });
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('before_amplify_heat: $before_amplify_heat');
      expect(body.query).toContain('before_block_height: $before_block_height');
      expect(body.query).toContain('before_post_key: $before_post_key');
      expect(body.variables).toMatchObject({
        limit: 24,
        offset: 0,
        before_amplify_heat: 12.5,
        before_block_height: 900,
        before_post_key: 'a.near/post/p9',
      });
    });

    it('passes hot filters into feedHot', async () => {
      const { os, fetch } = makeOs({ data: { postsFeed: [] } });
      await os.query.feed.recent({
        author: 'a.near',
        section: 'posts',
        kind: 'longform',
        limit: 18,
        sort: 'hot',
      });
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('feedHot');
      expect(body.query).toContain('author: $author');
      expect(body.query).toContain('section: $section');
      expect(body.query).toContain('kind: $kind');
      expect(body.variables).toMatchObject({
        author: 'a.near',
        section: 'posts',
        kind: 'longform',
        limit: 18,
        offset: 0,
      });
    });

    it('falls back to postsFeed when feedHot is not deployed', async () => {
      const queries: string[] = [];
      const { os, fetch } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        queries.push(query);
        if (query.includes('feedHot')) {
          return {
            errors: [
              {
                message: "field 'feedHot' not found in type: 'query_root'",
              },
            ],
            data: null,
          };
        }
        return {
          data: {
            postsFeed: [
              {
                accountId: 'a.near',
                postId: 'p1',
                value: '{}',
                blockHeight: 1,
                blockTimestamp: 0,
              },
            ],
          },
        };
      });

      const page = await os.query.feed.recent({ limit: 24, sort: 'hot' });
      expect(page.items).toHaveLength(1);
      expect(queries[0]).toContain('feedHot');
      expect(queries[1]).toContain('postsFeed(');
      expect(queries[1]).toContain('amplifyHeat: DESC');
      expect(queries[1]).toContain('blockHeight: DESC');
      expect(queries[1]).toContain('contentPath: DESC');

      await os.query.feed.recent({ limit: 24, sort: 'hot' });
      expect(fetch).toHaveBeenCalledTimes(3);
      const latched = JSON.parse(String(fetch.mock.calls[2][1].body));
      expect(latched.query).not.toContain('feedHot');
      expect(latched.query).toContain('amplifyHeat: DESC');
      expect(latched.query).toContain('contentPath: DESC');
    });

    it('falls back to postsFeed when feedRecent is not deployed', async () => {
      const queries: string[] = [];
      const { os, fetch } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        queries.push(query);
        if (query.includes('feedRecent')) {
          return {
            errors: [
              {
                message: "field 'feedRecent' not found in type: 'query_root'",
              },
            ],
            data: null,
          };
        }
        return {
          data: {
            postsFeed: [
              {
                accountId: 'a.near',
                postId: 'p1',
                value: '{}',
                blockHeight: 1,
                blockTimestamp: 0,
              },
            ],
          },
        };
      });

      const page = await os.query.feed.recent({ author: 'a.near', limit: 20 });
      expect(page.items).toHaveLength(1);
      expect(queries[0]).toContain('feedRecent');
      expect(queries[1]).toContain('postsFeed(');
      expect(queries[1]).toContain('accountId: {_eq: $author}');
      expect(queries[1]).toContain('blockHeight: DESC');

      await os.query.feed.recent({ author: 'a.near', limit: 20 });
      expect(fetch).toHaveBeenCalledTimes(3);
      const latched = JSON.parse(String(fetch.mock.calls[2][1].body));
      expect(latched.query).not.toContain('feedRecent');
      expect(latched.query).toContain('postsFeed(');
      expect(latched.query).toContain('accountId: {_eq: $author}');
      expect(latched.query).toContain('blockHeight: DESC');
    });

    it('rejects a feedRecent database error instead of falling back', async () => {
      const { os, fetch } = makeOsWithGraph(() => ({
        errors: [{ message: 'database query error' }],
        data: null,
      }));

      await expect(
        os.query.feed.recent({ author: 'a.near', limit: 20 })
      ).rejects.toThrow(/database query error/);
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('author chrono never falls through to postsCurrent', async () => {
      const queries: string[] = [];
      const { os } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        queries.push(query);
        if (query.includes('feedRecent')) {
          return {
            errors: [
              {
                message: 'field "feedRecent" not found in type: \'query_root\'',
                extensions: {
                  path: '$.selectionSet.feedRecent',
                  code: 'validation-failed',
                },
              },
            ],
            data: null,
          };
        }
        return {
          data: {
            postsFeed: [
              {
                accountId: 'a.near',
                postId: 'p1',
                value: '{}',
                blockHeight: 10,
                blockTimestamp: 0,
              },
            ],
          },
        };
      });

      const page = await os.query.feed.recent({
        author: 'a.near',
        limit: 5,
        section: 'posts',
      });
      expect(page.items).toHaveLength(1);
      expect(queries.some((q) => q.includes('feedRecent'))).toBe(true);
      expect(queries.some((q) => q.includes('postsFeed('))).toBe(true);
      expect(queries.some((q) => q.includes('postsCurrent'))).toBe(false);
    });

    // Indexer stores empty strings (not NULLs) for parentPath / refType —
    // section filters must use equality, never _isNull.
    it('filters roots without repost shells for section posts', async () => {
      const { os, fetch } = makeOs({ data: { postsFeed: [] } });
      await os.query.feed.recent({ author: 'a.near', section: 'posts' });
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('feedRecent');
      expect(body.query).toContain('section: $section');
      expect(body.variables).toMatchObject({
        author: 'a.near',
        section: 'posts',
      });
    });

    it('filters replies by non-empty parentPath', async () => {
      const { os, fetch } = makeOs({ data: { postsFeed: [] } });
      await os.query.feed.recent({ author: 'a.near', section: 'replies' });
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('feedRecent');
      expect(body.variables.section).toBe('replies');
    });

    it('filters reposts by refType', async () => {
      const { os, fetch } = makeOs({ data: { postsFeed: [] } });
      await os.query.feed.recent({ author: 'a.near', section: 'reposts' });
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('feedRecent');
      expect(body.variables.section).toBe('reposts');
    });

    it('omits the where clause without author or section', async () => {
      const { os, fetch } = makeOs({ data: { postsFeed: [] } });
      await os.query.feed.recent({ limit: 5 });
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).not.toContain('where:');
      expect(body.query).not.toContain('feedHot');
      expect(body.query).toContain('blockHeight: DESC');
    });

    it('pages descending Recent by composite chrono keyset', async () => {
      const rows = Array.from({ length: 5 }, (_, i) => ({
        accountId: 'a.near',
        postId: `p${i}`,
        value: '{}',
        blockHeight: 100 - i,
        blockTimestamp: 0,
      }));
      const { os, fetch } = makeOs({ data: { postsFeed: rows } });
      const page = await os.query.feed.recent({
        limit: 5,
        beforeBlockHeight: 101,
        beforePostKey: 'a.near/post/edge',
      });
      const body = JSON.parse(String(fetch.mock.calls[0][1].body));
      expect(body.query).toContain('contentPath: {_lt: $beforePostKey}');
      expectValidKeysetWhere(body.query);
      expect(body.variables.beforeBlockHeight).toBe(101);
      expect(body.variables.beforePostKey).toBe('a.near/post/edge');
      expect(body.variables.offset).toBe(0);
      expect(page.nextBeforeBlockHeight).toBe(96);
      expect(page.nextBeforeEventKey).toBe('a.near/post/p4');
      expect(page.nextOffset).toBeUndefined();
    });

    it('emits a valid where for a bare keyset page and an author keyset page', async () => {
      const rows = Array.from({ length: 5 }, (_, i) => ({
        accountId: 'a.near',
        postId: `p${i}`,
        value: '{}',
        blockHeight: 100 - i,
        blockTimestamp: 0,
      }));

      // Author pages try feed_recent first. The postsFeed where is the
      // fallback Hasura parses, so surface that query.
      const author = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        if (query.includes('feedRecent')) {
          return {
            errors: [
              {
                message: "field 'feedRecent' not found in type: 'query_root'",
              },
            ],
            data: null,
          };
        }
        return { data: { postsFeed: rows } };
      });
      const page = await author.os.query.feed.recent({
        author: 'a.near',
        limit: 5,
        beforeBlockHeight: 101,
        beforePostKey: 'a.near/post/edge',
      });
      const postsFeed = author.fetch.mock.calls
        .map(
          (call) =>
            JSON.parse(String(call[1].body)) as {
              query: string;
            }
        )
        .find((body) => body.query.includes('postsFeed('));
      expect(postsFeed).toBeTruthy();
      expect(postsFeed!.query).toContain('accountId: {_eq: $author}');
      expectValidKeysetWhere(postsFeed!.query);
      expect(page.items).toHaveLength(5);

      const bare = makeOs({ data: { postsFeed: rows } });
      await bare.os.query.feed.recent({
        limit: 5,
        beforeBlockHeight: 101,
        beforePostKey: 'a.near/post/edge',
      });
      const bareBody = JSON.parse(String(bare.fetch.mock.calls[0][1].body));
      expect(bareBody.query).toContain('postsFeed(');
      expect(bareBody.query).not.toContain('accountId:');
      expectValidKeysetWhere(bareBody.query);
    });

    it('rejects incomplete chrono keysets', async () => {
      const { os } = makeOs({ data: { postsFeed: [] } });
      await expect(
        os.query.feed.recent({ limit: 5, beforeBlockHeight: 101 })
      ).rejects.toThrow(/beforeBlockHeight and beforePostKey/);
    });

    it('rejects incomplete hot keysets', async () => {
      const { os } = makeOs({ data: { postsFeed: [] } });
      await expect(
        os.query.feed.recent({
          limit: 5,
          sort: 'hot',
          beforeBlockHeight: 101,
          beforeHeat: 3,
        })
      ).rejects.toThrow(/beforeBlockHeight, beforeHeat, and beforePostKey/);
      await expect(
        os.query.feed.recent({
          limit: 5,
          sort: 'hot',
          beforeBlockHeight: 101,
          beforePostKey: 'a.near/post/x',
        })
      ).rejects.toThrow(/beforeBlockHeight, beforeHeat, and beforePostKey/);
    });

    it('does not offset-0 replay when hot keyset args are untracked', async () => {
      const { os, fetch } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        if (query.includes('before_amplify_heat')) {
          return {
            errors: [
              {
                message:
                  "field 'before_amplify_heat' not found in type: 'feed_hot_args'",
              },
            ],
            data: null,
          };
        }
        return { data: { postsFeed: [] } };
      });
      await expect(
        os.query.feed.recent({
          limit: 5,
          sort: 'hot',
          beforeBlockHeight: 900,
          beforeHeat: 12.5,
          beforePostKey: 'a.near/post/p9',
        })
      ).rejects.toThrow(/before_amplify_heat/);
      // Only the keyset feedHot attempt — no silent postsFeed/offset retry.
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('filters by kind server-side when set', async () => {
      const { os, fetch } = makeOs({ data: { postsFeed: [] } });
      await os.query.feed.recent({
        author: 'a.near',
        section: 'posts',
        kind: 'longform',
      });
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('feedRecent');
      expect(body.query).toContain('kind: $kind');
      expect(body.variables).toMatchObject({ kind: 'longform' });
    });

    it('omits the kind filter for blank values', async () => {
      const { os, fetch } = makeOs({ data: { postsFeed: [] } });
      await os.query.feed.recent({ author: 'a.near', kind: '  ' });
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('feedRecent');
      expect(body.query).not.toContain('$kind');
      expect(body.variables).not.toHaveProperty('kind');
    });
  });

  describe('feed schema fallbacks', () => {
    const heatError = {
      errors: [
        { message: "field 'amplifyHeat' not found in type: 'postsFeed'" },
      ],
      data: null,
    };
    const feedRow = {
      accountId: 'a.near',
      postId: 'p1',
      value: '{}',
      blockHeight: 1,
      blockTimestamp: 0,
    };

    function heatRejectingGraph() {
      return makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        if (query.includes('postsFeed') && query.includes('amplifyHeat')) {
          return heatError;
        }
        return { data: { postsFeed: [feedRow] } };
      });
    }

    it('retries without the paint columns when they are not tracked yet', async () => {
      const paintError = {
        errors: [
          { message: "field 'replyCount' not found in type: 'postsFeed'" },
        ],
        data: null,
      };
      const { os, fetch } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        if (query.includes('replyCount')) return paintError;
        return { data: { postsFeed: [feedRow] } };
      });

      const page = await os.query.feed.recent({ limit: 5 });
      expect(page.items).toHaveLength(1);
      expect(fetch).toHaveBeenCalledTimes(2);
      const retry = JSON.parse(String(fetch.mock.calls[1][1].body));
      expect(retry.query).not.toContain('replyCount');
      expect(retry.query).not.toContain('quotedPost');
      expect(retry.query).toContain('authorName');
    });

    it('retries without amplifyCount while keeping paint columns', async () => {
      const amplifyError = {
        errors: [
          { message: "field 'amplifyCount' not found in type: 'postsFeed'" },
        ],
        data: null,
      };
      const { os, fetch } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        if (query.includes('amplifyCount')) return amplifyError;
        return { data: { postsFeed: [feedRow] } };
      });

      const page = await os.query.feed.recent({ limit: 5 });
      expect(page.items).toHaveLength(1);
      expect(fetch).toHaveBeenCalledTimes(2);
      const retry = JSON.parse(String(fetch.mock.calls[1][1].body));
      expect(retry.query).not.toContain('amplifyCount');
      expect(retry.query).toContain('replyCount');
    });

    it('retries without heat and reuses the fallback on later calls', async () => {
      const { os, fetch } = heatRejectingGraph();

      const first = await os.query.feed.recent({ limit: 5 });
      expect(first.items).toHaveLength(1);
      // Full query attempted, then NoHeat retry.
      expect(fetch).toHaveBeenCalledTimes(2);

      const second = await os.query.feed.recent({ limit: 5 });
      expect(second.items).toHaveLength(1);
      // Fallback active — NoHeat used directly, no failed attempt first.
      expect(fetch).toHaveBeenCalledTimes(3);
      const lastBody = JSON.parse(String(fetch.mock.calls[2][1].body));
      expect(lastBody.query).not.toContain('amplifyHeat');
    });

    it('scopes the heat fallback per client instance', async () => {
      const tripped = heatRejectingGraph();
      await tripped.os.query.feed.recent({ limit: 5 });

      // A fresh client still attempts the full-heat query.
      const { os, fetch } = makeOs({ data: { postsFeed: [feedRow] } });
      await os.query.feed.recent({ limit: 5 });
      const body = JSON.parse(String(fetch.mock.calls[0][1].body));
      expect(body.query).toContain('amplifyHeat');
    });

    it('retries the full-heat query after the fallback TTL expires', async () => {
      vi.useFakeTimers();
      try {
        const { os, fetch } = heatRejectingGraph();
        await os.query.feed.recent({ limit: 5 });
        expect(fetch).toHaveBeenCalledTimes(2);

        vi.setSystemTime(Date.now() + 6 * 60 * 1000);
        await os.query.feed.recent({ limit: 5 });
        // TTL expired — full-heat attempted again (fails, NoHeat retry).
        expect(fetch).toHaveBeenCalledTimes(4);
        const retryBody = JSON.parse(String(fetch.mock.calls[2][1].body));
        expect(retryBody.query).toContain('amplifyHeat');
      } finally {
        vi.useRealTimers();
      }
    });

    it('falls back to NoHeat on hashtag hydrate instead of throwing', async () => {
      const { os } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        if (query.includes('postHashtags')) {
          return {
            data: {
              postHashtags: [
                {
                  accountId: 'a.near',
                  postId: 'p1',
                  hashtag: 'onchain',
                  blockHeight: 1,
                  blockTimestamp: 0,
                  groupId: null,
                },
              ],
            },
          };
        }
        if (query.includes('amplifyHeat')) {
          return heatError;
        }
        return { data: { postsFeed: [feedRow] } };
      });

      const page = await os.query.feed.byHashtag('onchain', { limit: 5 });
      expect(page.items).toHaveLength(1);
      expect(page.items[0]?.postId).toBe('p1');
    });

    it('falls back to NoHeat on filtered account feeds', async () => {
      const { os } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        if (query.includes('amplifyHeat')) {
          return heatError;
        }
        return { data: { postsFeed: [feedRow] } };
      });

      const page = await os.query.feed.fromAccountsFiltered({
        accounts: ['a.near'],
        channel: 'general',
        limit: 5,
      });
      expect(page.items).toHaveLength(1);
    });
  });

  describe('topic hot ordering', () => {
    const hashtagStub = {
      accountId: 'a.near',
      postId: 'p1',
      hashtag: 'onchain',
      blockHeight: 1,
      blockTimestamp: 0,
      groupId: null,
      contentPath: 'a.near/post/p1',
    };
    const feedRow = {
      accountId: 'a.near',
      postId: 'p1',
      value: '{}',
      blockHeight: 1,
      blockTimestamp: 0,
    };

    it('orders topic stubs by heat when sort is hot', async () => {
      const queries: string[] = [];
      const { os } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        queries.push(query);
        if (query.includes('postHashtags')) {
          return { data: { postHashtags: [hashtagStub] } };
        }
        return { data: { postsFeed: [feedRow] } };
      });

      const page = await os.query.feed.byHashtag('onchain', {
        limit: 5,
        sort: 'hot',
      });
      expect(page.items).toHaveLength(1);
      const stubQuery = queries.find((q) => q.includes('postHashtags'));
      expect(stubQuery).toContain('heat: DESC');
      expect(stubQuery).toContain('contentPath: DESC');
    });

    it('keeps chrono order by default', async () => {
      const queries: string[] = [];
      const { os } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        queries.push(query);
        if (query.includes('postHashtags')) {
          return { data: { postHashtags: [] } };
        }
        return { data: { postsFeed: [] } };
      });

      await os.query.feed.byHashtag('onchain', { limit: 5 });
      const stubQuery = queries.find((q) => q.includes('postHashtags'));
      expect(stubQuery).not.toContain('heat: DESC');
      expect(stubQuery).toContain('blockHeight: DESC');
      expect(stubQuery).toContain('contentPath: DESC');
    });

    it('falls back to chrono while the heat column is not tracked', async () => {
      const queries: string[] = [];
      const { os } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        queries.push(query);
        if (query.includes('postHashtags') && query.includes('heat: DESC')) {
          return {
            errors: [
              {
                message:
                  "field 'heat' not found in type: 'postHashtagsOrderBy'",
              },
            ],
            data: null,
          };
        }
        if (query.includes('postHashtags')) {
          return { data: { postHashtags: [hashtagStub] } };
        }
        return { data: { postsFeed: [feedRow] } };
      });

      const page = await os.query.feed.byHashtag('onchain', {
        limit: 5,
        sort: 'hot',
      });
      expect(page.items).toHaveLength(1);

      // Second hot call skips the heat attempt while the fallback is active.
      const before = queries.length;
      await os.query.feed.byHashtag('onchain', { limit: 5, sort: 'hot' });
      const newStubQueries = queries
        .slice(before)
        .filter((q) => q.includes('postHashtags'));
      expect(newStubQueries).toHaveLength(1);
      expect(newStubQueries[0]).not.toContain('heat: DESC');
    });
  });

  describe('getFeed()', () => {
    it('queries posts for standing-with accounts', async () => {
      const { os, fetch } = makeOs({
        data: {
          postsFeed: [
            {
              accountId: 'bob.near',
              postId: 'p1',
              value: '{}',
              blockHeight: 1,
              blockTimestamp: 0,
            },
          ],
        },
      });

      const page = await os.query.feed.fromAccounts({
        accounts: ['bob.near', 'carol.near'],
        limit: 10,
      });

      expect(page.items).toHaveLength(1);
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('feedRecent');
      expect(body.query).toContain('accounts: $accounts');
      expect(body.variables.accounts).toBe('{"bob.near","carol.near"}');
    });

    it('returns empty for empty standing list', async () => {
      const { os, fetch } = makeOs({ data: { postsFeed: [] } });
      const page = await os.query.feed.fromAccounts({ accounts: [] });
      expect(page.items).toEqual([]);
      expect(fetch).not.toHaveBeenCalled();
    });

    it('restricts Circle pages to native circle posts', async () => {
      const { os, fetch } = makeOs({ data: { postsFeed: [] } });
      await os.query.feed.fromAccounts({
        accounts: ['alice.near'],
        nativeOnly: true,
      });
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('feedRecent');
      expect(body.query).toContain('native_only: $native_only');
      expect(body.variables.native_only).toBe(true);
      expect(body.query).not.toContain('feedHot');
    });

    it('reads Circle hot pages from feedHot', async () => {
      const { os, fetch } = makeOs({ data: { postsFeed: [] } });
      await os.query.feed.fromAccounts({
        accounts: ['alice.near'],
        nativeOnly: true,
        sort: 'hot',
        limit: 10,
      });
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('feedHot');
      expect(body.query).toContain('native_only: $native_only');
      expect(body.query).toContain('$accounts: _text');
      expect(body.variables.accounts).toBe('{"alice.near"}');
      expect(body.variables.native_only).toBe(true);
      expect(body.variables.limit).toBe(10);
    });

    it('passes Circle hot keyset into feedHot', async () => {
      const { os, fetch } = makeOs({ data: { postsFeed: [] } });
      await os.query.feed.fromAccounts({
        accounts: ['alice.near'],
        nativeOnly: true,
        sort: 'hot',
        limit: 10,
        beforeBlockHeight: 800,
        beforeHeat: 3,
        beforePostKey: 'alice.near/post/x',
      });
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('before_amplify_heat');
      expect(body.variables).toMatchObject({
        before_block_height: 800,
        before_amplify_heat: 3,
        before_post_key: 'alice.near/post/x',
        offset: 0,
      });
    });
  });

  describe('feed.pulse()', () => {
    it('returns empty for empty standing list', async () => {
      const { os, fetch } = makeOs({ data: { postsFeed: [] } });
      const page = await os.query.feed.pulse({ accounts: [] });
      expect(page.items).toEqual([]);
      expect(fetch).not.toHaveBeenCalled();
    });

    it('rejects incomplete pulse keysets', async () => {
      const { os } = makeOs({ data: { postsFeed: [] } });
      await expect(
        os.query.feed.pulse({
          accounts: ['alice.near'],
          beforeEventHeight: 10,
        })
      ).rejects.toThrow(/beforeEventHeight and beforeEventKey/);
      await expect(
        os.query.feed.pulse({
          accounts: ['alice.near'],
          sort: 'hot',
          beforeEventHeight: 10,
          beforeEventKey: 'alice.near/post/x',
        })
      ).rejects.toThrow(/beforeEventHeat/);
    });

    it('does not offset-0 replay when pulse keyset args are untracked', async () => {
      const { os, fetch } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        if (query.includes('before_event_height')) {
          return {
            errors: [
              {
                message:
                  "field 'before_event_height' not found in type: 'feed_pulse_args'",
              },
            ],
            data: null,
          };
        }
        return { data: { feedPulse: [] } };
      });
      await expect(
        os.query.feed.pulse({
          accounts: ['alice.near'],
          limit: 10,
          sort: 'hot',
          beforeEventHeight: 10,
          beforeEventHeat: 2,
          beforeEventKey: 'alice.near/post/x',
        })
      ).rejects.toThrow(/before_event/);
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('throws when Hasura has not tracked feedPulse', async () => {
      const { os, fetch } = makeOsWithGraph((body) => {
        const query = String(body.query);
        if (query.includes('feedPulse')) {
          return {
            errors: [
              {
                message: 'field "feedPulse" not found in type: \'query_root\'',
              },
            ],
          };
        }
        return { data: { postsFeed: [] } };
      });
      await expect(
        os.query.feed.pulse({ accounts: ['alice.near'], limit: 10 })
      ).rejects.toThrow(/feedPulse/);
      const queries = fetch.mock.calls.map(
        (call) => JSON.parse(call[1].body).query as string
      );
      expect(queries.some((query) => query.includes('feedPulse'))).toBe(true);
      expect(queries.some((query) => query.includes('PulseNative'))).toBe(
        false
      );
      expect(queries.some((query) => query.includes('PulseBridges'))).toBe(
        false
      );
      expect(queries.some((query) => query.includes('PulseParents'))).toBe(
        false
      );
    });

    it('queries SQL feedPulse only', async () => {
      const root = {
        accountId: 'bob.near',
        postId: 'root',
        value: '{}',
        blockHeight: 2,
        blockTimestamp: 2,
      };
      const peek = {
        accountId: 'alice.near',
        postId: 'r1',
        value: '{}',
        blockHeight: 9,
        blockTimestamp: 9,
        parentPath: 'bob.near/post/root',
        parentAuthor: 'bob.near',
        rootPath: 'bob.near/post/root',
      };
      const { os, fetch } = makeOsWithGraph((body) => {
        const query = String(body.query);
        if (query.includes('feedPulse')) {
          return { data: { feedPulse: [root, peek] } };
        }
        return { data: { postsFeed: [] } };
      });
      const page = await os.query.feed.pulse({
        accounts: ['alice.near'],
        limit: 10,
      });
      expect(page.items.map((item) => item.postId)).toEqual(['root', 'r1']);
      const pulseCall = fetch.mock.calls
        .map((call) => JSON.parse(call[1].body))
        .find((body) => String(body.query).includes('feedPulse'));
      expect(pulseCall.query).toContain('$accounts: _text');
      expect(pulseCall.query).toContain('card_limit: $card_limit');
      expect(pulseCall.query).toContain('card_offset: $card_offset');
      expect(pulseCall.variables.accounts).toBe('{"alice.near"}');
      expect(pulseCall.variables.card_limit).toBe(11);
      expect(pulseCall.variables.card_offset).toBe(0);
      const queries = fetch.mock.calls.map(
        (call) => JSON.parse(call[1].body).query as string
      );
      expect(queries.some((query) => query.includes('feedPulse'))).toBe(true);
      expect(queries.some((query) => query.includes('PulseNative'))).toBe(
        false
      );
      expect(queries.some((query) => query.includes('PulseParents'))).toBe(
        false
      );
    });

    it('loads hot pulse from feedPulse only', async () => {
      const { os, fetch } = makeOsWithGraph((body) => {
        const query = String(body.query);
        if (query.includes('feedPulse')) {
          return { data: { feedPulse: [] } };
        }
        return { data: {} };
      });
      const page = await os.query.feed.pulse({
        accounts: ['alice.near'],
        limit: 10,
        sort: 'hot',
      });
      expect(page.items).toEqual([]);
      const queries = fetch.mock.calls.map(
        (call) => JSON.parse(call[1].body).query as string
      );
      expect(
        queries.filter((query) => query.includes('feedPulse'))
      ).toHaveLength(1);
      expect(queries.some((query) => query.includes('postsFeed'))).toBe(false);
    });
  });

  describe('getFilteredFeed()', () => {
    it('queries postsFeed with server-side channel and kind filtering', async () => {
      const { os, fetch } = makeOs({
        data: {
          postsFeed: [
            {
              accountId: 'bob.near',
              postId: 'p1',
              value: '{}',
              blockHeight: 1,
              blockTimestamp: 0,
              channel: 'engineering',
              kind: 'announcement',
            },
          ],
        },
      });

      const page = await os.query.feed.fromAccountsFiltered({
        accounts: ['bob.near', 'carol.near'],
        channel: 'engineering',
        kind: 'announcement',
        limit: 10,
      });

      expect(page.items).toHaveLength(1);
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('feedRecent');
      expect(body.query).toContain('channel: $channel');
      expect(body.query).toContain('kind: $kind');
      expect(body.variables.accounts).toBe('{"bob.near","carol.near"}');
      expect(body.variables.channel).toBe('engineering');
      expect(body.variables.kind).toBe('announcement');
    });

    it('queries postsFeed with server-side audience filtering', async () => {
      const { os, fetch } = makeOs({
        data: {
          postsFeed: [
            {
              accountId: 'bob.near',
              postId: 'p1',
              value: '{}',
              blockHeight: 1,
              blockTimestamp: 0,
              audiences: '|members|employees|',
            },
          ],
        },
      });

      const page = await os.query.feed.fromAccountsFiltered({
        accounts: ['bob.near'],
        audience: 'employees',
        limit: 10,
      });

      expect(page.items).toHaveLength(1);
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('feedRecent');
      expect(body.query).toContain('audience_like: $audience_like');
      expect(body.variables.audience_like).toBe('%|employees|%');
    });

    it('returns empty for empty standing list', async () => {
      const { os, fetch } = makeOs({ data: { postsFeed: [] } });
      const page = await os.query.feed.fromAccountsFiltered({ accounts: [] });
      expect(page.items).toEqual([]);
      expect(fetch).not.toHaveBeenCalled();
    });

    it('returns a composite keyset (not nextOffset) on a full filtered page', async () => {
      const rows = Array.from({ length: 10 }, (_, i) => ({
        accountId: 'bob.near',
        postId: `p${i}`,
        value: '{}',
        blockHeight: 100 - i,
        blockTimestamp: 0,
        channel: 'engineering',
      }));
      const { os } = makeOs({ data: { postsFeed: rows } });

      const page = await os.query.feed.fromAccountsFiltered({
        accounts: ['bob.near'],
        channel: 'engineering',
        limit: 10,
      });

      expect(page.items).toHaveLength(10);
      expect(page.nextOffset).toBeUndefined();
      expect(page.nextBeforeBlockHeight).toBe(91);
      expect(page.nextBeforeEventKey).toBe('bob.near/post/p9');
    });

    it('passes chrono keyset into feedRecent and postsFeed', async () => {
      const { os, fetch } = makeOs({ data: { postsFeed: [] } });
      await os.query.feed.fromAccountsFiltered({
        accounts: ['bob.near'],
        channel: 'engineering',
        limit: 10,
        beforeBlockHeight: 90,
        beforePostKey: 'bob.near/post/p8',
      });
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('feedRecent');
      expect(body.query).toContain('before_block_height: $before_block_height');
      expect(body.query).toContain('before_post_key: $before_post_key');
      expect(body.variables).toMatchObject({
        before_block_height: 90,
        before_post_key: 'bob.near/post/p8',
        offset: 0,
        channel: 'engineering',
      });
    });

    it('rejects incomplete chrono keysets', async () => {
      const { os } = makeOs({ data: { postsFeed: [] } });
      await expect(
        os.query.feed.fromAccountsFiltered({
          accounts: ['bob.near'],
          beforeBlockHeight: 10,
        })
      ).rejects.toThrow(/beforeBlockHeight and beforePostKey/);
    });
  });

  describe('getGroupFeed()', () => {
    it('queries current group memberships by account', async () => {
      const { os, fetch } = makeOs({
        data: {
          groupMembersCurrent: [
            {
              groupId: 'dao',
              memberId: 'alice.near',
              role: 'owner',
              level: 255,
              isOwner: true,
              isAdmin: true,
              canModerate: true,
              groupName: 'DAO',
              groupDescription: 'A guild for builders.',
              groupBannerCid: 'bafyGuildBanner',
              groupBadgeCid: 'bafyGuildBadge',
              isPublic: true,
              isMemberDriven: false,
              blockHeight: 9,
              blockTimestamp: 99,
            },
          ],
        },
      });

      const page = await os.query.groups.membershipsBy('alice.near', {
        limit: 5,
      });
      expect(page.items).toHaveLength(1);
      expect(page.items[0].groupId).toBe('dao');
      expect(page.items[0].isOwner).toBe(true);
      expect(page.items[0].groupDescription).toBe('A guild for builders.');
      expect(page.items[0].groupBannerCid).toBe('bafyGuildBanner');
      expect(page.items[0].groupBadgeCid).toBe('bafyGuildBadge');

      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('groupMembersCurrent');
      expect(body.query).toContain('memberId: {_eq: $accountId}');
      expect(body.query).toContain('groupDescription');
      expect(body.query).not.toContain('groupAvatarCid');
      expect(body.query).toContain('groupBannerCid');
      expect(body.query).toContain('groupBadgeCid');
      expect(body.query).toContain('groupTopics');
      expect(body.variables).toMatchObject({
        accountId: 'alice.near',
        limit: 5,
        offset: 0,
      });
    });

    it('browses indexed guilds from groups_current', async () => {
      const { os, fetch } = makeOs({
        data: {
          groupsCurrent: [
            {
              groupId: 'rebels',
              ownerId: 'alice.near',
              groupName: 'Social Rebels',
              groupDescription: 'Builders guild',
              groupBannerCid: 'bafyBanner',
              groupBadgeCid: null,
              isPublic: true,
              isMemberDriven: false,
              groupTopics: ['builders', 'near'],
              blockHeight: 12,
              blockTimestamp: 120,
            },
          ],
        },
      });

      const page = await os.query.groups.browse({ query: 'rebel', limit: 10 });
      expect(page.items).toHaveLength(1);
      expect(page.items[0].groupId).toBe('rebels');
      expect(page.items[0].groupTopics).toEqual(['builders', 'near']);

      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('groupsCurrent');
      expect(body.query).toContain('groupTopics');
      expect(body.query).toContain('groupName: {_ilike: $queryLike}');
      expect(body.variables).toMatchObject({
        queryLike: '%rebel%',
        limit: 10,
        offset: 0,
      });
    });

    it('loads member counts for many guilds from group_member_counts', async () => {
      const { os, fetch } = makeOs({
        data: {
          groupMemberCounts: [
            { groupId: 'dao', memberCount: 3 },
            { groupId: 'rebels', memberCount: 12 },
          ],
        },
      });

      const counts = await os.query.groups.memberCountsFor(['dao', 'rebels']);
      expect(counts.get('dao')).toBe(3);
      expect(counts.get('rebels')).toBe(12);

      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('groupMemberCounts');
      expect(body.query).not.toContain('groupMembersCurrentAggregate');
      expect(body.variables).toMatchObject({
        ids: ['dao', 'rebels'],
        limit: 2,
      });
    });

    it('defaults missing group_member_counts rows to zero', async () => {
      const { os } = makeOs({
        data: {
          groupMemberCounts: [{ groupId: 'dao', memberCount: 3 }],
        },
      });

      const counts = await os.query.groups.memberCountsFor(['dao', 'empty']);
      expect(counts.get('dao')).toBe(3);
      expect(counts.get('empty')).toBe(0);
    });

    it('falls back to roster aggregates only when the rollup field is missing', async () => {
      const { os, fetch } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        if (query.includes('groupMemberCounts')) {
          return {
            data: null,
            errors: [
              {
                message:
                  'field "groupMemberCounts" not found in type: \'query_root\'',
                extensions: { code: 'validation-failed' },
              },
            ],
          };
        }
        return {
          data: {
            g0: { aggregate: { count: 9 } },
          },
        };
      });

      const counts = await os.query.groups.memberCountsFor(['dao']);
      expect(counts.get('dao')).toBe(9);
      expect(fetch).toHaveBeenCalledTimes(2);
      expect(String(JSON.parse(fetch.mock.calls[1][1].body).query)).toContain(
        'groupMembersCurrentAggregate'
      );
    });

    it('does not fall back to roster aggregates on transport errors', async () => {
      const fetch = vi.fn().mockRejectedValue(new Error('network down'));
      const os = new OnSocial({
        gatewayUrl: 'https://g.test',
        fetch,
        apiKey: 'test-key',
      });
      await expect(os.query.groups.memberCountsFor(['dao'])).rejects.toThrow(
        /network down/
      );
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('browses by member count via groups_by_member_count', async () => {
      const { os, fetch } = makeOs({
        data: {
          groupsByMemberCount: [
            {
              groupId: 'rebels',
              ownerId: 'alice.near',
              groupName: 'Rebels',
              groupDescription: null,
              groupBannerCid: null,
              groupBadgeCid: null,
              isPublic: true,
              isMemberDriven: false,
              groupTopics: null,
              blockHeight: 1,
              blockTimestamp: 2,
              memberCount: 42,
            },
          ],
        },
      });

      const page = await os.query.groups.browse({
        sort: 'members',
        publicOnly: true,
        limit: 8,
      });
      expect(page.items).toHaveLength(1);
      expect(page.items[0].groupId).toBe('rebels');
      expect(page.items[0].memberCount).toBe(42);

      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('groupsByMemberCount');
      expect(body.query).toContain('memberCount: DESC');
      expect(body.query).toContain('isPublic: {_eq: true}');
    });

    it('queries current members of a group, owner first', async () => {
      const { os, fetch } = makeOs({
        data: {
          groupMembersCurrent: [
            {
              groupId: 'dao',
              memberId: 'alice.near',
              role: 'owner',
              level: 255,
              isOwner: true,
              isAdmin: true,
              canModerate: true,
              blockHeight: 9,
              blockTimestamp: 99,
            },
            {
              groupId: 'dao',
              memberId: 'bob.near',
              role: null,
              level: 1,
              isOwner: false,
              isAdmin: false,
              canModerate: false,
              blockHeight: 12,
              blockTimestamp: 120,
            },
          ],
        },
      });

      const page = await os.query.groups.membersOf('dao', { limit: 8 });
      expect(page.items).toHaveLength(2);
      expect(page.items[0].memberId).toBe('alice.near');
      expect(page.items[0].isOwner).toBe(true);
      expect(page.items[1].memberId).toBe('bob.near');

      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('groupMembersCurrent');
      expect(body.query).toContain('groupId: {_eq: $groupId}');
      expect(body.query).toContain('{isOwner: DESC}');
      expect(body.variables).toMatchObject({
        groupId: 'dao',
        limit: 8,
        offset: 0,
      });
    });

    it('queries indexed membership for one account in a group', async () => {
      const { os, fetch } = makeOs({
        data: {
          groupMembersCurrent: [
            {
              groupId: 'dao',
              memberId: 'bob.near',
              role: null,
              level: 1,
              isOwner: false,
              isAdmin: false,
              canModerate: true,
              blockHeight: 12,
              blockTimestamp: 120,
            },
          ],
        },
      });

      const row = await os.query.groups.membershipFor('dao', 'bob.near');
      expect(row?.canModerate).toBe(true);

      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('GroupMembershipFor');
      expect(body.variables).toMatchObject({
        groupId: 'dao',
        memberId: 'bob.near',
      });
    });

    it('samples recent post channels with a minimal payload', async () => {
      const { os, fetch } = makeOs({
        data: {
          postsCurrent: [{ channel: 'announcements' }, { channel: 'general' }],
        },
      });

      const channels = await os.query.groups.postChannelSample('dao', {
        limit: 40,
      });
      expect(channels).toEqual(['announcements', 'general']);

      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('GroupPostChannelSample');
      expect(body.query).toContain('channel');
      expect(body.query).not.toContain('value');
      expect(body.variables).toMatchObject({ groupId: 'dao', limit: 40 });
    });

    it('queries group-scoped posts with isGroupContent filtering', async () => {
      const { os, fetch } = makeOs({
        data: {
          postsCurrent: [
            {
              accountId: 'bob.near',
              postId: 'g1',
              value: '{}',
              blockHeight: 1,
              blockTimestamp: 0,
              channel: 'engineering',
              kind: 'announcement',
              groupId: 'dao',
              isGroupContent: true,
            },
          ],
        },
      });

      const page = await os.query.groups.feed({ groupId: 'dao', limit: 5 });
      expect(page.items).toHaveLength(1);
      expect(page.items[0].groupId).toBe('dao');
      expect(page.items[0].channel).toBe('engineering');
      expect(page.items[0].kind).toBe('announcement');

      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('groupId: {_eq: $groupId}');
      expect(body.query).toContain('isGroupContent: {_eq: true}');
      expect(body.query).toContain('channel kind');
      expect(body.variables.groupId).toBe('dao');
    });

    it('feed prefers composite chrono keyset over offset', async () => {
      const { os, fetch } = makeOs({
        data: {
          postsCurrent: Array.from({ length: 5 }, (_, i) => ({
            accountId: 'alice.near',
            postId: String(i),
            value: '{}',
            blockHeight: 100 - i,
            blockTimestamp: 0,
            groupId: 'dao',
            isGroupContent: true,
          })),
        },
      });

      const page = await os.query.groups.feed({
        groupId: 'dao',
        limit: 5,
        beforeBlockHeight: 200,
        beforePostKey: 'bob.near/groups/dao/content/post/edge',
        offset: 40,
      });
      expect(page.nextBeforeBlockHeight).toBe(96);
      expect(page.nextBeforeEventKey).toBe(
        'alice.near/groups/dao/content/post/4'
      );
      expect(page.nextOffset).toBeUndefined();

      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('accountId: {_lt: $beforeAccountId}');
      expect(body.variables.beforeBlockHeight).toBe(200);
      expect(body.variables.beforeAccountId).toBe('bob.near');
      expect(body.variables.beforeGroupId).toBe('dao');
      expect(body.variables.beforePostId).toBe('edge');
      expect(body.variables.offset).toBe(0);
    });

    it('feedFromGroups batches groupId _in', async () => {
      const { os, fetch } = makeOs({
        data: {
          postsCurrent: [
            {
              accountId: 'alice.near',
              postId: '1',
              value: '{"text":"hi"}',
              blockHeight: 9,
              blockTimestamp: 0,
              groupId: 'guild-a',
              isGroupContent: true,
            },
          ],
        },
      });

      const page = await os.query.groups.feedFromGroups({
        groupIds: ['guild-a', 'guild-b', ''],
        limit: 24,
      });
      expect(page.items).toHaveLength(1);

      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('groupId: {_in: $groupIds}');
      expect(body.variables.groupIds).toEqual(['guild-a', 'guild-b']);
      expect(body.variables.limit).toBe(24);
    });
  });

  describe('getFilteredGroupFeed()', () => {
    it('filters canonical group posts by channel and kind metadata', async () => {
      const { os, fetch } = makeOs({
        data: {
          postsCurrent: [
            {
              accountId: 'alice.near',
              postId: 'g1',
              value:
                '{"text":"one","channel":"engineering","kind":"announcement","audiences":["members"]}',
              blockHeight: 3,
              blockTimestamp: 0,
              groupId: 'dao',
              isGroupContent: true,
            },
          ],
        },
      });

      const page = await os.query.groups.feedFiltered({
        groupId: 'dao',
        channel: 'engineering',
        kind: 'announcement',
      });

      expect(page.items).toHaveLength(1);
      expect(page.items[0].postId).toBe('g1');
      expect(fetch).toHaveBeenCalledTimes(1);
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('channel: {_eq: $channel}');
      expect(body.query).toContain('kind: {_eq: $kind}');
      expect(body.variables.channel).toBe('engineering');
      expect(body.variables.kind).toBe('announcement');
    });

    it('filters canonical group posts by audience metadata', async () => {
      const { os, fetch } = makeOs({
        data: {
          postsCurrent: [
            {
              accountId: 'alice.near',
              postId: 'g1',
              value: '{"text":"one","audiences":["members","employees"]}',
              blockHeight: 2,
              blockTimestamp: 0,
              audiences: '|members|employees|',
              groupId: 'dao',
              isGroupContent: true,
            },
          ],
        },
      });

      const page = await os.query.groups.feedFiltered({
        groupId: 'dao',
        audience: 'employees',
      });

      expect(page.items).toHaveLength(1);
      expect(page.items[0].postId).toBe('g1');
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('audiences: {_like: $audienceLike}');
      expect(body.variables.audienceLike).toBe('%|employees|%');
    });
  });

  describe('getGroupPost()', () => {
    it('queries a single group post by typed reference', async () => {
      const { os, fetch } = makeOs({
        data: {
          postsCurrent: [
            {
              accountId: 'alice.near',
              postId: 'root',
              value: '{}',
              blockHeight: 10,
              blockTimestamp: 20,
              groupId: 'dao',
              isGroupContent: true,
            },
          ],
        },
      });

      const post = await os.query.groups.post({
        author: 'alice.near',
        groupId: 'dao',
        postId: 'root',
      });

      expect(post?.accountId).toBe('alice.near');
      expect(post?.groupId).toBe('dao');
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.variables.accountId).toBe('alice.near');
      expect(body.variables.groupId).toBe('dao');
      expect(body.variables.postId).toBe('root');
    });
  });

  describe('getReplies()', () => {
    it('queries threadReplies and normalises to PostRow', async () => {
      const { os, fetch } = makeOs({
        data: {
          threadReplies: [
            {
              replyAuthor: 'bob.near',
              replyId: 'r1',
              value: '{"v":1,"text":"reply"}',
              blockHeight: 10,
              blockTimestamp: 20,
              groupId: null,
              parentAuthor: 'alice.near',
              parentPath: 'post/p1',
              parentType: 'post',
            },
          ],
        },
      });

      const replies = await os.query.threads.replies('alice.near', 'p1');
      expect(replies).toHaveLength(1);
      expect(replies[0].accountId).toBe('bob.near');
      expect(replies[0].postId).toBe('r1');
      expect(replies[0].parentAuthor).toBe('alice.near');

      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.variables.parentPath).toBe('alice.near/post/p1');
    });
  });

  describe('getQuotes()', () => {
    it('queries quotes view and normalises to PostRow', async () => {
      const { os, fetch } = makeOs({
        data: {
          quotes: [
            {
              quoteAuthor: 'carol.near',
              quoteId: 'q1',
              value: '{"v":1,"text":"quote"}',
              blockHeight: 10,
              blockTimestamp: 20,
              groupId: null,
              refAuthor: 'alice.near',
              refPath: 'post/p1',
              refType: 'quote',
            },
          ],
        },
      });

      const quotes = await os.query.threads.quotes('alice.near', 'p1');
      expect(quotes).toHaveLength(1);
      expect(quotes[0].accountId).toBe('carol.near');
      expect(quotes[0].refAuthor).toBe('alice.near');

      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.variables.refPath).toBe('alice.near/post/p1');
    });
  });

  describe('threads.repostersByPath()', () => {
    it('lists reposters of a post newest first', async () => {
      const { os, fetch } = makeOs({
        data: {
          reposts: [
            {
              repostAuthor: 'carol.near',
              repostId: 'r1',
              groupId: null,
              blockTimestamp: 1720000000000000000,
            },
            {
              repostAuthor: 'dan.near',
              repostId: 'r2',
              blockTimestamp: 1710000000000000000,
            },
          ],
        },
      });

      const rows = await os.query.threads.repostersByPath('alice.near/post/p1');

      expect(rows).toEqual([
        {
          accountId: 'carol.near',
          repostId: 'r1',
          groupId: null,
          blockTimestamp: '1720000000000000000',
        },
        {
          accountId: 'dan.near',
          repostId: 'r2',
          groupId: null,
          blockTimestamp: '1710000000000000000',
        },
      ]);

      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('reposts');
      expect(body.variables.refPath).toBe('alice.near/post/p1');
    });

    it('pages reposters by beforeBlockTimestamp keyset', async () => {
      const { os, fetch } = makeOs({
        data: {
          reposts: [
            {
              repostAuthor: 'erin.near',
              repostId: 'r3',
              blockTimestamp: 1700000000000000000,
            },
          ],
        },
      });

      await os.query.threads.repostersByPath('alice.near/post/p1', {
        limit: 12,
        beforeBlockTimestamp: 1710000000000000000,
      });
      const body = JSON.parse(fetch.mock.calls[0][1].body) as {
        query: string;
        variables: Record<string, unknown>;
      };
      expect(body.query).toContain(
        'blockTimestamp: {_lt: $beforeBlockTimestamp}'
      );
      expect(body.query).not.toContain('$offset');
      expect(body.variables.beforeBlockTimestamp).toBe(1710000000000000000);
    });
  });

  describe('threads.countsByPaths()', () => {
    it('reads flat count views for all paths in one query', async () => {
      const { os, fetch } = makeOs({
        data: {
          threadReplyCounts: [
            {
              parentPath: 'alice.near/groups/dao/content/post/p1',
              replyCount: 3,
            },
          ],
          quoteCounts: [
            {
              refPath: 'alice.near/groups/dao/content/post/p1',
              quoteCount: 1,
            },
            { refPath: 'bob.near/post/p2', quoteCount: 2 },
          ],
          repostCounts: [{ refPath: 'bob.near/post/p2', repostCount: 4 }],
        },
      });

      const counts = await os.query.threads.countsByPaths([
        'alice.near/groups/dao/content/post/p1',
        'bob.near/post/p2',
      ]);

      expect(counts['alice.near/groups/dao/content/post/p1']).toEqual({
        replyCount: 3,
        quoteCount: 1,
        repostCount: 0,
      });
      expect(counts['bob.near/post/p2']).toEqual({
        replyCount: 0,
        quoteCount: 2,
        repostCount: 4,
      });
      expect(fetch).toHaveBeenCalledTimes(1);

      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('threadReplyCounts');
      expect(body.query).toContain('quoteCounts');
      expect(body.query).toContain('repostCounts');
      expect(body.variables.paths).toEqual([
        'alice.near/groups/dao/content/post/p1',
        'bob.near/post/p2',
      ]);
    });

    it('returns empty map without a request for an empty path list', async () => {
      const { os, fetch } = makeOs({ data: {} });
      await expect(os.query.threads.countsByPaths([])).resolves.toEqual({});
      expect(fetch).not.toHaveBeenCalled();
    });
  });

  describe('threads.viewerReposts()', () => {
    it('returns the newest repost per path', async () => {
      const { os, fetch } = makeOs({
        data: {
          reposts: [
            {
              refPath: 'bob.near/post/p2',
              repostId: 'newer',
              groupId: null,
            },
            {
              refPath: 'bob.near/post/p2',
              repostId: 'older',
              groupId: null,
            },
            {
              refPath: 'alice.near/groups/dao/content/post/p1',
              repostId: 'g1',
              groupId: 'dao',
            },
          ],
        },
      });

      const rows = await os.query.threads.viewerReposts('carol.near', [
        'bob.near/post/p2',
        'alice.near/groups/dao/content/post/p1',
      ]);

      expect(rows).toEqual([
        { refPath: 'bob.near/post/p2', repostId: 'newer' },
        {
          refPath: 'alice.near/groups/dao/content/post/p1',
          repostId: 'g1',
          groupId: 'dao',
        },
      ]);

      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('reposts');
      expect(body.variables).toEqual({
        id: 'carol.near',
        paths: ['bob.near/post/p2', 'alice.near/groups/dao/content/post/p1'],
        limit: 8,
      });
    });

    it('returns [] without a request when account or paths are empty', async () => {
      const { os, fetch } = makeOs({ data: {} });
      await expect(os.query.threads.viewerReposts('', ['a'])).resolves.toEqual(
        []
      );
      await expect(
        os.query.threads.viewerReposts('carol.near', [])
      ).resolves.toEqual([]);
      expect(fetch).not.toHaveBeenCalled();
    });
  });

  describe('reactions.statesForPosts()', () => {
    it('batches counts and viewer state keyed by owner:postId', async () => {
      const { os, fetch } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        if (query.includes('PostReactionCounts')) {
          return {
            data: {
              reactionCounts: [
                {
                  postOwner: 'alice.near',
                  postPath: 'post/p1',
                  reactionKind: 'like',
                  reactionCount: 2,
                },
                {
                  postOwner: 'alice.near',
                  postPath: 'post/p1',
                  reactionKind: 'fire',
                  reactionCount: 1,
                },
              ],
            },
          };
        }
        if (query.includes('ViewerPostReactions')) {
          return {
            data: {
              reactionsCurrent: [
                {
                  postOwner: 'alice.near',
                  path: 'carol.near/reaction/alice.near/like/post/p1',
                  reactionKind: 'like',
                },
              ],
            },
          };
        }
        return { data: {} };
      });

      const states = await os.query.reactions.statesForPosts(
        [
          { owner: 'alice.near', postId: 'p1' },
          { owner: 'bob.near', postId: 'p2' },
        ],
        { viewer: 'carol.near' }
      );

      expect(states['alice.near:p1']).toEqual({
        counts: { like: 2, fire: 1, total: 3 },
        viewerReacted: ['like'],
      });
      expect(states['bob.near:p2']).toEqual({
        counts: { total: 0 },
        viewerReacted: [],
      });
      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('skips the viewer query when no viewer is given', async () => {
      const { os, fetch } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        if (query.includes('PostReactionCounts')) {
          return {
            data: {
              reactionCounts: [
                {
                  postOwner: 'alice.near',
                  postPath: 'post/p1',
                  reactionKind: 'like',
                  reactionCount: 4,
                },
              ],
            },
          };
        }
        return { data: {} };
      });

      const states = await os.query.reactions.statesForPosts([
        { owner: 'alice.near', postId: 'p1' },
      ]);

      expect(states['alice.near:p1']).toEqual({
        counts: { like: 4, total: 4 },
        viewerReacted: [],
      });
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('returns empty map without a request for an empty ref list', async () => {
      const { os, fetch } = makeOs({ data: {} });
      await expect(os.query.reactions.statesForPosts([])).resolves.toEqual({});
      expect(fetch).not.toHaveBeenCalled();
    });
  });

  describe('thread page reads', () => {
    beforeEach(() => {
      resetThreadPageAvailabilityForTests();
    });
    const row = (
      accountId: string,
      postId: string,
      parentPath = '',
      blockHeight = 10
    ) => ({ accountId, postId, parentPath, blockHeight, value: '{}' });

    it('splits one thread_page read into parents, replies and lines', async () => {
      const { os, fetch } = makeOs({
        data: {
          threadPage: [
            row('top.near', 'top'),
            row('alice.near', 'root', 'top.near/post/top'),
            row('bob.near', 'r1', 'alice.near/post/root', 11),
            row('alice.near', 'own', 'alice.near/post/root', 12),
            row('cara.near', 'line', 'bob.near/post/r1', 13),
          ],
        },
      });
      const page = await os.query.threads.pageByPath('alice.near/post/root', {
        limit: 2,
        viewer: 'cara.near',
      });
      expect(page?.anchor?.postId).toBe('root');
      expect(page?.ancestors.map((post) => post.postId)).toEqual(['top']);
      expect(page?.replies.map((node) => node.post.postId)).toEqual([
        'own',
        'r1',
      ]);
      expect(page?.replies[1]?.replies[0]?.post.postId).toBe('line');
      expect(page?.next).toEqual({
        blockHeight: 11,
        path: 'bob.near/post/r1',
        offset: 2,
      });
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.variables).toMatchObject({
        anchor: 'alice.near/post/root',
        sort: 'conversation',
        viewer: 'cara.near',
        up: true,
      });
    });

    it('pages top replies by offset and falls back when missing', async () => {
      const { os, fetch } = makeOs({ data: { threadPage: [] } });
      await os.query.threads.pageByPath('alice.near/post/root', {
        sort: 'top',
        cursor: { blockHeight: 11, path: 'bob.near/post/r1', offset: 12 },
      });
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.variables.offset).toBe(12);
      expect(body.variables.afterHeight).toBeUndefined();

      const missing = makeOs({ data: {} });
      await expect(
        missing.os.query.threads.pageByPath('alice.near/post/root')
      ).resolves.toBeNull();
    });

    it('does not latch thread_page off for an unrelated validation error', async () => {
      const broken = makeOs({
        errors: [
          { message: "field 'postsFeed' not found in type: 'query_root'" },
        ],
      });
      await expect(
        broken.os.query.threads.pageByPath('alice.near/post/root')
      ).rejects.toThrow(/postsFeed/);

      const { os } = makeOs({
        data: {
          threadPage: [row('alice.near', 'root')],
        },
      });
      const page = await os.query.threads.pageByPath('alice.near/post/root');
      expect(page?.anchor?.postId).toBe('root');
    });

    it('latches only when threadPage itself is missing', async () => {
      const missing = makeOs({
        errors: [
          { message: "field 'threadPage' not found in type: 'query_root'" },
        ],
      });
      await expect(
        missing.os.query.threads.pageByPath('alice.near/post/root')
      ).resolves.toBeNull();

      const { os, fetch } = makeOs({
        data: { threadPage: [row('alice.near', 'root')] },
      });
      await expect(
        os.query.threads.pageByPath('alice.near/post/root')
      ).resolves.toBeNull();
      expect(fetch).not.toHaveBeenCalled();
    });

    it('finds a reply inside its conversation', async () => {
      const { os, fetch } = makeOs({
        data: {
          threadReplies: [
            {
              replyAuthor: 'bob.near',
              replyId: 'r9',
              value: '{}',
              blockHeight: 10,
              blockTimestamp: 20,
              groupId: '',
              parentAuthor: 'alice.near',
              parentPath: 'alice.near/post/root',
              parentType: 'post',
            },
          ],
        },
      });
      const hit = await os.query.threads.findReply(
        'alice.near/post/root',
        'r9'
      );
      expect(hit?.postId).toBe('r9');
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.variables).toEqual({
        rootPath: 'alice.near/post/root',
        replyId: 'r9',
      });
      const mine = await os.query.threads.repliesByAuthorInThread(
        'alice.near/post/root',
        'bob.near'
      );
      expect(mine.map((post) => post.postId)).toEqual(['r9']);
      expect(JSON.parse(fetch.mock.calls[1][1].body).variables).toEqual({
        rootPath: 'alice.near/post/root',
        author: 'bob.near',
        limit: 100,
      });
    });
  });

  describe('getRepliesByPath()', () => {
    it('queries threadReplies using the full parent path', async () => {
      const { os, fetch } = makeOs({
        data: {
          threadReplies: [
            {
              replyAuthor: 'bob.near',
              replyId: 'r1',
              value: '{"v":1,"text":"reply"}',
              blockHeight: 10,
              blockTimestamp: 20,
              groupId: 'dao',
              parentAuthor: 'alice.near',
              parentPath: 'alice.near/groups/dao/content/post/root',
              parentType: 'post',
            },
          ],
        },
      });

      const replies = await os.query.threads.repliesByPath(
        'alice.near/groups/dao/content/post/root'
      );
      expect(replies).toHaveLength(1);
      expect(replies[0].parentPath).toBe(
        'alice.near/groups/dao/content/post/root'
      );

      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.variables.parentAuthor).toBe('alice.near');
      expect(body.variables.parentPath).toBe(
        'alice.near/groups/dao/content/post/root'
      );
    });

    it('pages replies by composite after keyset', async () => {
      const { os, fetch } = makeOs({
        data: {
          threadReplies: [
            {
              replyAuthor: 'bob.near',
              replyId: 'r2',
              value: '{"v":1,"text":"later"}',
              blockHeight: 30,
              blockTimestamp: 40,
              parentAuthor: 'alice.near',
              parentPath: 'alice.near/post/root',
              parentType: 'post',
            },
          ],
        },
      });

      const replies = await os.query.threads.repliesByPath(
        'alice.near/post/root',
        {
          limit: 12,
          afterBlockHeight: 20,
          afterAccountId: 'ann.near',
          afterPostId: 'r1',
        }
      );
      expect(replies).toHaveLength(1);
      const body = JSON.parse(fetch.mock.calls[0][1].body) as {
        query: string;
        variables: Record<string, unknown>;
      };
      expect(body.query).toContain('blockHeight: {_gt: $afterBlockHeight}');
      expect(body.query).toContain('replyAuthor: {_gt: $afterAccountId}');
      expect(body.query).toContain('replyId: {_gt: $afterPostId}');
      expect(body.query).toContain(
        'orderBy: [{blockHeight: ASC}, {replyAuthor: ASC}, {replyId: ASC}]'
      );
      expect(body.query).not.toContain('$offset');
      expect(body.variables.afterBlockHeight).toBe(20);
      expect(body.variables.afterAccountId).toBe('ann.near');
      expect(body.variables.afterPostId).toBe('r1');
      expect(body.variables.offset).toBeUndefined();
    });

    it('rejects incomplete reply keysets', async () => {
      const { os } = makeOs({ data: { threadReplies: [] } });
      await expect(
        os.query.threads.repliesByPath('alice.near/post/root', {
          afterBlockHeight: 20,
        })
      ).rejects.toThrow(/afterBlockHeight, afterAccountId, and afterPostId/);
    });

    it('loads the visible reply line in one call', async () => {
      const { os, fetch } = makeOs({
        data: {
          threadVisibleReplies: [
            replyRow('alice.near', 'line', 'bob.near/post/one', 11),
          ],
        },
      });

      const rows = await os.query.threads.visibleReplies([
        'bob.near/post/one',
        'bob.near/post/one',
        '',
      ]);
      expect(rows.map((row) => row.postId)).toEqual(['line']);
      const body = JSON.parse(fetch.mock.calls[0][1].body) as {
        query: string;
        variables: { paths: string };
      };
      expect(body.query).toContain('threadVisibleReplies');
      expect(body.variables.paths).toBe('{"bob.near/post/one"}');
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('returns no line when the indexer has not tracked the function', async () => {
      const { os } = makeOs({
        errors: [
          {
            message:
              'field "threadVisibleReplies" not found in type: \'query_root\'',
          },
        ],
      });

      await expect(
        os.query.threads.visibleReplies(['bob.near/post/one'])
      ).resolves.toEqual([]);
    });
  });

  describe('getGroupThread()', () => {
    it('delegates to the full-path thread query for group posts', async () => {
      const { os, fetch } = makeOs({
        data: {
          threadReplies: [
            {
              replyAuthor: 'bob.near',
              replyId: 'r1',
              value: '{"v":1,"text":"reply"}',
              blockHeight: 10,
              blockTimestamp: 20,
              groupId: 'dao',
              parentAuthor: 'alice.near',
              parentPath: 'alice.near/groups/dao/content/post/root',
              parentType: 'post',
            },
          ],
        },
      });

      const replies = await os.query.groups.thread(
        'alice.near/groups/dao/content/post/root'
      );

      expect(replies).toHaveLength(1);
      expect(replies[0].groupId).toBe('dao');
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.variables.parentPath).toBe(
        'alice.near/groups/dao/content/post/root'
      );
    });

    it('accepts a typed GroupPostRef', async () => {
      const { os, fetch } = makeOs({ data: { threadReplies: [] } });

      await os.query.groups.thread({
        author: 'alice.near',
        groupId: 'dao',
        postId: 'root',
      });

      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.variables.parentPath).toBe(
        'alice.near/groups/dao/content/post/root'
      );
    });
  });

  describe('getQuotesByPath()', () => {
    it('queries quotes using the full ref path', async () => {
      const { os, fetch } = makeOs({
        data: {
          quotes: [
            {
              quoteAuthor: 'carol.near',
              quoteId: 'q1',
              value: '{"v":1,"text":"quote"}',
              blockHeight: 10,
              blockTimestamp: 20,
              groupId: 'dao',
              refAuthor: 'alice.near',
              refPath: 'alice.near/groups/dao/content/post/root',
              refType: 'quote',
            },
          ],
        },
      });

      const quotes = await os.query.threads.quotesByPath(
        'alice.near/groups/dao/content/post/root'
      );
      expect(quotes).toHaveLength(1);
      expect(quotes[0].refPath).toBe('alice.near/groups/dao/content/post/root');

      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.variables.refAuthor).toBe('alice.near');
      expect(body.variables.refPath).toBe(
        'alice.near/groups/dao/content/post/root'
      );
    });

    it('pages descending quotes by composite before keyset', async () => {
      const { os, fetch } = makeOs({
        data: {
          quotes: [
            {
              quoteAuthor: 'carol.near',
              quoteId: 'q2',
              value: '{"v":1,"text":"older"}',
              blockHeight: 8,
              blockTimestamp: 18,
              refAuthor: 'alice.near',
              refPath: 'alice.near/post/root',
              refType: 'quote',
            },
          ],
        },
      });

      await os.query.threads.quotesByPath('alice.near/post/root', {
        limit: 12,
        order: 'desc',
        beforeBlockHeight: 10,
        beforeAccountId: 'dan.near',
        beforePostId: 'q1',
      });
      const body = JSON.parse(fetch.mock.calls[0][1].body) as {
        query: string;
        variables: Record<string, unknown>;
      };
      expect(body.query).toContain('blockHeight: {_lt: $beforeBlockHeight}');
      expect(body.query).toContain('quoteAuthor: {_lt: $beforeAccountId}');
      expect(body.query).toContain('quoteId: {_lt: $beforePostId}');
      expect(body.query).toContain(
        'orderBy: [{blockHeight: DESC}, {quoteAuthor: DESC}, {quoteId: DESC}]'
      );
      expect(body.query).not.toContain('$offset');
      expect(body.variables.beforeBlockHeight).toBe(10);
      expect(body.variables.beforeAccountId).toBe('dan.near');
      expect(body.variables.beforePostId).toBe('q1');
    });
  });

  describe('getThreadTree()', () => {
    it('walks nested replies, quote replies, and quote-of-quote branches', async () => {
      const rootPath = 'alice.near/post/root';
      const r1Path = 'bob.near/post/r1';
      const q1Path = 'carol.near/post/q1';
      const { os } = makeThreadGraph({
        repliesByParent: {
          [rootPath]: [replyRow('bob.near', 'r1', rootPath, 11)],
          [r1Path]: [replyRow('dan.near', 'r2', r1Path, 12)],
          [q1Path]: [replyRow('erin.near', 'qr1', q1Path, 14)],
        },
        quotesByRef: {
          [rootPath]: [quoteRow('carol.near', 'q1', rootPath, 13)],
          [q1Path]: [quoteRow('fay.near', 'q2', q1Path, 15)],
        },
      });

      const tree = await os.query.threads.tree('alice.near', 'root', {
        depth: 3,
        pageSize: 10,
      });

      expect(tree.rootPath).toBe(rootPath);
      expect(tree.truncated).toBe(false);
      expect(tree.replies[0].post.postId).toBe('r1');
      expect(tree.replies[0].replies[0].post.postId).toBe('r2');
      expect(tree.quotes[0].post.postId).toBe('q1');
      expect(tree.quotes[0].post.refPath).toBe(rootPath);
      expect(tree.quotes[0].replies[0].post.postId).toBe('qr1');
      expect(tree.quotes[0].replies[0].post.parentPath).toBe(q1Path);
      expect(tree.quotes[0].quotes[0].post.postId).toBe('q2');
      expect(tree.quotes[0].quotes[0].post.refPath).toBe(q1Path);
      expect(tree.flat.map((node) => node.post.postId)).toEqual([
        'r1',
        'r2',
        'q1',
        'qr1',
        'q2',
      ]);
    });

    it('honors depth=1 for immediate children only', async () => {
      const rootPath = 'alice.near/post/root';
      const r1Path = 'bob.near/post/r1';
      const q1Path = 'carol.near/post/q1';
      const { os, fetch } = makeThreadGraph({
        repliesByParent: {
          [rootPath]: [replyRow('bob.near', 'r1', rootPath, 11)],
          [r1Path]: [replyRow('dan.near', 'r2', r1Path, 12)],
          [q1Path]: [replyRow('erin.near', 'qr1', q1Path, 14)],
        },
        quotesByRef: {
          [rootPath]: [quoteRow('carol.near', 'q1', rootPath, 13)],
        },
      });

      const tree = await os.query.threads.tree('alice.near', 'root', {
        depth: 1,
      });

      expect(tree.replies[0].replies).toEqual([]);
      expect(tree.quotes[0].replies).toEqual([]);
      expect(tree.flat.map((node) => node.post.postId)).toEqual(['r1', 'q1']);
      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('paginates long sibling lists while building shallow trees', async () => {
      const rootPath = 'alice.near/post/root';
      const { os, fetch } = makeThreadGraph({
        repliesByParent: {
          [rootPath]: [
            replyRow('bob.near', 'r1', rootPath, 11),
            replyRow('bob.near', 'r2', rootPath, 12),
            replyRow('bob.near', 'r3', rootPath, 13),
          ],
        },
      });

      const tree = await os.query.threads.tree('alice.near', 'root', {
        depth: 1,
        includeQuotes: false,
        pageSize: 2,
        replyLimit: 10,
      });

      expect(tree.replies.map((node) => node.post.postId)).toEqual([
        'r1',
        'r2',
        'r3',
      ]);
      const offsets = fetch.mock.calls.map((call) => {
        const body = JSON.parse(
          String((call as unknown as [unknown, RequestInit])[1].body)
        );
        return body.variables.offset;
      });
      expect(offsets).toEqual([0, 2]);
    });

    it('stops expansion at maxNodes and reports truncation', async () => {
      const rootPath = 'alice.near/post/root';
      const { os } = makeThreadGraph({
        repliesByParent: {
          [rootPath]: [
            replyRow('bob.near', 'r1', rootPath, 11),
            replyRow('bob.near', 'r2', rootPath, 12),
          ],
        },
      });

      const tree = await os.query.threads.tree('alice.near', 'root', {
        depth: 1,
        includeQuotes: false,
        maxNodes: 1,
      });

      expect(tree.truncated).toBe(true);
      expect(tree.flat.map((node) => node.post.postId)).toEqual(['r1']);
    });
  });

  describe('getQuotesForGroupPost()', () => {
    it('accepts a typed GroupPostRef', async () => {
      const { os, fetch } = makeOs({ data: { quotes: [] } });

      await os.query.groups.quotes({
        author: 'alice.near',
        groupId: 'dao',
        postId: 'root',
      });

      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.variables.refPath).toBe(
        'alice.near/groups/dao/content/post/root'
      );
      expect(body.variables.refAuthor).toBe('alice.near');
    });
  });

  describe('getGroupThreadTree()', () => {
    it('uses the full group content path for typed refs', async () => {
      const parentPath = 'alice.near/groups/dao/content/post/root';
      const { os, fetch } = makeThreadGraph({
        repliesByParent: {
          [parentPath]: [replyRow('bob.near', 'r1', parentPath, 11, 'dao')],
        },
      });

      const tree = await os.query.groups.threadTree(
        { author: 'alice.near', groupId: 'dao', postId: 'root' },
        { depth: 1, includeQuotes: false }
      );

      expect(tree.rootPath).toBe(parentPath);
      expect(tree.replies[0].path).toBe('bob.near/groups/dao/content/post/r1');
      const body = JSON.parse(
        String(
          (fetch.mock.calls[0] as unknown as [unknown, RequestInit])[1].body
        )
      );
      expect(body.variables.parentPath).toBe(parentPath);
    });
  });

  describe('getGroupConversation()', () => {
    it('returns root, replies, and quotes together', async () => {
      const { os } = makeOs({
        data: {
          postsCurrent: [
            {
              accountId: 'alice.near',
              postId: 'root',
              value: '{}',
              blockHeight: 10,
              blockTimestamp: 20,
              groupId: 'dao',
              isGroupContent: true,
            },
          ],
          threadReplies: [
            {
              replyAuthor: 'bob.near',
              replyId: 'r1',
              value: '{"v":1}',
              blockHeight: 11,
              blockTimestamp: 21,
              groupId: 'dao',
              parentAuthor: 'alice.near',
              parentPath: 'alice.near/groups/dao/content/post/root',
              parentType: 'post',
            },
          ],
          quotes: [
            {
              quoteAuthor: 'carol.near',
              quoteId: 'q1',
              value: '{"v":1}',
              blockHeight: 12,
              blockTimestamp: 22,
              groupId: 'dao',
              refAuthor: 'alice.near',
              refPath: 'alice.near/groups/dao/content/post/root',
              refType: 'quote',
            },
          ],
        },
      });

      const conversation = await os.query.groups.conversation({
        author: 'alice.near',
        groupId: 'dao',
        postId: 'root',
      });

      expect(conversation.root?.postId).toBe('root');
      expect(conversation.replies).toHaveLength(1);
      expect(conversation.replies[0].postId).toBe('r1');
      expect(conversation.quotes).toHaveLength(1);
      expect(conversation.quotes[0].postId).toBe('q1');
    });
  });

  describe('getReactionCounts()', () => {
    it('returns total count', async () => {
      const { os } = makeOs({
        data: {
          reactionCounts: [{ reactionKind: 'like', reactionCount: 7 }],
        },
      });

      const counts = await os.query.reactions.counts('alice.near', 'post/p1');
      expect(counts).toEqual({ like: 7, total: 7 });
    });

    it('returns only total when no reactions', async () => {
      const { os } = makeOs({ data: { reactionCounts: [] } });
      expect(await os.query.reactions.counts('a.near', 'post/x')).toEqual({
        total: 0,
      });
    });
  });

  describe('getStandingWith()', () => {
    it('returns target account IDs', async () => {
      const { os } = makeOs({
        data: {
          standingsCurrent: [
            {
              accountId: 'a.near',
              targetAccount: 'bob.near',
              value: '{}',
              blockHeight: 1,
              blockTimestamp: 0,
            },
            {
              accountId: 'a.near',
              targetAccount: 'carol.near',
              value: '{}',
              blockHeight: 1,
              blockTimestamp: 0,
            },
          ],
        },
      });

      const result = await os.query.standings.outgoing('a.near');
      expect(result).toEqual(['bob.near', 'carol.near']);
    });
  });

  describe('getStanders()', () => {
    it('returns source account IDs (inbound)', async () => {
      const { os, fetch } = makeOs({
        data: {
          standingsCurrent: [
            { accountId: 'dave.near', targetAccount: 'a.near' },
            { accountId: 'eve.near', targetAccount: 'a.near' },
          ],
        },
      });

      const result = await os.query.standings.incoming('a.near');
      expect(result).toEqual(['dave.near', 'eve.near']);

      // Queries by targetAccount (inbound), not accountId
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('targetAccount: {_eq: $id}');
    });
  });

  describe('getStandingCounts()', () => {
    it('returns parsed numeric counts', async () => {
      const { os } = makeOs({
        data: {
          standingCounts: [
            {
              accountId: 'a.near',
              standingWithCount: 42,
              lastStandingBlock: 99,
            },
          ],
          standingOutCounts: [
            {
              accountId: 'a.near',
              standingWithOthersCount: 7,
              lastStandingBlock: 99,
            },
          ],
        },
      });

      const counts = await os.query.standings.counts('a.near');
      expect(counts).toEqual({ incoming: 42, outgoing: 7 });
    });

    it('returns zeros when no data', async () => {
      const { os } = makeOs({
        data: { standingCounts: [], standingOutCounts: [] },
      });
      expect(await os.query.standings.counts('ghost.near')).toEqual({
        incoming: 0,
        outgoing: 0,
      });
    });
  });

  describe('viewerStandsWith()', () => {
    it('returns true when an edge exists', async () => {
      const { os } = makeOs({
        data: { standingsCurrent: [{ accountId: 'bob.near' }] },
      });
      await expect(
        os.query.standings.viewerStandsWith('bob.near', 'alice.near')
      ).resolves.toBe(true);
    });

    it('returns false when no edge exists', async () => {
      const { os } = makeOs({ data: { standingsCurrent: [] } });
      await expect(
        os.query.standings.viewerStandsWith('bob.near', 'alice.near')
      ).resolves.toBe(false);
    });
  });

  describe('mutualCount()', () => {
    it('reads mutualStandingCount from profile_search', async () => {
      const { os } = makeOs({
        data: { profileSearch: [{ mutualStandingCount: 12 }] },
      });
      await expect(os.query.standings.mutualCount('alice.near')).resolves.toBe(
        12
      );
    });
  });

  describe('listPage()', () => {
    it('batches incoming rows and tab counts in one round-trip', async () => {
      const { os, fetch } = makeOs({
        data: {
          standingCounts: [{ standingWithCount: 5 }],
          standingOutCounts: [{ standingWithOthersCount: 3 }],
          profileSearch: [{ mutualStandingCount: 2 }],
          standingsCurrent: [
            {
              accountId: 'bob.near',
              targetAccount: 'alice.near',
              value: '{"since":1}',
              blockHeight: 1,
              blockTimestamp: 2,
            },
          ],
        },
      });

      const page = await os.query.standings.listPage({
        accountId: 'alice.near',
        direction: 'incoming',
        limit: 24,
        offset: 0,
        includeCounts: true,
      });

      expect(page.total).toBe(5);
      expect(page.counts).toEqual({ incoming: 5, outgoing: 3, mutual: 2 });
      expect(page.rows[0]?.accountId).toBe('bob.near');
      expect(fetch).toHaveBeenCalledTimes(1);
    });
  });

  describe('enrichPeers()', () => {
    it('loads profile search rows and viewer context together', async () => {
      const { os, fetch } = makeOs({
        data: {
          profileSearch: [
            {
              accountId: 'bob.near',
              name: 'Bob',
              bio: null,
              avatar: null,
              banner: null,
              standingCount: 1,
              standingWithCount: 1,
              mutualStandingCount: 0,
              endorsementsReceivedCount: 0,
              endorsementsGivenCount: 0,
              firstProfileTimestamp: 1,
              lastProfileBlock: 1,
              lastProfileTimestamp: 1,
              lastActivityBlock: 1,
            },
          ],
          viewerOutgoing: [{ targetAccount: 'bob.near' }],
          viewerIncoming: [],
          endorsementIssuers: [{ issuer: 'bob.near' }],
          endorsementTargets: [],
        },
      });

      const enrichment = await os.query.standings.enrichPeers('carol.near', [
        'bob.near',
      ]);

      expect(enrichment.profiles[0]?.name).toBe('Bob');
      expect(enrichment.viewerOutgoingPeerIds).toEqual(['bob.near']);
      expect(enrichment.viewerEndorsementIssuerIds).toEqual(['bob.near']);
      expect(enrichment.viewerEndorsementTargetIds).toEqual([]);
      expect(enrichment.profiles[0]?.reputation).toBeUndefined();
      expect(fetch).toHaveBeenCalledTimes(1);
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('StandingPeerEnrichment');
      expect(body.query).toContain('endorsementIssuers');
      expect(body.query).toContain('endorsementTargets');
      expect(body.query).toContain('reputationScores');
    });

    it('keeps a positive reputation on the peer row', async () => {
      const { os } = makeOs({
        data: {
          profileSearch: [
            {
              accountId: 'bob.near',
              name: 'Bob',
              standingCount: 1,
              standingWithCount: 0,
              mutualStandingCount: 0,
              endorsementsReceivedCount: 0,
              endorsementsGivenCount: 0,
            },
          ],
          reputationScores: [{ accountId: 'Bob.near', reputation: '12.4' }],
          viewerOutgoing: [],
          viewerIncoming: [],
          endorsementIssuers: [],
          endorsementTargets: [],
        },
      });

      const enrichment = await os.query.standings.enrichPeers('carol.near', [
        'bob.near',
      ]);
      expect(enrichment.profiles[0]?.reputation).toBe(12.4);
    });
  });

  describe('viewerLinesAmong()', () => {
    it('loads standing and endorsement edges without profile rows', async () => {
      const { os, fetch } = makeOs({
        data: {
          viewerOutgoing: [{ targetAccount: 'bob.near' }],
          viewerIncoming: [{ accountId: 'ada.near' }],
          endorsementIssuers: [{ issuer: 'ada.near' }],
          endorsementTargets: [{ target: 'bob.near' }],
        },
      });

      const lines = await os.query.standings.viewerLinesAmong('carol.near', [
        'bob.near',
        'ada.near',
        'carol.near',
      ]);

      expect(lines).toEqual({
        viewerOutgoingPeerIds: ['bob.near'],
        viewerIncomingPeerIds: ['ada.near'],
        viewerEndorsementIssuerIds: ['ada.near'],
        viewerEndorsementTargetIds: ['bob.near'],
      });
      expect(fetch).toHaveBeenCalledTimes(1);
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('StandingViewerLines');
      expect(body.query).not.toContain('profileSearch');
      expect(body.variables.peerIds).toEqual(['bob.near', 'ada.near']);
    });
  });

  describe('networkSample()', () => {
    it('batches lists and enrichment into two round-trips', async () => {
      const { os, fetch } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        if (query.includes('StandingPeerEnrichment')) {
          return {
            data: {
              profileSearch: [
                {
                  accountId: 'bob.near',
                  name: 'Bob',
                  bio: null,
                  avatar: null,
                  banner: null,
                  standingCount: 1,
                  standingWithCount: 1,
                  mutualStandingCount: 0,
                  endorsementsReceivedCount: 0,
                  endorsementsGivenCount: 0,
                  firstProfileTimestamp: 1,
                  lastProfileBlock: 1,
                  lastProfileTimestamp: 1,
                  lastActivityBlock: 1,
                },
              ],
              viewerOutgoing: [],
              viewerIncoming: [],
            },
          };
        }
        if (query.includes('StandingNetworkSample')) {
          return {
            data: {
              standingCounts: [{ standingWithCount: 4 }],
              standingOutCounts: [{ standingWithOthersCount: 3 }],
              profileSearch: [{ mutualStandingCount: 1 }],
              incomingSample: [
                {
                  accountId: 'bob.near',
                  targetAccount: 'alice.near',
                  value: '{"since":1}',
                  blockHeight: 1,
                  blockTimestamp: 9,
                },
              ],
              outgoingSample: [],
              mutualSample: [],
            },
          };
        }
        return { data: {} };
      });

      const sample = await os.query.standings.networkSample({
        accountId: 'alice.near',
        viewerAccountId: 'carol.near',
        mutualLimit: 12,
        incomingLimit: 24,
        outgoingLimit: 24,
      });

      expect(sample.counts).toEqual({ incoming: 4, outgoing: 3, mutual: 1 });
      expect(sample.incoming[0]?.accountId).toBe('bob.near');
      expect(sample.peers[0]?.name).toBe('Bob');
      expect(sample.viewerKnown).toEqual({
        mutual: [],
        incoming: [],
        outgoing: [],
      });
      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('fetches viewer-known intersections when opted in', async () => {
      const { os, fetch } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        if (query.includes('StandingViewerOutIds')) {
          return {
            data: { standingsCurrent: [{ targetAccount: 'dave.near' }] },
          };
        }
        if (query.includes('StandingViewerKnown')) {
          return {
            data: {
              knownIncoming: [
                {
                  accountId: 'dave.near',
                  targetAccount: 'alice.near',
                  value: '{"since":2}',
                  blockHeight: 5,
                  blockTimestamp: 50,
                },
              ],
              knownOutgoing: [],
              knownMutual: [],
            },
          };
        }
        if (query.includes('StandingPeerEnrichment')) {
          return {
            data: {
              profileSearch: [],
              viewerOutgoing: [],
              viewerIncoming: [],
            },
          };
        }
        if (query.includes('StandingNetworkSample')) {
          return {
            data: {
              standingCounts: [{ standingWithCount: 4 }],
              standingOutCounts: [{ standingWithOthersCount: 3 }],
              profileSearch: [{ mutualStandingCount: 1 }],
              incomingSample: [],
              outgoingSample: [],
              mutualSample: [],
            },
          };
        }
        return { data: {} };
      });

      const sample = await os.query.standings.networkSample({
        accountId: 'alice.near',
        viewerAccountId: 'carol.near',
        includeViewerKnown: true,
      });

      // sample ∥ viewer-out ids, then the intersection, then enrichment.
      expect(fetch).toHaveBeenCalledTimes(4);
      const knownCall = JSON.parse(fetch.mock.calls[2][1].body);
      expect(String(knownCall.query)).toContain('StandingViewerKnown');
      expect(knownCall.variables.viewerOut).toEqual(['dave.near']);
      expect(sample.viewerKnown.incoming[0]?.accountId).toBe('dave.near');
      expect(sample.viewerKnown.incoming[0]?.since).toBe(2);
    });

    it('boosts endorsed accounts already in the sample with no extra fetch', async () => {
      const { os, fetch } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        if (query.includes('StandingSubjectEndorsements')) {
          return {
            data: { endorsementsCurrent: [{ target: 'bob.near' }] },
          };
        }
        if (query.includes('StandingPeerEnrichment')) {
          return {
            data: { profileSearch: [], viewerOutgoing: [], viewerIncoming: [] },
          };
        }
        if (query.includes('StandingNetworkSample')) {
          return {
            data: {
              standingCounts: [{ standingWithCount: 1 }],
              standingOutCounts: [{ standingWithOthersCount: 0 }],
              profileSearch: [{ mutualStandingCount: 0 }],
              incomingSample: [
                {
                  accountId: 'bob.near',
                  targetAccount: 'alice.near',
                  value: '{"since":1}',
                  blockHeight: 1,
                  blockTimestamp: 9,
                },
              ],
              outgoingSample: [],
              mutualSample: [],
            },
          };
        }
        return { data: {} };
      });

      const sample = await os.query.standings.networkSample({
        accountId: 'alice.near',
        includeSubjectEndorsed: true,
      });

      // sample ∥ endorsements, then enrichment — the intersection never
      // fires because every endorsed account is already in the sample.
      expect(fetch).toHaveBeenCalledTimes(3);
      for (const call of fetch.mock.calls) {
        const query = String(JSON.parse(call[1].body).query);
        expect(query).not.toContain('StandingSubjectEndorsed(');
      }
      expect(sample.subjectEndorsedIds).toEqual(['bob.near']);
      expect(sample.subjectEndorsed).toEqual({
        mutual: [],
        incoming: [],
        outgoing: [],
      });
    });

    it('fetches endorsed connections missing from the sample', async () => {
      const { os, fetch } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        if (query.includes('StandingSubjectEndorsements')) {
          return {
            data: {
              endorsementsCurrent: [
                { target: 'bob.near' },
                { target: 'eve.near' },
                { target: 'ghost.near' },
              ],
            },
          };
        }
        if (query.includes('StandingSubjectEndorsed')) {
          return {
            data: {
              endorsedIncoming: [],
              endorsedOutgoing: [
                {
                  accountId: 'alice.near',
                  targetAccount: 'eve.near',
                  value: '{"since":3}',
                  blockHeight: 7,
                  blockTimestamp: 70,
                },
              ],
              endorsedMutual: [],
            },
          };
        }
        if (query.includes('StandingPeerEnrichment')) {
          return {
            data: { profileSearch: [], viewerOutgoing: [], viewerIncoming: [] },
          };
        }
        if (query.includes('StandingNetworkSample')) {
          return {
            data: {
              standingCounts: [{ standingWithCount: 1 }],
              standingOutCounts: [{ standingWithOthersCount: 1 }],
              profileSearch: [{ mutualStandingCount: 0 }],
              incomingSample: [
                {
                  accountId: 'bob.near',
                  targetAccount: 'alice.near',
                  value: '{"since":1}',
                  blockHeight: 1,
                  blockTimestamp: 9,
                },
              ],
              outgoingSample: [],
              mutualSample: [],
            },
          };
        }
        return { data: {} };
      });

      const sample = await os.query.standings.networkSample({
        accountId: 'alice.near',
        includeSubjectEndorsed: true,
      });

      // sample ∥ endorsements, then the intersection, then enrichment.
      expect(fetch).toHaveBeenCalledTimes(4);
      const intersectCall = JSON.parse(fetch.mock.calls[2][1].body);
      expect(String(intersectCall.query)).toContain('StandingSubjectEndorsed');
      // Only the missing ids are probed — bob.near boosts in place.
      expect(intersectCall.variables.endorsed).toEqual([
        'eve.near',
        'ghost.near',
      ]);
      expect(sample.subjectEndorsed.outgoing[0]?.targetAccount).toBe(
        'eve.near'
      );
      // ghost.near is endorsed but not connected — excluded from the set.
      expect(sample.subjectEndorsedIds).toEqual(['bob.near', 'eve.near']);
    });

    it('skips viewer-known fetch for self-views and logged-out viewers', async () => {
      const { os, fetch } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        if (query.includes('StandingPeerEnrichment')) {
          return {
            data: { profileSearch: [], viewerOutgoing: [], viewerIncoming: [] },
          };
        }
        return {
          data: {
            standingCounts: [{ standingWithCount: 0 }],
            standingOutCounts: [{ standingWithOthersCount: 0 }],
            profileSearch: [{ mutualStandingCount: 0 }],
            incomingSample: [],
            outgoingSample: [],
            mutualSample: [],
          },
        };
      });

      const selfView = await os.query.standings.networkSample({
        accountId: 'alice.near',
        viewerAccountId: 'alice.near',
        includeViewerKnown: true,
      });
      expect(selfView.viewerKnown.incoming).toEqual([]);

      const anonView = await os.query.standings.networkSample({
        accountId: 'alice.near',
        viewerAccountId: null,
        includeViewerKnown: true,
      });
      expect(anonView.viewerKnown.incoming).toEqual([]);

      // Only the sample query ran (enrichment short-circuits on empty
      // peers) — the viewer-known queries never fire.
      expect(fetch).toHaveBeenCalledTimes(2);
      for (const call of fetch.mock.calls) {
        const query = String(JSON.parse(call[1].body).query);
        expect(query).toContain('StandingNetworkSample');
        expect(query).not.toContain('StandingViewer');
      }
    });
  });

  describe('paginated standing lists', () => {
    it('incomingDetailed passes limit and offset', async () => {
      const { os, fetch } = makeOs({
        data: {
          standingsCurrent: [
            {
              accountId: 'bob.near',
              targetAccount: 'alice.near',
              value: '{"since":1}',
              blockHeight: 1,
              blockTimestamp: 2,
            },
          ],
        },
      });
      await os.query.standings.incomingDetailed('alice.near', {
        limit: 24,
        offset: 48,
      });
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.variables).toMatchObject({
        id: 'alice.near',
        limit: 24,
        offset: 48,
      });
      expect(body.query).toContain('offset: $offset');
    });

    it('incomingFilteredPage uses standingsCurrentAggregate for total', async () => {
      const { os, fetch } = makeOs({
        data: {
          standingsCurrent: [],
          standingsCurrentAggregate: { aggregate: { count: 3 } },
        },
      });
      const page = await os.query.standings.incomingFilteredPage(
        'alice.near',
        ['bob.near'],
        { limit: 10, offset: 0 }
      );
      expect(page.total).toBe(3);
      expect(fetch).toHaveBeenCalledTimes(2);
    });
  });

  describe('endorsements query', () => {
    it('counts reads profile_search endorsement fields', async () => {
      const { os } = makeOs({
        data: {
          profileSearch: [
            { endorsementsReceivedCount: 4, endorsementsGivenCount: 7 },
          ],
        },
      });
      await expect(os.query.endorsements.counts('alice.near')).resolves.toEqual(
        { received: 4, given: 7 }
      );
    });

    it('receivedFromIssuer filters issuer and target', async () => {
      const { os, fetch } = makeOs({
        data: {
          endorsementsCurrent: [
            {
              issuer: 'bob.near',
              target: 'alice.near',
              value: '{"v":1,"since":1,"topic":"rust"}',
              blockHeight: 1,
              blockTimestamp: 2,
              operation: 'set',
            },
          ],
        },
      });
      const rows = await os.query.endorsements.receivedFromIssuer(
        'bob.near',
        'alice.near'
      );
      expect(rows).toHaveLength(1);
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.variables).toMatchObject({
        issuer: 'bob.near',
        target: 'alice.near',
      });
    });

    it('targetsAmong returns unique endorsed targets', async () => {
      const { os, fetch } = makeOs({
        data: {
          endorsementsCurrent: [
            { target: 'alice.near' },
            { target: 'carol.near' },
            { target: 'alice.near' },
          ],
        },
      });
      await expect(
        os.query.endorsements.targetsAmong('bob.near', [
          'alice.near',
          'carol.near',
        ])
      ).resolves.toEqual(['alice.near', 'carol.near']);
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('EndorsementTargetsAmong');
    });

    it('preview batches counts and both lists in one round-trip', async () => {
      const { os, fetch } = makeOs({
        data: {
          profileSearch: [
            { endorsementsReceivedCount: 2, endorsementsGivenCount: 3 },
          ],
          received: [
            {
              issuer: 'bob.near',
              target: 'alice.near',
              value: '{"v":1,"since":1}',
              blockHeight: 1,
              blockTimestamp: 2,
              operation: 'set',
            },
          ],
          given: [],
        },
      });

      const preview = await os.query.endorsements.preview({
        accountId: 'alice.near',
        limit: 24,
      });

      expect(preview.counts).toEqual({ received: 2, given: 3 });
      expect(preview.received).toHaveLength(1);
      expect(fetch).toHaveBeenCalledTimes(1);
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('EndorsementPreview');
    });

    it('previewBundle adds one profile search batch', async () => {
      const { os, fetch } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        if (query.includes('EndorsementPreview')) {
          return {
            data: {
              profileSearch: [
                { endorsementsReceivedCount: 1, endorsementsGivenCount: 0 },
              ],
              received: [
                {
                  issuer: 'bob.near',
                  target: 'alice.near',
                  value: '{"v":1,"since":1}',
                  blockHeight: 1,
                  blockTimestamp: 2,
                  operation: 'set',
                },
              ],
              given: [],
            },
          };
        }
        if (query.includes('ProfileStatsBatch')) {
          return {
            data: {
              profileSearch: [
                {
                  accountId: 'bob.near',
                  name: 'Bob',
                  bio: null,
                  avatar: null,
                  banner: null,
                  standingCount: 0,
                  standingWithCount: 0,
                  mutualStandingCount: 0,
                  endorsementsReceivedCount: 0,
                  endorsementsGivenCount: 0,
                  firstProfileTimestamp: 1,
                  lastProfileBlock: 1,
                  lastProfileTimestamp: 1,
                  lastActivityBlock: 1,
                },
              ],
            },
          };
        }
        return { data: {} };
      });

      const bundle = await os.query.endorsements.previewBundle({
        accountId: 'alice.near',
        limit: 24,
      });

      expect(bundle.profiles[0]?.name).toBe('Bob');
      expect(fetch).toHaveBeenCalledTimes(2);
    });
  });

  describe('graph edges', () => {
    it('queries outgoing graph edges with typed filters', async () => {
      const { os, fetch } = makeOs({
        data: {
          edgesCurrent: [
            {
              edgeId: 'alice.near/reaction/bob.near/like/post/p1',
              sourceAccount: 'alice.near',
              targetAccount: 'bob.near',
              targetType: 'content',
              targetPath: 'post/p1',
              edgeType: 'reaction',
              edgeKind: 'like',
              source: 'alice.near',
              target: 'bob.near',
              value: '{"v":1,"type":"like"}',
              blockHeight: 10,
              blockTimestamp: 100,
              operation: 'set',
              groupId: null,
            },
          ],
        },
      });

      const rows = await os.query.graph.outgoing('alice.near', {
        edgeType: 'reaction',
        edgeKind: 'like',
      });

      expect(rows[0].targetPath).toBe('post/p1');
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('edgesCurrent');
      expect(body.query).toContain('sourceAccount: {_eq: $sourceAccount}');
      expect(body.query).toContain('edgeKind: {_eq: $edgeKind}');
      expect(body.variables).toMatchObject({
        sourceAccount: 'alice.near',
        edgeType: 'reaction',
        edgeKind: 'like',
        limit: 100,
        offset: 0,
      });
    });

    it('queries content graph edges', async () => {
      const { os, fetch } = makeOs({ data: { edgesCurrent: [] } });

      await os.query.graph.forContent('bob.near', 'post/p1', {
        edgeType: 'reaction',
      });

      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.variables).toMatchObject({
        targetAccount: 'bob.near',
        targetPath: 'post/p1',
        targetType: 'content',
        edgeType: 'reaction',
      });
    });

    it('queries graph edge counts with kind-aware grouping', async () => {
      const { os, fetch } = makeOs({
        data: {
          edgeCounts: [
            {
              accountId: 'bob.near',
              targetType: 'content',
              edgeType: 'reaction',
              edgeKind: 'like',
              inboundCount: 3,
              lastBlock: 42,
            },
          ],
        },
      });

      const rows = await os.query.graph.counts('bob.near', {
        edgeType: 'reaction',
        edgeKind: 'like',
      });

      expect(rows[0]).toMatchObject({
        edgeType: 'reaction',
        edgeKind: 'like',
        inboundCount: 3,
      });
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('edgeCounts');
      expect(body.query).toContain('edgeKind: {_eq: $edgeKind}');
    });
  });

  // ── Hashtags ───────────────────────────────────────────────────────────

  describe('getPostsByHashtag()', () => {
    it('queries postHashtags by tag, newest first', async () => {
      const { os, fetch } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        if (query.includes('postHashtags')) {
          return {
            data: {
              postHashtags: [
                {
                  accountId: 'alice.near',
                  postId: 'p1',
                  hashtag: 'onchain',
                  blockHeight: 100,
                  blockTimestamp: 1,
                  groupId: null,
                },
                {
                  accountId: 'bob.near',
                  postId: 'p2',
                  hashtag: 'onchain',
                  blockHeight: 99,
                  blockTimestamp: 2,
                  groupId: null,
                },
              ],
            },
          };
        }
        return {
          data: {
            postsFeed: [
              {
                accountId: 'alice.near',
                postId: 'p1',
                value: '{"v":1,"text":"one"}',
                blockHeight: 100,
                blockTimestamp: 1,
              },
              {
                accountId: 'bob.near',
                postId: 'p2',
                value: '{"v":1,"text":"two"}',
                blockHeight: 99,
                blockTimestamp: 2,
              },
            ],
          },
        };
      });

      const page = await os.query.feed.byHashtag('#onchain', { limit: 10 });
      expect(page.items).toHaveLength(2);
      expect(page.items[0].accountId).toBe('alice.near');
      expect(page.items[0].postId).toBe('p1');
      expect(page.items[0].value).toContain('one');

      const tagBody = JSON.parse(fetch.mock.calls[0][1].body);
      expect(tagBody.variables.tag).toBe('onchain'); // stripped #
      expect(tagBody.query).toContain('blockHeight: DESC');
      expect(fetch.mock.calls).toHaveLength(2);
      const hydrateBody = JSON.parse(fetch.mock.calls[1][1].body);
      expect(hydrateBody.query).toContain('postsFeed');
    });

    it('returns composite keyset when page is full', async () => {
      const rows = Array.from({ length: 5 }, (_, i) => ({
        accountId: 'a.near',
        postId: `p${i}`,
        hashtag: 'gm',
        blockHeight: 100 - i,
        blockTimestamp: 0,
        groupId: null,
        contentPath: `a.near/post/p${i}`,
      }));
      const { os } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        if (query.includes('postHashtags')) {
          return { data: { postHashtags: rows } };
        }
        return {
          data: {
            postsFeed: rows.map((row) => ({
              ...row,
              value: '{"v":1,"text":"x"}',
            })),
          },
        };
      });

      const page = await os.query.feed.byHashtag('gm', { limit: 5 });
      expect(page.nextOffset).toBeUndefined();
      expect(page.nextBeforeBlockHeight).toBe(96);
      expect(page.nextBeforeEventKey).toBe('a.near/post/p4');
      expect(page.items).toHaveLength(5);
    });

    it('returns no nextOffset on last page', async () => {
      const { os } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        if (query.includes('postHashtags')) {
          return {
            data: {
              postHashtags: [
                {
                  accountId: 'a.near',
                  postId: 'p1',
                  hashtag: 'gm',
                  blockHeight: 1,
                  blockTimestamp: 0,
                  groupId: null,
                },
              ],
            },
          };
        }
        return {
          data: {
            postsFeed: [
              {
                accountId: 'a.near',
                postId: 'p1',
                value: '{"v":1,"text":"gm"}',
                blockHeight: 1,
                blockTimestamp: 0,
              },
            ],
          },
        };
      });

      const page = await os.query.feed.byHashtag('gm', { limit: 20 });
      expect(page.nextOffset).toBeUndefined();
      expect(page.items[0]?.value).toContain('gm');
    });
  });

  describe('saves.list keyset', () => {
    it('orders by height+path and passes composite keyset variables', async () => {
      const { os, fetch } = makeOsWithGraph(() => ({
        data: {
          savesCurrent: [
            {
              accountId: 'alice.near',
              contentPath: 'bob.near/post/1',
              value: '',
              blockHeight: 10,
              blockTimestamp: 0,
              operation: 'set',
            },
          ],
        },
      }));

      await os.query.saves.list('alice.near', {
        limit: 5,
        beforeBlockHeight: 20,
        beforeContentPath: 'carol.near/post/2',
      });

      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('contentPath: DESC');
      expect(body.query).toContain('$beforePostKey');
      expect(body.variables.beforeBlockHeight).toBe(20);
      expect(body.variables.beforePostKey).toBe('carol.near/post/2');
      expect(body.variables.offset).toBe(0);
    });
  });

  describe('getTrendingHashtags()', () => {
    it('returns hashtags ordered by postCount', async () => {
      const { os, fetch } = makeOs({
        data: {
          hashtagCounts: [
            { hashtag: 'onchain', postCount: 42, lastBlock: 100 },
            { hashtag: 'gm', postCount: 10, lastBlock: 99 },
          ],
        },
      });

      const tags = await os.query.hashtags.trending({ limit: 10 });
      expect(tags).toHaveLength(2);
      expect(tags[0].hashtag).toBe('onchain');
      expect(tags[0].postCount).toBe(42);

      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('postCount: DESC');
      expect(body.query).not.toContain('lastBlock: DESC');
    });

    it('orders by lastBlock when sort is recent', async () => {
      const { os, fetch } = makeOs({ data: { hashtagCounts: [] } });
      await os.query.hashtags.trending({ limit: 6, sort: 'recent' });
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('lastBlock: DESC');
      expect(body.query).toContain('postCount: DESC');
    });

    it('recentMentions reads postHashtags by real timestamp', async () => {
      const { os, fetch } = makeOs({
        data: {
          postHashtags: [
            { hashtag: 'near', blockHeight: 30, blockTimestamp: 300 },
            { hashtag: 'near', blockHeight: 20, blockTimestamp: 200 },
            { hashtag: 'gm', blockHeight: 10, blockTimestamp: 100 },
          ],
        },
      });
      expect(await os.query.hashtags.recentMentions({ limit: 2 })).toEqual([
        { hashtag: 'near', postCount: 0, lastBlock: 30, lastTimestamp: 300 },
        { hashtag: 'gm', postCount: 0, lastBlock: 10, lastTimestamp: 100 },
      ]);
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('postHashtags');
      expect(body.query).toContain('blockTimestamp: DESC');
    });

    it('recentMentions returns empty when the junction query is denied', async () => {
      const { os } = makeOs({
        data: null,
        errors: [{ message: "field 'postHashtags' not found" }],
      });
      expect(await os.query.hashtags.recentMentions({ limit: 2 })).toEqual([]);
    });

    it('returns empty array when no hashtags', async () => {
      const { os } = makeOs({ data: { hashtagCounts: [] } });
      expect(await os.query.hashtags.trending()).toEqual([]);
    });
  });

  describe('getTrendingTickers()', () => {
    it('orders by lastBlock when sort is recent', async () => {
      const { os, fetch } = makeOs({ data: { tickerCounts: [] } });
      await os.query.tickers.trending({ limit: 6, sort: 'recent' });
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('lastBlock: DESC');
    });

    it('recentMentions reads postTickers by real timestamp', async () => {
      const { os, fetch } = makeOs({
        data: {
          postTickers: [
            { ticker: 'social', blockHeight: 9, blockTimestamp: 90 },
          ],
        },
      });
      expect(await os.query.tickers.recentMentions({ limit: 1 })).toEqual([
        { ticker: 'social', postCount: 0, lastBlock: 9, lastTimestamp: 90 },
      ]);
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('postTickers');
    });
  });

  describe('getTrendingPlaces()', () => {
    it('orders by lastBlock when sort is recent', async () => {
      const { os, fetch } = makeOs({ data: { placeCounts: [] } });
      await os.query.places.trending({ limit: 6, sort: 'recent' });
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('lastBlock: DESC');
    });

    it('recentMentions reads postPlaces by real timestamp', async () => {
      const { os, fetch } = makeOs({
        data: {
          postPlaces: [{ place: 'lisbon', blockHeight: 5, blockTimestamp: 50 }],
        },
      });
      expect(await os.query.places.recentMentions({ limit: 1 })).toEqual([
        { place: 'lisbon', postCount: 0, lastBlock: 5, lastTimestamp: 50 },
      ]);
      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.query).toContain('postPlaces');
    });
  });

  describe('searchHashtags()', () => {
    it('searches by prefix with _like', async () => {
      const { os, fetch } = makeOs({
        data: {
          hashtagCounts: [
            { hashtag: 'onchain', postCount: 42, lastBlock: 100 },
            { hashtag: 'onsocial', postCount: 5, lastBlock: 90 },
          ],
        },
      });

      const results = await os.query.hashtags.search('#on', { limit: 5 });
      expect(results).toHaveLength(2);

      const body = JSON.parse(fetch.mock.calls[0][1].body);
      expect(body.variables.prefix).toBe('on%'); // stripped # + appended %
      expect(body.query).toContain('_like: $prefix');
    });
  });

  describe('graphql() error surfacing', () => {
    it('throws GraphQLValidationError when errors present and data is null', async () => {
      const { os } = makeOs({
        data: null,
        errors: [
          {
            message: "field 'channel' not found in type: 'PostsCurrent'",
            extensions: { code: 'validation-failed' },
          },
        ],
      });

      await expect(
        os.query.graphql({ query: '{ postsCurrent { channel } }' })
      ).rejects.toThrow(/field 'channel' not found/);
    });

    it('does not throw when partial data is returned alongside errors', async () => {
      const { os } = makeOs({
        data: { postsCurrent: [] },
        errors: [{ message: 'partial nullability warning' }],
      });

      const res = await os.query.graphql({
        query: '{ postsCurrent { postId } }',
      });
      expect(res.errors).toHaveLength(1);
      expect(res.data).toEqual({ postsCurrent: [] });
    });
  });

  describe('storage.*', () => {
    const sampleEvent = {
      operation: 'storage_tip',
      actorId: 'a.near',
      targetId: 'b.near',
      amount: '1000',
      blockHeight: 1,
      blockTimestamp: 2,
      groupId: null,
      poolId: null,
      reason: null,
    };

    it('tipsSent filters by operation=tip and actorId, returning rows', async () => {
      const { os, fetch } = makeOs({
        data: { storageUpdates: [sampleEvent] },
      });
      const rows = await os.query.storage.tipsSent('a.near', { limit: 10 });
      expect(rows).toEqual([sampleEvent]);

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({ id: 'a.near', limit: 10 });
      expect(body.query).toMatch(/operation: \{_eq: "storage_tip"\}/);
      expect(body.query).toMatch(/actorId: \{_eq: \$id\}/);
    });

    it('tipsReceived filters by targetId', async () => {
      const { os, fetch } = makeOs({
        data: { storageUpdates: [sampleEvent] },
      });
      const rows = await os.query.storage.tipsReceived('b.near');
      expect(rows).toEqual([sampleEvent]);

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({ id: 'b.near', limit: 50 });
      expect(body.query).toMatch(/targetId: \{_eq: \$id\}/);
    });

    it('sharesGranted keeps accepts and pre-upgrade grants, and pages past newer offers', async () => {
      const offers = Array.from({ length: 3 }, (_, index) => ({
        operation: 'share_storage',
        author: 'sponsor.near',
        targetId: `offer-${index}.near`,
        poolId: '',
        maxBytes: '1000',
        extraData: JSON.stringify({ status: 'offered' }),
        blockHeight: 50 - index,
      }));
      const accept = {
        operation: 'accept_shared_storage',
        author: 'bob.near',
        targetId: '',
        poolId: 'sponsor.near',
        maxBytes: '4096',
        extraData: '{}',
        blockHeight: 40,
      };
      const legacy = {
        operation: 'share_storage',
        author: 'sponsor.near',
        targetId: 'cara.near',
        poolId: '',
        maxBytes: '2048',
        extraData: '{}',
        blockHeight: 10,
      };
      const { os, fetch } = makeOsWithGraph((body) => {
        const variables = (body.variables ?? {}) as { op?: string };
        if (variables.op === 'accept_shared_storage') {
          return { data: { storageUpdates: [accept] } };
        }
        return { data: { storageUpdates: [...offers, legacy] } };
      });
      const rows = await os.query.storage.sharesGranted('sponsor.near', {
        limit: 2,
      });
      expect(rows).toEqual([
        { targetId: 'bob.near', maxBytes: '4096', blockHeight: 40 },
        { targetId: 'cara.near', maxBytes: '2048', blockHeight: 10 },
      ]);
      expect(fetch.mock.calls.length).toBeGreaterThan(0);
    });

    it('groupSponsorQuotasGranted filters by group and operation', async () => {
      const quotaEvent = {
        memberId: 'bob.near',
        quotaBytes: '4096',
        dailyLimit: '0',
        previouslyEnabled: false,
        extraData: '{"enabled":"true"}',
        blockHeight: 9,
      };
      const { os, fetch } = makeOs({
        data: { groupUpdates: [quotaEvent] },
      });
      const rows = await os.query.storage.groupSponsorQuotasGranted(
        'cool-cats',
        {
          limit: 40,
        }
      );
      expect(rows).toEqual([quotaEvent]);

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({ groupId: 'cool-cats', limit: 40 });
      expect(body.query).toMatch(
        /operation: \{_eq: "group_sponsor_quota_set"\}/
      );
      expect(body.query).toMatch(/groupId: \{_eq: \$groupId\}/);
    });

    it('groupSponsorDefaults filters by group and operation', async () => {
      const defaultEvent = {
        quotaBytes: '2048',
        dailyLimit: '0',
        previouslyEnabled: false,
        extraData: '{"enabled":"true"}',
        blockHeight: 3,
      };
      const { os, fetch } = makeOs({
        data: { groupUpdates: [defaultEvent] },
      });
      const rows = await os.query.storage.groupSponsorDefaults('cool-cats');
      expect(rows).toEqual([defaultEvent]);

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({ groupId: 'cool-cats', limit: 20 });
      expect(body.query).toMatch(
        /operation: \{_eq: "group_sponsor_default_set"\}/
      );
    });

    it('groupSponsorSpends filters by group and operation', async () => {
      const spendEvent = {
        payer: 'bob.near',
        bytes: '128',
        remainingAllowance: '3968',
        blockHeight: 11,
      };
      const { os, fetch } = makeOs({
        data: { storageUpdates: [spendEvent] },
      });
      const rows = await os.query.storage.groupSponsorSpends('cool-cats', {
        limit: 50,
      });
      expect(rows).toEqual([spendEvent]);

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({ groupId: 'cool-cats', limit: 50 });
      expect(body.query).toMatch(/operation: \{_eq: "group_sponsor_spend"\}/);
      expect(body.query).toMatch(/groupId: \{_eq: \$groupId\}/);
    });

    it('history queries actor OR target', async () => {
      const { os, fetch } = makeOs({
        data: { storageUpdates: [sampleEvent] },
      });
      await os.query.storage.history('a.near');

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toMatch(/_or:/);
      expect(body.query).toMatch(/actorId: \{_eq: \$id\}/);
      expect(body.query).toMatch(/targetId: \{_eq: \$id\}/);
    });

    it('byOperation filters by arbitrary operation string', async () => {
      const { os, fetch } = makeOs({
        data: { storageUpdates: [{ ...sampleEvent, operation: 'withdraw' }] },
      });
      const rows = await os.query.storage.byOperation('withdraw', { limit: 5 });
      expect(rows[0].operation).toBe('withdraw');

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({ op: 'withdraw', limit: 5 });
    });

    it('returns [] when the indexer has no matching rows', async () => {
      const { os } = makeOs({ data: { storageUpdates: [] } });
      expect(await os.query.storage.tipsSent('nobody.near')).toEqual([]);
    });
  });

  describe('permissions.*', () => {
    const sampleEvent = {
      operation: 'grant',
      author: 'a.near',
      targetId: 'b.near',
      path: 'a.near/profile/',
      level: 1,
      deleted: false,
      blockHeight: 1,
      blockTimestamp: 2,
    };

    it('grantsBy filters by author and grant operations', async () => {
      const { os, fetch } = makeOs({
        data: { permissionUpdates: [sampleEvent] },
      });
      const rows = await os.query.permissions.grantsBy('a.near', { limit: 10 });
      expect(rows).toEqual([sampleEvent]);

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({
        id: 'a.near',
        ops: ['grant', 'grant_key', 'key_grant'],
        limit: 10,
      });
      expect(body.query).toMatch(/author: \{_eq: \$id\}/);
      expect(body.query).toMatch(/operation: \{_in: \$ops\}/);
    });

    it('grantsTo filters by targetId with account-grant ops only', async () => {
      const { os, fetch } = makeOs({
        data: { permissionUpdates: [sampleEvent] },
      });
      await os.query.permissions.grantsTo('b.near');

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({
        id: 'b.near',
        ops: ['grant'],
        limit: 50,
      });
      expect(body.query).toMatch(/targetId: \{_eq: \$id\}/);
    });

    it('forPath filters by exact path', async () => {
      const { os, fetch } = makeOs({
        data: { permissionUpdates: [sampleEvent] },
      });
      await os.query.permissions.forPath('a.near/profile/', { limit: 25 });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({
        path: 'a.near/profile/',
        limit: 25,
      });
      expect(body.query).toMatch(/path: \{_eq: \$path\}/);
    });

    it('history queries author OR target', async () => {
      const { os, fetch } = makeOs({
        data: { permissionUpdates: [sampleEvent] },
      });
      await os.query.permissions.history('a.near');

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toMatch(/_or:/);
      expect(body.query).toMatch(/author: \{_eq: \$id\}/);
      expect(body.query).toMatch(/targetId: \{_eq: \$id\}/);
    });

    it('keyGrantsBy filters by author with key-grant ops only', async () => {
      const { os, fetch } = makeOs({
        data: {
          permissionUpdates: [{ ...sampleEvent, operation: 'grant_key' }],
        },
      });
      await os.query.permissions.keyGrantsBy('a.near', { limit: 5 });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({
        id: 'a.near',
        ops: ['grant_key', 'key_grant'],
        limit: 5,
      });
    });

    it('returns [] when the indexer has no matching rows', async () => {
      const { os } = makeOs({ data: { permissionUpdates: [] } });
      expect(await os.query.permissions.grantsBy('nobody.near')).toEqual([]);
    });

    it('grantsByDelegate queries permissionsCurrent with a decimal $nowNs string', async () => {
      const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(1_700_000_000_000);
      const current = {
        owner: 'a.near',
        grantee: 'b.near',
        path: 'a.near/post/',
        level: 2,
        expiresAt: '0',
        deleted: false,
        blockHeight: 9,
        blockTimestamp: 10,
      };
      const { os, fetch } = makeOs({
        data: { permissionsCurrent: [current] },
      });
      const rows = await os.query.permissions.grantsByDelegate('b.near', {
        limit: 10,
      });
      expect(rows).toEqual([current]);

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      const expectedNowNs = (BigInt(1_700_000_000_000) * 1_000_000n).toString();
      expect(expectedNowNs).toBe('1700000000000000000');
      expect(body.variables).toEqual({
        grantee: 'b.near',
        nowNs: expectedNowNs,
        limit: 10,
      });
      expect(typeof body.variables.nowNs).toBe('string');
      expect(body.query).toMatch(/\$nowNs: numeric!/);
      expect(body.query).toMatch(/permissionsCurrent\(/);
      expect(body.query).toMatch(/grantee: \{_eq: \$grantee\}/);
      expect(body.query).toMatch(
        /orderBy: \[\{blockHeight: DESC\}, \{owner: ASC\}, \{path: ASC\}\]/
      );
      expect(body.query).not.toMatch(/byteCap|bytesUsed|byte_cap|bytes_used/);
      nowSpy.mockRestore();
    });

    it('grantsByDelegate returns [] when permissionsCurrent is missing from the schema', async () => {
      const { os, fetch } = makeOsWithGraph(() => ({
        errors: [
          {
            message:
              "field 'permissionsCurrent' not found in type: 'query_root'",
          },
        ],
        data: null,
      }));
      await expect(
        os.query.permissions.grantsByDelegate('b.near')
      ).resolves.toEqual([]);
      expect(fetch).toHaveBeenCalledTimes(1);
      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toMatch(/permissionsCurrent/);
      expect(body.query).not.toMatch(/permissionUpdates/);
    });

    it('grantsByDelegate rethrows unrelated GraphQL errors', async () => {
      const { os } = makeOsWithGraph(() => ({
        errors: [
          { message: 'permission denied for table permissions_current' },
        ],
        data: null,
      }));
      await expect(
        os.query.permissions.grantsByDelegate('b.near')
      ).rejects.toThrow(/permission denied for table permissions_current/);
    });
  });

  describe('governance.*', () => {
    const sampleProposal = {
      operation: 'proposal_created',
      author: 'a.near',
      groupId: 'dao',
      blockHeight: 10,
      blockTimestamp: 100,
      proposalId: 'dao_1_1_a.near_1',
      proposalType: 'custom_proposal',
      status: 'active',
      sequenceNumber: 1,
      title: 'Test',
      description: '',
      autoVote: true,
      createdAt: 100,
      expiresAt: 200,
      lockedMemberCount: 4,
      lockedDeposit: '50000',
      voter: null,
      approve: null,
      yesVotes: null,
      noVotes: null,
      totalVotes: null,
      shouldExecute: null,
      shouldReject: null,
      votedAt: null,
      memberId: null,
      role: null,
      level: null,
      path: null,
      value: null,
      extraData: null,
    };

    it('proposals filters by group + proposal_created op', async () => {
      const { os, fetch } = makeOs({
        data: { groupUpdates: [sampleProposal] },
      });
      const rows = await os.query.governance.proposals('dao', { limit: 10 });
      expect(rows).toEqual([sampleProposal]);

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({
        groupId: 'dao',
        ops: ['proposal_created'],
        limit: 10,
        offset: 0,
      });
      expect(body.query).toMatch(/groupId: \{_eq: \$groupId\}/);
      expect(body.query).toMatch(/operation: \{_in: \$ops\}/);
      expect(body.query).not.toMatch(/proposalType:/);
    });

    it('proposals adds proposalType filter when provided', async () => {
      const { os, fetch } = makeOs({ data: { groupUpdates: [] } });
      await os.query.governance.proposals('dao', {
        proposalType: 'custom_proposal',
      });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({
        proposalType: 'custom_proposal',
      });
      expect(body.query).toMatch(/proposalType: \{_eq: \$proposalType\}/);
    });

    it('proposal returns the full timeline ordered ASC', async () => {
      const { os, fetch } = makeOs({
        data: { groupUpdates: [sampleProposal] },
      });
      await os.query.governance.proposal('dao', 'dao_1_1_a.near_1');

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({
        groupId: 'dao',
        proposalId: 'dao_1_1_a.near_1',
        limit: 200,
      });
      expect(body.query).toMatch(/orderBy: \[\{blockHeight: ASC\}\]/);
      expect(body.query).toMatch(/proposalId: \{_eq: \$proposalId\}/);
    });

    it('proposalsBy filters by author and optional groupId', async () => {
      const { os, fetch } = makeOs({ data: { groupUpdates: [] } });
      await os.query.governance.proposalsBy('a.near', { groupId: 'dao' });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({
        author: 'a.near',
        ops: ['proposal_created'],
        limit: 50,
        groupId: 'dao',
      });
      expect(body.query).toMatch(/groupId: \{_eq: \$groupId\}/);
    });

    it('recentProposals lists newest proposal_created across groups', async () => {
      const { os, fetch } = makeOs({
        data: { groupUpdates: [sampleProposal] },
      });
      const rows = await os.query.governance.recentProposals({ limit: 6 });
      expect(rows).toEqual([sampleProposal]);

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({
        ops: ['proposal_created'],
        limit: 6,
      });
      expect(body.query).toMatch(/operation: \{_in: \$ops\}/);
      expect(body.query).not.toMatch(/groupId:/);
      expect(body.query).toMatch(/orderBy: \[\{blockHeight: DESC\}\]/);
    });

    it('proposalStatusUpdates filters by status when given', async () => {
      const { os, fetch } = makeOs({ data: { groupUpdates: [] } });
      await os.query.governance.proposalStatusUpdates('dao', {
        status: 'executed',
      });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({
        groupId: 'dao',
        ops: ['proposal_status_updated'],
        limit: 50,
        status: 'executed',
      });
      expect(body.query).toMatch(/status: \{_eq: \$status\}/);
    });

    it('votes scopes to (groupId, proposalId) with vote_cast op', async () => {
      const { os, fetch } = makeOs({ data: { groupUpdates: [] } });
      await os.query.governance.votes('dao', 'dao_1_1_a.near_1');

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({
        groupId: 'dao',
        proposalId: 'dao_1_1_a.near_1',
        ops: ['vote_cast'],
        limit: 200,
      });
      expect(body.query).toMatch(/orderBy: \[\{blockHeight: ASC\}\]/);
    });

    it('votesBy filters by voter (not author)', async () => {
      const { os, fetch } = makeOs({ data: { groupUpdates: [] } });
      await os.query.governance.votesBy('a.near');

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({
        voter: 'a.near',
        ops: ['vote_cast'],
        limit: 50,
      });
      expect(body.query).toMatch(/voter: \{_eq: \$voter\}/);
    });

    it('members covers add/remove/invite/blacklist/unblacklist ops', async () => {
      const { os, fetch } = makeOs({ data: { groupUpdates: [] } });
      await os.query.governance.members('dao');

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables.ops).toEqual([
        'add_member',
        'remove_member',
        'member_invited',
        'add_to_blacklist',
        'remove_from_blacklist',
      ]);
    });

    it('memberHistory filters by memberId scoped to group', async () => {
      const { os, fetch } = makeOs({ data: { groupUpdates: [] } });
      await os.query.governance.memberHistory('dao', 'b.near');

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({
        groupId: 'dao',
        memberId: 'b.near',
      });
      expect(body.query).toMatch(/memberId: \{_eq: \$memberId\}/);
    });

    it('joinRequests narrows to a single status when provided', async () => {
      const { os, fetch } = makeOs({ data: { groupUpdates: [] } });
      await os.query.governance.joinRequests('dao', { status: 'submitted' });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables.ops).toEqual(['join_request_submitted']);
    });

    it('joinRequests defaults to all 4 join ops', async () => {
      const { os, fetch } = makeOs({ data: { groupUpdates: [] } });
      await os.query.governance.joinRequests('dao');

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables.ops).toEqual([
        'join_request_submitted',
        'join_request_approved',
        'join_request_rejected',
        'join_request_cancelled',
      ]);
    });

    it('activity returns the full event stream for a group', async () => {
      const { os, fetch } = makeOs({ data: { groupUpdates: [] } });
      await os.query.governance.activity('dao', { limit: 25 });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({ groupId: 'dao', limit: 25 });
      expect(body.query).not.toMatch(/operation: /);
    });

    it('returns [] when the indexer has no matching rows', async () => {
      const { os } = makeOs({ data: { groupUpdates: [] } });
      expect(await os.query.governance.proposals('dao')).toEqual([]);
    });
  });

  describe('scarces.*', () => {
    const sampleEvent = {
      eventType: 'SCARCE_UPDATE',
      operation: 'quick_mint',
      author: 'a.near',
      blockHeight: 10,
      blockTimestamp: 100,
      tokenId: 's:1',
      collectionId: null,
      listingId: null,
      ownerId: 'a.near',
      creatorId: null,
      buyerId: null,
      sellerId: null,
      bidder: null,
      accountId: null,
      appId: null,
      scarceContractId: null,
      amount: null,
      price: null,
      oldPrice: null,
      newPrice: null,
      bidAmount: null,
      marketplaceFee: null,
      appPoolAmount: null,
      creatorPayment: null,
      quantity: null,
      totalSupply: null,
      redeemCount: null,
      maxRedeems: null,
      reservePrice: null,
      buyNowPrice: null,
      expiresAt: null,
      reason: null,
      memo: null,
      extraData: null,
    };

    it('events filters by eventType + operation array', async () => {
      const { os, fetch } = makeOs({
        data: { scarcesEvents: [sampleEvent] },
      });
      const rows = await os.query.scarces.events({
        eventType: 'SCARCE_UPDATE',
        operation: ['quick_mint', 'mint'],
        limit: 10,
      });
      expect(rows).toEqual([sampleEvent]);

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({
        eventType: 'SCARCE_UPDATE',
        operation: ['quick_mint', 'mint'],
        limit: 10,
        offset: 0,
      });
      expect(body.query).toMatch(/eventType: \{_eq: \$eventType\}/);
      expect(body.query).toMatch(/operation: \{_in: \$operation\}/);
    });

    it('tokenHistory matches the id list and orders ASC', async () => {
      const { os, fetch } = makeOs({ data: { scarcesEvents: [sampleEvent] } });
      await os.query.scarces.tokenHistory('s:1');

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({
        tokenId: 's:1',
        tokenIdLike: '%"s:1"%',
        limit: 200,
        offset: 0,
      });
      expect(body.query).toMatch(/\boldOwner\b/);
      expect(body.query).toMatch(/\bsenderId\b/);
      expect(body.query).toMatch(/tokenId: \{_eq: \$tokenId\}/);
      expect(body.query).toMatch(/tokenIds: \{_like: \$tokenIdLike\}/);
      expect(body.query).toMatch(
        /orderBy: \[\{blockHeight: ASC\}, \{id: ASC\}\]/
      );
    });

    it('tokenHistory can page newest first and omit plumbing', async () => {
      const { os, fetch } = makeOs({ data: { scarcesEvents: [] } });
      await os.query.scarces.tokenHistory('drop:1', {
        limit: 40,
        offset: 40,
        newestFirst: true,
        omitOperations: ['royalty_paid', 'purchase_failed'],
      });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({
        tokenId: 'drop:1',
        tokenIdLike: '%"drop:1"%',
        limit: 40,
        offset: 40,
        omit: ['royalty_paid', 'purchase_failed'],
      });
      expect(body.query).toMatch(/operation: \{_nin: \$omit\}/);
      expect(body.query).toMatch(
        /orderBy: \[\{blockHeight: DESC\}, \{id: DESC\}\]/
      );
    });

    it('collection narrows by collectionId', async () => {
      const { os, fetch } = makeOs({ data: { scarcesEvents: [] } });
      await os.query.scarces.collection('genesis', { limit: 5 });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({
        collectionId: 'genesis',
        tokenPrefix: 'genesis:%',
        limit: 5,
      });
      expect(body.query).toMatch(/collectionId: \{ _eq: \$collectionId \}/);
      expect(body.query).toMatch(/tokenId: \{ _like: \$tokenPrefix \}/);
    });

    it('recentMints applies SCARCE_UPDATE + mint ops filter', async () => {
      const { os, fetch } = makeOs({ data: { scarcesEvents: [] } });
      await os.query.scarces.recentMints({ limit: 25 });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({
        eventType: 'SCARCE_UPDATE',
        operation: ['quick_mint'],
        limit: 25,
      });
    });

    it('mintsBy adds the author filter', async () => {
      const { os, fetch } = makeOs({ data: { scarcesEvents: [] } });
      await os.query.scarces.mintsBy('a.near');

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({
        author: 'a.near',
        eventType: 'SCARCE_UPDATE',
        operation: ['quick_mint'],
      });
    });

    it('mintCountBy counts mint events instead of a page', async () => {
      const { os, fetch } = makeOs({
        data: { scarcesEventsAggregate: { aggregate: { count: 140 } } },
      });
      await expect(os.query.scarces.mintCountBy('a.near')).resolves.toBe(140);

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toContain('scarcesEventsAggregate');
      expect(body.query).not.toContain('limit:');
      expect(body.variables).toMatchObject({
        author: 'a.near',
        eventType: 'SCARCE_UPDATE',
        operation: 'quick_mint',
      });
    });

    it('sales narrows by buyerId/sellerId', async () => {
      const { os, fetch } = makeOs({ data: { scarcesEvents: [] } });
      await os.query.scarces.sales({ buyerId: 'b.near', limit: 10 });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({
        buyerId: 'b.near',
        eventType: 'SCARCE_UPDATE',
        operation: ['purchase'],
      });
      expect(body.query).toMatch(/buyerId: \{_eq: \$buyerId\}/);
    });

    it('recentCollectionSales merges the trade-stats sale set, newest first', async () => {
      const { os, fetch } = makeOs({ data: { scarcesEvents: [] } });
      await os.query.scarces.recentCollectionSales({ limit: 24 });

      expect(fetch.mock.calls).toHaveLength(4);
      const bodies = fetch.mock.calls.map((call) =>
        JSON.parse((call[1] as RequestInit).body as string)
      );
      expect(bodies).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            variables: expect.objectContaining({
              eventType: 'SCARCE_UPDATE',
              operation: ['purchase', 'auction_settled'],
              limit: 24,
            }),
          }),
          expect.objectContaining({
            variables: expect.objectContaining({
              eventType: 'LAZY_LISTING_UPDATE',
              operation: ['purchased'],
              limit: 24,
            }),
          }),
          expect.objectContaining({
            variables: expect.objectContaining({
              eventType: 'COLLECTION_UPDATE',
              operation: ['purchase'],
              limit: 24,
            }),
          }),
          expect.objectContaining({
            variables: expect.objectContaining({
              eventType: 'OFFER_UPDATE',
              operation: ['offer_accepted', 'collection_offer_accepted'],
              limit: 24,
            }),
          }),
        ])
      );
    });

    it('recentSales merges native purchases and lazy purchased', async () => {
      const { os, fetch } = makeOs({ data: { scarcesEvents: [] } });
      await os.query.scarces.recentSales({ limit: 12 });

      expect(fetch.mock.calls).toHaveLength(2);
      const bodies = fetch.mock.calls.map((call) =>
        JSON.parse((call[1] as RequestInit).body as string)
      );
      expect(bodies).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            variables: expect.objectContaining({
              eventType: 'SCARCE_UPDATE',
              operation: ['purchase', 'auction_settled'],
              limit: 12,
            }),
          }),
          expect.objectContaining({
            variables: expect.objectContaining({
              eventType: 'LAZY_LISTING_UPDATE',
              operation: ['purchased'],
              limit: 12,
            }),
          }),
        ])
      );
    });

    it('bids returns auction_bid events for a token in chronological order', async () => {
      const { os, fetch } = makeOs({ data: { scarcesEvents: [] } });
      await os.query.scarces.bids('s:1');

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({
        tokenId: 's:1',
        ops: ['auction_bid'],
        limit: 200,
      });
      expect(body.query).toMatch(/orderBy: \[\{blockHeight: ASC\}\]/);
    });

    it('lazyListingsBy filters by creatorId + LAZY_LISTING_UPDATE/created', async () => {
      const { os, fetch } = makeOs({ data: { scarcesEvents: [] } });
      await os.query.scarces.lazyListingsBy('a.near');

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({
        creatorId: 'a.near',
        eventType: 'LAZY_LISTING_UPDATE',
        ops: ['created'],
        limit: 50,
      });
    });

    it('activeListings queries scarcesActiveListings newest-first', async () => {
      const { os, fetch } = makeOs({ data: { scarcesActiveListings: [] } });
      await os.query.scarces.activeListings({ limit: 40, kind: 'auction' });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toContain('scarcesActiveListings');
      expect(body.query).toContain('sellerProfile { name avatar }');
      expect(body.query).toMatch(/orderBy: \[\{listedBlockTimestamp: DESC\}\]/);
      expect(body.variables).toEqual({
        limit: 40,
        offset: 0,
        kind: 'auction',
      });
    });

    it('activeListings supports tokenIds filter', async () => {
      const { os, fetch } = makeOs({ data: { scarcesActiveListings: [] } });
      await os.query.scarces.activeListings({
        tokenIds: ['s:1', 's:2'],
        kinds: ['native', 'auction'],
        limit: 2,
      });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toMatch(/tokenId: \{_in: \$tokenIds\}/);
      expect(body.variables).toEqual({
        limit: 2,
        offset: 0,
        tokenIds: ['s:1', 's:2'],
        kinds: ['native', 'auction'],
      });
    });

    it('activeListings supports kinds / search / sellerId filters', async () => {
      const { os, fetch } = makeOs({ data: { scarcesActiveListings: [] } });
      await os.query.scarces.activeListings({
        kinds: ['lazy', 'native'],
        search: 'sunset',
        sellerId: 'a.near',
        offset: 40,
      });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toMatch(/kind: \{_in: \$kinds\}/);
      expect(body.query).toMatch(/sellerId: \{_eq: \$sellerId\}/);
      expect(body.query).toMatch(/title: \{_ilike: \$search\}/);
      expect(body.variables).toEqual({
        limit: 40,
        offset: 40,
        kinds: ['lazy', 'native'],
        sellerId: 'a.near',
        search: '%sunset%',
      });
    });

    it('activeListings maps orderBy to indexer sorts with nulls last', async () => {
      const { os, fetch } = makeOs({ data: { scarcesActiveListings: [] } });
      await os.query.scarces.activeListings({ orderBy: 'price_asc' });
      await os.query.scarces.activeListings({ orderBy: 'price_desc' });
      await os.query.scarces.activeListings({ orderBy: 'ending_asc' });

      const queries = fetch.mock.calls.map(
        (call) => JSON.parse((call[1] as RequestInit).body as string).query
      );
      expect(queries[0]).toMatch(
        /orderBy: \[\{priceNumeric: ASC_NULLS_LAST\}, \{listedBlockTimestamp: DESC\}\]/
      );
      expect(queries[1]).toMatch(
        /orderBy: \[\{priceNumeric: DESC_NULLS_LAST\}, \{listedBlockTimestamp: DESC\}\]/
      );
      expect(queries[2]).toMatch(
        /orderBy: \[\{expiresAt: ASC_NULLS_LAST\}, \{listedBlockTimestamp: DESC\}\]/
      );
    });

    it('activeListings filters mediumKind / facets / audioFormat on columns', async () => {
      const { os, fetch } = makeOs({ data: { scarcesActiveListings: [] } });
      await os.query.scarces.activeListings({
        mediumKind: 'music',
        facets: ['Jazz', 'indie'],
        audioFormat: 'album',
      });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toMatch(/mediumKind: \{_eq: \$mediumKind\}/);
      expect(body.query).toMatch(/facets: \{_contains: \$facets\}/);
      expect(body.query).toMatch(/audioFormat: \{_eq: \$audioFormat\}/);
      expect(body.query).not.toMatch(/extraJson: \{_ilike/);
      expect(body.variables).toEqual({
        limit: 40,
        offset: 0,
        mediumKind: 'audio',
        facets: ['jazz', 'indie'],
        audioFormat: 'album',
      });
    });

    it('collectionCurrent queries scarcesCollectionsCurrent by id', async () => {
      const { os, fetch } = makeOs({
        data: { scarcesCollectionsCurrent: [{ collectionId: 'drop-1' }] },
      });
      const row = await os.query.scarces.collectionCurrent('drop-1');

      expect(row?.collectionId).toBe('drop-1');
      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toContain('scarcesCollectionsCurrent');
      expect(body.query).toContain('creatorProfile { name avatar }');
      expect(body.query).toContain('uncancellable');
      expect(body.variables).toEqual({ collectionId: 'drop-1' });
    });

    it('retries catalog reads without uncancellable when Hasura has not tracked the column', async () => {
      const { os, fetch } = makeOsWithGraph((body) => {
        const query = String(body.query ?? '');
        if (query.includes('uncancellable')) {
          return {
            errors: [
              {
                message:
                  "field 'uncancellable' not found in type: 'scarces_collections_current'",
              },
            ],
            data: null,
          };
        }
        return {
          data: { scarcesCollectionsCurrent: [{ collectionId: 'drop-1' }] },
        };
      });

      const row = await os.query.scarces.collectionCurrent('drop-1');
      expect(row?.collectionId).toBe('drop-1');
      expect(row?.uncancellable).toBe(false);
      expect(fetch).toHaveBeenCalledTimes(2);
      const retry = JSON.parse(String(fetch.mock.calls[1][1].body));
      expect(retry.query).not.toContain('uncancellable');
      expect(retry.query).toContain('creatorProfile { name avatar }');

      const listed = await os.query.scarces.collectionsCurrent({
        includeUnavailable: true,
      });
      expect(listed[0]?.uncancellable).toBe(false);
      const listRetry = JSON.parse(String(fetch.mock.calls[2][1].body));
      expect(listRetry.query).not.toContain('uncancellable');

      const batched = await os.query.scarces.collectionsCurrentByIds([
        'drop-1',
      ]);
      expect(batched[0]?.uncancellable).toBe(false);
      const batchRetry = JSON.parse(String(fetch.mock.calls[3][1].body));
      expect(batchRetry.query).not.toContain('uncancellable');
    });

    it('collectionsCurrentByIds batches collectionId _in', async () => {
      const { os, fetch } = makeOs({
        data: {
          scarcesCollectionsCurrent: [
            { collectionId: 'drop-1' },
            { collectionId: 'drop-2' },
          ],
        },
      });
      const rows = await os.query.scarces.collectionsCurrentByIds([
        'drop-1',
        'drop-2',
        'drop-1',
      ]);

      expect(rows).toHaveLength(2);
      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toMatch(/collectionId: \{_in: \$ids\}/);
      expect(body.variables).toEqual({
        ids: ['drop-1', 'drop-2'],
        limit: 2,
      });
    });

    it('collectionsCurrent filters creator/app/kind and hides unavailable', async () => {
      const { os, fetch } = makeOs({ data: { scarcesCollectionsCurrent: [] } });
      await os.query.scarces.collectionsCurrent({
        creatorId: 'a.near',
        appId: 'hub',
        kind: 'audio',
        limit: 12,
      });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toMatch(/paused: \{_eq: false\}/);
      expect(body.query).toMatch(/creatorId: \{_eq: \$creatorId\}/);
      expect(body.query).toMatch(/appId: \{_eq: \$appId\}/);
      expect(body.query).toMatch(/kind: \{_eq: \$kind\}/);
      expect(body.variables).toEqual({
        limit: 12,
        offset: 0,
        creatorId: 'a.near',
        appId: 'hub',
        kind: 'audio',
      });
    });

    it('collectionsCurrent batches appId _in via appIds', async () => {
      const { os, fetch } = makeOs({ data: { scarcesCollectionsCurrent: [] } });
      await os.query.scarces.collectionsCurrent({
        appIds: ['hub-a', 'hub-b', 'hub-a'],
        limit: 24,
      });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toMatch(/appId: \{_in: \$appIds\}/);
      expect(body.variables.appIds).toEqual(['hub-a', 'hub-b']);
      expect(body.variables.limit).toBe(24);
    });

    it('collectionsCurrent applies live lifecycle window filters', async () => {
      const { os, fetch } = makeOs({ data: { scarcesCollectionsCurrent: [] } });
      await os.query.scarces.collectionsCurrent({
        lifecycle: 'live',
        nowNs: 1_700_000_000_000_000_000n,
        limit: 10,
      });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toMatch(/remaining: \{_gt: 0\}/);
      expect(body.query).toMatch(/startTime: \{_isNull: true\}/);
      expect(body.query).toMatch(/startTime: \{_lte: \$nowNs\}/);
      expect(body.query).toMatch(/\$nowNs: bigint!/);
      expect(body.variables).toEqual({
        limit: 10,
        offset: 0,
        nowNs: '1700000000000000000',
      });
    });

    it('collectionsCurrent applies closing lifecycle with closingNs', async () => {
      const { os, fetch } = makeOs({ data: { scarcesCollectionsCurrent: [] } });
      await os.query.scarces.collectionsCurrent({
        lifecycle: 'closing',
        nowNs: '1000',
        closingNs: '2000',
        limit: 5,
      });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toMatch(/endTime: \{_lte: \$closingNs\}/);
      expect(body.query).toMatch(/\$closingNs: bigint!/);
      expect(body.variables).toEqual({
        limit: 5,
        offset: 0,
        nowNs: '1000',
        closingNs: '2000',
      });
    });

    it('collectionsCurrent applies title/creator search', async () => {
      const { os, fetch } = makeOs({ data: { scarcesCollectionsCurrent: [] } });
      await os.query.scarces.collectionsCurrent({
        search: 'neon',
        mediumKind: 'audio',
        limit: 8,
      });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toMatch(/title: \{_ilike: \$search\}/);
      expect(body.query).toMatch(/creatorId: \{_ilike: \$search\}/);
      expect(body.variables).toEqual({
        limit: 8,
        offset: 0,
        search: '%neon%',
        mediumKind: 'audio',
      });
    });

    it('ownedBy queries scarcesTokenOwners for unburned tokens', async () => {
      const { os, fetch } = makeOs({
        data: {
          scarcesTokenOwners: [
            {
              tokenId: 's:1',
              ownerId: 'alice.near',
              burned: false,
              collectionId: 'drop-1',
              appId: null,
              mintedBlockTimestamp: 1,
              updatedBlockTimestamp: 2,
            },
          ],
        },
      });
      const page = await os.query.scarces.ownedBy('alice.near', { limit: 24 });

      expect(page.items).toHaveLength(1);
      expect(page.nextOffset).toBeUndefined();
      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toContain('scarcesTokenOwners');
      expect(body.query).toMatch(/\bnoteMemo\b/);
      expect(body.query).toMatch(/\bnoteSenderId\b/);
      expect(body.query).toMatch(/\bnoteSentAt\b/);
      expect(body.query).toMatch(/burned: \{_eq: false\}/);
      expect(body.query).toMatch(
        /orderBy: \[\{updatedBlockTimestamp: DESC\}\]/
      );
      expect(body.variables).toEqual({
        ownerId: 'alice.near',
        limit: 24,
        offset: 0,
      });
    });

    it('ownedBy can ask whether one collection is still held', async () => {
      const { os, fetch } = makeOs({ data: { scarcesTokenOwners: [] } });
      await os.query.scarces.ownedBy('alice.near', {
        collectionId: 'midnight-ep',
        limit: 1,
      });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toMatch(/collectionId: \{_eq: \$collectionId\}/);
      expect(body.variables).toEqual({
        ownerId: 'alice.near',
        limit: 1,
        offset: 0,
        collectionId: 'midnight-ep',
      });
    });

    it('tokensByIds queries scarcesTokenOwners by token id', async () => {
      const { os, fetch } = makeOs({ data: { scarcesTokenOwners: [] } });
      await os.query.scarces.tokensByIds(['s:1', 's:1', '']);

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toContain('scarcesTokenOwners');
      expect(body.query).toMatch(/tokenId: \{ _in: \$ids \}/);
      expect(body.variables).toEqual({ ids: ['s:1'] });
    });

    it('activeOffers queries scarcesActiveOffers by tokenId', async () => {
      const { os, fetch } = makeOs({ data: { scarcesActiveOffers: [] } });
      await os.query.scarces.activeOffers({ tokenId: 's:1', limit: 20 });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toContain('scarcesActiveOffers');
      expect(body.query).toMatch(
        /orderBy: \[\{updatedBlockTimestamp: DESC\}\]/
      );
      expect(body.variables).toEqual({
        limit: 20,
        offset: 0,
        tokenId: 's:1',
      });
    });

    it('offersOn filters by tokenId + OFFER_UPDATE/offer_made', async () => {
      const { os, fetch } = makeOs({ data: { scarcesEvents: [] } });
      await os.query.scarces.offersOn('s:1');

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({
        tokenId: 's:1',
        eventType: 'OFFER_UPDATE',
        operation: ['offer_made'],
      });
    });

    it('appActivity filters by appId + APP_POOL_UPDATE', async () => {
      const { os, fetch } = makeOs({ data: { scarcesEvents: [] } });
      await os.query.scarces.appActivity('my-app');

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({
        appId: 'my-app',
        eventType: 'APP_POOL_UPDATE',
      });
    });

    it('returns [] when the indexer has no matching rows', async () => {
      const { os } = makeOs({ data: { scarcesEvents: [] } });
      expect(await os.query.scarces.events()).toEqual([]);
    });
  });

  describe('rewards.*', () => {
    const sampleEvent = {
      id: 'r:1',
      eventType: 'REWARD_CREDITED',
      accountId: 'alice.near',
      success: true,
      blockHeight: 10,
      blockTimestamp: 100,
      receiptId: 'rcpt:1',
      amount: '1000',
      source: 'engagement',
      creditedBy: 'gov.near',
      appId: 'chat',
      newBalance: null,
      oldOwner: null,
      newOwner: null,
      oldMax: null,
      newMax: null,
      caller: null,
      oldVersion: null,
      newVersion: null,
      extraData: null,
    };
    const sampleState = {
      accountId: 'alice.near',
      totalEarned: '5000',
      totalClaimed: '1000',
      lastCreditBlock: 100,
      lastClaimBlock: 90,
      updatedAt: 1714000000000,
    };

    it('events filters by eventType array + accountId', async () => {
      const { os, fetch } = makeOs({
        data: { rewardsEvents: [sampleEvent] },
      });
      const rows = await os.query.rewards.events({
        eventType: ['REWARD_CREDITED', 'REWARD_CLAIMED'],
        accountId: 'alice.near',
        limit: 10,
      });
      expect(rows).toEqual([sampleEvent]);

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({
        eventType: ['REWARD_CREDITED', 'REWARD_CLAIMED'],
        accountId: 'alice.near',
        limit: 10,
        offset: 0,
      });
      expect(body.query).toMatch(/eventType: \{_in: \$eventType\}/);
      expect(body.query).toMatch(/accountId: \{_eq: \$accountId\}/);
    });

    it('userState returns first row or null', async () => {
      const { os, fetch } = makeOs({
        data: { userRewardState: [sampleState] },
      });
      const state = await os.query.rewards.userState('alice.near');
      expect(state).toEqual(sampleState);

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({ accountId: 'alice.near' });
      expect(body.query).toMatch(/accountId: \{_eq: \$accountId\}/);
    });

    it('userState returns null when no rows', async () => {
      const { os } = makeOs({ data: { userRewardState: [] } });
      expect(await os.query.rewards.userState('bob.near')).toBeNull();
    });

    it('topEarners orders by totalEarned DESC', async () => {
      const { os, fetch } = makeOs({
        data: { userRewardState: [sampleState] },
      });
      await os.query.rewards.topEarners({ limit: 5 });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({ limit: 5, offset: 0 });
      expect(body.query).toMatch(/orderBy: \[\{totalEarned: DESC\}\]/);
    });

    it('recentCredits applies REWARD_CREDITED filter', async () => {
      const { os, fetch } = makeOs({ data: { rewardsEvents: [] } });
      await os.query.rewards.recentCredits({ limit: 25 });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({
        eventType: 'REWARD_CREDITED',
        limit: 25,
      });
    });

    it('recentClaims applies REWARD_CLAIMED filter', async () => {
      const { os, fetch } = makeOs({ data: { rewardsEvents: [] } });
      await os.query.rewards.recentClaims();

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({
        eventType: 'REWARD_CLAIMED',
      });
    });

    it('creditsTo narrows by accountId + REWARD_CREDITED', async () => {
      const { os, fetch } = makeOs({ data: { rewardsEvents: [] } });
      await os.query.rewards.creditsTo('alice.near', { appId: 'chat' });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({
        accountId: 'alice.near',
        appId: 'chat',
        eventType: 'REWARD_CREDITED',
      });
      expect(body.query).toMatch(/appId: \{_eq: \$appId\}/);
    });

    it('creditsBy filters by creditedBy column', async () => {
      const { os, fetch } = makeOs({ data: { rewardsEvents: [] } });
      await os.query.rewards.creditsBy('gov.near');

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({
        creditedBy: 'gov.near',
        eventType: 'REWARD_CREDITED',
      });
      expect(body.query).toMatch(/creditedBy: \{_eq: \$creditedBy\}/);
    });

    it('claimsBy narrows by accountId + REWARD_CLAIMED', async () => {
      const { os, fetch } = makeOs({ data: { rewardsEvents: [] } });
      await os.query.rewards.claimsBy('alice.near');

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({
        accountId: 'alice.near',
        eventType: 'REWARD_CLAIMED',
      });
    });

    it('appActivity narrows by appId + REWARD_CREDITED', async () => {
      const { os, fetch } = makeOs({ data: { rewardsEvents: [] } });
      await os.query.rewards.appActivity('chat', { limit: 20 });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({
        appId: 'chat',
        eventType: 'REWARD_CREDITED',
        limit: 20,
      });
    });

    it('poolDeposits filters by POOL_DEPOSIT', async () => {
      const { os, fetch } = makeOs({ data: { rewardsEvents: [] } });
      await os.query.rewards.poolDeposits();

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({ eventType: 'POOL_DEPOSIT' });
    });

    it('returns [] when the indexer has no matching rows', async () => {
      const { os } = makeOs({ data: { rewardsEvents: [] } });
      expect(await os.query.rewards.events()).toEqual([]);
    });
  });

  describe('token.*', () => {
    const sampleTransfer = {
      id: 't:1',
      eventType: 'ft_transfer',
      blockHeight: 10,
      blockTimestamp: 100,
      receiptId: 'rcpt:1',
      ownerId: null,
      amount: '1000',
      memo: null,
      oldOwnerId: 'alice.near',
      newOwnerId: 'bob.near',
      extraData: null,
    };
    const sampleActivity = {
      accountId: 'alice.near',
      lastEventType: 'ft_transfer',
      lastEventBlock: 10,
      updatedAt: 1714000000000,
    };

    it('events filters by eventType array + accountId (mapped to ownerId)', async () => {
      const { os, fetch } = makeOs({
        data: { tokenEvents: [sampleTransfer] },
      });
      const rows = await os.query.token.events({
        eventType: ['ft_mint', 'ft_burn'],
        accountId: 'alice.near',
        limit: 10,
      });
      expect(rows).toEqual([sampleTransfer]);

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({
        eventType: ['ft_mint', 'ft_burn'],
        accountId: 'alice.near',
        limit: 10,
        offset: 0,
      });
      expect(body.query).toMatch(/eventType: \{_in: \$eventType\}/);
      expect(body.query).toMatch(/ownerId: \{_eq: \$accountId\}/);
    });

    it('activity OR-matches owner_id, old_owner_id, new_owner_id', async () => {
      const { os, fetch } = makeOs({
        data: { tokenEvents: [sampleTransfer] },
      });
      await os.query.token.activity('alice.near', { limit: 25 });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({
        accountId: 'alice.near',
        limit: 25,
        offset: 0,
      });
      expect(body.query).toMatch(/ownerId: \{_eq: \$accountId\}/);
      expect(body.query).toMatch(/oldOwnerId: \{_eq: \$accountId\}/);
      expect(body.query).toMatch(/newOwnerId: \{_eq: \$accountId\}/);
    });

    it('lastSeen returns first row or null', async () => {
      const { os, fetch } = makeOs({
        data: { tokenBalances: [sampleActivity] },
      });
      const row = await os.query.token.lastSeen('alice.near');
      expect(row).toEqual(sampleActivity);

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({ accountId: 'alice.near' });
    });

    it('lastSeen returns null when no rows', async () => {
      const { os } = makeOs({ data: { tokenBalances: [] } });
      expect(await os.query.token.lastSeen('bob.near')).toBeNull();
    });

    it('mostActiveAccounts orders by lastEventBlock DESC', async () => {
      const { os, fetch } = makeOs({
        data: { tokenBalances: [sampleActivity] },
      });
      await os.query.token.mostActiveAccounts({ limit: 5 });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({ limit: 5, offset: 0 });
      expect(body.query).toMatch(/orderBy: \[\{lastEventBlock: DESC\}\]/);
    });

    it('recentTransfers applies ft_transfer filter', async () => {
      const { os, fetch } = makeOs({ data: { tokenEvents: [] } });
      await os.query.token.recentTransfers({ limit: 25 });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({
        eventType: 'ft_transfer',
        limit: 25,
      });
    });

    it('recentMints applies ft_mint filter', async () => {
      const { os, fetch } = makeOs({ data: { tokenEvents: [] } });
      await os.query.token.recentMints();

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({ eventType: 'ft_mint' });
    });

    it('recentBurns applies ft_burn filter', async () => {
      const { os, fetch } = makeOs({ data: { tokenEvents: [] } });
      await os.query.token.recentBurns();

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({ eventType: 'ft_burn' });
    });

    it('transfersFrom narrows by oldOwnerId + ft_transfer', async () => {
      const { os, fetch } = makeOs({ data: { tokenEvents: [] } });
      await os.query.token.transfersFrom('alice.near', { limit: 20 });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({
        oldOwnerId: 'alice.near',
        eventType: 'ft_transfer',
        limit: 20,
      });
      expect(body.query).toMatch(/oldOwnerId: \{_eq: \$oldOwnerId\}/);
    });

    it('transfersTo narrows by newOwnerId + ft_transfer', async () => {
      const { os, fetch } = makeOs({ data: { tokenEvents: [] } });
      await os.query.token.transfersTo('bob.near');

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({
        newOwnerId: 'bob.near',
        eventType: 'ft_transfer',
      });
      expect(body.query).toMatch(/newOwnerId: \{_eq: \$newOwnerId\}/);
    });

    it('returns [] when the indexer has no matching rows', async () => {
      const { os } = makeOs({ data: { tokenEvents: [] } });
      expect(await os.query.token.events()).toEqual([]);
    });
  });

  describe('boost.*', () => {
    const sampleEvent = {
      id: 'b:1',
      eventType: 'BOOST_LOCK',
      accountId: 'alice.near',
      success: true,
      blockHeight: 10,
      blockTimestamp: 100,
      receiptId: 'rcpt:1',
      amount: '10000000000000000',
      effectiveBoost: '12000000000000000',
      months: 12,
      newMonths: null,
      newEffectiveBoost: null,
      elapsedNs: null,
      totalReleased: null,
      remainingPool: null,
      infraShare: null,
      rewardsShare: null,
      totalPool: null,
      receiverId: null,
      oldOwner: null,
      newOwner: null,
      oldVersion: null,
      newVersion: null,
      deposit: null,
      extraData: null,
    };
    const sampleState = {
      accountId: 'alice.near',
      lockedAmount: '10000000000000000',
      effectiveBoost: '12000000000000000',
      lockMonths: 12,
      unlockAt: 1714000000000,
      totalClaimed: '500000000000000',
      totalCreditsPurchased: '0',
      lastEventType: 'BOOST_LOCK',
      lastEventBlock: 10,
      updatedAt: 1714000000000,
    };
    const samplePurchase = {
      id: 'cp:1',
      blockHeight: 11,
      blockTimestamp: 110,
      receiptId: 'rcpt:2',
      accountId: 'alice.near',
      amount: '1000000000000000',
      infraShare: '600000000000000',
      rewardsShare: '400000000000000',
    };

    it('events filters by eventType array + accountId + success', async () => {
      const { os, fetch } = makeOs({
        data: { boostEvents: [sampleEvent] },
      });
      const rows = await os.query.boost.events({
        eventType: ['BOOST_LOCK', 'BOOST_EXTEND'],
        accountId: 'alice.near',
        success: true,
        limit: 10,
      });
      expect(rows).toEqual([sampleEvent]);

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({
        eventType: ['BOOST_LOCK', 'BOOST_EXTEND'],
        accountId: 'alice.near',
        success: true,
        limit: 10,
        offset: 0,
      });
      expect(body.query).toMatch(/eventType: \{_in: \$eventType\}/);
      expect(body.query).toMatch(/accountId: \{_eq: \$accountId\}/);
      expect(body.query).toMatch(/success: \{_eq: \$success\}/);
    });

    it('state returns first row or null', async () => {
      const { os, fetch } = makeOs({
        data: { boosterState: [sampleState] },
      });
      const state = await os.query.boost.state('alice.near');
      expect(state).toEqual(sampleState);

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({ accountId: 'alice.near' });
      expect(body.query).toMatch(/unlockAt/);
    });

    it('state returns null when no rows', async () => {
      const { os } = makeOs({ data: { boosterState: [] } });
      expect(await os.query.boost.state('bob.near')).toBeNull();
    });

    it('topBoosters reads live leaderboard_boost by rank', async () => {
      const { os, fetch } = makeOs({
        data: {
          leaderboardBoost: [
            {
              accountId: 'alice.near',
              lockedAmount: sampleState.lockedAmount,
              effectiveBoost: sampleState.effectiveBoost,
              lockMonths: sampleState.lockMonths,
              totalClaimed: sampleState.totalClaimed,
              totalCreditsPurchased: sampleState.totalCreditsPurchased,
              lastEventBlock: sampleState.lastEventBlock,
            },
          ],
        },
      });
      const rows = await os.query.boost.topBoosters({ limit: 5 });
      expect(rows).toEqual([
        {
          ...sampleState,
          unlockAt: 0,
          lastEventType: null,
          updatedAt: 0,
        },
      ]);

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({ limit: 5, offset: 0 });
      expect(body.query).toMatch(/leaderboardBoost/);
      expect(body.query).toMatch(/orderBy: \[\{rank: ASC\}\]/);
    });

    it('topLocked orders by lockedAmount DESC', async () => {
      const { os, fetch } = makeOs({
        data: { boosterState: [sampleState] },
      });
      await os.query.boost.topLocked({ limit: 5 });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toMatch(/orderBy: \[\{lockedAmount: DESC\}\]/);
    });

    it('recentLocks applies BOOST_LOCK filter', async () => {
      const { os, fetch } = makeOs({ data: { boostEvents: [] } });
      await os.query.boost.recentLocks({ limit: 25 });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({
        eventType: 'BOOST_LOCK',
        limit: 25,
      });
    });

    it('recentUnlocks applies BOOST_UNLOCK filter', async () => {
      const { os, fetch } = makeOs({ data: { boostEvents: [] } });
      await os.query.boost.recentUnlocks();

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({ eventType: 'BOOST_UNLOCK' });
    });

    it('recentClaims applies REWARDS_CLAIM filter', async () => {
      const { os, fetch } = makeOs({ data: { boostEvents: [] } });
      await os.query.boost.recentClaims();

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({ eventType: 'REWARDS_CLAIM' });
    });

    it('recentReleases applies REWARDS_RELEASED filter', async () => {
      const { os, fetch } = makeOs({ data: { boostEvents: [] } });
      await os.query.boost.recentReleases();

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({ eventType: 'REWARDS_RELEASED' });
    });

    it('accountActivity narrows by accountId only', async () => {
      const { os, fetch } = makeOs({ data: { boostEvents: [] } });
      await os.query.boost.accountActivity('alice.near', { limit: 20 });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({
        accountId: 'alice.near',
        limit: 20,
      });
    });

    it('creditPurchases queries the focused table, optionally by account', async () => {
      const { os, fetch } = makeOs({
        data: { boostCreditPurchases: [samplePurchase] },
      });
      const rows = await os.query.boost.creditPurchases({
        accountId: 'alice.near',
        limit: 10,
      });
      expect(rows).toEqual([samplePurchase]);

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({
        accountId: 'alice.near',
        limit: 10,
        offset: 0,
      });
      expect(body.query).toMatch(/boostCreditPurchases\(/);
      expect(body.query).toMatch(/accountId: \{_eq: \$accountId\}/);
    });

    it('creditPurchases without accountId omits the where clause', async () => {
      const { os, fetch } = makeOs({
        data: { boostCreditPurchases: [] },
      });
      await os.query.boost.creditPurchases({ limit: 10 });

      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).not.toMatch(/where:/);
    });

    it('returns [] when the indexer has no matching rows', async () => {
      const { os } = makeOs({ data: { boostEvents: [] } });
      expect(await os.query.boost.events()).toEqual([]);
    });
  });

  describe('raw app namespace', () => {
    it('byAppId filters data_type apps and data_id appId', async () => {
      const { os, fetch } = makeOs({ data: { dataUpdates: [] } });
      await os.query.raw.byAppId('acme-track', {
        accountId: 'alice.near',
        limit: 10,
      });
      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toMatch(/dataId: \{\s*_eq: \$appId/);
      expect(body.variables).toMatchObject({
        dataType: 'apps',
        appId: 'acme-track',
        accountId: 'alice.near',
      });
    });

    it('byAppJsonContains adds a JSONB contains filter', async () => {
      const { os, fetch } = makeOs({ data: { dataUpdates: [] } });
      await os.query.raw.byAppJsonContains('acme-track', { status: 'shipped' });
      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toMatch(/valueJson: \{\s*_contains: \$contains/);
      expect(body.variables).toMatchObject({
        dataType: 'apps',
        appId: 'acme-track',
        contains: { status: 'shipped' },
      });
    });

    it('byAppPrefix filters appsCurrent by appId and slash-bounded prefix', async () => {
      const { os, fetch } = makeOs({ data: { appsCurrent: [] } });
      await os.query.raw.byAppPrefix('acme-track', 'lot');
      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toMatch(/appsCurrent\(/);
      expect(body.query).toMatch(/dataId: \{\s*_eq: \$appId/);
      expect(body.query).toMatch(/_or:/);
      expect(body.query).toMatch(/appRelpath: \{\s*_eq: \$prefix/);
      expect(body.query).toMatch(/appRelpath: \{\s*_like: \$prefixLike/);
      expect(body.query).toMatch(/operation: \{\s*_eq: "set"/);
      expect(body.variables).toEqual({
        appId: 'acme-track',
        prefix: 'lot',
        prefixLike: 'lot/%',
      });
    });

    it('byAppPrefix normalizes trailing slashes', async () => {
      const { os, fetch } = makeOs({ data: { appsCurrent: [] } });
      await os.query.raw.byAppPrefix('acme-track', 'lot/');
      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({
        appId: 'acme-track',
        prefix: 'lot',
        prefixLike: 'lot/%',
      });
    });

    it('byAppPrefix escapes LIKE wildcards in the prefix', async () => {
      const { os, fetch } = makeOs({ data: { appsCurrent: [] } });
      await os.query.raw.byAppPrefix('acme-track', 'lot_100%');
      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toEqual({
        appId: 'acme-track',
        prefix: 'lot_100%',
        prefixLike: 'lot\\_100\\%/%',
      });
    });

    it('byAppPrefix forwards accountId, limit, and offset', async () => {
      const { os, fetch } = makeOs({ data: { appsCurrent: [] } });
      await os.query.raw.byAppPrefix('acme-track', 'lot', {
        accountId: 'alice.near',
        limit: 10,
        offset: 5,
      });
      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toMatch(/accountId: \{\s*_eq: \$accountId/);
      expect(body.query).toMatch(/limit: 10/);
      expect(body.query).toMatch(/offset: 5/);
      expect(body.variables).toMatchObject({
        appId: 'acme-track',
        accountId: 'alice.near',
        prefix: 'lot',
      });
    });

    it('byAppPrefix with an empty prefix omits the relpath predicate', async () => {
      const { os, fetch } = makeOs({ data: { appsCurrent: [] } });
      await os.query.raw.byAppPrefix('acme-track', '');
      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toMatch(/appsCurrent\(/);
      expect(body.query).toMatch(/dataId: \{\s*_eq: \$appId/);
      expect(body.query).not.toMatch(/appRelpath:\s*\{/);
      expect(body.query).not.toMatch(/\$prefix/);
      expect(body.query).toMatch(/appRelpath/);
      expect(body.query).toMatch(/operation: \{\s*_eq: "set"/);
      expect(body.variables).toEqual({ appId: 'acme-track' });
    });

    it('byAppPrefix contains adds a JSONB filter on the folder', async () => {
      const { os, fetch } = makeOs({ data: { appsCurrent: [] } });
      await os.query.raw.byAppPrefix('acme-track', 'lot', {
        contains: { status: 'open' },
      });
      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toMatch(/valueJson: \{\s*_contains: \$contains/);
      expect(body.query).toMatch(/appRelpath: \{\s*_eq: \$prefix/);
      expect(body.variables).toMatchObject({
        appId: 'acme-track',
        prefix: 'lot',
        contains: { status: 'open' },
      });
    });

    it('byAppPrefix includeDeleted keeps tombstones', async () => {
      const { os, fetch } = makeOs({ data: { appsCurrent: [] } });
      await os.query.raw.byAppPrefix('acme-track', 'lot', {
        includeDeleted: true,
      });
      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).not.toMatch(/operation:\s*\{/);
      expect(body.variables).toEqual({
        appId: 'acme-track',
        prefix: 'lot',
        prefixLike: 'lot/%',
      });
    });

    it('escapeLike treats backslash, percent, and underscore as literals', () => {
      expect(escapeLike('lot_100%')).toBe('lot\\_100\\%');
      expect(escapeLike('a\\b%c_d')).toBe('a\\\\b\\%c\\_d');
      expect(normalizeAppPrefix(' /lot/foo/ ')).toBe('lot/foo');
      expect(normalizeAppPrefix('/')).toBe('');
    });
  });

  describe('socialSpend.events()', () => {
    it('orders by height then id and pages with a composite before keyset', async () => {
      const { os, fetch } = makeOs({ data: { socialSpendEvents: [] } });
      await os.query.socialSpend.events({
        limit: 10,
        beforeBlockHeight: 100,
        beforeId: 'evt-9',
      });
      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toMatch(
        /orderBy: \[\{blockHeight: DESC\}, \{id: DESC\}\]/
      );
      expect(body.query).toContain('blockHeight: {_lt: $beforeBlockHeight}');
      expect(body.query).toContain('id: {_lt: $beforeId}');
      expect(body.variables).toMatchObject({
        limit: 10,
        beforeBlockHeight: 100,
        beforeId: 'evt-9',
        offset: 0,
      });
    });

    it('keeps height-only beforeBlockHeight as a range cut', async () => {
      const { os, fetch } = makeOs({ data: { socialSpendEvents: [] } });
      await os.query.socialSpend.events({
        minBlockHeight: 10,
        beforeBlockHeight: 100,
        limit: 5,
      });
      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.query).toContain('blockHeight: { _gte: $minBlockHeight');
      expect(body.query).toContain('_lt: $beforeBlockHeight');
      expect(body.query).not.toContain('$beforeId');
      expect(body.variables.beforeId).toBeUndefined();
    });
  });

  describe('socialSpend.viewerAmplifiedForPostPaths()', () => {
    it('filters boost_post events by spender and target paths', async () => {
      const { os, fetch } = makeOs({
        data: {
          socialSpendEvents: [
            { targetId: 'alice.near/post/1', spenderId: 'carol.near' },
          ],
        },
      });
      const map = await os.query.socialSpend.viewerAmplifiedForPostPaths(
        'carol.near',
        ['alice.near/post/1', 'bob.near/post/2']
      );
      expect(map).toEqual({
        'alice.near/post/1': true,
        'bob.near/post/2': false,
      });
      const body = JSON.parse(
        (fetch.mock.calls[0][1] as RequestInit).body as string
      );
      expect(body.variables).toMatchObject({
        spenderId: 'carol.near',
        action: 'boost_post',
        targetType: 'post',
        targetIds: ['alice.near/post/1', 'bob.near/post/2'],
      });
      // Headroom for repeat amplifies so every path can appear once.
      expect(body.variables.limit).toBeGreaterThanOrEqual(200);
    });
  });
});
