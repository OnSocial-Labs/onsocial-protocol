#!/usr/bin/env node

/**
 * Fills `scarces_collections_current.burnable` from the chain where the
 * indexer left it null (collections created before the create event carried
 * the flag). Runs on every testnet deploy; with nothing to fill it costs one
 * query.
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';

/** Bounds one deploy's chain reads; the next deploy picks up the rest. */
const MAX_ROWS_PER_RUN = 1000;

type Queryable = Pick<Client, 'query'>;

export type ReadChainBurnable = (
  collectionId: string
) => Promise<boolean | null>;

export async function fillNullBurnable(
  client: Queryable,
  readChainBurnable: ReadChainBurnable,
  limit = MAX_ROWS_PER_RUN
): Promise<{ pending: number; filled: number; unknown: number }> {
  const { rows } = await client.query<{ collection_id: string }>(
    `SELECT collection_id FROM scarces_collections_current
     WHERE burnable IS NULL
     ORDER BY collection_id
     LIMIT $1`,
    [limit]
  );

  let filled = 0;
  let unknown = 0;
  for (const { collection_id: collectionId } of rows) {
    const burnable = await readChainBurnable(collectionId).catch(() => null);
    if (burnable == null) {
      unknown++;
      continue;
    }
    const result = await client.query(
      `UPDATE scarces_collections_current SET burnable = $2
       WHERE collection_id = $1 AND burnable IS NULL`,
      [collectionId, burnable]
    );
    filled += result.rowCount ?? 0;
  }

  return { pending: rows.length, filled, unknown };
}

async function chainBurnableReader(): Promise<ReadChainBurnable> {
  const [{ rpcQuery }, { config }] = await Promise.all([
    import('../rpc/index.js'),
    import('../config/index.js'),
  ]);
  const contract =
    config.nearNetwork === 'mainnet'
      ? 'scarces.onsocial.near'
      : 'scarces.onsocial.testnet';

  return async (collectionId) => {
    const raw = await rpcQuery<{ result?: number[] }>({
      request_type: 'call_function',
      account_id: contract,
      method_name: 'get_collection',
      args_base64: Buffer.from(
        JSON.stringify({ collection_id: collectionId }),
        'utf8'
      ).toString('base64'),
      finality: 'final',
    });
    if (!Array.isArray(raw.result) || raw.result.length === 0) return null;
    const view = JSON.parse(Buffer.from(raw.result).toString('utf8')) as {
      burnable?: unknown;
    } | null;
    return typeof view?.burnable === 'boolean' ? view.burnable : null;
  };
}

async function main(): Promise<void> {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error('DATABASE_URL is required');
  }

  const client = new Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    const result = await fillNullBurnable(client, await chainBurnableReader());
    console.log(
      `Collection burnable backfill: ${result.filled} filled, ${result.unknown} unknown, ${result.pending} were empty`
    );
  } finally {
    await client.end();
  }
}

const invokedPath = process.argv[1] ? path.resolve(process.argv[1]) : '';
if (invokedPath === fileURLToPath(import.meta.url)) {
  main().catch((error: unknown) => {
    console.error(
      `❌ Collection burnable backfill failed: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
  });
}
