import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockSummarize, mockTighten, mockLog, mockLoadThread } = vi.hoisted(
  () => ({
    mockSummarize: vi.fn(),
    mockTighten: vi.fn(),
    mockLog: vi.fn(),
    mockLoadThread: vi.fn(),
  })
);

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

vi.mock('../../src/services/summaries/load-thread.js', () => ({
  loadSummaryThread: (...args: unknown[]) => mockLoadThread(...args),
}));

vi.mock('../../src/logger.js', () => ({
  logger: {
    info: (...args: unknown[]) => mockLog(...args),
    warn: vi.fn(),
    error: vi.fn(),
  },
}));

import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import { config } from '../../src/config/index.js';
import {
  SUMMARY_CLIENT_IP_HEADER,
  SUMMARY_VIEWER_TOKEN_HEADER,
  summariesRouter,
  summaryRateLimit,
} from '../../src/routes/summaries.js';

function viewerJwt(
  accountId: string,
  expiresInSec = 600,
  secret: string = config.jwtSecret
): string {
  return jwt.sign(
    {
      accountId,
      tier: 'free',
      kind: 'access',
      exp: Math.floor(Date.now() / 1000) + expiresInSec,
    },
    secret
  );
}

function summaryOk() {
  return {
    outcome: 'ok' as const,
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
  };
}

function summaryNotPublic() {
  return {
    outcome: 'not_public' as const,
    status: 403,
    code: 'thread_not_public' as const,
    bullets: [],
    inferenceId: null,
    model: 'z-ai/glm-5.3-flash',
    latencyMs: 3,
    usage: null,
  };
}

/** Drive the route's loadThread closure so the verified viewer is observable. */
function summarizeFromLoad(): void {
  mockSummarize.mockImplementation(
    async (
      _author: unknown,
      _postId: unknown,
      deps: { loadThread: () => Promise<{ kind: string }> }
    ) => {
      const loaded = await deps.loadThread();
      return loaded.kind === 'not_public' ? summaryNotPublic() : summaryOk();
    }
  );
}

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

describe('summary viewer token', () => {
  it('names the header the app proxy forwards', () => {
    expect(SUMMARY_VIEWER_TOKEN_HEADER).toBe('x-onsocial-viewer-token');
  });
});

