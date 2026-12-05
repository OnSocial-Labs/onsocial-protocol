import { Router } from 'express';
import type { Request, Response } from 'express';

/**
 * v2 mailbox is shut down until v3.
 * Exact paths only, registered with no auth or rate-limit prefix, so
 * `/developer/dm/v3/*` is not shadowed and these handlers never touch the DB.
 */
export const dmRouter = Router();

function dmGone(_req: Request, res: Response): void {
  res.status(410).json({
    error: 'Direct messages are unavailable until v3.',
    code: 'GONE',
  });
}

dmRouter.get('/dm/threads', dmGone);
dmRouter.get('/dm/unread-count', dmGone);
dmRouter.get('/dm/threads/:threadId', dmGone);
dmRouter.post('/dm/send', dmGone);
dmRouter.post('/dm/read', dmGone);
