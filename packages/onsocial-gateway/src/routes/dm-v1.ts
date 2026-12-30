import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import multer from 'multer';
import {
  DM_DEVICE_ID_HEADER,
  DM_DEVICE_SIG_HEADER,
  DM_DEVICE_TS_HEADER,
  DM_MEDIA_NONCE_HEADER,
  DM_MEDIA_SHA_HEADER,
  DM_MEDIA_TYPE_HEADER,
} from '@onsocial/sdk';
import { requireAuth } from '../middleware/index.js';
import { DmMailboxError } from '../services/dm/errors.js';
import type { StoredHistoryGrant } from '../services/dm/store.js';
import {
  dmMediaAuthBody,
  dmMediaMaxBytes,
  downloadDmMedia,
  publicMedia,
  uploadDmMedia,
} from '../services/dm/media.js';
import {
  cachedMldsaPublicKey,
  requireBackupSigningKey,
  requireOnChainDmDevice,
} from '../services/dm/device-chain.js';
import {
  ackHistoryGrants,
  listHistoryGrants,
  postHistoryGrants,
  readBackupBlob,
  removeBackupBlob,
  writeBackupBlob,
} from '../services/dm/backup.js';
import {
  ackDmMessage,
  authenticateDmDevice,
  deleteDmMessage,
  getDmMessage,
  listDmMessages,
  sendDmMessage,
  waitForDmMailboxRequest,
} from '../services/dm/service.js';

/**
 * DM v1 text mailbox. Mounted beside the v2 410 router in `routes/dm.ts`.
 * Those stubs are unchanged. This router only owns `/dm/v1/*`.
 */
export const dmV1Router = Router();

dmV1Router.use('/dm/v1', requireAuth);

function header(req: Request, name: string): string | undefined {
  const value = req.header(name);
  return value && value.trim() ? value.trim() : undefined;
}

function rejectBackupWrite(req: Request): void {
  const method = req.method.toUpperCase();
  const deviceId = header(req, DM_DEVICE_ID_HEADER)?.toLowerCase();
  if (deviceId === 'backup' && method !== 'GET' && method !== 'HEAD') {
    throw new DmMailboxError(
      403,
      'BACKUP_FETCH_ONLY',
      'Backup device is fetch-only'
    );
  }
}

async function deviceFrom(req: Request) {
  rejectBackupWrite(req);
  const method = req.method.toUpperCase();
  const deviceId = header(req, DM_DEVICE_ID_HEADER)?.toLowerCase();
  const backupPublicKey =
    deviceId === 'backup'
      ? await requireBackupSigningKey(req.auth?.accountId ?? '', req.ip)
      : undefined;
  const device = authenticateDmDevice({
    accountId: req.auth?.accountId ?? '',
    deviceId: header(req, DM_DEVICE_ID_HEADER),
    signature: header(req, DM_DEVICE_SIG_HEADER),
    timestamp: header(req, DM_DEVICE_TS_HEADER),
    method,
    path: req.originalUrl,
    body:
      method === 'GET' || method === 'HEAD' || method === 'DELETE'
        ? undefined
        : req.body,
    backupPublicKey,
  });
  if (device.deviceId !== 'backup') {
    const verdict = await requireOnChainDmDevice(
      device.accountId,
      device.deviceId,
      req.ip
    );
    device.mldsaPublicKey = cachedMldsaPublicKey(verdict);
  }
  return device;
}

function wireGrant(grant: StoredHistoryGrant) {
  return {
    v: 1 as const,
    id: grant.id,
    accountId: grant.accountId,
    senderDeviceId: grant.senderDeviceId,
    targetDeviceId: grant.targetDeviceId,
    messageId: grant.messageId,
    token: grant.token,
    exp: Date.parse(grant.expiresAt),
    kemCiphertext: grant.kemCiphertext,
    wrappedKey: grant.wrappedKey,
    wrapNonce: grant.wrapNonce,
    signature: grant.signature,
    signatureDomain: grant.signatureDomain,
    ciphertext: grant.ciphertext,
    messageNonce: grant.messageNonce,
    recipientAccountId: grant.recipientAccountId,
    conversationId: grant.conversationId,
    messageCreatedAt: grant.messageCreatedAt,
    messageSenderAccountId: grant.messageSenderAccountId,
    messageSenderDeviceId: grant.messageSenderDeviceId,
    messageSignature: grant.messageSignature,
    messageWrapHashes: grant.messageWrapHashes,
    totalGrants: grant.totalGrants,
  };
}

