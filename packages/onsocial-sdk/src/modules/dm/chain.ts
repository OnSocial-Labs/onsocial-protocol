// Independent NEAR RPC checks for DM device records.
// These calls go to a public RPC, never the OnSocial gateway.

import { resolveContractId } from '../../internal/contracts.js';
import type { Network } from '../../types.js';
import { bytesToBase64 } from './bytes.js';
import {
  DM_DEVICE_PATH_PREFIX,
  NEAR_STORAGE_BYTE_COST_YOCTO,
  dmDevicePath,
  dmDevicePqPath,
} from './domain.js';
import {
  canonicalAccountPublicKey,
  verifyDmDeviceRecord,
  verifyDmPqCompanion,
  type DmDeviceRecord,
} from './record.js';
import { DmRegistrationError } from './errors.js';

export type AccessKeyPermission = 'FullAccess' | 'FunctionCall' | 'missing';

const DM_LIST_PAGE_SIZE = 50;
const DM_LIST_MAX_PAGES = 20;
const DM_LOOKUP_MAX_DISTINCT = 32;
const DM_LOOKUP_CONCURRENCY = 4;
const DM_LOOKUP_TIMEOUT_MS = 8_000;
const DM_ACCESS_CACHE_TTL_MS = 30_000;
const DM_ACCESS_CACHE_MAX = 256;

type CachedAccess = { permission: AccessKeyPermission; expiresAt: number };
const accessPermissionCache = new Map<string, CachedAccess>();

function readAccessCache(key: string): AccessKeyPermission | undefined {
  const hit = accessPermissionCache.get(key);
  if (!hit) return undefined;
  if (hit.expiresAt <= Date.now()) {
    accessPermissionCache.delete(key);
    return undefined;
  }
  accessPermissionCache.delete(key);
  accessPermissionCache.set(key, hit);
  return hit.permission;
}

export function resetDmAccessPermissionCache(): void {
  accessPermissionCache.clear();
}

function writeAccessCache(key: string, permission: AccessKeyPermission): void {
  accessPermissionCache.delete(key);
  if (accessPermissionCache.size >= DM_ACCESS_CACHE_MAX) {
    const oldest = accessPermissionCache.keys().next().value;
    if (oldest) accessPermissionCache.delete(oldest);
  }
  accessPermissionCache.set(key, {
    permission,
    expiresAt: Date.now() + DM_ACCESS_CACHE_TTL_MS,
  });
}

async function mapLimit<T>(
  items: readonly T[],
  limit: number,
  run: (item: T) => Promise<void>
): Promise<void> {
  if (items.length === 0) return;
  let cursor = 0;
  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    async () => {
      while (cursor < items.length) {
        const index = cursor;
        cursor += 1;
        const item = items[index];
        if (item === undefined) return;
        await run(item);
      }
    }
  );
  await Promise.all(workers);
}

export interface FullAccessQuery {
  rpcUrl: string;
  rpcUrls?: readonly string[];
  accountId: string;
  publicKey: string;
}

export type FullAccessVerifier = (
  input: FullAccessQuery
) => Promise<AccessKeyPermission>;

export interface StorageQuote {
  /** Protocol `storage_byte_cost`, 10^19 yoctoNEAR on NEAR. */
  byteCostYocto: bigint;
  /** Prepaid `get_storage_balance` for the account. `0` when the account has none. */
  balanceYocto: bigint;
}

export function independentNearRpcUrl(network: Network): string {
  return defaultDmRpcUrls(network)[0];
}

/** Public RPCs tried in order. `DM_NEAR_RPC_URLS` replaces this list. */
export function defaultDmRpcUrls(network: Network): readonly string[] {
  return network === 'mainnet'
    ? ['https://rpc.mainnet.near.org', 'https://free.rpc.fastnear.com']
    : ['https://rpc.testnet.near.org', 'https://test.rpc.fastnear.com'];
}

export function parseDmRpcUrls(
  value: string | undefined,
  network: Network
): string[] {
  const listed = (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item.length > 0);
  return listed.length > 0 ? listed : [...defaultDmRpcUrls(network)];
}

