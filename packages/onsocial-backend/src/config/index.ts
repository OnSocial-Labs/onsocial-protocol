import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { resolveNearRpcUrl, type Network } from '@onsocial/rpc';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Only load .env files in development (Docker passes env vars directly)
if (process.env.NODE_ENV !== 'production') {
  dotenv.config({ path: path.resolve(__dirname, '../../../../.env') });
}

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`FATAL: ${name} must be set`);
  }
  return value;
}

export const config = {
  // Server
  port: parseInt(process.env.PORT || '4001', 10),
  nodeEnv: process.env.NODE_ENV || 'development',

  // Telegram
  telegramBotToken: required('TELEGRAM_BOT_TOKEN'),
  /** Comma-separated Telegram group IDs where the bot tracks activity. */
  telegramGroupIds: (process.env.TELEGRAM_GROUP_IDS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),

  // NEAR / Relayer
  relayerUrl: process.env.RELAYER_URL || 'http://localhost:3040',
  relayerApiKey: process.env.RELAYER_API_KEY || '',
  nearNetwork: process.env.NEAR_NETWORK || 'testnet',
  rewardsContract:
    process.env.REWARDS_CONTRACT ||
    ((process.env.NEAR_NETWORK || 'testnet') === 'mainnet'
      ? 'rewards.onsocial.near'
      : 'rewards.onsocial.testnet'),
  socialSpendContract:
    process.env.SOCIAL_SPEND_CONTRACT ||
    process.env.RELAYER_SOCIAL_SPEND_CONTRACT_ID ||
    ((process.env.NEAR_NETWORK || 'testnet') === 'mainnet'
      ? 'social-spend.onsocial.near'
      : 'social-spend.onsocial.testnet'),
  seasonSettlementAdminKey:
    process.env.SEASON_SETTLEMENT_ADMIN_KEY ||
    process.env.ONSOCIAL_SEASON_ADMIN_KEY ||
    '',
  /** Optional override for portal joins, status, and settlement automation. */
  activeSeasonIdOverride:
    process.env.ACTIVE_SEASON_ID?.trim().toLowerCase() || null,
  /** @deprecated Use resolveActiveSeasonId(); kept for legacy callers during migration. */
  activeSeasonId: (process.env.ACTIVE_SEASON_ID || 'season-one')
    .trim()
    .toLowerCase(),
  /** Same order as @onsocial/rpc: private node → keyed FastNear → Lava → public. */
  nearRpcUrl: resolveNearRpcUrl(
    ((process.env.NEAR_NETWORK || 'testnet') === 'mainnet'
      ? 'mainnet'
      : 'testnet') as Network,
    {
      lavaApiKey: process.env.LAVA_API_KEY,
      fastnearApiKey: process.env.FASTNEAR_API_KEY,
    }
  ),
  nearArchivalRpcUrl:
    process.env.NEAR_ARCHIVAL_RPC_URL ||
    ((process.env.NEAR_NETWORK || 'testnet') === 'mainnet'
      ? 'https://archival-rpc.mainnet.near.org'
      : 'https://archival-rpc.testnet.near.org'),
  governanceDao:
    process.env.GOVERNANCE_DAO_ACCOUNT ||
    ((process.env.NEAR_NETWORK || 'testnet') === 'mainnet'
      ? 'governance.onsocial.near'
      : 'governance.onsocial.testnet'),
  treasuryDao:
    process.env.TREASURY_DAO_ACCOUNT ||
    ((process.env.NEAR_NETWORK || 'testnet') === 'mainnet'
      ? 'treasury.onsocial.near'
      : 'treasury.onsocial.testnet'),
  /** SputnikDAO factory — source of network-wide DAO discovery. */
  sputnikDaoFactory:
    process.env.SPUTNIK_DAO_FACTORY ||
    ((process.env.NEAR_NETWORK || 'testnet') === 'mainnet'
      ? 'sputnik-dao.near'
      : 'sputnikv2.testnet'),
  relayerAccount:
    process.env.RELAYER_ACCOUNT ||
    ((process.env.NEAR_NETWORK || 'testnet') === 'mainnet'
      ? 'relayer.onsocial.near'
      : 'relayer.onsocial.testnet'),

  // Postgres
  databaseUrl:
    process.env.DATABASE_URL ||
    'postgresql://postgres:postgres@localhost:5432/onsocial_backend',
  /** Read-only indexer DB for chain-index tables used by seasons. */
  indexerDatabaseUrl:
    process.env.INDEXER_DATABASE_URL ||
    process.env.DATABASE_URL ||
    'postgresql://postgres:postgres@localhost:5432/onsocial_backend',

  // Bot
  botUsername: process.env.BOT_USERNAME || 'onsocial_pulse_bot',

  /** On-chain app identifier used when crediting rewards. */
  appId: process.env.ONSOCIAL_APP_ID || 'onsocial_telegram',
  /** Internal Portal rewards partner key, loaded from GSM/deploy env. */
  portalRewardsApiKey: (
    process.env.ONSOCIAL_PORTAL_REWARDS_API_KEY || ''
  ).trim(),
  /** Internal Portal rewards app identifier. */
  portalRewardsAppId:
    process.env.ONSOCIAL_PORTAL_REWARDS_APP_ID || 'onsocial_portal',

  /** Welcome NEAR drip so new wallets can pay native AddKey tx fee + headroom. */
  welcomeNear: {
    enabled:
      (process.env.WELCOME_NEAR_ENABLED ?? 'true').toLowerCase() !== 'false',
    /** Skip drip when liquid balance is at or above this (yoctoNEAR, default 0.013 NEAR). */
    thresholdYocto:
      process.env.WELCOME_NEAR_THRESHOLD_YOCTO ?? '13000000000000000000000',
    /** Top up to this target when below threshold (default 0.015 NEAR). */
    targetBalanceYocto:
      process.env.WELCOME_NEAR_TARGET_BALANCE_YOCTO ??
      '15000000000000000000000',
    /** Max single drip; must stay within relayer execute_transfer cap (default 0.025 NEAR). */
    maxDripYocto:
      process.env.WELCOME_NEAR_MAX_DRIP_YOCTO ?? '25000000000000000000000',
  },

  // Reward amounts (SOCIAL tokens, decimal)
  rewards: {
    /** Amount credited per qualifying group message. */
    messageReward: parseFloat(process.env.REWARD_MESSAGE || '0.1'),
    /** Amount credited per reaction given/received. */
    reactionReward: parseFloat(process.env.REWARD_REACTION || '0.1'),
    /** Maximum SOCIAL tokens per user per day (must match on-chain max_daily). */
    dailyCap: parseFloat(process.env.REWARD_DAILY_CAP || '1.0'),
    /** Cooldown between creditable messages from the same user, in seconds. */
    messageCooldownSec: parseInt(
      process.env.REWARD_MESSAGE_COOLDOWN_SEC || '60',
      10
    ),
    /** Minimum text length for a message to qualify as meaningful. */
    minMessageLength: parseInt(
      process.env.REWARD_MIN_MESSAGE_LENGTH || '10',
      10
    ),
    /** Minimum SOCIAL balance required before a user can claim. */
    minClaimAmount: parseFloat(process.env.REWARD_MIN_CLAIM || '1.0'),
    /** Number of qualifying messages before nudging an unlinked user. */
    nudgeThreshold: parseInt(process.env.REWARD_NUDGE_THRESHOLD || '5', 10),
  },
} as const;

export type Config = typeof config;
