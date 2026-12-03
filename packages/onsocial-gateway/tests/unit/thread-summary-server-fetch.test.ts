import { afterEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { config } from '../../src/config/index.js';
import { summariesRouter } from '../../src/routes/summaries.js';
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
    vi.unstubAllGlobals();
  });

  async function summarizeFixture(threadSize: number) {
    mutable.nearAiApiKey = 'test-key';
    mutable.threadSummaryMaxReplies = THREAD_SUMMARY_REPLY_CAP;

    let replyLimit: number | undefined;
    let modelInput = '';
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      const target = String(url);
      const payload = JSON.parse(String(init?.body ?? '{}')) as {
        query?: string;
        variables?: { limit?: number };
        messages?: Array<{ role?: string; content?: string }>;
      };

      if (target.includes('/chat/completions')) {
        modelInput =
          payload.messages?.find((message) => message.role === 'user')
            ?.content ?? '';
        return new Response(
          JSON.stringify({
            id: 'chatcmpl-server',
            model: 'z-ai/glm-5.3-flash',
            choices: [{ message: { content: '{"bullets":[]}' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }

      const query = payload.query ?? '';
      if (query.includes('threadReplies')) {
        replyLimit = payload.variables?.limit;
        return new Response(
          JSON.stringify({ data: { threadReplies: replyRows(threadSize) } }),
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
    app.use('/summaries', summariesRouter);
    const res = await request(app)
      .post('/summaries/thread')
      .send({ author: 'alice.near', postId: 'root' });
    const ids = [...modelInput.matchAll(/replyId="([^"]+)"/g)].map(
      (match) => match[1]
    );
    return { res, replyLimit, ids };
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
});
