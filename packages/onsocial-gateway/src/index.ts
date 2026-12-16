import express from 'express';
import cors from 'cors';
import { DM_MEDIA_EXPOSED_HEADERS } from '@onsocial/sdk';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { pinoHttp } from 'pino-http';

import { config, validateRevolutBillingConfig } from './config/index.js';
import { httpLogSerializers, logger } from './logger.js';
import {
  authMiddleware,
  rateLimitMiddleware,
  restrictAppScopedSession,
} from './middleware/index.js';
import { createCorsOriginResolver } from './middleware/cors-origin.js';
import { meteringMiddleware } from './middleware/metering.js';
import { authRouter } from './routes/auth.js';
import { analyticsRouter } from './routes/analytics.js';
import { communityAppsRouter } from './routes/community-apps.js';
import { developerRouter } from './routes/developer.js';
import { notificationRouter } from './routes/notifications.js';
import { muteRouter } from './routes/mutes.js';
import { dmRouter } from './routes/dm.js';
import { dmV1Router } from './routes/dm-v1.js';
import { subscriptionRouter } from './routes/subscription.js';
import { webhookRouter } from './routes/webhooks.js';
import { graphRouter } from './routes/graph.js';
import { relayRouter } from './routes/relay.js';
import { composeRouter } from './routes/compose/index.js';
import { dataRouter } from './routes/data.js';
import { intentsRouter } from './routes/intents.js';
import { rpcRouter } from './routes/rpc.js';
import { summariesRouter, summaryRateLimit } from './routes/summaries.js';
import { ticketPassRouter } from './routes/ticket-pass.js';
import { storageRouter } from './services/storage/index.js';
import { loadLiveHealth } from './services/live-health-probe.js';

const app = express();
const revolutBilling = validateRevolutBillingConfig();

for (const warning of revolutBilling.warnings) {
  logger.warn({ revolutEnvironment: revolutBilling.environment }, warning);
}

// Security
app.use(helmet());
app.use(
  cors({
    credentials: true,
    origin: config.corsOrigins === '*' ? true : createCorsOriginResolver(),
    exposedHeaders: [...DM_MEDIA_EXPOSED_HEADERS],
  })
);
// Webhook route — BEFORE auth/json middleware (needs raw body, no auth)
app.use('/webhooks', webhookRouter);

// JSON body parser (after webhooks which use raw body)
app.use(express.json({ limit: '10mb' }));

// Cookie parser (needed for refresh token cookie)
app.use(cookieParser());

// Logging. Serializers drop viewer JWTs, API keys, and cookies on every route.
app.use(pinoHttp({ logger, serializers: httpLogSerializers }));

// Trust proxy (Caddy reverse proxy)
app.set('trust proxy', 1);

// Health check (no auth needed) — shallow ping
app.get('/health', (_req, res) => {
  res.json({
    status: 'ok',
    version: '0.4.0',
    services: [
      'auth',
      'developer',
      'graph',
      'storage',
      'relay',
      'compose',
      'data',
      'rpc',
      'subscriptions',
      'summaries',
      'ticket-pass',
      'dm',
    ],
  });
});

// Deep health check — verifies downstream dependencies
app.get('/health/ready', async (_req, res) => {
  const checks: Record<string, 'ok' | 'error'> = {};

  // Check Hasura
  try {
    const r = await fetch(config.hasuraUrl.replace('/v1/graphql', '/healthz'), {
      signal: AbortSignal.timeout(3000),
    });
    checks.hasura = r.ok ? 'ok' : 'error';
  } catch {
    checks.hasura = 'error';
  }

  // Check relayer
  try {
    const r = await fetch(`${config.relayUrl}/health`, {
      signal: AbortSignal.timeout(3000),
    });
    checks.relayer = r.ok ? 'ok' : 'error';
  } catch {
    checks.relayer = 'error';
  }

  const allOk = Object.values(checks).every((v) => v === 'ok');
  res.status(allOk ? 200 : 503).json({
    status: allOk ? 'ready' : 'degraded',
    checks,
  });
});

// Public chain pulse. No key, no node address, no provider URL.
// `rpc.ms` is how long the gateway waited for our node, not the visitor's ping.
app.get('/health/live', async (_req, res) => {
  const body = await loadLiveHealth();
  res.set('Cache-Control', 'public, max-age=10');
  res.json(body);
});

// Auth middleware (parses JWT, attaches to req.auth)
app.use(authMiddleware);
app.use(restrictAppScopedSession);

// Usage metering (fire-and-forget: records after response is sent)
app.use(meteringMiddleware);

// Routes — 3 proxies + auth + developer keys
app.use('/auth', authRouter);
app.use('/developer', communityAppsRouter); // public catalog
app.use('/developer', subscriptionRouter); // before developerRouter — /plans is public
app.use('/developer', analyticsRouter);
app.use('/developer', notificationRouter);
app.use('/developer', muteRouter);
app.use('/developer', dmV1Router);
app.use('/developer', dmRouter);
app.use('/developer', developerRouter);

// Rate limiting only applies to actual API traffic, not auth/billing/dashboard flows.
app.use('/graph', rateLimitMiddleware, graphRouter);
app.use('/storage', rateLimitMiddleware, storageRouter);
app.use('/relay', rateLimitMiddleware, relayRouter);
app.use('/compose', rateLimitMiddleware, composeRouter);
app.use('/data', rateLimitMiddleware, dataRouter);
app.use('/intents', rateLimitMiddleware, intentsRouter);
app.use('/v1/rpc', rateLimitMiddleware, rpcRouter);
app.use('/summaries', summaryRateLimit, summariesRouter);
app.use('/ticket-pass', rateLimitMiddleware, ticketPassRouter);

// 404 handler
app.use((_req, res) => {
  res.status(404).json({ error: 'Not found' });
});

// Error handler
app.use(
  (
    err: Error,
    req: express.Request,
    res: express.Response,
    _next: express.NextFunction
  ) => {
    req.log.error({ err }, 'Unhandled error');
    res.status(500).json({ error: 'Internal server error' });
  }
);

// --- Start server with graceful shutdown ---

const server = app.listen(config.port, () => {
  logger.info(
    {
      port: config.port,
      network: config.nearNetwork,
      hasura: config.hasuraUrl,
      revolutBillingEnabled: revolutBilling.enabled,
      revolutEnvironment: revolutBilling.environment,
    },
    'onsocial-gateway started'
  );
});

// Graceful shutdown — let in-flight requests finish
const SHUTDOWN_TIMEOUT_MS = 15_000;

function shutdown(signal: string) {
  logger.info({ signal }, 'Shutdown signal received, draining connections...');
  server.close(() => {
    logger.info('All connections drained. Exiting.');
    process.exit(0);
  });
  // Force exit if draining takes too long
  setTimeout(() => {
    logger.warn('Shutdown timeout exceeded, forcing exit');
    process.exit(1);
  }, SHUTDOWN_TIMEOUT_MS).unref();
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

// Crash-safe: log unhandled promise rejections and exit
process.on('unhandledRejection', (reason) => {
  logger.fatal({ reason }, 'Unhandled promise rejection — shutting down');
  shutdown('unhandledRejection');
});

export default app;
