// On-chain dm_device registration check for /developer/dm/v1/*.
// The record and its FullAccess key are read from a public NEAR RPC.

import {
  DM_BACKUP_DEVICE_ID,
  DmRegistrationError,
  base64ToBytes,
  defaultDmRpcUrls,
  dmCoreContractId,
  loadVerifiedDmDevice,
} from '@onsocial/sdk';
import { config } from '../../config/index.js';
import { DmMailboxError } from './errors.js';

export type DmDeviceVerdict =
  | { ok: true; ed25519?: string; role?: 'backup' }
  | { ok: false; reason: string };

export type DmDeviceChainVerifier = (input: {
  accountId: string;
  deviceId: string;
}) => Promise<DmDeviceVerdict>;

const CACHE_TTL_MS = 60_000;
const CACHE_MAX = 2_000;
const LOOKUP_WINDOW_MS = 60_000;
const LOOKUP_LIMIT = 30;
const LOOKUP_BUCKET_MAX = 4_000;

let injected: DmDeviceChainVerifier | null = null;
let cacheMax = CACHE_MAX;
let lookupLimit = LOOKUP_LIMIT;
const cache = new Map<string, { verdict: DmDeviceVerdict; at: number }>();
const lookupBuckets = new Map<string, number[]>();

export function __setDmDeviceChainVerifierForTests(
  verifier: DmDeviceChainVerifier | null
): void {
  injected = verifier;
  cache.clear();
  lookupBuckets.clear();
}

export function __setDmDeviceCacheLimitForTests(limit: number): void {
  cacheMax = limit;
  cache.clear();
}

export function __setDmDeviceLookupLimitForTests(limit: number): void {
  lookupLimit = limit;
  lookupBuckets.clear();
}

/** Fetch-only auth material for `dm_device/backup`. The key is sig_B. */
export async function requireBackupSigningKey(
  accountId: string,
  clientIp?: string
): Promise<Uint8Array> {
  await requireOnChainDmDevice(accountId, DM_BACKUP_DEVICE_ID, clientIp);
  const hit = readCache(`${accountId}\n${DM_BACKUP_DEVICE_ID}`);
  const verdict = hit?.verdict;
  if (!verdict?.ok || verdict.role !== 'backup' || !verdict.ed25519) {
    throw new DmMailboxError(
      401,
      'DEVICE_NOT_REGISTERED',
      'Backup device is not registered'
    );
  }
  const key = base64ToBytes(verdict.ed25519);
  if (!key || key.length !== 32) {
    throw new DmMailboxError(
      401,
      'DEVICE_NOT_REGISTERED',
      'Backup device key is invalid'
    );
  }
  return key;
}

export async function requireOnChainDmDevice(
  accountId: string,
  deviceId: string,
  clientIp?: string
): Promise<void> {
  const key = `${accountId}\n${deviceId}`;
  const hit = readCache(key);
  if (hit) {
    if (!hit.verdict.ok) {
      throw new DmMailboxError(
        401,
        'DEVICE_NOT_REGISTERED',
        hit.verdict.reason
      );
    }
    return;
  }
  if (!allowLookup(accountId, clientIp)) {
    throw new DmMailboxError(
      429,
      'DEVICE_LOOKUP_LIMIT',
      'Too many device registration lookups'
    );
  }
  const verdict = await lookup(accountId, deviceId);
  writeCache(key, verdict);
  if (!verdict.ok) {
    throw new DmMailboxError(401, 'DEVICE_NOT_REGISTERED', verdict.reason);
  }
}

function readCache(
  key: string
): { verdict: DmDeviceVerdict; at: number } | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at >= CACHE_TTL_MS) {
    cache.delete(key);
    return undefined;
  }
  cache.delete(key);
  cache.set(key, hit);
  return hit;
}

function writeCache(key: string, verdict: DmDeviceVerdict): void {
  if (cache.has(key)) cache.delete(key);
  cache.set(key, { verdict, at: Date.now() });
  while (cache.size > cacheMax) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

function allowLookup(accountId: string, clientIp: string | undefined): boolean {
  return (
    takeSlot(`account:${accountId}`) && takeSlot(`ip:${clientIp || accountId}`)
  );
}

function takeSlot(key: string): boolean {
  const now = Date.now();
  const recent = (lookupBuckets.get(key) ?? []).filter(
    (at) => now - at < LOOKUP_WINDOW_MS
  );
  if (recent.length >= lookupLimit) {
    lookupBuckets.set(key, recent);
    return false;
  }
  recent.push(now);
  lookupBuckets.delete(key);
  lookupBuckets.set(key, recent);
  while (lookupBuckets.size > LOOKUP_BUCKET_MAX) {
    const oldest = lookupBuckets.keys().next().value;
    if (oldest === undefined) break;
    lookupBuckets.delete(oldest);
  }
  return true;
}

async function lookup(
  accountId: string,
  deviceId: string
): Promise<DmDeviceVerdict> {
  try {
    if (injected) return await injected({ accountId, deviceId });
    const network = config.nearNetwork === 'mainnet' ? 'mainnet' : 'testnet';
    const configured = config.dmNearRpcUrls;
    const record = await loadVerifiedDmDevice({
      accountId,
      deviceId,
      network,
      contractId: dmCoreContractId(network),
      rpcUrls:
        configured.length > 0 ? configured : [...defaultDmRpcUrls(network)],
    });
    return {
      ok: true,
      ed25519: record.ed25519,
      ...(record.role === 'backup' ? { role: 'backup' as const } : {}),
    };
  } catch (error) {
    if (error instanceof DmRegistrationError && error.code === 'RPC_FAILED') {
      throw new DmMailboxError(
        503,
        'RPC_UNAVAILABLE',
        'Device registration could not be verified'
      );
    }
    const reason =
      error instanceof Error && error.message
        ? error.message
        : 'Device is not registered';
    return { ok: false, reason };
  }
}