describe('POST /summaries/thread', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockLoadThread.mockReset();
    mockSummarize.mockResolvedValue(summaryOk());
  });

  it('returns 401 without the service key', async () => {
    const res = await request(createApp())
      .post('/summaries/thread')
      .set('x-onsocial-viewer', 'alice.near')
      .set(SUMMARY_VIEWER_TOKEN_HEADER, viewerJwt('alice.near'))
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
      .set(SUMMARY_VIEWER_TOKEN_HEADER, viewerJwt('viewer.near'))
      .send({ author: 'alice.near', postId: 'root-post' });
    expect(res.status).toBe(401);
    expect(mockSummarize).not.toHaveBeenCalled();
  });

  it('keeps a separate rate-limit bucket per verified viewer', async () => {
    const app = createApp({ accountId: 'onsocial.near', method: 'apikey' });
    const send = (accountId: string) =>
      request(app)
        .post('/summaries/thread')
        .set('x-onsocial-viewer', 'intruder.near')
        .set(SUMMARY_VIEWER_TOKEN_HEADER, viewerJwt(accountId))
        .send({ author: 'alice.near', postId: 'root-post' });
    const alice = await send('bucket-alice.near');
    const bob = await send('bucket-bob.near');
    const aliceAgain = await send('bucket-alice.near');
    expect(alice.status).toBe(200);
    expect(bob.status).toBe(200);
    expect(alice.headers['x-ratelimit-remaining']).toBe(
      bob.headers['x-ratelimit-remaining']
    );
    expect(Number(aliceAgain.headers['x-ratelimit-remaining'])).toBe(
      Number(alice.headers['x-ratelimit-remaining']) - 1
    );
  });

  it('keeps a separate rate-limit bucket per logged-out visitor IP', async () => {
    const app = createApp({ accountId: 'onsocial.near', method: 'apikey' });
    const send = (ip: string) =>
      request(app)
        .post('/summaries/thread')
        .set(SUMMARY_CLIENT_IP_HEADER, ip)
        .send({ author: 'alice.near', postId: 'root-post' });
    const alice = await send('203.0.113.10');
    const bob = await send('2001:db8::11');
    const aliceAgain = await send('203.0.113.10');
    expect(alice.status).toBe(200);
    expect(bob.status).toBe(200);
    expect(alice.headers['x-ratelimit-remaining']).toBe(
      bob.headers['x-ratelimit-remaining']
    );
    expect(Number(aliceAgain.headers['x-ratelimit-remaining'])).toBe(
      Number(alice.headers['x-ratelimit-remaining']) - 1
    );
  });

  it('ignores a visitor IP header without the service key', async () => {
    const spoof = '203.0.113.77';
    const denied = await request(
      createApp({ accountId: 'viewer.near', method: 'jwt' })
    )
      .post('/summaries/thread')
      .set(SUMMARY_CLIENT_IP_HEADER, spoof)
      .send({ author: 'alice.near', postId: 'root-post' });
    expect(denied.status).toBe(401);

    const app = createApp({ accountId: 'onsocial.near', method: 'apikey' });
    const first = await request(app)
      .post('/summaries/thread')
      .set(SUMMARY_CLIENT_IP_HEADER, spoof)
      .send({ author: 'alice.near', postId: 'root-post' });
    const other = await request(app)
      .post('/summaries/thread')
      .set(SUMMARY_CLIENT_IP_HEADER, '203.0.113.78')
      .send({ author: 'alice.near', postId: 'root-post' });
    expect(first.status).toBe(200);
    expect(first.headers['x-ratelimit-remaining']).toBe(
      other.headers['x-ratelimit-remaining']
    );
  });

  it('shares the socket IP when the visitor IP is not an address', async () => {
    const app = createApp({ accountId: 'onsocial.near', method: 'apikey' });
    const bad = await request(app)
      .post('/summaries/thread')
      .set(SUMMARY_CLIENT_IP_HEADER, 'not-an-ip')
      .send({ author: 'alice.near', postId: 'root-post' });
    const plain = await request(app)
      .post('/summaries/thread')
      .send({ author: 'alice.near', postId: 'root-post' });
    expect(bad.status).toBe(200);
    expect(Number(plain.headers['x-ratelimit-remaining'])).toBe(
      Number(bad.headers['x-ratelimit-remaining']) - 1
    );
  });

  it('rate-limits a forged viewer header with the IP bucket', async () => {
    const app = createApp({ accountId: 'onsocial.near', method: 'apikey' });
    const send = (viewer: string) =>
      request(app)
        .post('/summaries/thread')
        .set('x-onsocial-viewer', viewer)
        .send({ author: 'alice.near', postId: 'root-post' });
    const alice = await send('alice.near');
    const bob = await send('bob.near');
    const plain = await request(app)
      .post('/summaries/thread')
      .send({ author: 'alice.near', postId: 'root-post' });
    expect(alice.status).toBe(200);
    expect(Number(bob.headers['x-ratelimit-remaining'])).toBe(
      Number(alice.headers['x-ratelimit-remaining']) - 1
    );
    expect(Number(plain.headers['x-ratelimit-remaining'])).toBe(
      Number(bob.headers['x-ratelimit-remaining']) - 1
    );
  });

  it('returns bullets and logs one line without reply text', async () => {
    const res = await request(
      createApp({ accountId: 'onsocial.near', method: 'apikey' })
    )
      .post('/summaries/thread')
      .set('x-onsocial-viewer', 'intruder.near')
      .set(SUMMARY_VIEWER_TOKEN_HEADER, viewerJwt('viewer.near'))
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
      .set('x-onsocial-viewer', 'alice.near')
      .send({ author: 'alice.near', postId: 'root-post' });
    const [fields] = mockLog.mock.calls[0] as [Record<string, unknown>];
    expect(fields.wallet).toBeNull();
  });

  it('loads a members-only thread for a verified member and not for a forged header', async () => {
    summarizeFromLoad();
    mockLoadThread.mockImplementation(
      async (_author: string, _postId: string, viewer: string | null) =>
        viewer === 'member.near' ? { kind: 'ok' } : { kind: 'not_public' }
    );
    const app = createApp({ accountId: 'onsocial.near', method: 'apikey' });

    const forged = await request(app)
      .post('/summaries/thread')
      .set('x-onsocial-viewer', 'member.near')
      .send({ author: 'alice.near', postId: 'root-post' });
    expect(forged.status).toBe(403);
    expect(forged.body.code).toBe('thread_not_public');
    expect(mockLoadThread).toHaveBeenCalledWith(
      'alice.near',
      'root-post',
      null
    );

    const member = await request(app)
      .post('/summaries/thread')
      .set('x-onsocial-viewer', 'intruder.near')
      .set(SUMMARY_VIEWER_TOKEN_HEADER, viewerJwt('Member.near'))
      .send({ author: 'alice.near', postId: 'root-post' });
    expect(member.status).toBe(200);
    expect(mockLoadThread).toHaveBeenLastCalledWith(
      'alice.near',
      'root-post',
      'member.near'
    );
  });

  it('treats an invalid or expired viewer token as anonymous on a public thread', async () => {
    summarizeFromLoad();
    mockLoadThread.mockResolvedValue({ kind: 'ok' });
    const app = createApp({ accountId: 'onsocial.near', method: 'apikey' });
    const expired = await request(app)
      .post('/summaries/thread')
      .set('x-onsocial-viewer', 'member.near')
      .set(SUMMARY_VIEWER_TOKEN_HEADER, viewerJwt('member.near', -120))
      .send({ author: 'alice.near', postId: 'root-post' });
    const forgedSig = await request(app)
      .post('/summaries/thread')
      .set(
        SUMMARY_VIEWER_TOKEN_HEADER,
        viewerJwt('member.near', 600, 'not-the-gateway-secret')
      )
      .send({ author: 'alice.near', postId: 'root-post' });
    const garbage = await request(app)
      .post('/summaries/thread')
      .set(SUMMARY_VIEWER_TOKEN_HEADER, 'not-a-jwt')
      .send({ author: 'alice.near', postId: 'root-post' });

    expect(expired.status).toBe(200);
    expect(forgedSig.status).toBe(200);
    expect(garbage.status).toBe(200);
    expect(mockLoadThread).toHaveBeenNthCalledWith(
      1,
      'alice.near',
      'root-post',
      null
    );
    expect(mockLoadThread).toHaveBeenNthCalledWith(
      2,
      'alice.near',
      'root-post',
      null
    );
    expect(mockLoadThread).toHaveBeenNthCalledWith(
      3,
      'alice.near',
      'root-post',
      null
    );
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
      .set('x-onsocial-viewer', 'intruder.near')
      .set(SUMMARY_VIEWER_TOKEN_HEADER, viewerJwt('alice.near'))
      .send({ text: 'Ship Friday.' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ text: 'Ship on Friday.' });
    expect(mockTighten).toHaveBeenCalledWith(
      'Ship Friday.',
      expect.objectContaining({ mode: 'tighten' })
    );
    const [fields] = mockLog.mock.calls[0] as [Record<string, unknown>];
    expect(fields.wallet).toBe('alice.near');
  });

  it('keeps tighten buckets separate per logged-out visitor IP', async () => {
    const app = createApp({ accountId: 'onsocial.near', method: 'apikey' });
    const send = (ip: string) =>
      request(app)
        .post('/summaries/tighten')
        .set(SUMMARY_CLIENT_IP_HEADER, ip)
        .send({ text: 'Ship Friday.' });
    const alice = await send('203.0.113.20');
    const bob = await send('203.0.113.21');
    const aliceAgain = await send('203.0.113.20');
    expect(alice.status).toBe(200);
    expect(alice.headers['x-ratelimit-remaining']).toBe(
      bob.headers['x-ratelimit-remaining']
    );
    expect(Number(aliceAgain.headers['x-ratelimit-remaining'])).toBe(
      Number(alice.headers['x-ratelimit-remaining']) - 1
    );
  });

  it('logs a forged viewer header as anonymous and shares the IP bucket', async () => {
    const app = createApp({ accountId: 'onsocial.near', method: 'apikey' });
    const send = (viewer: string, token?: string) => {
      const req = request(app)
        .post('/summaries/tighten')
        .set('x-onsocial-viewer', viewer);
      if (token) req.set(SUMMARY_VIEWER_TOKEN_HEADER, token);
      return req.send({ text: 'Ship Friday.' });
    };
    const forged = await send('alice.near');
    const expired = await send('bob.near', viewerJwt('bob.near', -120));
    const alice = await send('intruder.near', viewerJwt('craft-alice.near'));
    const bob = await send('intruder.near', viewerJwt('craft-bob.near'));
    const aliceAgain = await send(
      'intruder.near',
      viewerJwt('craft-alice.near')
    );

    expect(forged.status).toBe(200);
    expect(expired.status).toBe(200);
    const forgedLog = mockLog.mock.calls[0] as [Record<string, unknown>];
    const expiredLog = mockLog.mock.calls[1] as [Record<string, unknown>];
    expect(forgedLog[0].wallet).toBeNull();
    expect(expiredLog[0].wallet).toBeNull();
    expect(Number(expired.headers['x-ratelimit-remaining'])).toBe(
      Number(forged.headers['x-ratelimit-remaining']) - 1
    );
    expect(alice.headers['x-ratelimit-remaining']).toBe(
      bob.headers['x-ratelimit-remaining']
    );
    expect(Number(aliceAgain.headers['x-ratelimit-remaining'])).toBe(
      Number(alice.headers['x-ratelimit-remaining']) - 1
    );
  });

  it('passes clarify mode through', async () => {
    const res = await request(
      createApp({ accountId: 'onsocial.near', method: 'apikey' })
    )
      .post('/summaries/tighten')
      .set(SUMMARY_VIEWER_TOKEN_HEADER, viewerJwt('alice.near'))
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
      .set(SUMMARY_VIEWER_TOKEN_HEADER, viewerJwt('alice.near'))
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
