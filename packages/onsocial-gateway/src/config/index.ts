import { createHmac } from 'node:crypto';
import { execSync } from 'node:child_process';
import os from 'node:os';
import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { resolveNearRpcUrl, type Network } from '@onsocial/rpc';
import {
  resolveRevolutEnvironment,
  resolveRevolutConfig,
  resolveRevolutEnvValue,
  resolveRevolutScopedEnvName,
  resolveRevolutVariationEnvName,
} from '../services/revolut/env.js';
import { THREAD_SUMMARY_REPLY_CAP } from '../services/summaries/thread-summary.js';
import type { Tier } from '../types/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Only load .env files in development (Docker passes env vars directly)
if (process.env.NODE_ENV !== 'production') {
  // Load root .env (single source of truth for non-secret config)
  dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
}

/**
 * Pull a secret from Google Secret Manager (dev only).
 * Returns '' if gcloud is unavailable or the secret doesn't exist.
 */
function gsmSecret(name: string): string {
  try {
    const project = process.env.GCP_PROJECT || 'onsocial-protocol';
    // Resolve gcloud: prefer PATH, fall back to well-known SDK location
    const gcloud =
      process.env.GCLOUD_PATH ||
      path.resolve(os.homedir(), 'google-cloud-sdk/bin/gcloud');
    return execSync(
      `"${gcloud}" secrets versions access latest --secret="${name}" --project="${project}"`,
      { timeout: 5_000, stdio: ['pipe', 'pipe', 'pipe'] }
    )
      .toString()
      .trim();
  } catch {
    return '';
  }
}

function boundedInt(
  raw: string | undefined,
  fallback: number,
  max: number
): number {
  const parsed = Number.parseInt(raw ?? '', 10);
  if (!Number.isFinite(parsed) || parsed <= 0) return fallback;
  return Math.min(parsed, max);
}

/**
 * Read env var, falling back to GSM in development.
 * In production, env vars must be set explicitly (Docker/systemd).
 */
function env(name: string, fallback = ''): string {
  if (process.env[name]) return process.env[name];
  if (process.env.NODE_ENV === 'production') return fallback;
  const secret = gsmSecret(name);
  if (secret) process.env[name] = secret; // cache for the process lifetime
  return secret || fallback;
}

// Lazy-loaded to break circular: config → client → logger → config
let _revolutClient:
  | InstanceType<typeof import('../services/revolut/client.js').RevolutClient>
  | null
  | undefined;

export function validateRevolutBillingConfig(): {
  enabled: boolean;
  environment: 'sandbox' | 'production';
  warnings: string[];
} {
  const environment = resolveRevolutEnvironment(env);
  const warnings: string[] = [];
  const requiredEntries = [
    {
      label: resolveRevolutScopedEnvName('REVOLUT_SECRET_KEY', environment),
      value: resolveRevolutEnvValue('REVOLUT_SECRET_KEY', env),
    },
    {
      label: resolveRevolutScopedEnvName('REVOLUT_PUBLIC_KEY', environment),
      value: resolveRevolutEnvValue('REVOLUT_PUBLIC_KEY', env),
    },
    {
      label: resolveRevolutScopedEnvName(
        'REVOLUT_WEBHOOK_SIGNING_SECRET',
        environment
      ),
      value: resolveRevolutEnvValue('REVOLUT_WEBHOOK_SIGNING_SECRET', env),
    },
    {
      label: resolveRevolutVariationEnvName('pro', environment),
      value: resolveRevolutEnvValue('REVOLUT_PRO_VARIATION_ID', env),
    },
    {
      label: resolveRevolutVariationEnvName('scale', environment),
      value: resolveRevolutEnvValue('REVOLUT_SCALE_VARIATION_ID', env),
    },
  ];

  const hasAnyRevolutConfig = [
    process.env.REVOLUT_ENVIRONMENT,
    process.env.REVOLUT_MODE,
    process.env.REVOLUT_SECRET_KEY,
    process.env.REVOLUT_SECRET_KEY_SANDBOX,
    process.env.REVOLUT_SECRET_KEY_PRODUCTION,
    process.env.REVOLUT_PRO_VARIATION_ID,
    process.env.REVOLUT_PRO_VARIATION_ID_SANDBOX,
    process.env.REVOLUT_PRO_VARIATION_ID_PRODUCTION,
  ].some(Boolean);

  const missing = requiredEntries
    .filter((entry) => !entry.value)
    .map((entry) => entry.label);

  if (
    process.env.NODE_ENV === 'production' &&
    !process.env.REVOLUT_ENVIRONMENT
  ) {
    warnings.push(
      'REVOLUT_ENVIRONMENT is not set; billing will default to sandbox.'
    );
  }

  if (process.env.NODE_ENV === 'production' && environment === 'sandbox') {
    warnings.push(
      'Revolut billing is configured to use sandbox in production.'
    );
  }

  if (
    missing.length > 0 &&
    hasAnyRevolutConfig &&
    environment === 'production'
  ) {
    throw new Error(
      `FATAL: Revolut production billing is incomplete. Missing: ${missing.join(', ')}`
    );
  }

  return {
    enabled: missing.length === 0,
    environment,
    warnings,
  };
}

