import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { beforeEach, describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import {
  DM_MEDIA_EXPOSED_HEADERS,
  DM_MEDIA_NONCE_HEADER,
  DM_MEDIA_SHA_HEADER,
  DM_MEDIA_TYPE_HEADER,
  dmDeviceAuthHeaders,
  dmMediaAuthBody,
  generateDmDevice,
  type DmDeviceKeys,
} from '@onsocial/sdk';
import cors from 'cors';

function sha256Hex(bytes: Buffer): string {
  return createHash('sha256').update(bytes).digest('hex');
}
import { __setDmDeviceChainVerifierForTests } from '../../src/services/dm/device-chain.js';
import { dmV1Router } from '../../src/routes/dm-v1.js';
import {
  __setDmMediaBackendForTests,
  type DmMediaObjectStore,
} from '../../src/services/dm/media.js';
import { __resetDmMailboxForTests } from '../../src/services/dm/store.js';
import {
  buildSignedS3Request,
  readDmMediaS3Config,
} from '../../src/services/dm/s3.js';

function createApp(accountId?: string) {
  const app = express();
  app.use(
    cors({
      credentials: true,
      origin: true,
      exposedHeaders: [...DM_MEDIA_EXPOSED_HEADERS],
    })
  );
  app.use(express.json());
  app.use((req, _res, next) => {
    if (accountId) {
      req.auth = {
        accountId,
        method: 'jwt',
        tier: 'free',
        iat: 0,
        exp: 0,
      };
    }
    req.log = {
      info: () => undefined,
      warn: () => undefined,
      error: () => undefined,
    } as never;
    next();
  });
  app.use('/developer', dmV1Router);
  return app;
}

function memoryStore(): {
  store: DmMediaObjectStore;
  objects: Map<string, Buffer>;
} {
  const objects = new Map<string, Buffer>();
  return {
    objects,
    store: {
      async put(key, body) {
        objects.set(key, Buffer.from(body));
      },
      async get(key) {
        const found = objects.get(key);
        if (!found) throw new Error('missing object');
        return found;
      },
    },
  };
}

function authHeaders(
  accountId: string,
  device: DmDeviceKeys,
  path: string,
  body: Record<string, unknown> | undefined,
  method = 'POST'
) {
  return dmDeviceAuthHeaders({
    accountId,
    device,
    method,
    path,
    body,
  });
}

describe('DM v1 encrypted media', () => {
  beforeEach(() => {
    __resetDmMailboxForTests();
    __setDmDeviceChainVerifierForTests(async () => ({ ok: true }));
    __setDmMediaBackendForTests({
      unconfigured: true,
      store: null,
      maxBytes: null,
    });
  });

  it('returns 503 when object storage env is unset', async () => {
    expect(readDmMediaS3Config({})).toBeNull();
    expect(
      readDmMediaS3Config({
        DM_MEDIA_S3_ACCESS_KEY_ID: 'id',
        DM_MEDIA_S3_SECRET_ACCESS_KEY: 'secret',
        DM_MEDIA_S3_BUCKET: '',
        DM_MEDIA_S3_ENDPOINT: 'https://s3.example.test',
        DM_MEDIA_S3_REGION: 'example',
      })
    ).toBeNull();

    const alice = generateDmDevice();
    const bytes = Buffer.from('cipher');
    const id = '0123456789abcdef';
    const nonce = 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=';
    const body = dmMediaAuthBody({
      id,
      contentType: 'image/png',
      nonce,
      sha256: sha256Hex(bytes),
      byteLength: bytes.length,
    });
    const path = '/developer/dm/v1/media';
    const res = await request(createApp('alice.near'))
      .post(path)
      .set(authHeaders('alice.near', alice, path, body))
      .field('id', id)
      .field('contentType', 'image/png')
      .field('nonce', nonce)
      .attach('file', bytes, 'media.bin');
    expect(res.status).toBe(503);
    expect(res.body.code).toBe('MEDIA_UNAVAILABLE');
  });

  it('requires device auth, stores ciphertext, and downloads it', async () => {
    const backend = memoryStore();
    __setDmMediaBackendForTests({
      unconfigured: false,
      maxBytes: 1024,
      store: backend.store,
    });
    const alice = generateDmDevice();
    const bob = generateDmDevice();
    const bytes = Buffer.from('encrypted-image');
    const id = 'abcdef0123456789';
    const nonce = 'BBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB';
    const meta = dmMediaAuthBody({
      id,
      contentType: 'image/webp',
      nonce,
      sha256: sha256Hex(bytes),
      byteLength: bytes.length,
    });
    const path = '/developer/dm/v1/media';
    const missing = await request(createApp('alice.near'))
      .post(path)
      .field('id', id)
      .field('contentType', 'image/webp')
      .field('nonce', nonce)
      .attach('file', bytes, 'media.bin');
    expect(missing.status).toBe(401);
    expect(missing.body.code).toBe('DEVICE_AUTH_REQUIRED');

    const uploaded = await request(createApp('alice.near'))
      .post(path)
      .set(authHeaders('alice.near', alice, path, meta))
      .field('id', id)
      .field('contentType', 'image/webp')
      .field('nonce', nonce)
      .attach('file', bytes, 'media.bin');
    expect(uploaded.status).toBe(201);
    expect(uploaded.body.media.sha256).toBe(meta.sha256);
    expect(uploaded.body.media.contentType).toBe('image/webp');
    expect(backend.objects.size).toBe(1);
    expect(JSON.stringify(uploaded.body)).not.toContain('encrypted-image');

    const getPath = `/developer/dm/v1/media/${id}`;
    const downloaded = await request(createApp('bob.near'))
      .get(getPath)
      .set('Origin', 'https://app.example')
      .set(authHeaders('bob.near', bob, getPath, undefined, 'GET'))
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      });
    expect(downloaded.status).toBe(200);
    expect(Buffer.isBuffer(downloaded.body)).toBe(true);
    expect(downloaded.body.equals(bytes)).toBe(true);
    expect(downloaded.headers[DM_MEDIA_TYPE_HEADER.toLowerCase()]).toBe(
      'image/webp'
    );
    expect(downloaded.headers[DM_MEDIA_NONCE_HEADER.toLowerCase()]).toBe(nonce);
    expect(downloaded.headers[DM_MEDIA_SHA_HEADER.toLowerCase()]).toBe(
      meta.sha256
    );
    const exposed = String(
      downloaded.headers['access-control-expose-headers'] ?? ''
    );
    for (const name of DM_MEDIA_EXPOSED_HEADERS) {
      expect(exposed).toContain(name);
    }
    expect(downloaded.headers['content-type']).toContain(
      'application/octet-stream'
    );
  });

  it('rejects an oversize blob and a disallowed content type', async () => {
    const backend = memoryStore();
    __setDmMediaBackendForTests({
      unconfigured: false,
      maxBytes: 8,
      store: backend.store,
    });
    const alice = generateDmDevice();
    const path = '/developer/dm/v1/media';
    const big = await request(createApp('alice.near'))
      .post(path)
      .set(
        authHeaders('alice.near', alice, path, {
          v: 1,
          domain: 'onsocial-dm-v1:media',
        })
      )
      .field('id', '0123456789abcdef')
      .field('contentType', 'video/mp4')
      .field('nonce', 'CCCCCCCCCCCCCCCCCCCCCCCCCCCCCCCC')
      .attach('file', Buffer.alloc(20, 1), 'big.bin');
    expect(big.status).toBe(413);
    expect(big.body.code).toBe('MEDIA_TOO_LARGE');

    __setDmMediaBackendForTests({
      unconfigured: false,
      maxBytes: 1024,
      store: backend.store,
    });
    const bytes = Buffer.from('svg');
    const id = 'fedcba9876543210';
    const nonce = 'DDDDDDDDDDDDDDDDDDDDDDDDDDDDDDDD';
    const meta = dmMediaAuthBody({
      id,
      contentType: 'image/svg+xml',
      nonce,
      sha256: sha256Hex(bytes),
      byteLength: bytes.length,
    });
    const typed = await request(createApp('alice.near'))
      .post(path)
      .set(authHeaders('alice.near', alice, path, meta))
      .field('id', id)
      .field('contentType', 'image/svg+xml')
      .field('nonce', nonce)
      .attach('file', bytes, 'media.bin');
    expect(typed.status).toBe(400);
    expect(typed.body.code).toBe('MEDIA_TYPE');
  });

  it('signs S3 requests with the configured endpoint and does not invent a bucket', () => {
    const config = readDmMediaS3Config({
      DM_MEDIA_S3_ACCESS_KEY_ID: 'test-access-key',
      DM_MEDIA_S3_SECRET_ACCESS_KEY: 'test-secret-key',
      DM_MEDIA_S3_BUCKET: 'test-bucket',
      DM_MEDIA_S3_ENDPOINT: 'https://s3.example.test',
      DM_MEDIA_S3_REGION: 'example-region',
    });
    expect(config).not.toBeNull();
    const signed = buildSignedS3Request({
      config: config!,
      method: 'PUT',
      key: 'dm-v1/alice.near/abc',
      body: Buffer.from('cipher'),
      now: new Date('2026-01-02T03:04:05.000Z'),
    });
    expect(signed.url).toBe(
      'https://s3.example.test/test-bucket/dm-v1/alice.near/abc'
    );
    expect(signed.headers.authorization).toContain(
      'Credential=test-access-key/20260102/example-region/s3/aws4_request'
    );
    expect(signed.headers.host).toBe('s3.example.test');
    const again = buildSignedS3Request({
      config: config!,
      method: 'PUT',
      key: 'dm-v1/alice.near/abc',
      body: Buffer.from('cipher'),
      now: new Date('2026-01-02T03:04:05.000Z'),
    });
    expect(again.headers.authorization).toBe(signed.headers.authorization);
  });
});

