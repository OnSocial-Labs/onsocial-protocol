import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockSummarize, mockTighten, mockLog } = vi.hoisted(() => ({
  mockSummarize: vi.fn(),
  mockTighten: vi.fn(),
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

vi.mock(
  '../../src/services/summaries/tighten-draft.js',
  async (importOriginal) => {
    const actual =
      await importOriginal<
        typeof import('../../src/services/summaries/tighten-draft.js')
      >();
    return {
      ...actual,
      tightenDraft: (...args: unknown[]) => mockTighten(...args),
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
  SUMMARY_VIEWER_HEADER,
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

  it('returns 401 without the service key', async () => {
    const res = await request(createApp())
      .post('/summaries/thread')
      .set(SUMMARY_VIEWER_HEADER, 'alice.near')
      .send({ author: 'alice.near', postId: 'root-post' });
    expect(res.status).toBe(401);
    expect(res.body.code).toBe('service_key_required');
    expect(mockSummarize).not.toHaveBeenCalled();
  });

  it('returns 401 for a viewer JWT without the service key', async () => {
    const res = await request(
      createApp({ accountId: 'viewer.near', method: 'jwt' })
    )
      .post('/summaries/thread')
      .set(SUMMARY_VIEWER_HEADER, 'viewer.near')
      .send({ author: 'alice.near', postId: 'root-post' });
    expect(res.status).toBe(401);
    expect(mockSummarize).not.toHaveBeenCalled();
  });

  it('keeps a separate rate-limit bucket per viewer', async () => {
    const app = createApp({ accountId: 'onsocial.near', method: 'apikey' });
    const send = (viewer: string) =>
      request(app)
        .post('/summaries/thread')
        .set(SUMMARY_VIEWER_HEADER, viewer)
        .send({ author: 'alice.near', postId: 'root-post' });
    const alice = await send('alice.near');
    const bob = await send('bob.near');
    const aliceAgain = await send('alice.near');
    expect(alice.status).toBe(200);
    expect(bob.status).toBe(200);
    expect(alice.headers['x-ratelimit-remaining']).toBe(
      bob.headers['x-ratelimit-remaining']
    );
    expect(Number(aliceAgain.headers['x-ratelimit-remaining'])).toBe(
      Number(alice.headers['x-ratelimit-remaining']) - 1
    );
  });

  it('returns bullets and logs one line without reply text', async () => {
    const res = await request(
      createApp({ accountId: 'onsocial.near', method: 'apikey' })
    )
      .post('/summaries/thread')
      .set(SUMMARY_VIEWER_HEADER, 'viewer.near')
      .send({ author: 'Alice.near', postId: 'root-post' });

    expect(res.status).toBe(200);
    expect(res.body.bullets).toHaveLength(1);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-ratelimit-limit']).toBeDefined();
    expect(mockSummarize).toHaveBeenCalledWith(
      'alice.near',
      'root-post',
      expect.objectContaining({ scope: 'thread' })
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

  it('forwards piece scope without changing the thread default', async () => {
    const app = createApp({ accountId: 'onsocial.near', method: 'apikey' });
    await request(app)
      .post('/summaries/thread')
      .send({ author: 'alice.near', postId: 'root-post', scope: 'piece' });
    expect(mockSummarize).toHaveBeenCalledWith(
      'alice.near',
      'root-post',
      expect.objectContaining({ scope: 'piece' })
    );
    mockSummarize.mockClear();
    await request(app)
      .post('/summaries/thread')
      .send({ author: 'alice.near', postId: 'root-post', scope: 'nope' });
    expect(mockSummarize).toHaveBeenCalledWith(
      'alice.near',
      'root-post',
      expect.objectContaining({ scope: 'thread' })
    );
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
    const res = await request(
      createApp({ accountId: 'onsocial.near', method: 'apikey' })
    )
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
    const res = await request(
      createApp({ accountId: 'onsocial.near', method: 'apikey' })
    )
      .post('/summaries/thread')
      .send({ author: 'alice.near', postId: 'root-post' });
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('thread_not_public');
  });

  it('rejects a missing post id', async () => {
    const res = await request(
      createApp({ accountId: 'onsocial.near', method: 'apikey' })
    )
      .post('/summaries/thread')
      .send({ author: 'alice.near' });
    expect(res.status).toBe(400);
    expect(mockSummarize).not.toHaveBeenCalled();
    expect(mockLog).not.toHaveBeenCalled();
  });
});

describe('POST /summaries/tighten', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTighten.mockResolvedValue({
      outcome: 'ok',
      status: 200,
      text: 'Ship on Friday.',
      inferenceId: 'cmpl-t',
      model: 'z-ai/glm-5.3-flash',
      latencyMs: 12,
      usage: { promptTokens: 5, completionTokens: 4, totalTokens: 9 },
    });
  });

  it('returns 401 without the service key', async () => {
    const res = await request(createApp())
      .post('/summaries/tighten')
      .send({ text: 'Ship Friday.' });
    expect(res.status).toBe(401);
    expect(mockTighten).not.toHaveBeenCalled();
  });

  it('returns polished text', async () => {
    const res = await request(
      createApp({ accountId: 'onsocial.near', method: 'apikey' })
    )
      .post('/summaries/tighten')
      .set(SUMMARY_VIEWER_HEADER, 'alice.near')
      .send({ text: 'Ship Friday.' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ text: 'Ship on Friday.' });
    expect(mockTighten).toHaveBeenCalledWith(
      'Ship Friday.',
      expect.objectContaining({ mode: 'tighten' })
    );
  });

  it('passes clarify mode through', async () => {
    const res = await request(
      createApp({ accountId: 'onsocial.near', method: 'apikey' })
    )
      .post('/summaries/tighten')
      .set(SUMMARY_VIEWER_HEADER, 'alice.near')
      .send({ text: 'Ship Friday.', mode: 'clarify' });
    expect(res.status).toBe(200);
    expect(mockTighten).toHaveBeenCalledWith(
      'Ship Friday.',
      expect.objectContaining({ mode: 'clarify' })
    );
  });

  it('passes sharpen mode through', async () => {
    const res = await request(
      createApp({ accountId: 'onsocial.near', method: 'apikey' })
    )
      .post('/summaries/tighten')
      .set(SUMMARY_VIEWER_HEADER, 'alice.near')
      .send({ text: 'Ship Friday.', mode: 'sharpen' });
    expect(res.status).toBe(200);
    expect(mockTighten).toHaveBeenCalledWith(
      'Ship Friday.',
      expect.objectContaining({ mode: 'sharpen' })
    );
  });

  it('rejects empty text', async () => {
    const res = await request(
      createApp({ accountId: 'onsocial.near', method: 'apikey' })
    )
      .post('/summaries/tighten')
      .send({ text: '   ' });
    expect(res.status).toBe(400);
    expect(mockTighten).not.toHaveBeenCalled();
  });
});
