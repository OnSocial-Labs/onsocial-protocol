import { Router } from 'express';
import type { Request, Response } from 'express';
import {
  DM_DEVICE_ID_HEADER,
  DM_DEVICE_SIG_HEADER,
  DM_DEVICE_TS_HEADER,
} from '@onsocial/sdk';
import { requireAuth } from '../middleware/index.js';
import { DmMailboxError } from '../services/dm/errors.js';
import {
  ackDmMessage,
  authenticateDmDevice,
  getDmMessage,
  listDmMessages,
  sendDmMessage,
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

function deviceFrom(req: Request): ReturnType<typeof authenticateDmDevice> {
  const method = req.method.toUpperCase();
  return authenticateDmDevice({
    accountId: req.auth?.accountId ?? '',
    deviceId: header(req, DM_DEVICE_ID_HEADER),
    signature: header(req, DM_DEVICE_SIG_HEADER),
    timestamp: header(req, DM_DEVICE_TS_HEADER),
    method,
    path: req.originalUrl,
    body: method === 'GET' || method === 'HEAD' ? undefined : req.body,
  });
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
    const device = deviceFrom(req);
    const result = await sendDmMessage(device, req.body);
    res.status(result.created ? 201 : 200).json({ message: result.message });
  } catch (error) {
    fail(req, res, error, 'Failed to send message');
  }
});

dmV1Router.get('/dm/v1/messages', async (req: Request, res: Response) => {
  try {
    const device = deviceFrom(req);
    const page = await listDmMessages(device, {
      limit: req.query.limit,
      cursor: req.query.cursor,
    });
    res.json(page);
  } catch (error) {
    fail(req, res, error, 'Failed to list messages');
  }
});

dmV1Router.get(
  '/dm/v1/messages/:messageId',
  async (req: Request, res: Response) => {
    try {
      const device = deviceFrom(req);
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

dmV1Router.post('/dm/v1/acks', async (req: Request, res: Response) => {
  try {
    const device = deviceFrom(req);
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
