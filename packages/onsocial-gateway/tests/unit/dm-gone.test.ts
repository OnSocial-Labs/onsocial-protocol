import { describe, expect, it, vi } from 'vitest';

vi.mock('../../src/config/index.js', () => ({
  config: {
    jwtSecret: 'test-secret-key-at-least-32-chars-long!!',
    jwtExpiresIn: '1h',
    refreshSecret: 'test-refresh-secret-for-dm-gone',
    refreshExpiresIn: '7d',
    refreshCookieName: 'onsocial_refresh',
    nodeEnv: 'test',
    redisUrl: '',
    nearNetwork: 'testnet',
    nearRpcUrl: 'https://rpc.testnet.near.org',
    rateLimits: { free: 60, pro: 600, scale: 3000, service: 10000 },
  },
}));

vi.mock('../../src/logger.js', () => ({
  logger: { info: vi.fn(), warn: vi.fn(), error: vi.fn(), fatal: vi.fn() },
}));

vi.mock('../../src/tiers/index.js', () => ({
  getTierInfo: vi.fn(),
  clearTierCache: vi.fn(),
  isAdmin: vi.fn(() => false),
}));

vi.mock('../../src/services/revolut/index.js', () => ({
  SUBSCRIPTION_PLANS: [],
  formatPrice: (plan: { price: unknown }) => plan.price,
}));

import express from 'express';
import request from 'supertest';
import { authMiddleware } from '../../src/middleware/index.js';
import { dmRouter } from '../../src/routes/dm.js';

function createApp() {
  const app = express();
  app.use(express.json());
  app.use('/developer', dmRouter);
  // Stand-in for a future v3 router mounted beside the v2 shutdown.
  app.use('/developer/dm/v3', (_req, res) => {
    res.status(204).end();
  });
  return app;
}

/**
 * Real app order: global authMiddleware, then the 410 router, then the
 * developer router (here a stand-in that answers 401 or 404). Handlers
 * themselves do not query the database; authMiddleware may look up a key.
 */
function createAppInOrder() {
  const app = express();
  app.use(express.json());
  app.use(authMiddleware);
  app.use('/developer', dmRouter);
  app.use('/developer', (req, res) => {
    if (!req.auth) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    res.status(404).json({ error: 'Not found' });
  });
  return app;
}

const V2_PATHS = [
  '/developer/dm/threads',
  '/developer/dm/unread-count',
  '/developer/dm/threads/alice.testnet::bob.testnet',
  '/developer/dm/send',
  '/developer/dm/read',
] as const;

const VERBS = ['get', 'post', 'put', 'patch', 'delete'] as const;

describe('v2 DM routes are gone', () => {
  it.each(
    V2_PATHS.flatMap((path) => VERBS.map((method) => ({ method, path })))
  )('$method $path returns 410 without auth', async ({ method, path }) => {
    const res = await request(createApp())[method](path).send({});
    expect(res.status).toBe(410);
    expect(res.body.code).toBe('GONE');
  });

  it('does not shadow /developer/dm/v3/*', async () => {
    const app = createApp();
    for (const path of [
      '/developer/dm/v3',
      '/developer/dm/v3/threads',
      '/developer/dm/v3/threads/abc',
      '/developer/dm/v3/send',
    ]) {
      const res = await request(app).get(path);
      expect(res.status, path).toBe(204);
      expect(res.status, path).not.toBe(410);
    }
    const posted = await request(app).post('/developer/dm/v3/send').send({});
    expect(posted.status).toBe(204);
    const updated = await request(app).put('/developer/dm/v3/send').send({});
    expect(updated.status).toBe(204);
  });
});

describe('v2 DM routes in app order', () => {
  it.each(
    V2_PATHS.flatMap((path) => VERBS.map((method) => ({ method, path })))
  )(
    '$method $path returns 410 after authMiddleware',
    async ({ method, path }) => {
      const res = await request(createAppInOrder())[method](path).send({});
      expect(res.status).toBe(410);
      expect(res.body.code).toBe('GONE');
    }
  );

  it('returns 410 for a bearer token authMiddleware does not accept', async () => {
    const res = await request(createAppInOrder())
      .put('/developer/dm/read')
      .set('Authorization', 'Bearer not-a-jwt')
      .send({});
    expect(res.status).toBe(410);
    expect(res.body.code).toBe('GONE');
  });

  it('lets a non-v2 developer path fall through to 401', async () => {
    const res = await request(createAppInOrder()).get('/developer/keys');
    expect(res.status).toBe(401);
    expect(res.body.error).toBe('Authentication required');
  });
});