function fail(
  req: Request,
  res: Response,
  error: unknown,
  fallback: string
): void {
  if (error instanceof DmMailboxError) {
    res.status(error.status).json({ error: error.message, code: error.code });
    return;
  }
  req.log.error({ error }, fallback);
  res.status(500).json({ error: fallback });
}

dmV1Router.post('/dm/v1/messages', async (req: Request, res: Response) => {
  try {
    const device = await deviceFrom(req);
    const result = await sendDmMessage(device, req.body);
    res.status(result.created ? 201 : 200).json({ message: result.message });
  } catch (error) {
    fail(req, res, error, 'Failed to send message');
  }
});

dmV1Router.get('/dm/v1/messages', async (req: Request, res: Response) => {
  try {
    const device = await deviceFrom(req);
    const page = await listDmMessages(device, {
      limit: req.query.limit,
      cursor: req.query.cursor,
      deletedCursor: req.query.deletedCursor,
    });
    res.json(page);
  } catch (error) {
    fail(req, res, error, 'Failed to list messages');
  }
});

dmV1Router.get('/dm/v1/messages/wait', async (req: Request, res: Response) => {
  const abort = new AbortController();
  const onClose = () => abort.abort();
  req.on('close', onClose);
  try {
    const device = await deviceFrom(req);
    const result = await waitForDmMailboxRequest(
      device,
      { after: req.query.after },
      { signal: abort.signal }
    );
    if (!res.writableEnded) res.json(result);
  } catch (error) {
    if (!res.writableEnded)
      fail(req, res, error, 'Failed to wait for messages');
  } finally {
    req.off('close', onClose);
  }
});

dmV1Router.delete(
  '/dm/v1/messages/:messageId',
  async (req: Request, res: Response) => {
    try {
      const device = await deviceFrom(req);
      const result = await deleteDmMessage(
        device,
        String(req.params.messageId ?? '')
      );
      res.json(result);
    } catch (error) {
      fail(req, res, error, 'Failed to delete message');
    }
  }
);

dmV1Router.get(
  '/dm/v1/messages/:messageId',
  async (req: Request, res: Response) => {
    try {
      const device = await deviceFrom(req);
      const message = await getDmMessage(
        device,
        String(req.params.messageId ?? '')
      );
      res.json({ message });
    } catch (error) {
      fail(req, res, error, 'Failed to read message');
    }
  }
);

function uploadCiphertext(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: dmMediaMaxBytes() },
  }).single('file')(req, res, (error: unknown) => {
    if (error && typeof error === 'object' && 'code' in error) {
      const code = String((error as { code?: string }).code);
      if (code === 'LIMIT_FILE_SIZE') {
        res
          .status(413)
          .json({ error: 'Media is too large', code: 'MEDIA_TOO_LARGE' });
        return;
      }
    }
    if (error) {
      res.status(400).json({ error: 'Media upload failed', code: 'MALFORMED' });
      return;
    }
    next();
  });
}

dmV1Router.post(
  '/dm/v1/media',
  uploadCiphertext,
  async (req: Request, res: Response) => {
    try {
      rejectBackupWrite(req);
      if (
        !header(req, DM_DEVICE_ID_HEADER) ||
        !header(req, DM_DEVICE_SIG_HEADER) ||
        !header(req, DM_DEVICE_TS_HEADER)
      ) {
        await deviceFrom(req);
      }
      const file = req.file?.buffer;
      if (!file || file.length === 0) {
        res
          .status(400)
          .json({ error: 'Media file is required', code: 'MALFORMED' });
        return;
      }
      const id = String(req.body?.id ?? '');
      const contentType = String(req.body?.contentType ?? '');
      const nonce = String(req.body?.nonce ?? '');
      const device = authenticateDmDevice({
        accountId: req.auth?.accountId ?? '',
        deviceId: header(req, DM_DEVICE_ID_HEADER),
        signature: header(req, DM_DEVICE_SIG_HEADER),
        timestamp: header(req, DM_DEVICE_TS_HEADER),
        method: 'POST',
        path: req.originalUrl,
        body: dmMediaAuthBody({ id, contentType, nonce, file }),
      });
      await requireOnChainDmDevice(device.accountId, device.deviceId, req.ip);
      const row = await uploadDmMedia({
        device,
        id,
        contentType,
        nonce,
        file: { bytes: file },
      });
      res.status(201).json({ media: publicMedia(row) });
    } catch (error) {
      fail(req, res, error, 'Failed to upload media');
    }
  }
);

