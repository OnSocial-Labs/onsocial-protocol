import { Router } from 'express';
import type { Request, Response } from 'express';

/**
 * v2 mailbox is shut down until v3.
 * Every verb on these exact paths returns 410. These handlers do not touch
 * the database. The app runs global authMiddleware before this router, and
 * that middleware may look up an API key. `/developer/dm/v3/*` stays free
 * for a later router.
 */
export const dmRouter = Router();

function dmGone(_req: Request, res: Response): void {
  res.status(410).json({
    error: 'Direct messages are unavailable until v3.',
    code: 'GONE',
  });
}

dmRouter.all('/dm/threads', dmGone);
dmRouter.all('/dm/unread-count', dmGone);
dmRouter.all('/dm/threads/:threadId', dmGone);
dmRouter.all('/dm/send', dmGone);
dmRouter.all('/dm/read', dmGone);
