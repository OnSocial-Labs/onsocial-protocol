import { afterEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { config } from '../../src/config/index.js';
import { summariesRouter } from '../../src/routes/summaries.js';
import { clearThreadSummaryCache } from '../../src/services/summaries/thread-summary-cache.js';
import { THREAD_SUMMARY_REPLY_CAP } from '../../src/services/summaries/thread-summary.js';

/**
 * The app paints 12 direct replies (`THREAD_REPLY_FIRST_PAGE` / feed window).
 * The summary must ignore that window and read the thread from Hasura.
 */
const CLIENT_REPLY_WINDOW = 12;

const mutable = config as {
  nearAiApiKey: string;
  threadSummaryMaxReplies: number;
};

function replyRows(count: number) {
  return Array.from({ length: count }, (_, index) => ({
    replyAuthor: 'bob.near',
    replyId: `r${index}`,
    value: JSON.stringify({ text: `Point ${index} stands.` }),
    blockHeight: index + 2,
    parentPath: 'alice.near/post/root',
    groupId: '',
  })).reverse();
}

describe('POST /summaries/thread server fetch', () => {
  const previousKey = config.nearAiApiKey;
  const previousCap = config.threadSummaryMaxReplies;

  afterEach(() => {
    mutable.nearAiApiKey = previousKey;
    mutable.threadSummaryMaxReplies = previousCap;
    clearThreadSummaryCache();
    vi.unstubAllGlobals();
  });

  function postedIds(modelInput: string): string[] {
    return modelInput.split('\n').flatMap((line) => {
      try {
        const parsed = JSON.parse(line) as { replyId?: string };
        return typeof parsed.replyId === 'string' ? [parsed.replyId] : [];
      } catch {
        return [];
      }
    });
  }

  async function summarizeFixture(
    threadSize: number,
    visibility?: (replyId: string) => {
      audiences: string;
      isGroupContent: boolean;
    },
    customRows?: ReturnType<typeof replyRows>
  ) {
    mutable.nearAiApiKey = 'test-key';
    mutable.threadSummaryMaxReplies = THREAD_SUMMARY_REPLY_CAP;
    clearThreadSummaryCache();

    let replyLimit: number | undefined;
    let replyQuery = '';
    let modelInput = '';
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      const target = String(url);
      const payload = JSON.parse(String(init?.body ?? '{}')) as {
        query?: string;
        variables?: {
          limit?: number;
          ids?: string[];
          rootPath?: string;
        };
        messages?: Array<{ role?: string; content?: string }>;
      };

      if (target.includes('/chat/completions')) {
        // Prefer the data user turn (first) — reinforce appends a second user line.
        modelInput =
          payload.messages?.find((message) => message.role === 'user')
            ?.content ?? '';
        const citeId =
          postedIds(modelInput)[0] ??
          payload.messages
            ?.map((message) => message.content ?? '')
            .join('\n')
            .match(/"replyId":"([^"]+)"/)?.[1] ??
          'root';
        return new Response(
          JSON.stringify({
            id: 'chatcmpl-server',
            model: 'z-ai/glm-5.3-flash',
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    bullets: [
                      {
                        text: 'The thread has a clear standing point.',
                        replyId: citeId,
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const query = payload.query ?? '';
      if (query.includes('threadReplies')) {
        replyQuery = query;
        if (replyLimit == null) replyLimit = payload.variables?.limit;
        return new Response(
          JSON.stringify({
            data: {
              threadReplies: customRows ?? replyRows(threadSize),
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (query.includes('postsCurrent') && payload.variables?.ids) {
        const ids = payload.variables.ids as string[];
        const authorById = new Map(
          (customRows ?? []).map((row) => [row.replyId, row.replyAuthor])
        );
        return new Response(
          JSON.stringify({
            data: {
              postsCurrent: ids.map((replyId) => ({
                accountId: authorById.get(replyId) ?? 'bob.near',
                postId: replyId,
                parentPath:
                  customRows?.find((row) => row.replyId === replyId)
                    ?.parentPath ?? 'alice.near/post/root',
                groupId: '',
                isGroupContent: visibility?.(replyId).isGroupContent ?? false,
                audiences: visibility?.(replyId).audiences ?? '',
              })),
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      if (query.includes('postsCurrent')) {
        return new Response(
          JSON.stringify({
            data: {
              postsCurrent: [
                {
                  accountId: 'alice.near',
                  postId: 'root',
                  value: JSON.stringify({ text: 'Root post.' }),
                  blockHeight: 1,
                  parentPath: '',
                  groupId: '',
                  isGroupContent: false,
                  audiences: '',
                },
              ],
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      return new Response(JSON.stringify({ data: {} }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchImpl);

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.auth = {
        accountId: 'onsocial.near',
        method: 'apikey',
        tier: 'service',
        iat: 0,
        exp: 0,
      };
      next();
    });
    app.use('/summaries', summariesRouter);
    const res = await request(app)
      .post('/summaries/thread')
      .send({ author: 'alice.near', postId: 'root' });
    return { res, replyLimit, replyQuery, ids: postedIds(modelInput) };
  }

  it('fetches the whole thread from Hasura when it fits under the cap', async () => {
    const { res, replyLimit, ids } = await summarizeFixture(80);
    expect(res.status).toBe(200);
    expect(replyLimit).toBe(THREAD_SUMMARY_REPLY_CAP + 1);
    expect(replyLimit).toBeGreaterThan(CLIENT_REPLY_WINDOW);
    expect(ids).toHaveLength(81);
    expect(ids[0]).toBe('root');
    expect(ids[1]).toBe('r0');
    expect(ids.at(-1)).toBe('r79');
  });

  it('fetches one past the cap and sends only the latest replies above it', async () => {
    const total = THREAD_SUMMARY_REPLY_CAP + 40;
    const { res, replyLimit, ids } = await summarizeFixture(total);
    expect(res.status).toBe(200);
    expect(replyLimit).toBe(THREAD_SUMMARY_REPLY_CAP + 1);
    expect(ids).toHaveLength(THREAD_SUMMARY_REPLY_CAP + 1);
    expect(ids[0]).toBe('root');
    expect(ids[1]).toBe('r40');
    expect(ids.at(-1)).toBe(`r${total - 1}`);
    expect(ids).not.toContain('r0');
    expect(ids.length - 1).toBeGreaterThan(CLIENT_REPLY_WINDOW);
  });

  it('drops replies that are gated or have unreadable audiences', async () => {
    const { res, ids } = await summarizeFixture(3, (replyId) => {
      if (replyId === 'r0') {
        return { audiences: '|standing|', isGroupContent: false };
      }
      if (replyId === 'r1') {
        return { audiences: '[not-json', isGroupContent: false };
      }
      return { audiences: '', isGroupContent: false };
    });
    expect(res.status).toBe(200);
    expect(ids).toContain('root');
    expect(ids).toContain('r2');
    expect(ids).not.toContain('r0');
    expect(ids).not.toContain('r1');
  });

  it('reads direct and nested replies when the opened post itself has a parent', async () => {
    mutable.nearAiApiKey = 'test-key';
    mutable.threadSummaryMaxReplies = THREAD_SUMMARY_REPLY_CAP;
    clearThreadSummaryCache();

    const openedPath = 'bob.near/post/mid';
    let modelInput = '';
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      const target = String(url);
      const payload = JSON.parse(String(init?.body ?? '{}')) as {
        query?: string;
        variables?: {
          accountId?: string;
          postId?: string;
          ids?: string[];
          parents?: string[];
          rootPath?: string;
        };
        messages?: Array<{ role?: string; content?: string }>;
      };
      if (target.includes('/chat/completions')) {
        modelInput =
          payload.messages?.find((message) => message.role === 'user')
            ?.content ?? '';
        const citeId = postedIds(modelInput)[0] ?? 'mid';
        return new Response(
          JSON.stringify({
            id: 'chatcmpl-mid',
            model: 'z-ai/glm-5.3-flash',
            choices: [
              {
                message: {
                  content: JSON.stringify({
                    bullets: [
                      {
                        text: 'Opened mid-thread with nested replies.',
                        replyId: citeId,
                      },
                    ],
                  }),
                },
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      const query = payload.query ?? '';
      if (query.includes('threadReplies')) {
        const parents = payload.variables?.parents ?? [];
        const rootPath = payload.variables?.rootPath ?? '';
        const rows =
          rootPath === openedPath
            ? []
            : [
                {
                  replyAuthor: 'cara.near',
                  replyId: 'direct-1',
                  value: JSON.stringify({ text: 'Ship it Friday.' }),
                  blockHeight: 4,
                  parentPath: openedPath,
                  groupId: '',
                },
                {
                  replyAuthor: 'dee.near',
                  replyId: 'nested-1',
                  value: JSON.stringify({ text: 'Monday is better.' }),
                  blockHeight: 5,
                  parentPath: 'cara.near/post/direct-1',
                  groupId: '',
                },
                {
                  replyAuthor: 'eve.near',
                  replyId: 'sibling-1',
                  value: JSON.stringify({ text: 'A side thread.' }),
                  blockHeight: 6,
                  parentPath: 'alice.near/post/root',
                  groupId: '',
                },
              ].filter((row) =>
                parents.length === 0 ? false : parents.includes(row.parentPath)
              );
        return new Response(JSON.stringify({ data: { threadReplies: rows } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (query.includes('postsCurrent') && payload.variables?.ids) {
        const byId: Record<string, { accountId: string; parentPath: string }> =
          {
            'direct-1': { accountId: 'cara.near', parentPath: openedPath },
            'nested-1': {
              accountId: 'dee.near',
              parentPath: 'cara.near/post/direct-1',
            },
            'sibling-1': {
              accountId: 'eve.near',
              parentPath: 'alice.near/post/root',
            },
          };
        return new Response(
          JSON.stringify({
            data: {
              postsCurrent: (payload.variables.ids ?? []).flatMap((replyId) => {
                const row = byId[replyId];
                if (!row) return [];
                return [
                  {
                    accountId: row.accountId,
                    postId: replyId,
                    parentPath: row.parentPath,
                    groupId: '',
                    isGroupContent: false,
                    audiences: '',
                  },
                ];
              }),
            },
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (query.includes('postsCurrent')) {
        const postId = payload.variables?.postId;
        const row =
          postId === 'mid'
            ? {
                accountId: 'bob.near',
                postId: 'mid',
                value: JSON.stringify({ text: 'Opened in the middle.' }),
                blockHeight: 3,
                parentPath: 'alice.near/post/root',
                groupId: '',
                isGroupContent: false,
                audiences: '',
              }
            : {
                accountId: 'alice.near',
                postId: 'root',
                value: JSON.stringify({ text: 'Top of the thread.' }),
                blockHeight: 1,
                parentPath: '',
                groupId: '',
                isGroupContent: false,
                audiences: '',
              };
        return new Response(JSON.stringify({ data: { postsCurrent: [row] } }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ data: {} }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      });
    });
    vi.stubGlobal('fetch', fetchImpl);

    const app = express();
    app.use(express.json());
    app.use((req, _res, next) => {
      req.auth = {
        accountId: 'onsocial.near',
        method: 'apikey',
        tier: 'service',
        iat: 0,
        exp: 0,
      };
      next();
    });
    app.use('/summaries', summariesRouter);
    const res = await request(app)
      .post('/summaries/thread')
      .send({ author: 'bob.near', postId: 'mid' });
    const ids = postedIds(modelInput);
    expect(res.status).toBe(200);
    expect(res.body.replyCount).toBe(2);
    expect(ids).toContain('mid');
    expect(ids).toContain('direct-1');
    expect(ids).toContain('nested-1');
    expect(ids).not.toContain('sibling-1');
  });

  it('reads a nested reply into the model payload with the direct reply', async () => {
    const { res, replyQuery, ids } = await summarizeFixture(0, undefined, [
      {
        replyAuthor: 'bob.near',
        replyId: 'direct-1',
        value: JSON.stringify({ text: 'Ship it Friday.' }),
        blockHeight: 4,
        parentPath: 'alice.near/post/root',
        groupId: '',
      },
      {
        replyAuthor: 'cara.near',
        replyId: 'nested-1',
        value: JSON.stringify({ text: 'Monday is better.' }),
        blockHeight: 5,
        parentPath: 'bob.near/post/direct-1',
        groupId: '',
      },
    ]);
    expect(res.status).toBe(200);
    expect(replyQuery).toContain('parentPath');
    expect(replyQuery).not.toContain('rootPath');
    expect(ids).toContain('root');
    expect(ids).toContain('direct-1');
    expect(ids).toContain('nested-1');
    expect(ids).toHaveLength(3);
  });
});
