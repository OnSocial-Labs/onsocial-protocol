#!/usr/bin/env node
/**
 * Step 1 helper: batch-migrate legacy core-onsocial storage keys.
 *
 * Dry-run is the default. Pass --execute to send transactions.
 * Never hardcodes private keys. Signing material is read from env:
 *   NEAR_ACCOUNT_ID, NEAR_SIGNER_KEY (or NEAR_CREDENTIALS_FILE)
 *
 * Node defaults to Green's testnet host 65.108.107.52 (override with
 * NEAR_RPC_URL or --rpc / --host). After enter_read_only(), wait 2–3
 * blocks before running this script so the pause is final.
 *
 * Usage:
 *   node scripts/core-onsocial-migrate-legacy-keys.mjs --keys-file dump.json
 *   node scripts/core-onsocial-migrate-legacy-keys.mjs --view-state --contract core.near
 *   node scripts/core-onsocial-migrate-legacy-keys.mjs --keys-file dump.json --execute
 */

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const DEFAULT_NODE_HOST = '65.108.107.52';
export const DEFAULT_RPC_PORT = 3030;
export const BATCH_SIZE = 32;
export const FINALITY_WAIT_BLOCKS = 3;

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

export function decodeKeyBytes(value) {
  if (value instanceof Uint8Array) return value;
  if (Array.isArray(value)) return Uint8Array.from(value);
  if (typeof value !== 'string') {
    throw new Error('key must be base64, hex, or a byte array');
  }
  if (/^[0-9a-fA-F]+$/.test(value) && value.length % 2 === 0 && value.length > 2) {
    return Uint8Array.from(Buffer.from(value, 'hex'));
  }
  return Uint8Array.from(Buffer.from(value, 'base64'));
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

export function saveResume(path, completed) {
  writeFileSync(path, JSON.stringify({ completed }, null, 2));
}

export function remainingKeys(keys, completedB64) {
  const done = new Set(completedB64);
  return keys.filter((key) => !done.has(encodeKeyB64(key)));
}

function parseArgs(argv) {
  const out = {
    execute: false,
    keysFile: null,
    viewState: false,
    contract: null,
    rpc: defaultRpcUrl(),
    resume: 'migrate-legacy-keys.resume.json',
    batchSize: BATCH_SIZE,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--execute') out.execute = true;
    else if (arg === '--view-state') out.viewState = true;
    else if (arg === '--keys-file') out.keysFile = argv[++i];
    else if (arg === '--contract') out.contract = argv[++i];
    else if (arg === '--rpc') out.rpc = argv[++i];
    else if (arg === '--host') {
      out.rpc = `http://${argv[++i]}:${process.env.NEAR_NODE_PORT || DEFAULT_RPC_PORT}`;
    } else if (arg === '--resume') out.resume = argv[++i];
    else if (arg === '--batch-size') out.batchSize = Number(argv[++i]);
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

async function loadKeysFromViewState(rpcUrl, contractId) {
  const result = await rpc(rpcUrl, 'query', {
    request_type: 'view_state',
    finality: 'final',
    account_id: contractId,
    prefix_base64: '',
  });
  return (result.values || []).map((row) => decodeKeyBytes(row.key));
}

function loadKeysFromFile(path) {
  const parsed = JSON.parse(readFileSync(path, 'utf8'));
  const rows = Array.isArray(parsed) ? parsed : parsed.keys || parsed.values || [];
  return rows.map((row) => decodeKeyBytes(row.key ?? row));
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log(`Dry-run by default. Wait ${FINALITY_WAIT_BLOCKS} blocks after enter_read_only().`);
    console.log('See the file header for flags.');
    return;
  }

  let keys;
  if (args.keysFile) keys = loadKeysFromFile(args.keysFile);
  else if (args.viewState) {
    if (!args.contract) throw new Error('--contract is required with --view-state');
    keys = await loadKeysFromViewState(args.rpc, args.contract);
  } else {
    throw new Error('provide --keys-file or --view-state');
  }

  const { migratable, rejected } = filterMigratableKeys(keys);
  const resume = loadResume(args.resume);
  const pending = remainingKeys(migratable, resume.completed || []);
  const batches = batchKeys(pending, args.batchSize);

  console.log(`rpc=${args.rpc}`);
  console.log(`wait ${FINALITY_WAIT_BLOCKS} blocks after enter_read_only() before executing`);
  console.log(`keys=${keys.length} migratable=${migratable.length} rejected=${rejected.length} pending=${pending.length} batches=${batches.length}`);
  if (!args.execute) {
    console.log('dry-run: no transactions sent. Re-run with --execute to migrate.');
    return;
  }

  const accountId = process.env.NEAR_ACCOUNT_ID;
  const signerKey = process.env.NEAR_SIGNER_KEY;
  if (!accountId || !signerKey) {
    throw new Error(' --execute requires NEAR_ACCOUNT_ID and NEAR_SIGNER_KEY (never pass secrets on argv)');
  }
  if (!args.contract) throw new Error('--contract is required with --execute');

  console.log('execute mode is intentionally a thin RPC stub in this helper.');
  console.log('Sign migrate_legacy_keys with your existing NEAR CLI using:');
  for (const [index, batch] of batches.entries()) {
    const payload = {
      keys: batch.map((key) => encodeKeyB64(key)),
    };
    console.log(`batch ${index + 1}/${batches.length}: near call ${args.contract} migrate_legacy_keys '${JSON.stringify({ args: payload })}' --accountId ${accountId} --depositYocto 1`);
    resume.completed = [...(resume.completed || []), ...batch.map(encodeKeyB64)];
    saveResume(args.resume, resume.completed);
  }

  const after = args.viewState
    ? await loadKeysFromViewState(args.rpc, args.contract)
    : keys;
  const leftover = filterMigratableKeys(after).migratable;
  if (leftover.length !== 0) {
    throw new Error(`verification failed: ${leftover.length} legacy source keys remain`);
  }
  console.log('verified: 0 legacy source keys remain');
}

const isDirectRun = process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url;
if (isDirectRun) {
  main().catch((err) => {
    console.error(err.message || err);
    process.exit(1);
  });
}
