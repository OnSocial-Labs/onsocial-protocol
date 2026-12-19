// On-chain dm_device registration check for /developer/dm/v1/*.
// The record and its FullAccess key are read from a public NEAR RPC.

import {
  DM_BACKUP_DEVICE_ID,
  DmRegistrationError,
  ML_DSA_65_PUBLIC_KEY_BYTES,
  base64ToBytes,
  bytesToBase64,
  defaultDmRpcUrls,
  dmCoreContractId,
  loadVerifiedDmDevice,
} from '@onsocial/sdk';
import { config } from '../../config/index.js';
import { nearRpc } from '../../rpc/index.js';
import { DmMailboxError } from './errors.js';

export type DmDeviceVerdict =
  | { ok: true; ed25519?: string; role?: 'backup'; mldsa?: string }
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

/** Who pays the lookup rate limit. Defaults to the account being read. */
export type DmDeviceLookupBilling = {
  accountId: string;
  clientIp?: string;
};

export function hasCachedDmDeviceVerdict(
  accountId: string,
  deviceId: string
): boolean {
  return readCache(`${accountId}\n${deviceId}`) != null;
}

export async function readDmDeviceVerdict(
  accountId: string,
  deviceId: string,
  clientIp?: string,
  billing?: DmDeviceLookupBilling
): Promise<DmDeviceVerdict> {
  const key = `${accountId}\n${deviceId}`;
  const hit = readCache(key);
  if (hit) return hit.verdict;
  const billAccount = billing?.accountId ?? accountId;
  const billIp = billing ? billing.clientIp : clientIp;
  if (!allowLookup(billAccount, billIp)) {
    throw new DmMailboxError(
      429,
      'DEVICE_LOOKUP_LIMIT',
      'Too many device registration lookups'
    );
  }
  const verdict = await lookup(accountId, deviceId);
  writeCache(key, verdict);
  return verdict;
}

export async function requireOnChainDmDevice(
  accountId: string,
  deviceId: string,
  clientIp?: string
): Promise<Extract<DmDeviceVerdict, { ok: true }>> {
  const verdict = await readDmDeviceVerdict(accountId, deviceId, clientIp);
  if (!verdict.ok) {
    throw new DmMailboxError(401, 'DEVICE_NOT_REGISTERED', verdict.reason);
  }
  return verdict;
}

/** Companion public key cached with the device, or null for a legacy record. */
export function cachedMldsaPublicKey(
  verdict: Extract<DmDeviceVerdict, { ok: true }> | undefined
): Uint8Array | null {
  if (!verdict?.mldsa) return null;
  const key = base64ToBytes(verdict.mldsa);
  if (!key || key.length !== ML_DSA_65_PUBLIC_KEY_BYTES) {
    throw new DmMailboxError(
      401,
      'DEVICE_NOT_REGISTERED',
      'Device PQ key is invalid'
    );
  }
  return key;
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
    const record =
      configured.length > 0
        ? await loadVerifiedDmDevice({
            accountId,
            deviceId,
            network,
            contractId: dmCoreContractId(network),
            rpcUrls: configured,
          })
        : await loadDmDevicePreferringOnsocialRpc({
            accountId,
            deviceId,
            network,
          });
    const mldsa =
      record.mldsaKey && record.mldsaKey.length === ML_DSA_65_PUBLIC_KEY_BYTES
        ? bytesToBase64(record.mldsaKey)
        : undefined;
    return {
      ok: true,
      ed25519: record.ed25519,
      ...(record.role === 'backup' ? { role: 'backup' as const } : {}),
      ...(mldsa ? { mldsa } : {}),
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

/** Gateway OnSocial RPC first. Public NEAR, then FastNear, only if that path fails. */
async function loadDmDevicePreferringOnsocialRpc(input: {
  accountId: string;
  deviceId: string;
  network: 'mainnet' | 'testnet';
}) {
  try {
    return await loadVerifiedDmDevice({
      accountId: input.accountId,
      deviceId: input.deviceId,
      network: input.network,
      contractId: dmCoreContractId(input.network),
      rpcUrls: ['onsocial-rpc'],
      fetchImpl: onsocialDmRpcFetch,
    });
  } catch (error) {
    if (
      !(error instanceof DmRegistrationError) ||
      error.code !== 'RPC_FAILED'
    ) {
      throw error;
    }
    return loadVerifiedDmDevice({
      accountId: input.accountId,
      deviceId: input.deviceId,
      network: input.network,
      contractId: dmCoreContractId(input.network),
      rpcUrls: [...defaultDmRpcUrls(input.network)],
    });
  }
}

const onsocialDmRpcFetch: typeof fetch = async (_url, init) => {
  const body = JSON.parse(String(init?.body ?? '{}')) as {
    id?: string;
    method?: string;
    params?: unknown;
  };
  try {
    const response = await nearRpc.call(body.method ?? 'query', body.params);
    return new Response(
      JSON.stringify({
        jsonrpc: '2.0',
        id: body.id ?? 'onsocial-dm',
        result: response.result,
        error: response.error,
      }),
      {
        status: response.error ? 502 : 200,
        headers: { 'content-type': 'application/json' },
      }
    );
  } catch (error) {
    throw error instanceof Error ? error : new Error('OnSocial RPC failed');
  }
};
