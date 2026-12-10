import { Writable } from 'node:stream';
import express from 'express';
import pino from 'pino';
import { pinoHttp } from 'pino-http';
import request from 'supertest';
import { afterEach, describe, expect, it } from 'vitest';
import { LOG_REDACT, httpLogSerializers } from '../../src/logger.js';

const VIEWER_TOKEN = 'eyJhbGciOiJIU.viewer-secret-payload.sig';
const API_KEY = 'onsocial_log_redact_key_9f3a';
const COOKIE = 'refresh=cookie-secret-value';

describe('summary access log', () => {
  const servers: Array<{ close: () => void }> = [];

  afterEach(() => {
    for (const server of servers) server.close();
    servers.length = 0;
  });

  it('omits the viewer token, API key, and cookie', async () => {
    const lines: string[] = [];
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        lines.push(String(chunk));
        callback();
      },
    });
    const logger = pino(
      {
        level: 'info',
        redact: LOG_REDACT,
        serializers: httpLogSerializers,
      },
      stream
    );
    const app = express();
    app.use(express.json());
    app.use(pinoHttp({ logger, serializers: httpLogSerializers }));
    app.post('/summaries/thread', (req, res) => {
      req.log.info('summary access');
      res.json({
        token: req.headers['x-onsocial-viewer-token'],
        key: req.headers['x-api-key'],
      });
    });
    const server = app.listen(0);
    servers.push(server);

    const res = await request(server)
      .post('/summaries/thread')
      .set('x-api-key', API_KEY)
      .set('x-onsocial-viewer-token', VIEWER_TOKEN)
      .set('authorization', `Bearer ${VIEWER_TOKEN}`)
      .set('cookie', COOKIE)
      .send({ author: 'alice.near', postId: 'root-post' });

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ token: VIEWER_TOKEN, key: API_KEY });

    const logged = lines.join('\n');
    expect(logged).toContain('request completed');
    expect(logged).toContain('/summaries/thread');
    expect(logged).toContain('summary access');
    expect(logged).not.toContain(VIEWER_TOKEN);
    expect(logged).not.toContain(API_KEY);
    expect(logged).not.toContain('cookie-secret-value');
    expect(logged).not.toContain(COOKIE);
  });
});
