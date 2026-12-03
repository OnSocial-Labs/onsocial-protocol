import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { config } from '../config/index.js';
import { logger } from '../logger.js';
import { rateLimitMiddleware } from '../middleware/index.js';
import { createNearAiClient } from '../services/summaries/near-ai.js';
import { loadPublicThread } from '../services/summaries/load-thread.js';
import {
  summarizeThread,
  type ThreadSummaryResult,
} from '../services/summaries/thread-summary.js';

export const summariesRouter = Router();

const AUTHOR_RE = /^[a-z0-9][a-z0-9._-]{0,62}[a-z0-9]$|^[a-z0-9]$/;
const POST_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

/**
 * Service API keys authenticate the app, not the reader.
 * The shared limiter then keys on IP (or a viewer JWT when one is present).
 */
export function summaryRateLimit(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  const auth = req.auth;
  const useViewerLimit = !auth || auth.method !== 'jwt';
  if (useViewerLimit) req.auth = undefined;
  void rateLimitMiddleware(req, res, () => {
    if (useViewerLimit) req.auth = auth;
    next();
  });
}

function readThreadRef(
  body: unknown
): { author: string; postId: string } | null {
  if (!body || typeof body !== 'object') return null;
  const record = body as Record<string, unknown>;
  const author =
    typeof record.author === 'string' ? record.author.trim().toLowerCase() : '';
  const postId = typeof record.postId === 'string' ? record.postId.trim() : '';
  if (!AUTHOR_RE.test(author) || !POST_ID_RE.test(postId)) return null;
  return { author, postId };
}

function logSummary(
  wallet: string | null,
  threadId: string,
  result: ThreadSummaryResult
): void {
  logger.info(
    {
      wallet,
      threadId,
      inferenceId: result.inferenceId,
      model: result.model,
      latencyMs: result.latencyMs,
      promptTokens: result.usage?.promptTokens ?? null,
      completionTokens: result.usage?.completionTokens ?? null,
      totalTokens: result.usage?.totalTokens ?? null,
      outcome: result.outcome,
    },
    'thread summary'
  );
}

summariesRouter.post('/thread', async (req: Request, res: Response) => {
  const ref = readThreadRef(req.body);
  const wallet = req.auth?.method === 'jwt' ? req.auth.accountId : null;
  if (!ref) {
    res
      .status(400)
      .json({ error: 'author and postId are required', code: 'bad_request' });
    return;
  }

  const threadId = `${ref.author}/post/${ref.postId}`;
  const result = await summarizeThread(ref.author, ref.postId, {
    apiKey: config.nearAiApiKey,
    model: config.nearAiModel,
    maxReplies: config.threadSummaryMaxReplies,
    maxChars: config.threadSummaryMaxChars,
    client: createNearAiClient(),
    loadThread: () => loadPublicThread(ref.author, ref.postId),
  });

  logSummary(wallet, threadId, result);
  res.set('Cache-Control', 'no-store');

  if (result.status === 200) {
    res.status(200).json({ bullets: result.bullets });
    return;
  }

  res.status(result.status).json({
    error:
      result.code === 'summary_unavailable'
        ? 'Summaries are unavailable'
        : 'Could not summarize this thread',
    code: result.code,
  });
});