export function dmCoreContractId(network: Network): string {
  return resolveContractId(network, 'core');
}

/**
 * User-paid registration deposit.
 *
 * Core applies the onboarding allowance only when the whole write fits.
 * A remainder smaller than the record does not reduce the cost, so the
 * attached amount is `storageBytes * storage_byte_cost` once the allowance
 * is exhausted. 512 extra bytes cover key_index, user_storage, and trie
 * overhead the byte estimate can miss. `refund_unused_deposit` returns
 * anything the contract does not keep, including that margin and any
 * prepaid balance.
 */

/** Extra bytes attached on the user-paid path and refunded if unused. */
export const DM_STORAGE_DEPOSIT_MARGIN_BYTES = 512;
export function walletStorageDepositYocto(input: {
  storageBytes: number;
  remainingAllowanceBytes: number;
  byteCostYocto: bigint;
  balanceYocto: bigint;
  marginBytes?: number;
}): bigint {
  if (input.byteCostYocto <= 0n || input.balanceYocto < 0n) {
    throw new DmRegistrationError(
      'Storage quote is not usable.',
      'STORAGE_QUOTE_INVALID'
    );
  }
  const bytes = Math.max(0, Math.ceil(input.storageBytes));
  const allowance = Math.max(0, input.remainingAllowanceBytes);
  const chargeable = allowance >= bytes ? 0 : bytes;
  const margin = input.marginBytes ?? DM_STORAGE_DEPOSIT_MARGIN_BYTES;
  return (BigInt(chargeable) + BigInt(margin)) * input.byteCostYocto;
}

export async function queryAccessKeyPermission(
  input: FullAccessQuery & {
    fetchImpl?: typeof fetch;
    rpcUrls?: readonly string[];
    network?: Network;
  }
): Promise<AccessKeyPermission> {
  const urls = rpcUrlsFrom(input);
  return firstRpc(urls, (rpcUrl) =>
    queryAccessKeyAt(rpcUrl, input.fetchImpl, input)
  );
}

export async function assertFullAccessKey(input: {
  accountId: string;
  publicKey: string;
  network: Network;
  rpcUrl?: string;
  rpcUrls?: readonly string[];
  verifier?: FullAccessVerifier;
  fetchImpl?: typeof fetch;
}): Promise<void> {
  const publicKey = canonicalAccountPublicKey(input.publicKey);
  if (!publicKey) {
    throw new DmRegistrationError(
      'Device account key is not an Ed25519 or ML-DSA-65 key.',
      'KEY_NOT_FULL_ACCESS'
    );
  }
  const urls = rpcUrlsFrom(input);
  const verifier = input.verifier ?? queryAccessKeyPermission;
  let permission: AccessKeyPermission;
  try {
    permission = await verifier({
      rpcUrl: urls[0] ?? independentNearRpcUrl(input.network),
      rpcUrls: urls,
      accountId: input.accountId,
      publicKey,
    });
  } catch (error) {
    if (error instanceof DmRegistrationError) throw error;
    throw new DmRegistrationError(
      'NEAR access-key verification failed.',
      'RPC_FAILED'
    );
  }
  if (permission === 'FullAccess') return;
  throw new DmRegistrationError(
    permission === 'FunctionCall'
      ? 'Device account key is FunctionCall-only.'
      : 'Device account key is not an active FullAccess key.',
    permission === 'FunctionCall' ? 'KEY_NOT_FULL_ACCESS' : 'KEY_MISSING'
  );
}

export async function readStorageQuote(input: {
  accountId: string;
  network: Network;
  contractId?: string;
  rpcUrl?: string;
  rpcUrls?: readonly string[];
  fetchImpl?: typeof fetch;
}): Promise<StorageQuote> {
  const contractId = input.contractId ?? dmCoreContractId(input.network);
  const value = await callFunction({
    rpcUrls: rpcUrlsFrom(input),
    contractId,
    methodName: 'get_storage_balance',
    args: { account_id: input.accountId },
    fetchImpl: input.fetchImpl,
  });
  return {
    byteCostYocto: NEAR_STORAGE_BYTE_COST_YOCTO,
    balanceYocto: parseStorageBalance(value),
  };
}

