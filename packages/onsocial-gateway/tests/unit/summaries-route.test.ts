import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockSummarize, mockLog } = vi.hoisted(() => ({
  mockSummarize: vi.fn(),
  mockLog: vi.fn(),
}));

vi.mock(
  '../../src/services/summaries/thread-summary.js',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('../../src/services/summaries/thread-summary.js')
      >();
    return {
      ...actual,
      summarizeThread: (...args: unknown[]) => mockSummarize(...args),
    };
  }
);

vi.mock('../../src/logger.js', () => ({
  logger: {
    info: (...args: unknown[]) => mockLog(...args),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

import express from 'express';
import request from 'supertest';
import {
  summariesRouter,
  summaryRateLimit,
} from '../../src/routes/summaries.js';

function createApp(auth?: { accountId: string; method: 'jwt' | 'apikey' }) {
  const app = express();
  app.use(express.json());
  app.use((req, _res, next) => {
    if (auth) {
      req.auth = {
        accountId: auth.accountId,
        method: auth.method,
        tier: 'free',
        iat: 0,
        exp: 0,
      };
    }
    next();
  });
  app.use('/summaries', summaryRateLimit, summariesRouter);
  return app;
}

describe('POST /summaries/thread', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockSummarize.mockResolvedValue({
      outcome: 'ok',
      status: 200,
      bullets: [
        {
          text: 'They agreed to ship Friday.',
          replyId: 'r1',
          author: 'bob.near',
        },
      ],
      inferenceId: 'chatcmpl-9',
      model: 'z-ai/glm-5.3-flash',
      latencyMs: 42,
      usage: { promptTokens: 11, completionTokens: 7, totalTokens: 18 },
    });
  });

  it('returns bullets and logs one line without reply text', async () => {
    const res = await request(
      createApp({ accountId: 'viewer.near', method: 'jwt' })
    )
      .post('/summaries/thread')
      .send({ author: 'Alice.near', postId: 'root-post' });

    expect(res.status).toBe(200);
    expect(res.body.bullets).toHaveLength(1);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-ratelimit-limit']).toBeDefined();
    expect(mockSummarize).toHaveBeenCalledWith(
      'alice.near',
      'root-post',
      expect.any(Object)
    );
    expect(mockLog).toHaveBeenCalledTimes(1);
    const [fields, message] = mockLog.mock.calls[0] as [
      Record<string, unknown>,
      string,
    ];
    expect(message).toBe('thread summary');
    expect(fields).toMatchObject({
      wallet: 'viewer.near',
      threadId: 'alice.near/post/root-post',
      inferenceId: 'chatcmpl-9',
      model: 'z-ai/glm-5.3-flash',
      latencyMs: 42,
      promptTokens: 11,
      completionTokens: 7,
      totalTokens: 18,
      outcome: 'ok',
    });
    expect(JSON.stringify(fields)).not.toContain('They agreed');
  });

  it('logs a service key as an unknown wallet', async () => {
    await request(createApp({ accountId: 'onsocial.near', method: 'apikey' }))
      .post('/summaries/thread')
      .send({ author: 'alice.near', postId: 'root-post' });
    const [fields] = mockLog.mock.calls[0] as [Record<string, unknown>];
    expect(fields.wallet).toBeNull();
  });

  it('returns summary_unavailable when the key is missing', async () => {
    mockSummarize.mockResolvedValue({
      outcome: 'unavailable',
      status: 503,
      code: 'summary_unavailable',
      bullets: [],
      inferenceId: null,
      model: 'z-ai/glm-5.3-flash',
      latencyMs: 1,
      usage: null,
    });
    const res = await request(createApp())
      .post('/summaries/thread')
      .send({ author: 'alice.near', postId: 'root-post' });
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('summary_unavailable');
  });

  it('refuses a non-public thread', async () => {
    mockSummarize.mockResolvedValue({
      outcome: 'not_public',
      status: 403,
      code: 'thread_not_public',
      bullets: [],
      inferenceId: null,
      model: 'z-ai/glm-5.3-flash',
      latencyMs: 3,
      usage: null,
    });
    const res = await request(createApp())
      .post('/summaries/thread')
      .send({ author: 'alice.near', postId: 'root-post' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('thread_not_public');
  });

  it('rejects a missing post id', async () => {
    const res = await request(createApp())
      .post('/summaries/thread')
      .send({ author: 'alice.near' });
    expect(res.status).toBe(400);
    expect(mockSummarize).not.toHaveBeenCalled();
    expect(mockLog).not.toHaveBeenCalled();
  });
});