dmV1Router.get('/dm/v1/media/:mediaId', async (req: Request, res: Response) => {
  try {
    await deviceFrom(req);
    const result = await downloadDmMedia(String(req.params.mediaId ?? ''));
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader(DM_MEDIA_TYPE_HEADER, result.media.contentType);
    res.setHeader(DM_MEDIA_NONCE_HEADER, result.media.nonce);
    res.setHeader(DM_MEDIA_SHA_HEADER, result.media.ciphertextSha256);
    res.setHeader('Content-Length', String(result.bytes.byteLength));
    res.status(200).send(Buffer.from(result.bytes));
  } catch (error) {
    fail(req, res, error, 'Failed to download media');
  }
});

dmV1Router.get('/dm/v1/backup', async (req: Request, res: Response) => {
  try {
    const accountId = req.auth?.accountId ?? '';
    const blob = accountId ? await readBackupBlob(accountId) : null;
    res.json({ blob });
  } catch (error) {
    fail(req, res, error, 'Failed to read backup');
  }
});

dmV1Router.post('/dm/v1/backup', async (req: Request, res: Response) => {
  try {
    const device = await deviceFrom(req);
    const blob = await writeBackupBlob(device, req.body);
    res.status(200).json({ blob });
  } catch (error) {
    fail(req, res, error, 'Failed to save backup');
  }
});

dmV1Router.delete('/dm/v1/backup', async (req: Request, res: Response) => {
  try {
    const device = await deviceFrom(req);
    await removeBackupBlob(device);
    res.status(204).end();
  } catch (error) {
    fail(req, res, error, 'Failed to delete backup');
  }
});

dmV1Router.post(
  '/dm/v1/history-grants',
  async (req: Request, res: Response) => {
    try {
      const device = await deviceFrom(req);
      const grants = await postHistoryGrants(device, req.body, Date.now(), {
        clientIp: req.ip,
      });
      res.status(201).json({ grants: grants.map(wireGrant) });
    } catch (error) {
      fail(req, res, error, 'Failed to store history grant');
    }
  }
);

dmV1Router.get('/dm/v1/history-grants', async (req: Request, res: Response) => {
  try {
    const device = await deviceFrom(req);
    const grants = await listHistoryGrants(device, req.query.t);
    res.json({ grants: grants.map(wireGrant) });
  } catch (error) {
    fail(req, res, error, 'Failed to list history grants');
  }
});

dmV1Router.post(
  '/dm/v1/history-grants/ack',
  async (req: Request, res: Response) => {
    try {
      const device = await deviceFrom(req);
      const acked = await ackHistoryGrants(device, req.body);
      res.json({ acked });
    } catch (error) {
      fail(req, res, error, 'Failed to ack history grant');
    }
  }
);

dmV1Router.post('/dm/v1/acks', async (req: Request, res: Response) => {
  try {
    const device = await deviceFrom(req);
    const result = await ackDmMessage(device, req.body);
    res.status(result.created ? 201 : 200).json({
      ack: {
        messageId: result.ack.messageId,
        accountId: result.ack.accountId,
        deviceId: result.ack.deviceId,
        ackedAt: result.ack.ackedAt,
        signature: result.ack.signature,
        signatureDomain: result.ack.signatureDomain,
      },
    });
  } catch (error) {
    fail(req, res, error, 'Failed to ack message');
  }
});
