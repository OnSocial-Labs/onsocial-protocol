import { isIP } from 'node:net';
import { Router } from 'express';
import type { NextFunction, Request, Response } from 'express';
import { verifyToken } from '../auth/index.js';
import { config } from '../config/index.js';
import { logger } from '../logger.js';
import {
  rateLimitMiddleware,
  setSummaryAnonRateKey,
} from '../middleware/index.js';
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

/**
 * Viewer access JWT from the app proxy.
 * Must match the app proxy header. `x-onsocial-viewer` is not read.
 *
 * authMiddleware prefers `Authorization` and would drop the service key, so
 * this paid route keeps `X-API-Key` as `req.auth` and verifies the viewer
 * token here. Invalid or expired tokens are anonymous, never a 401.
 */
export const SUMMARY_VIEWER_TOKEN_HEADER = 'x-onsocial-viewer-token';

/**
 * Visitor IP set by the app proxy from the platform edge headers.
 * Honoured only together with the service API key. A client who calls the
 * gateway directly cannot choose a bucket with this header.
 */
export const SUMMARY_CLIENT_IP_HEADER = 'x-onsocial-client-ip';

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

function headerToken(req: Request): string | null {
  return headerValue(req, SUMMARY_VIEWER_TOKEN_HEADER);
}

/**
 * Verified viewer account. Only a gateway access JWT counts, and only when
 * the service key authenticated the request. Client account headers are ignored.
 */
export function trustedSummaryViewer(req: Request): string | null {
  if (req.auth?.method !== 'apikey') return null;
  const token = headerToken(req);
  if (!token) return null;
  const payload = verifyToken(token);
  if (!payload || typeof payload.accountId !== 'string') return null;
  if (typeof payload.exp !== 'number') return null;
  if (payload.kind && payload.kind !== 'access') return null;
  const account = payload.accountId.trim().toLowerCase();
  return AUTHOR_RE.test(account) ? account : null;
}

function headerValue(req: Request, name: string): string | null {
  const raw = req.headers[name];
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Platform visitor IP from the app proxy. Ignored unless the service key
 * authenticated the request, and ignored when the value is not an IP.
 */
export function trustedSummaryClientIp(req: Request): string | null {
  if (req.auth?.method !== 'apikey') return null;
  const value = headerValue(req, SUMMARY_CLIENT_IP_HEADER);
  if (!value || isIP(value) === 0) return null;
  return value;
}

/**
 * Service key required. Buckets are per verified viewer, or per visitor IP
 * when the request has no valid viewer token. The service key's own account
 * is not the bucket. Without a trusted visitor IP the bucket is `req.ip`.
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
    setSummaryAnonRateKey(req, undefined);
    req.auth = {
      accountId: viewer,
      tier: 'free',
      method: 'apikey',
      iat: 0,
      exp: 0,
    };
  } else {
    setSummaryAnonRateKey(
      req,
      trustedSummaryClientIp(req) ?? req.ip ?? 'anonymous'
    );
    req.auth = undefined;
  }
  void rateLimitMiddleware(req, res, () => {
    setSummaryAnonRateKey(req, undefined);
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
