import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { config } from '../config/index.js';
import { logger } from '../logger.js';
import { rateLimitMiddleware } from '../middleware/index.js';
import { createNearAiClient } from '../services/summaries/near-ai.js';
import { loadSummaryThread } from '../services/summaries/load-thread.js';
import { threadSummaryCache } from '../services/summaries/thread-summary-cache.js';
import {
  normalizeSummaryScope,
  summarizeThread,
  type ThreadSummaryResult,
} from '../services/summaries/thread-summary.js';
import {
  normalizeTightenInput,
  normalizeTightenMode,
  tightenDraft,
  type TightenDraftResult,
} from '../services/summaries/tighten-draft.js';

export const summariesRouter = Router();

/** Set by the app proxy. Trusted only when the service API key authenticated. */
export const SUMMARY_VIEWER_HEADER = 'x-onsocial-viewer';

const AUTHOR_RE = /^[a-z0-9][a-z0-9._-]{0,62}[a-z0-9]$|^[a-z0-9]$/;
const POST_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export function requireSummaryServiceKey(req: Request, res: Response): boolean {
  if (req.auth?.method === 'apikey') return true;
  res.status(401).json({
    error: 'Service key required',
    code: 'service_key_required',
  });
  return false;
}

/** Viewer account from the proxy. Ignored unless the service key is present. */
export function trustedSummaryViewer(req: Request): string | null {
  if (req.auth?.method !== 'apikey') return null;
  const raw = req.headers[SUMMARY_VIEWER_HEADER];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== 'string') return null;
  const account = value.trim().toLowerCase();
  return AUTHOR_RE.test(account) ? account : null;
}

/**
 * Service key required. Buckets are per viewer account, or per IP when the
 * proxy has no viewer. The service key's own account is not the bucket.
 */
export function summaryRateLimit(
  req: Request,
  res: Response,
  next: NextFunction
): void {
  if (!requireSummaryServiceKey(req, res)) return;
  const saved = req.auth;
  const viewer = trustedSummaryViewer(req);
  if (viewer) {
    req.auth = {
      accountId: viewer,
      tier: 'free',
      method: 'apikey',
      iat: 0,
      exp: 0,
    };
  } else {
    req.auth = undefined;
  }
  void rateLimitMiddleware(req, res, () => {
    req.auth = saved;
    next();
  });
}

function readThreadRef(
  body: unknown
): { author: string; postId: string; scope: 'thread' | 'piece' } | null {
  if (!body || typeof body !== 'object') return null;
  const record = body as Record<string, unknown>;
  const author =
    typeof record.author === 'string' ? record.author.trim().toLowerCase() : '';
  const postId = typeof record.postId === 'string' ? record.postId.trim() : '';
  if (!AUTHOR_RE.test(author) || !POST_ID_RE.test(postId)) return null;
  return {
    author,
    postId,
    scope: normalizeSummaryScope(record.scope),
  };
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
  if (!requireSummaryServiceKey(req, res)) return;
  const ref = readThreadRef(req.body);
  const wallet = trustedSummaryViewer(req);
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
    loadThread: () => loadSummaryThread(ref.author, ref.postId, wallet),
    cache: threadSummaryCache,
    scope: ref.scope,
  });

  logSummary(wallet, threadId, result);
  res.set('Cache-Control', 'no-store');

  if (result.status === 200) {
    res.status(200).json({
      bullets: result.bullets,
      replyCount: result.replyCount ?? 0,
    });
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

function logTighten(
  wallet: string | null,
  mode: string,
  result: TightenDraftResult
): void {
  logger.info(
    {
      wallet,
      mode,
      inferenceId: result.inferenceId,
      model: result.model,
      latencyMs: result.latencyMs,
      promptTokens: result.usage?.promptTokens ?? null,
      completionTokens: result.usage?.completionTokens ?? null,
      totalTokens: result.usage?.totalTokens ?? null,
      outcome: result.outcome,
    },
    'tighten draft'
  );
}

summariesRouter.post('/tighten', async (req: Request, res: Response) => {
  if (!requireSummaryServiceKey(req, res)) return;
  const wallet = trustedSummaryViewer(req);
  const body =
    req.body && typeof req.body === 'object'
      ? (req.body as { text?: unknown; mode?: unknown })
      : null;
  const draft = normalizeTightenInput(body?.text ?? null);
  const mode = normalizeTightenMode(body?.mode);
  if (!draft) {
    res.status(400).json({
      error: 'text is required',
      code: 'bad_request',
    });
    return;
  }

  const result = await tightenDraft(draft, {
    apiKey: config.nearAiApiKey,
    model: config.nearAiModel,
    client: createNearAiClient(),
    mode,
  });

  logTighten(wallet, mode, result);
  res.set('Cache-Control', 'no-store');

  if (result.status === 200 && result.text) {
    res.status(200).json({ text: result.text });
    return;
  }

  const unavailable =
    mode === 'sharpen'
      ? 'Sharpen is unavailable'
      : mode === 'clarify'
        ? 'Clarify is unavailable'
        : 'Tighten is unavailable';
  const failed =
    mode === 'sharpen'
      ? "Couldn't sharpen right now"
      : mode === 'clarify'
        ? "Couldn't clarify right now"
        : "Couldn't tighten right now";

  res.status(result.status).json({
    error: result.code === 'tighten_unavailable' ? unavailable : failed,
    code: result.code,
  });
});
