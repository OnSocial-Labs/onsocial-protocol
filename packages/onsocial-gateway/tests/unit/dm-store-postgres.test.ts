import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Pool } from 'pg';
import {
  __createPostgresDmStoreForTests,
  type DmStore,
  type StoredMessage,
  type StoredWrap,
} from '../../src/services/dm/store.js';

function postgresTestUrl(): string {
  const explicit = process.env.DM_TEST_DATABASE_URL?.trim() ?? '';
  if (explicit) return explicit;
  // Gateway CI already runs Postgres and applies migrations. Use that
  // database so the race and old-tombstone tests are not skipped.
  if (process.env.CI === 'true' && process.env.POSTGRES_HOST) {
    const user = encodeURIComponent(process.env.POSTGRES_USER ?? 'onsocial');
    const password = encodeURIComponent(
      process.env.POSTGRES_PASSWORD ?? 'onsocial'
    );
    const host = process.env.POSTGRES_HOST;
    const port = process.env.POSTGRES_PORT ?? '5432';
    const database = process.env.POSTGRES_DB ?? 'onsocial';
    return `postgres://${user}:${password}@${host}:${port}/${database}`;
  }
  return '';
}

const DATABASE_URL = postgresTestUrl();
const describePostgres = DATABASE_URL ? describe : describe.skip;

function message(id: string): StoredMessage {
  return {
    id,
    conversationId: 'alice.near:bob.near',
    senderAccountId: 'alice.near',
    recipientAccountId: 'bob.near',
    senderDeviceId: 'a'.repeat(64),
    createdAt: new Date().toISOString(),
    ciphertext: 'YQ==',
    nonce: 'YQ==',
    signature: 'YQ==',
    signatureDomain: 'onsocial-dm-v1:message',
    wrapHashes: ['h'],
  };
}

function wrap(id: string): StoredWrap {
  return {
    messageId: id,
    recipientAccountId: 'bob.near',
    recipientDeviceId: 'b'.repeat(64),
    kemCiphertext: 'YQ==',
    wrappedKey: 'YQ==',
    wrapNonce: 'YQ==',
  };
}

describePostgres('DM Postgres store', () => {
  let pool: Pool;
  let store: DmStore;

  beforeAll(async () => {
    pool = new Pool({ connectionString: DATABASE_URL });
    const migrations = join(
      dirname(fileURLToPath(import.meta.url)),
      '../../migrations'
    );
    for (const file of [
      '023_dm_v1.sql',
      '024_dm_v1_backup.sql',
      '027_dm_v1_deletes.sql',
      '028_dm_v1_delete_retention.sql',
      '029_dm_v1_delete_cursor.sql',
    ]) {
      await pool.query(readFileSync(join(migrations, file), 'utf8'));
    }
    store = __createPostgresDmStoreForTests(pool);
  });

  afterAll(async () => {
    await pool.end();
  });

  it('does not restore an unsent message when replay and delete overlap', async () => {
    const id = `race${Date.now()}`;
    await store.insertMessage(message(id), [wrap(id)]);
    const replay = store.insertMessage(message(id), [wrap(id)]);
    const removed = store.deleteMessage({
      messageId: id,
      accountId: 'alice.near',
      deletedAt: new Date().toISOString(),
    });
    await Promise.allSettled([replay, removed]);
    expect(await store.hasDeletedMessage(id)).toBe(true);
    expect(await store.getForDevice('bob.near', 'b'.repeat(64), id)).toBeNull();
    await expect(
      store.insertMessage(message(id), [wrap(id)])
    ).rejects.toMatchObject({ status: 409, code: 'DELETED' });
  });

  it('keeps an old unsend id on the list and still blocks replay', async () => {
    const id = `old${Date.now()}`;
    await store.insertMessage(message(id), [wrap(id)]);
    await store.deleteMessage({
      messageId: id,
      accountId: 'alice.near',
      deletedAt: new Date(Date.now() - 91 * 24 * 60 * 60 * 1000).toISOString(),
    });
    expect(await store.purgeExpiredDeletes(Date.now())).toBe(0);
    expect((await store.listDeletedIds('bob.near')).ids).toContain(id);
    await expect(
      store.insertMessage(message(id), [wrap(id)])
    ).rejects.toMatchObject({ status: 409, code: 'DELETED' });
  });
});
