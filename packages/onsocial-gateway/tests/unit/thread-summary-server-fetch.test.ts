import { afterEach, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { config } from '../../src/config/index.js';
import { summariesRouter } from '../../src/routes/summaries.js';

/**
 * The app paints 12 direct replies (`THREAD_REPLY_FIRST_PAGE` / feed window).
 * The summary must ignore that window and read the thread from Hasura.
 */
const CLIENT_REPLY_WINDOW = 12;
const THREAD_SIZE = 80;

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

  it('loads a thread larger than the client window from Hasura and caps it', async () => {
    mutable.nearAiApiKey = 'test-key';
    mutable.threadSummaryMaxReplies = 60;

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
          JSON.stringify({ data: { threadReplies: replyRows(THREAD_SIZE) } }),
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

    expect(res.status).toBe(200);
    expect(replyLimit).toBe(60);
    expect(replyLimit).toBeGreaterThan(CLIENT_REPLY_WINDOW);
    const ids = [...modelInput.matchAll(/replyId="([^"]+)"/g)].map(
      (match) => match[1]
    );
    expect(ids).toHaveLength(61);
    expect(ids[0]).toBe('root');
    expect(ids).toContain('r79');
    expect(ids).not.toContain('r0');
    expect(ids.length - 1).toBeGreaterThan(CLIENT_REPLY_WINDOW);
    const hasuraBodies = fetchImpl.mock.calls
      .map((call) => String((call[1] as RequestInit | undefined)?.body ?? ''))
      .filter(
        (body) =>
          body.includes('threadReplies') || body.includes('postsCurrent')
      );
    expect(hasuraBodies.join('\n')).not.toContain('clientReplies');
  });
});
