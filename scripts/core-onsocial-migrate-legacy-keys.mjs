#!/usr/bin/env node
/**
 * Step 1 helper: batch-migrate legacy core-onsocial storage keys.
 *
 * Dry-run is the default. Pass --execute to print `near call` commands.
 * This helper never signs or sends transactions. Resume files are written
 * only by an explicit later operator step, never while printing commands.
 *
 * Node defaults to Green's testnet host 65.108.107.52 (override with
 * NEAR_RPC_URL or --rpc / --host). After enter_read_only(), wait 2–3
 * blocks before running this script so the pause is final.
 *
 * Usage:
 *   node scripts/core-onsocial-migrate-legacy-keys.mjs --keys-file dump.json --contract core.near
 *   node scripts/core-onsocial-migrate-legacy-keys.mjs --view-state --contract core.near
 *   node scripts/core-onsocial-migrate-legacy-keys.mjs --keys-file dump.json --contract core.near --execute
 *   node scripts/core-onsocial-migrate-legacy-keys.mjs --verify --contract core.near
 */

import { readFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const DEFAULT_NODE_HOST = '65.108.107.52';
export const DEFAULT_RPC_PORT = 3030;
export const BATCH_SIZE = 32;
export const FINALITY_WAIT_BLOCKS = 3;
export const MIGRATE_GAS = '300000000000000';
export const STORAGE_BYTE_COST = 10n ** 19n;

export const PREFIX = {
  LEGACY_POOLS: 0x00,
  LEGACY_USER: 0x01,
  GROUP_POOL_USAGE: 0x02,
  LEGACY_QUOTAS: 0x03,
  LEGACY_DEFAULTS: 0x04,
  KEY_INDEX: 0x05,
  V1_POOLS: 0x10,
  V1_USER: 0x11,
  V1_QUOTAS: 0x13,
  V1_DEFAULTS: 0x14,
  V1_DATA: 0x20,
};

const REJECT_PREFIXES = new Set([
  PREFIX.GROUP_POOL_USAGE,
  PREFIX.KEY_INDEX,
  PREFIX.V1_POOLS,
  PREFIX.V1_USER,
  PREFIX.V1_QUOTAS,
  PREFIX.V1_DEFAULTS,
  PREFIX.V1_DATA,
]);

export function defaultRpcUrl(env = process.env) {
  if (env.NEAR_RPC_URL) return env.NEAR_RPC_URL;
  const host = env.NEAR_NODE_HOST || DEFAULT_NODE_HOST;
  const port = env.NEAR_NODE_PORT || String(DEFAULT_RPC_PORT);
  return `http://${host}:${port}`;
}

export function decodeViewStateKey(value) {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error('view_state key must be a non-empty base64 string');
  }
  return Uint8Array.from(Buffer.from(value, 'base64'));
}

export function decodeKeyBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (Array.isArray(value)) return Uint8Array.from(value);
  if (typeof value !== 'string') {
    throw new Error('key must be base64 or a byte array');
  }
  return decodeViewStateKey(value);
}

export function classifyLegacyKey(bytes) {
  const key = bytes instanceof Uint8Array ? bytes : Uint8Array.from(bytes);
  if (key.length === 5 && Buffer.from(key).toString() === 'STATE') {
    return { migratable: false, reason: 'STATE' };
  }
  if (key.length === 1 && key[0] === 0x77) {
    return { migratable: false, reason: 'wnear' };
  }
  if (key.length === 0) {
    return { migratable: false, reason: 'empty' };
  }
  if (REJECT_PREFIXES.has(key[0])) {
    return { migratable: false, reason: `rejected-prefix-0x${key[0].toString(16)}` };
  }
  if (
    key[0] === PREFIX.LEGACY_POOLS ||
    key[0] === PREFIX.LEGACY_USER ||
    key[0] === PREFIX.LEGACY_QUOTAS ||
    key[0] === PREFIX.LEGACY_DEFAULTS
  ) {
    return { migratable: true, kind: 'map', prefix: key[0] };
  }
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(key);
    if (text.includes('/')) {
      return { migratable: true, kind: 'data-entry' };
    }
  } catch {
    // not UTF-8
  }
  return { migratable: false, reason: 'not-allowlisted' };
}