/**
 * Read `dm_device/*` from core.
 * Tombstones and records that fail `verifyDmDeviceRecord` are omitted.
 */
export async function listDmDeviceRecords(input: {
  accountId: string;
  network: Network;
  contractId?: string;
  rpcUrl?: string;
  rpcUrls?: readonly string[];
  fetchImpl?: typeof fetch;
  /** Replaces `view_access_key`. Results are cached across calls for 30s. */
  verifier?: FullAccessVerifier;
  /** Test hook. Production uses `DM_LOOKUP_TIMEOUT_MS`. */
  lookupTimeoutMs?: number;
}): Promise<DmDeviceRecord[]> {
  const accountId = input.accountId.trim().toLowerCase();
  const contractId = input.contractId ?? dmCoreContractId(input.network);
  const prefix = `${accountId}/${DM_DEVICE_PATH_PREFIX}`;
  const urls = rpcUrlsFrom(input);
  const pending: DmDeviceRecord[] = [];
  const seen = new Set<string>();
  let fromKey: string | undefined;

  const permissionFor = async (
    publicKey: string
  ): Promise<AccessKeyPermission> => {
    const cacheKey = `${accountId}\n${publicKey}`;
    const cached = readAccessCache(cacheKey);
    if (cached) return cached;
    const timeoutMs = input.lookupTimeoutMs ?? DM_LOOKUP_TIMEOUT_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let permission: AccessKeyPermission;
    try {
      const work = input.verifier
        ? input.verifier({
            rpcUrl: urls[0] ?? independentNearRpcUrl(input.network),
            rpcUrls: urls,
            accountId,
            publicKey,
          })
        : queryAccessKeyPermission({
            rpcUrl: urls[0] ?? independentNearRpcUrl(input.network),
            rpcUrls: urls,
            accountId,
            publicKey,
            fetchImpl: input.fetchImpl,
            network: input.network,
          });
      permission = await Promise.race([
        work,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            reject(
              new DmRegistrationError(
                'NEAR access-key verification failed.',
                'RPC_FAILED'
              )
            );
          }, timeoutMs);
        }),
      ]);
    } catch (error) {
      if (error instanceof DmRegistrationError) throw error;
      throw new DmRegistrationError(
        'NEAR access-key verification failed.',
        'RPC_FAILED'
      );
    } finally {
      if (timer) clearTimeout(timer);
    }
    writeAccessCache(cacheKey, permission);
    return permission;
  };

  for (let page = 0; page < DM_LIST_MAX_PAGES; page += 1) {
    const listed = await callFunction({
      rpcUrls: urls,
      contractId,
      methodName: 'list_keys',
      args: {
        prefix,
        from_key: fromKey ?? null,
        limit: DM_LIST_PAGE_SIZE,
        with_values: true,
      },
      fetchImpl: input.fetchImpl,
    });
    if (!Array.isArray(listed) || listed.length === 0) break;

    let lastKey = '';
    for (const entry of listed) {
      if (!entry || typeof entry !== 'object') continue;
      const row = entry as { key?: unknown; value?: unknown };
      if (typeof row.key !== 'string' || !row.key.startsWith(prefix)) continue;
      lastKey = row.key;
      if (seen.has(row.key)) continue;
      seen.add(row.key);
      if (row.value == null) continue;
      const parsed = parseListedValue(row.value);
      const check = verifyDmDeviceRecord(parsed, accountId, {
        network: input.network,
        contractId,
      });
      if (!check.ok) continue;
      const deviceId = row.key.slice(prefix.length);
      if (check.record.device_id !== deviceId) continue;
      pending.push(check.record);
    }

    const more =
      listed.length >= DM_LIST_PAGE_SIZE &&
      lastKey.length > 0 &&
      lastKey !== fromKey;
    if (!more) break;
    if (page === DM_LIST_MAX_PAGES - 1) {
      throw new DmRegistrationError(
        'The device list is larger than 1000 keys.',
        'DEVICE_LIST_TRUNCATED'
      );
    }
    fromKey = lastKey;
  }

  const publicKeys = [
    ...new Set(pending.map((record) => record.acct_sig.public_key)),
  ];
  if (publicKeys.length > DM_LOOKUP_MAX_DISTINCT) {
    throw new DmRegistrationError(
      'Too many device keys to verify.',
      'DEVICE_KEY_FANOUT'
    );
  }
  const permissions = new Map<string, AccessKeyPermission>();
  await mapLimit(publicKeys, DM_LOOKUP_CONCURRENCY, async (publicKey) => {
    permissions.set(publicKey, await permissionFor(publicKey));
  });
  const allowed = pending.filter(
    (record) => permissions.get(record.acct_sig.public_key) === 'FullAccess'
  );
  const pqCount = allowed.filter((record) =>
    Boolean(record.mldsa_sha256)
  ).length;
  if (pqCount > DM_LOOKUP_MAX_DISTINCT) {
    throw new DmRegistrationError(
      'Too many device keys to verify.',
      'DEVICE_KEY_FANOUT'
    );
  }
  return attachPqCompanions(allowed, {
    accountId,
    contractId,
    rpcUrls: urls,
    fetchImpl: input.fetchImpl,
  });
}

