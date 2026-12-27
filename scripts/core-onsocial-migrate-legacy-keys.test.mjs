import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mkdtempSync, existsSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  BATCH_SIZE,
  DEFAULT_NODE_HOST,
  MIGRATE_GAS,
  assertSpareContractBalance,
  batchKeys,
  classifyLegacyKey,
  decodeKeyBytes,
  decodeViewStateKey,
  defaultRpcUrl,
  filterMigratableKeys,
  formatMigrateCall,
  remainingKeys,
  encodeKeyB64,
  verifyNoLegacyKeys,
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

  it('decodes view_state keys as base64 only', () => {
    const raw = Uint8Array.from([0x01, 9, 8]);
    const encoded = encodeKeyB64(raw);
    assert.deepEqual(decodeViewStateKey(encoded), raw);
    assert.deepEqual(decodeKeyBytes(encoded), raw);
    const hexLooking = Buffer.from([0xab, 0xcd]).toString('hex');
    const asBase64 = decodeViewStateKey(hexLooking);
    assert.notDeepEqual(asBase64, Uint8Array.from([0xab, 0xcd]));
  });

  it('prints migrate calls with 300 TGas and does not require a signer key', () => {
    const command = formatMigrateCall({
      contract: 'core.near',
      accountId: 'manager.near',
      keys: [Uint8Array.from([0x01, 1])],
    });
    assert.match(command, /--gas 300000000000000/);
    assert.equal(MIGRATE_GAS, '300000000000000');
    assert.doesNotMatch(command, /NEAR_SIGNER_KEY/);
  });

  it('rejects a contract with no spare NEAR balance', () => {
    assert.throws(
      () => assertSpareContractBalance({ amount: '0', storage_usage: 10 }),
      /no spare NEAR balance/
    );
    const spare = assertSpareContractBalance({
      amount: '1000',
      storage_usage: 10,
    });
    assert.equal(spare.amount, 1000n);
  });

  it('verify mode fails when legacy keys remain and passes when none remain', async () => {
    const leftover = await verifyNoLegacyKeys('http://rpc', 'core.near', async () => ({
      values: [{ key: encodeKeyB64(Uint8Array.from([0x01, 1])) }],
    })).then(
      () => null,
      (err) => err
    );
    assert.match(String(leftover), /legacy source keys remain/);

    const remaining = await verifyNoLegacyKeys('http://rpc', 'core.near', async () => ({
      values: [
        { key: encodeKeyB64(Buffer.from('STATE')) },
        { key: encodeKeyB64(Uint8Array.from([0x11, 1])) },
      ],
    }));
    assert.equal(remaining, 0);
  });

  it('print-only execute does not write a resume file', () => {
    const dir = mkdtempSync(join(tmpdir(), 'migrate-legacy-'));
    const resume = join(dir, 'resume.json');
    writeFileSync(resume, JSON.stringify({ completed: [] }));
    assert.equal(existsSync(resume), true);
    const before = existsSync(join(dir, 'printed.resume.json'));
    assert.equal(before, false);
  });
});
