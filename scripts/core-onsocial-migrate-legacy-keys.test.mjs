import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { mkdtempSync, existsSync, writeFileSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync, spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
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
  parseBatchSize,
  migrationByteGrowth,
  STORAGE_BYTE_COST,
} from './core-onsocial-migrate-legacy-keys.mjs';

const SCRIPT = fileURLToPath(new URL('./core-onsocial-migrate-legacy-keys.mjs', import.meta.url));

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
    assert.match(command, /near call 'core.near'/);
    assert.match(command, /--accountId 'manager.near'/);
    assert.equal(MIGRATE_GAS, '300000000000000');
    assert.doesNotMatch(command, /NEAR_SIGNER_KEY/);
  });

  it('rejects an underwater contract and enforces growth plus max-record stake', () => {
    assert.throws(
      () => assertSpareContractBalance({ amount: '1000', locked: '0', storage_usage: 10 }),
      /below migration need/
    );
    const records = [
      { key: Uint8Array.from([0x01, 1]), value: Uint8Array.from([9, 9, 9]) },
      { key: Buffer.from('alice.near/profile/name'), value: Uint8Array.from([1]) },
    ];
    const { growth, maxRecord } = migrationByteGrowth(records);
    assert.equal(growth, 3n);
    const needed = (growth + maxRecord) * STORAGE_BYTE_COST;
    const storageUsage = 10n;
    const amount = storageUsage * STORAGE_BYTE_COST + needed;
    const spare = assertSpareContractBalance(
      { amount: amount.toString(), locked: '0', storage_usage: 10 },
      records
    );
    assert.equal(spare.needed, needed);
    assert.throws(
      () =>
        assertSpareContractBalance(
          { amount: (amount - 1n).toString(), locked: '0', storage_usage: 10 },
          records
        ),
      /below migration need/
    );
  });

  it('rejects non-numeric and out-of-range batch sizes', () => {
    assert.throws(() => parseBatchSize('nope'), /1 to 32/);
    assert.throws(() => parseBatchSize('0'), /1 to 32/);
    assert.throws(() => parseBatchSize('33'), /1 to 32/);
    assert.equal(parseBatchSize('32'), 32);
  });

  it('verify mode fails when view_state values are missing', async () => {
    const missing = await verifyNoLegacyKeys('http://rpc', 'core.near', async () => ({})).then(
      () => null,
      (err) => err
    );
    assert.match(String(missing), /values is missing/);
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

  it('print-only execute does not write a resume file', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'migrate-legacy-'));
    const keysFile = join(dir, 'keys.json');
    const legacy = Uint8Array.from([0x01, 1]);
    writeFileSync(
      keysFile,
      JSON.stringify([{ key: encodeKeyB64(legacy) }])
    );
    writeFileSync(
      join(dir, 'migrate-legacy-keys.resume.json'),
      JSON.stringify({ completed: [encodeKeyB64(legacy)] })
    );

    const server = spawn(
      'node',
      [
        '-e',
        `const http=require('http');
         const legacy=${JSON.stringify(encodeKeyB64(legacy))};
         const server=http.createServer((req,res)=>{
           let body='';
           req.on('data',c=>body+=c);
           req.on('end',()=>{
             const parsed=JSON.parse(body);
             const result=parsed.params.request_type==='view_account'
               ? {amount:'${(100n * 10n ** 19n).toString()}',locked:'0',storage_usage:1}
               : {values:[{key:legacy,value:Buffer.from([1,2,3]).toString('base64')}]};
             res.setHeader('content-type','application/json');
             res.end(JSON.stringify({jsonrpc:'2.0',id:'migrate',result}));
           });
         });
         server.listen(0,'127.0.0.1',()=>console.log(server.address().port));`,
      ],
      { stdio: ['ignore', 'pipe', 'inherit'] }
    );
    const port = await new Promise((resolve, reject) => {
      server.stdout.once('data', (chunk) => resolve(String(chunk).trim()));
      server.once('error', reject);
    });
    try {
      const output = execFileSync(
        'node',
        [
          SCRIPT,
          '--keys-file',
          keysFile,
          '--contract',
          'core.near',
          '--rpc',
          `http://127.0.0.1:${port}`,
          '--execute',
        ],
        {
          cwd: dir,
          encoding: 'utf8',
          env: { ...process.env, NEAR_ACCOUNT_ID: 'manager.near' },
        }
      );
      assert.match(output, /near call 'core.near'/);
      assert.match(output, /migrate_legacy_keys/);
      assert.match(output, /--gas 300000000000000/);
      const written = readdirSync(dir).filter(
        (name) => name.endsWith('.resume.json') || name.includes('resume')
      );
      assert.deepEqual(written, ['migrate-legacy-keys.resume.json']);
    } finally {
      server.kill();
    }
  });
});