function parseListedValue(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

/**
 * Read `dm_device/<id>` without binding the companion or the account key.
 * Missing and tombstoned rows are null. An invalid row throws.
 */
export async function loadDmDeviceRecord(input: {
  accountId: string;
  deviceId: string;
  network: Network;
  contractId?: string;
  rpcUrl?: string;
  rpcUrls?: readonly string[];
  fetchImpl?: typeof fetch;
}): Promise<DmDeviceRecord | null> {
  const contractId = input.contractId ?? dmCoreContractId(input.network);
  try {
    const entry = await callFunction({
      rpcUrls: rpcUrlsFrom(input),
      contractId,
      methodName: 'get_one',
      args: {
        key: dmDevicePath(input.deviceId),
        account_id: input.accountId,
      },
      fetchImpl: input.fetchImpl,
    });
    return recordFromEntry(
      entry,
      input.accountId,
      input.deviceId,
      input.network,
      contractId
    );
  } catch (error) {
    if (
      error instanceof DmRegistrationError &&
      error.code === 'DEVICE_NOT_REGISTERED'
    ) {
      return null;
    }
    throw error;
  }
}

/** Read `dm_device/<id>` from core and require a FullAccess account signature. */
export async function loadVerifiedDmDevice(input: {
  accountId: string;
  deviceId: string;
  network: Network;
  contractId?: string;
  rpcUrl?: string;
  rpcUrls?: readonly string[];
  fetchImpl?: typeof fetch;
  verifier?: FullAccessVerifier;
}): Promise<DmDeviceRecord> {
  const contractId = input.contractId ?? dmCoreContractId(input.network);
  const urls = rpcUrlsFrom(input);
  const entry = await callFunction({
    rpcUrls: urls,
    contractId,
    methodName: 'get_one',
    args: {
      key: dmDevicePath(input.deviceId),
      account_id: input.accountId,
    },
    fetchImpl: input.fetchImpl,
  });
  const record = recordFromEntry(
    entry,
    input.accountId,
    input.deviceId,
    input.network,
    contractId
  );
  const verified = await bindPqCompanion(record, {
    accountId: input.accountId,
    contractId,
    rpcUrls: urls,
    fetchImpl: input.fetchImpl,
  });
  await assertFullAccessKey({
    accountId: input.accountId,
    publicKey: record.acct_sig.public_key,
    network: input.network,
    rpcUrls: urls,
    verifier: input.verifier,
    fetchImpl: input.fetchImpl,
  });
  return verified;
}

async function bindPqCompanion(
  record: DmDeviceRecord,
  input: {
    accountId: string;
    contractId: string;
    rpcUrls: readonly string[];
    fetchImpl?: typeof fetch;
  }
): Promise<DmDeviceRecord> {
  if (!record.mldsa_sha256) return { ...record, mldsaKey: null };
  const companion = await readCompanion(record.device_id, input);
  const bound = verifyDmPqCompanion(record, companion);
  if (!bound.ok) {
    throw new DmRegistrationError(
      'Device PQ key is not registered.',
      'PQ_KEY_UNBOUND'
    );
  }
  return { ...record, mldsaKey: bound.mldsa };
}

/** Skip a device whose companion is missing, malformed, or hash-mismatched. */
async function attachPqCompanions(
  records: readonly DmDeviceRecord[],
  input: {
    accountId: string;
    contractId: string;
    rpcUrls: readonly string[];
    fetchImpl?: typeof fetch;
  }
): Promise<DmDeviceRecord[]> {
  const keys: Array<Uint8Array | null | undefined> = new Array(records.length);
  await mapLimit(
    records.map((record, index) => ({ record, index })),
    DM_LOOKUP_CONCURRENCY,
    async ({ record, index }) => {
      if (!record.mldsa_sha256) {
        keys[index] = null;
        return;
      }
      const companion = await readCompanion(record.device_id, input);
      const bound = verifyDmPqCompanion(record, companion);
      keys[index] = bound.ok ? bound.mldsa : undefined;
    }
  );
  const resolved: DmDeviceRecord[] = [];
  records.forEach((record, index) => {
    const key = keys[index];
    if (key === undefined) return;
    resolved.push({ ...record, mldsaKey: key });
  });
  return resolved;
}

async function readCompanion(
  deviceId: string,
  input: {
    accountId: string;
    contractId: string;
    rpcUrls: readonly string[];
    fetchImpl?: typeof fetch;
  }
): Promise<unknown> {
  const entry = await callFunction({
    rpcUrls: input.rpcUrls,
    contractId: input.contractId,
    methodName: 'get_one',
    args: {
      key: dmDevicePqPath(deviceId),
      account_id: input.accountId,
    },
    fetchImpl: input.fetchImpl,
  });
  if (!entry || typeof entry !== 'object') return null;
  const view = entry as { value?: unknown; deleted?: boolean };
  if (view.deleted || view.value == null) return null;
  if (typeof view.value !== 'string') return view.value;
  try {
    return JSON.parse(view.value);
  } catch {
    return null;
  }
}

function recordFromEntry(
  entry: unknown,
  accountId: string,
  deviceId: string,
  network: Network,
  contractId: string
): DmDeviceRecord {
  if (!entry || typeof entry !== 'object') {
    throw new DmRegistrationError(
      'Device is not registered.',
      'DEVICE_NOT_REGISTERED'
    );
  }
  const view = entry as { value?: unknown; deleted?: boolean };
  if (view.deleted || view.value == null) {
    throw new DmRegistrationError(
      'Device is not registered.',
      'DEVICE_NOT_REGISTERED'
    );
  }
  const value =
    typeof view.value === 'string' ? parseJson(view.value) : view.value;
  const check = verifyDmDeviceRecord(value, accountId, {
    network,
    contractId,
  });
  if (!check.ok || check.record.device_id !== deviceId) {
    throw new DmRegistrationError(
      'On-chain device record failed verification.',
      'DEVICE_RECORD_INVALID'
    );
  }
  return check.record;
}

function parseStorageBalance(value: unknown): bigint {
  if (value == null) return 0n;
  if (typeof value !== 'object') {
    throw new DmRegistrationError(
      'Storage balance could not be read.',
      'RPC_FAILED'
    );
  }
  const balance = (value as { balance?: unknown }).balance;
  if (typeof balance === 'string' && /^\d+$/.test(balance)) {
    return BigInt(balance);
  }
  throw new DmRegistrationError(
    'Storage balance could not be read.',
    'RPC_FAILED'
  );
}

interface RpcBody {
  error?: unknown;
  result?: { permission?: unknown; result?: number[]; error?: unknown };
}

function accessKeyErrorDetail(body: RpcBody): string | null {
  if (body.error != null) return JSON.stringify(body.error);
  const nested = body.result?.error;
  if (nested == null || nested === '') return null;
  return typeof nested === 'string' ? nested : JSON.stringify(nested);
}

function isMissingAccessKeyDetail(detail: string): boolean {
  return /does not exist|AccessKeyDoesNotExist|unknown access key/i.test(
    detail
  );
}

function rpcUrlsFrom(input: {
  network?: Network;
  rpcUrl?: string;
  rpcUrls?: readonly string[];
}): string[] {
  if (input.rpcUrls && input.rpcUrls.length > 0) return [...input.rpcUrls];
  if (input.rpcUrl) return [input.rpcUrl];
  return [...defaultDmRpcUrls(input.network ?? 'testnet')];
}

async function firstRpc<T>(
  urls: readonly string[],
  run: (rpcUrl: string) => Promise<T>
): Promise<T> {
  let last: unknown;
  for (const url of urls) {
    try {
      return await run(url);
    } catch (error) {
      if (error instanceof DmRegistrationError && error.code !== 'RPC_FAILED') {
        throw error;
      }
      last = error;
    }
  }
  if (last instanceof DmRegistrationError) throw last;
  throw new DmRegistrationError('NEAR RPC failed.', 'RPC_FAILED');
}

async function queryAccessKeyAt(
  rpcUrl: string,
  fetchImpl: typeof fetch | undefined,
  input: FullAccessQuery
): Promise<AccessKeyPermission> {
  const fetchCall = fetchImpl ?? fetch;
  let body: RpcBody;
  try {
    const response = await fetchCall(rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 'onsocial-dm-access-key',
        method: 'query',
        params: {
          request_type: 'view_access_key',
          finality: 'final',
          account_id: input.accountId,
          public_key: input.publicKey,
        },
      }),
    });
    body = (await response.json()) as RpcBody;
    if (!response.ok) {
      throw new DmRegistrationError(
        'NEAR access-key verification failed.',
        'RPC_FAILED'
      );
    }
  } catch (error) {
    if (error instanceof DmRegistrationError) throw error;
    throw new DmRegistrationError(
      'NEAR access-key verification failed.',
      'RPC_FAILED'
    );
  }
  const detail = accessKeyErrorDetail(body);
  if (detail) {
    if (isMissingAccessKeyDetail(detail)) return 'missing';
    throw new DmRegistrationError(
      'NEAR access-key verification failed.',
      'RPC_FAILED'
    );
  }
  const permission = body.result?.permission;
  if (permission === 'FullAccess') return 'FullAccess';
  if (
    permission &&
    typeof permission === 'object' &&
    'FunctionCall' in permission
  ) {
    return 'FunctionCall';
  }
  throw new DmRegistrationError(
    'NEAR access-key verification failed.',
    'RPC_FAILED'
  );
}

