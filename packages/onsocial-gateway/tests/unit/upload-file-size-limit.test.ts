import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import express, {
  type NextFunction,
  type Request,
  type Response,
} from 'express';
import request from 'supertest';

/**
 * Multer 2.3.0 accepts a part whose size equals limits.fileSize.
 * 2.0.2 rejected that byte. Gateway uploads use memory storage, an
 * integer fileSize, and no fileFilter, so this is the boundary that moved.
 */
const FILE_SIZE_LIMIT = 8;
process.env.MAX_FILE_SIZE = String(FILE_SIZE_LIMIT);

const uploadNamedBufferToLighthouse = vi.hoisted(() => vi.fn());

vi.mock('../../src/services/storage/lighthouse-upload.js', () => ({
  uploadNamedBufferToLighthouse,
}));

vi.mock('../../src/logger.js', () => ({
  logger: {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    debug: vi.fn(),
  },
}));

vi.mock('../../src/middleware/index.js', () => ({
  requireAuth: (_req: Request, _res: Response, next: NextFunction) => {
    next();
  },
}));

vi.mock('../../src/config/index.js', () => ({
  config: {
    lighthouseApiKey: 'test-key',
    lighthouseGatewayBase: 'https://cdn.testnet.onsocial.id/ipfs',
  },
}));

const { storageRouter } = await import('../../src/services/storage/index.js');

const CID = 'bafybeigdyrzt5sfp7udm7hu76uh7y26nf3efuylqabf3oclgtqy55fbzdi';

function createApp() {
  const app = express();
  app.use('/storage', storageRouter);
  app.use(
    (
      err: Error & { code?: string },
      _req: Request,
      res: Response,
      _next: NextFunction
    ) => {
      res.status(500).json({ error: 'Internal server error', code: err.code });
    }
  );
  return app;
}

afterAll(() => {
  delete process.env.MAX_FILE_SIZE;
});

beforeEach(() => {
  uploadNamedBufferToLighthouse.mockReset();
  uploadNamedBufferToLighthouse.mockImplementation(
    async (opts: { buffer: Buffer; filename?: string }) => ({
      Hash: CID,
      Size: opts.buffer.length,
      Name: opts.filename,
    })
  );
});

describe('POST /storage/upload fileSize boundary', () => {
  it('accepts a file whose size equals the configured limit', async () => {
    const body = Buffer.alloc(FILE_SIZE_LIMIT, 0x61);

    const res = await request(createApp())
      .post('/storage/upload')
      .attach('file', body, {
        filename: 'exact.txt',
        contentType: 'text/plain',
      });

    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      cid: CID,
      size: FILE_SIZE_LIMIT,
      mime: 'text/plain',
      name: 'exact.txt',
    });
    expect(uploadNamedBufferToLighthouse).toHaveBeenCalledWith(
      expect.objectContaining({
        filename: 'exact.txt',
        mime: 'text/plain',
        buffer: expect.any(Buffer),
      })
    );
    const uploaded = uploadNamedBufferToLighthouse.mock.calls[0][0] as {
      buffer: Buffer;
    };
    expect(uploaded.buffer).toHaveLength(FILE_SIZE_LIMIT);
  });

  it('rejects a file one byte over the limit before storage', async () => {
    const res = await request(createApp())
      .post('/storage/upload')
      .attach('file', Buffer.alloc(FILE_SIZE_LIMIT + 1), {
        filename: 'over.txt',
        contentType: 'text/plain',
      });

    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: 'Internal server error',
      code: 'LIMIT_FILE_SIZE',
    });
    expect(uploadNamedBufferToLighthouse).not.toHaveBeenCalled();
  });
});