export const config = {
  // Server
  port: parseInt(process.env.PORT || '4000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',

  // JWT — MUST be set in production
  jwtSecret: (() => {
    const secret = env('JWT_SECRET');
    if (!secret && process.env.NODE_ENV === 'production') {
      throw new Error('FATAL: JWT_SECRET must be set in production');
    }
    return secret || 'dev-secret-change-in-production';
  })(),
  jwtExpiresIn: process.env.JWT_EXPIRES_IN || '15m',

  // Refresh token — separate secret, longer lifetime
  // Derives from JWT_SECRET via HMAC if REFRESH_SECRET is not explicitly set.
  refreshSecret: (() => {
    const secret = env('REFRESH_SECRET');
    if (secret) return secret;
    const jwtSecret = env('JWT_SECRET');
    if (jwtSecret) {
      return createHmac('sha256', jwtSecret)
        .update('onsocial-refresh-token')
        .digest('hex');
    }
    return 'dev-refresh-secret-change-in-production';
  })(),
  refreshExpiresIn: process.env.REFRESH_EXPIRES_IN || '7d',
  /** Max-Age for the refresh cookie in seconds (default 7 days). */
  refreshCookieMaxAge: parseInt(
    process.env.REFRESH_COOKIE_MAX_AGE || String(7 * 24 * 60 * 60),
    10
  ),
  /** Cookie name for refresh token. */
  refreshCookieName: 'onsocial_refresh',

  // CORS — comma-separated allowed origins, default '*' for dev
  corsOrigins: process.env.CORS_ORIGINS || '*',

  // NEAR
  nearNetwork: process.env.NEAR_NETWORK || 'testnet',
  /**
   * Optional DM device-check RPC override. Comma-separated
   * `DM_NEAR_RPC_URLS` replaces the default path. Unset uses OnSocial RPC
   * first, then the public fallback. The first URL is tried first.
   */
  dmNearRpcUrls: (process.env.DM_NEAR_RPC_URLS ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0),
  nearRpcUrl: resolveNearRpcUrl(
    (process.env.NEAR_NETWORK || 'testnet') as Network,
    {
      lavaApiKey: env('LAVA_API_KEY'),
      fastnearApiKey: env('FASTNEAR_API_KEY'),
    }
  ),
  socialTokenContract:
    process.env.SOCIAL_TOKEN_CONTRACT ||
    ((process.env.NEAR_NETWORK || 'testnet') === 'mainnet'
      ? 'token.onsocial.near'
      : 'token.onsocial.testnet'),
  boostContract:
    process.env.BOOST_CONTRACT ||
    ((process.env.NEAR_NETWORK || 'testnet') === 'mainnet'
      ? 'boost.onsocial.near'
      : 'boost.onsocial.testnet'),

  // Hasura
  hasuraUrl: (() => {
    const url = process.env.HASURA_URL || 'http://localhost:8080';
    return url.endsWith('/v1/graphql') ? url : `${url}/v1/graphql`;
  })(),
  hasuraAdminSecret: (() => {
    const secret = env('HASURA_ADMIN_SECRET');
    if (!secret && process.env.NODE_ENV === 'production') {
      throw new Error('FATAL: HASURA_ADMIN_SECRET must be set in production');
    }
    return secret || '';
  })(),

  // Lava RPC — private endpoint key, auto-pulled from GSM in dev
  lavaApiKey: env('LAVA_API_KEY'),
  /** FastNear bearer token. Stays on the server; never sent to the browser. */
  fastnearApiKey: env('FASTNEAR_API_KEY'),

  // NEAR AI Cloud — optional until the GSM secret exists.
  // Confidential TEE chat model (docs.near.ai verification guide). Override
  // with NEAR_AI_MODEL. The key is read like the other optional GSM secrets.
  nearAiApiKey: env('NEAR_AI_API_KEY'),
  nearAiModel: process.env.NEAR_AI_MODEL || 'z-ai/glm-5.3-flash',
  nearAiBaseUrl: process.env.NEAR_AI_BASE_URL || 'https://cloud-api.near.ai/v1',
  threadSummaryMaxReplies: boundedInt(
    process.env.THREAD_SUMMARY_MAX_REPLIES,
    THREAD_SUMMARY_REPLY_CAP,
    200
  ),
  threadSummaryMaxChars: boundedInt(
    process.env.THREAD_SUMMARY_MAX_CHARS,
    12_000,
    50_000
  ),
  // GLM Flash thinks first; 400 used to burn the whole budget on reasoning.
  threadSummaryMaxCompletionTokens: boundedInt(
    process.env.NEAR_AI_MAX_COMPLETION_TOKENS,
    1_024,
    8_192
  ),
  // Default NEAR AI thinking budget is 8192 when omitted.
  threadSummaryThinkingTokenBudget: boundedInt(
    process.env.NEAR_AI_THINKING_TOKEN_BUDGET,
    256,
    2_048
  ),
  threadSummaryTimeoutMs: boundedInt(
    process.env.NEAR_AI_TIMEOUT_MS,
    20_000,
    60_000
  ),

  // Nearblocks — optional API key for higher limits
  nearblocksApiUrl:
    process.env.NEARBLOCKS_API_URL ||
    ((process.env.NEAR_NETWORK || 'testnet') === 'mainnet'
      ? 'https://api.nearblocks.io'
      : 'https://api-testnet.nearblocks.io'),
  nearblocksApiKey: env('NEARBLOCKS_API_KEY'),

  // Lighthouse (storage) — auto-pulled from GSM in dev
  lighthouseApiKey: env('LIGHTHOUSE_API_KEY'),

  // NEAR Intents 1Click. Funds a dollar scarce; never sent to the browser.
  // GSM secret name is ONECLICK_API_KEY. Empty until the secret exists.
  oneClickApiKey: env('ONECLICK_API_KEY'),
  // Public IPFS gateway used in NFT `media` / `reference` URLs. Defaults to
  // our own brand-stable subdomain (Caddy → upstream pinning provider) so
  // on-chain references stay valid even if the underlying provider changes.
  // Override via LIGHTHOUSE_GATEWAY_BASE for local dev or a one-off rollback.
  lighthouseGatewayBase:
    process.env.LIGHTHOUSE_GATEWAY_BASE ||
    ((process.env.NEAR_NETWORK || 'testnet') === 'mainnet'
      ? 'https://cdn.onsocial.id/ipfs'
      : 'https://cdn.testnet.onsocial.id/ipfs'),

  // Relay
  relayUrl:
    process.env.RELAYER_URL || process.env.RELAY_URL || 'http://localhost:3040',
  relayApiKey: env('RELAYER_API_KEY'),

  // Redis (optional — enables shared rate limits across replicas)
  redisUrl: process.env.REDIS_URL || '',

  // Web Push (VAPID) — optional; Activity push no-ops until both keys are set.
  // Generate with: npx web-push generate-vapid-keys
  vapidPublicKey: env('VAPID_PUBLIC_KEY'),
  vapidPrivateKey: env('VAPID_PRIVATE_KEY'),
  vapidSubject: process.env.VAPID_SUBJECT || 'mailto:hello@onsocial.id',

  // Admin wallets — comma-separated list of NEAR account IDs that receive
  // the `service` tier automatically (no subscription needed).
  adminWallets: new Set(
    (process.env.ADMIN_WALLETS ?? '')
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  ),

  // Rate limits (requests per minute) — flat tiers
  rateLimits: {
    free: 60,
    pro: 600,
    scale: 3000,
    service: 10000,
  } as Record<Tier, number>,

  // Revolut Merchant API (keys pulled from GSM — lazy + dynamic import to avoid circular init)
  async getRevolutClient() {
    if (_revolutClient !== undefined) return _revolutClient;
    const revolut = resolveRevolutConfig(env);
    if (!revolut.secretKey) {
      _revolutClient = null;
      return null;
    }
    // Pre-populate variation IDs from GSM so plans.ts can read process.env.
    env(resolveRevolutVariationEnvName('pro', revolut.environment));
    env(resolveRevolutVariationEnvName('scale', revolut.environment));
    const { RevolutClient } = await import('../services/revolut/client.js');
    _revolutClient = new RevolutClient({
      secretKey: revolut.secretKey,
      publicKey: revolut.publicKey,
      webhookSigningSecret: revolut.webhookSigningSecret,
      apiUrl: revolut.apiUrl,
      apiVersion: revolut.apiVersion,
    });
    return _revolutClient;
  },
} as const;

export type Config = typeof config;