async function callFunction(input: {
  rpcUrls: readonly string[];
  contractId: string;
  methodName: string;
  args: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}): Promise<unknown> {
  return firstRpc(input.rpcUrls, (rpcUrl) =>
    callFunctionAt(rpcUrl, input.fetchImpl, input)
  );
}

async function callFunctionAt(
  rpcUrl: string,
  fetchImpl: typeof fetch | undefined,
  input: {
    contractId: string;
    methodName: string;
    args: Record<string, unknown>;
  }
): Promise<unknown> {
  const fetchCall = fetchImpl ?? fetch;
  let body: RpcBody;
  try {
    const response = await fetchCall(rpcUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 'onsocial-dm-view',
        method: 'query',
        params: {
          request_type: 'call_function',
          finality: 'final',
          account_id: input.contractId,
          method_name: input.methodName,
          args_base64: bytesToBase64(utf8(JSON.stringify(input.args))),
        },
      }),
    });
    body = (await response.json()) as RpcBody;
    if (!response.ok || body.error) {
      throw new DmRegistrationError('NEAR view call failed.', 'RPC_FAILED');
    }
  } catch (error) {
    if (error instanceof DmRegistrationError) throw error;
    throw new DmRegistrationError('NEAR view call failed.', 'RPC_FAILED');
  }
  const bytes = body.result?.result;
  if (!Array.isArray(bytes)) {
    throw new DmRegistrationError('NEAR view call failed.', 'RPC_FAILED');
  }
  const text = new TextDecoder().decode(Uint8Array.from(bytes));
  return parseJson(text);
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw new DmRegistrationError('NEAR view call failed.', 'RPC_FAILED');
  }
}

function utf8(value: string): Uint8Array {
  return new TextEncoder().encode(value);
}