export function filterMigratableKeys(keys) {
  const migratable = [];
  const rejected = [];
  for (const raw of keys) {
    const bytes = decodeKeyBytes(raw);
    const classified = classifyLegacyKey(bytes);
    if (classified.migratable) migratable.push(bytes);
    else rejected.push({ key: bytes, reason: classified.reason });
  }
  return { migratable, rejected };
}

export function batchKeys(keys, size = BATCH_SIZE) {
  if (size < 1) throw new Error('batch size must be >= 1');
  const batches = [];
  for (let i = 0; i < keys.length; i += size) {
    batches.push(keys.slice(i, i + size));
  }
  return batches;
}

export function encodeKeyB64(bytes) {
  return Buffer.from(bytes).toString('base64');
}

export function loadResume(path) {
  if (!path || !existsSync(path)) return { completed: [] };
  return JSON.parse(readFileSync(path, 'utf8'));
}

export function remainingKeys(keys, completedB64) {
  const done = new Set(completedB64);
  return keys.filter((key) => !done.has(encodeKeyB64(key)));
}

export function shellQuote(value) {
  return `'${String(value).replace(/'/g, `'\\''`)}'`;
}

export function formatMigrateCall({ contract, accountId, keys }) {
  const payload = { keys: keys.map((key) => encodeKeyB64(key)) };
  return `near call ${shellQuote(contract)} migrate_legacy_keys '${JSON.stringify({ args: payload })}' --accountId ${shellQuote(accountId)} --depositYocto 1 --gas ${MIGRATE_GAS}`;
}

export function parseBatchSize(value) {
  if (value === undefined || value === null || value === '') {
    throw new Error('--batch-size must be an integer from 1 to 32');
  }
  if (typeof value === 'number') {
    if (!Number.isInteger(value) || value < 1 || value > 32) {
      throw new Error('--batch-size must be an integer from 1 to 32');
    }
    return value;
  }
  if (!/^[0-9]+$/.test(String(value))) {
    throw new Error('--batch-size must be an integer from 1 to 32');
  }
  const parsed = Number(value);
  if (parsed < 1 || parsed > 32) {
    throw new Error('--batch-size must be an integer from 1 to 32');
  }
  return parsed;
}

export function migrationByteGrowth(records) {
  let growth = 0n;
  let maxRecord = 0n;
  for (const record of records) {
    const key = record.key instanceof Uint8Array ? record.key : decodeKeyBytes(record.key);
    const classified = classifyLegacyKey(key);
    if (!classified.migratable) continue;
    const valueLen = record.value ? BigInt(record.value.length) : 0n;
    const size = BigInt(key.length) + valueLen;
    if (size > maxRecord) maxRecord = size;
    growth += classified.kind === 'data-entry' ? 2n : 1n;
  }
  return { growth, maxRecord };
}

export function spareContractBalance(account) {
  const amount = BigInt(account.amount || '0');
  const locked = BigInt(account.locked || '0');
  const storageUsage = BigInt(account.storage_usage || 0);
  return amount + locked - storageUsage * STORAGE_BYTE_COST;
}

export function assertSpareContractBalance(account, records = []) {
  const spare = spareContractBalance(account);
  const { growth, maxRecord } = migrationByteGrowth(records);
  const needed = (growth + maxRecord) * STORAGE_BYTE_COST;
  if (spare < needed) {
    throw new Error(
      `contract spare balance ${spare} is below migration need ${needed}`
    );
  }
  return { spare, growth, maxRecord, needed };
}

function parseArgs(argv) {
  const out = {
    execute: false,
    verify: false,
    keysFile: null,
    viewState: false,
    contract: null,
    rpc: defaultRpcUrl(),
    resume: null,
    batchSize: BATCH_SIZE,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--execute') out.execute = true;
    else if (arg === '--verify') out.verify = true;
    else if (arg === '--view-state') out.viewState = true;
    else if (arg === '--keys-file') out.keysFile = argv[++i];
    else if (arg === '--contract') out.contract = argv[++i];
    else if (arg === '--rpc') out.rpc = argv[++i];
    else if (arg === '--host') {
      out.rpc = `http://${argv[++i]}:${process.env.NEAR_NODE_PORT || DEFAULT_RPC_PORT}`;
    } else if (arg === '--resume') out.resume = argv[++i];
    else if (arg === '--batch-size') out.batchSize = parseBatchSize(argv[++i]);
    else if (arg === '--help' || arg === '-h') out.help = true;
  }
  return out;
}

