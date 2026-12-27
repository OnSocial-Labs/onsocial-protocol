import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BATCH_SIZE,
  DEFAULT_NODE_HOST,
  batchKeys,
  classifyLegacyKey,
  defaultRpcUrl,
  filterMigratableKeys,
  remainingKeys,
  encodeKeyB64,
} from './core-onsocial-migrate-legacy-keys.mjs';

describe('core-onsocial migrate helper classification', () => {
  it('defaults to Green testnet host without embedding secrets', () => {
    assert.equal(DEFAULT_NODE_HOST, '65.108.107.52');
    assert.equal(defaultRpcUrl({}), 'http://65.108.107.52:3030');
    assert.equal(
      defaultRpcUrl({ NEAR_RPC_URL: 'http://127.0.0.1:3030' }),
      'http://127.0.0.1:3030'
    );
  });

  it('accepts legacy map prefixes and UTF-8 slash DataEntry keys', () => {
    assert.equal(classifyLegacyKey(Uint8Array.from([0x00, 1])).migratable, true);
    assert.equal(classifyLegacyKey(Uint8Array.from([0x01, 1])).migratable, true);
    assert.equal(classifyLegacyKey(Uint8Array.from([0x03, 1])).migratable, true);
    assert.equal(classifyLegacyKey(Uint8Array.from([0x04, 1])).migratable, true);
    assert.equal(
      classifyLegacyKey(Buffer.from('alice.near/profile/name')).migratable,
      true
    );
  });

  it('rejects STATE, w, 0x02, 0x05, and V1 prefixes', () => {
    assert.equal(classifyLegacyKey(Buffer.from('STATE')).migratable, false);
    assert.equal(classifyLegacyKey(Buffer.from('w')).migratable, false);
    assert.equal(classifyLegacyKey(Uint8Array.from([0x02, 1])).migratable, false);
    assert.equal(classifyLegacyKey(Uint8Array.from([0x05, 1])).migratable, false);
    assert.equal(classifyLegacyKey(Uint8Array.from([0x10, 1])).migratable, false);
    assert.equal(classifyLegacyKey(Uint8Array.from([0x11, 1])).migratable, false);
    assert.equal(classifyLegacyKey(Uint8Array.from([0x13, 1])).migratable, false);
    assert.equal(classifyLegacyKey(Uint8Array.from([0x14, 1])).migratable, false);
    assert.equal(classifyLegacyKey(Uint8Array.from([0x20, 1])).migratable, false);
  });

  it('batches and resumes without replaying completed keys', () => {
    const keys = [
      Uint8Array.from([0x01, 1]),
      Uint8Array.from([0x01, 2]),
      Uint8Array.from([0x01, 3]),
    ];
    const { migratable } = filterMigratableKeys(keys);
    assert.equal(migratable.length, 3);
    const batches = batchKeys(migratable, 2);
    assert.equal(batches.length, 2);
    assert.equal(BATCH_SIZE, 32);
    const pending = remainingKeys(migratable, [encodeKeyB64(migratable[0])]);
    assert.equal(pending.length, 2);
  });
});
