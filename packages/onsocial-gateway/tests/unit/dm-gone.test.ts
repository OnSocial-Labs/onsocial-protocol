import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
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

const V2_ROUTES: Array<{ method: 'get' | 'post'; path: string }> = [
  { method: 'get', path: '/developer/dm/threads' },
  { method: 'get', path: '/developer/dm/unread-count' },
  { method: 'get', path: '/developer/dm/threads/alice.testnet::bob.testnet' },
  { method: 'post', path: '/developer/dm/send' },
  { method: 'post', path: '/developer/dm/read' },
];

describe('v2 DM routes are gone', () => {
  it.each(V2_ROUTES)(
    '$method $path returns 410 without auth',
    async ({ method, path }) => {
      const res = await request(createApp())[method](path).send({});
      expect(res.status).toBe(410);
      expect(res.body.code).toBe('GONE');
    }
  );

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
  });
});