describe('DM media deploy wiring', () => {
  const root = new URL('../../../../', import.meta.url);
  const pull = readFileSync(new URL('scripts/pull-secrets.sh', root), 'utf8');
  const compose = readFileSync(
    new URL('deployment/docker-compose.yml', root),
    'utf8'
  );
  const appCompose = readFileSync(
    new URL('deployment/docker-compose.app.yml', root),
    'utf8'
  );
  const sync = readFileSync(
    new URL('scripts/sync-production-env.sh', root),
    'utf8'
  );
  const validate = readFileSync(
    new URL('scripts/validate-gsm-secrets.sh', root),
    'utf8'
  );
  const grant = readFileSync(
    new URL('scripts/grant-dm-media-secret-access.sh', root),
    'utf8'
  );

  it('maps testnet GSM key names and keeps object-storage location off mainnet compose', () => {
    expect(pull).toContain('DM_MEDIA_S3_ACCESS_KEY_ID_TESTNET');
    expect(pull).toContain('echo "DM_MEDIA_S3_ACCESS_KEY_ID=$value"');
    expect(pull).toContain('DM_MEDIA_S3_SECRET_ACCESS_KEY_TESTNET');
    expect(pull).toContain('echo "DM_MEDIA_S3_SECRET_ACCESS_KEY=$value"');
    expect(pull).toContain('"$NEAR_NETWORK" != "mainnet"');
    expect(pull).toContain('DM_MEDIA_S3_BUCKET=onsocial-dm-media-testnet');
    expect(pull).toContain(
      'DM_MEDIA_S3_ENDPOINT=https://nbg1.your-objectstorage.com'
    );
    expect(pull).toContain('DM_MEDIA_S3_REGION=nbg1');
    expect(pull).not.toContain('DM_MEDIA_S3_ACCESS_KEY_ID_MAINNET');
    expect(pull).not.toContain('DM_MEDIA_S3_SECRET_ACCESS_KEY_MAINNET');
    expect(sync).toContain('onsocial-dm-media-testnet');
    expect(sync).toContain('https://nbg1.your-objectstorage.com');
    expect(sync).toContain('env_upsert "DM_MEDIA_S3_REGION" "nbg1"');
    expect(sync).toContain('if [ "$NETWORK" = "testnet" ]');
    for (const source of [compose, appCompose]) {
      expect(source).toContain('${DM_MEDIA_S3_BUCKET:-}');
      expect(source).toContain('${DM_MEDIA_S3_ENDPOINT:-}');
      expect(source).toContain('${DM_MEDIA_S3_REGION:-}');
      expect(source).not.toMatch(
        /your-objectstorage|onsocial-dm-media-testnet/
      );
    }
    expect(sync).toContain(
      'ensure_key_from_gsm "DM_MEDIA_S3_ACCESS_KEY_ID" "DM_MEDIA_S3_ACCESS_KEY_ID_TESTNET"'
    );
    expect(sync).toContain(
      'ensure_key_from_gsm "DM_MEDIA_S3_SECRET_ACCESS_KEY" "DM_MEDIA_S3_SECRET_ACCESS_KEY_TESTNET"'
    );
    expect(validate).toContain('DM_MEDIA_S3_ACCESS_KEY_ID');
    expect(validate).toContain('DM_MEDIA_S3_SECRET_ACCESS_KEY');
    expect(grant).toContain('DM_MEDIA_S3_ACCESS_KEY_ID_TESTNET');
    expect(grant).toContain('DM_MEDIA_S3_SECRET_ACCESS_KEY_TESTNET');
    expect(grant).toContain(
      'serviceAccount:github-ci-deploy@${PROJECT}.iam.gserviceaccount.com'
    );
  });
});