async function rpc(url, method, params) {
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: 'migrate', method, params }),
  });
  const body = await response.json();
  if (body.error) {
    throw new Error(`RPC ${method} failed: ${JSON.stringify(body.error)}`);
  }
  return body.result;
}

export async function viewAccount(rpcUrl, contractId, rpcFn = rpc) {
  return rpcFn(rpcUrl, 'query', {
    request_type: 'view_account',
    finality: 'final',
    account_id: contractId,
  });
}

export async function loadKeysFromViewState(rpcUrl, contractId, rpcFn = rpc) {
  const result = await rpcFn(rpcUrl, 'query', {
    request_type: 'view_state',
    finality: 'final',
    account_id: contractId,
    prefix_base64: '',
  });
  if (!Array.isArray(result.values)) {
    throw new Error('view_state result.values is missing');
  }
  return result.values.map((row) => decodeViewStateKey(row.key));
}

export async function loadRecordsFromViewState(rpcUrl, contractId, rpcFn = rpc) {
  const result = await rpcFn(rpcUrl, 'query', {
    request_type: 'view_state',
    finality: 'final',
    account_id: contractId,
    prefix_base64: '',
  });
  if (!Array.isArray(result.values)) {
    throw new Error('view_state result.values is missing');
  }
  return result.values.map((row) => ({
    key: decodeViewStateKey(row.key),
    value: row.value ? Uint8Array.from(Buffer.from(row.value, 'base64')) : new Uint8Array(),
  }));
}

function loadKeysFromFile(path) {
  const parsed = JSON.parse(readFileSync(path, 'utf8'));
  const rows = Array.isArray(parsed) ? parsed : parsed.keys || parsed.values || [];
  return rows.map((row) => decodeKeyBytes(row.key ?? row));
}

export async function verifyNoLegacyKeys(rpcUrl, contractId, rpcFn = rpc) {
  const keys = await loadKeysFromViewState(rpcUrl, contractId, rpcFn);
  const leftover = filterMigratableKeys(keys).migratable;
  if (leftover.length !== 0) {
    throw new Error(`verification failed: ${leftover.length} legacy source keys remain`);
  }
  return leftover.length;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(`Dry-run by default. Wait ${FINALITY_WAIT_BLOCKS} blocks after enter_read_only().`);
    console.log('See the file header for flags.');
    return;
  }

  if (args.verify) {
    if (!args.contract) throw new Error('--contract is required with --verify');
    await verifyNoLegacyKeys(args.rpc, args.contract);
    console.log('verified: 0 legacy source keys remain');
    return;
  }

  if (!args.contract) throw new Error('--contract is required');
  const account = await viewAccount(args.rpc, args.contract);

  let keys;
  let records;
  if (args.viewState) {
    records = await loadRecordsFromViewState(args.rpc, args.contract);
    keys = records.map((row) => row.key);
  } else if (args.keysFile) {
    keys = loadKeysFromFile(args.keysFile);
    records = await loadRecordsFromViewState(args.rpc, args.contract);
  } else {
    throw new Error('provide --keys-file or --view-state');
  }

  assertSpareContractBalance(account, records);
  console.log(
    `contract_balance=${account.amount} locked=${account.locked || 0} storage_usage=${account.storage_usage}`
  );

  const { migratable, rejected } = filterMigratableKeys(keys);
  const resume = args.resume ? loadResume(args.resume) : { completed: [] };
  const pending = remainingKeys(migratable, resume.completed || []);
  const batches = batchKeys(pending, args.batchSize);

  console.log(`rpc=${args.rpc}`);
  console.log(`wait ${FINALITY_WAIT_BLOCKS} blocks after enter_read_only() before executing`);
  console.log(`keys=${keys.length} migratable=${migratable.length} rejected=${rejected.length} pending=${pending.length} batches=${batches.length}`);
  if (!args.execute) {
    console.log('dry-run: no transactions sent. Re-run with --execute to print migrate calls.');
    return;
  }

  const accountId = process.env.NEAR_ACCOUNT_ID;
  if (!accountId) {
    throw new Error('--execute requires NEAR_ACCOUNT_ID for the printed --accountId');
  }

  console.log('print-only: sign each printed near call with your existing NEAR CLI.');
  for (const [index, batch] of batches.entries()) {
    console.log(`batch ${index + 1}/${batches.length}: ${formatMigrateCall({
      contract: args.contract,
      accountId,
      keys: batch,
    })}`);
  }
}

const isDirectRun = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (isDirectRun) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
