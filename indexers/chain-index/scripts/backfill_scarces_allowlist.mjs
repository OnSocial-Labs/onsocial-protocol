/**
 * Backfill scarces_allowlist from allowlist events + RPC allocations.
 *
 * Cheap when few drops have allowlists: walk candidates from the event log,
 * keep rows where get_allowlist_allocation > 0.
 *
 * Usage:
 *   DATABASE_URL=postgres://... NEAR_RPC_URL=https://... \
 *   SCARCES_CONTRACT=scarces.onsocial.testnet \
 *   node indexers/chain-index/scripts/backfill_scarces_allowlist.mjs
 *
 * Optional: LIMIT=100 DRY_RUN=1
 */
import pg from 'pg';

const DATABASE_URL = process.env.DATABASE_URL?.trim();
const NEAR_RPC_URL =
  process.env.NEAR_RPC_URL?.trim() || 'https://test.rpc.fastnear.com';
const SCARCES_CONTRACT =
  process.env.SCARCES_CONTRACT?.trim() || 'scarces.onsocial.testnet';
const LIMIT = Number.parseInt(process.env.LIMIT || '0', 10) || 0;
const DRY_RUN = process.env.DRY_RUN === '1';

if (!DATABASE_URL) {
  console.error('DATABASE_URL is required');
  process.exit(1);
}

async function viewAllocation(collectionId, accountId) {
  const res = await fetch(NEAR_RPC_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 'backfill-allowlist',
      method: 'query',
      params: {
        request_type: 'call_function',
        finality: 'final',
        account_id: SCARCES_CONTRACT,
        method_name: 'get_allowlist_allocation',
        args_base64: Buffer.from(
          JSON.stringify({
            collection_id: collectionId,
            account_id: accountId,
          })
        ).toString('base64'),
      },
    }),
  });
  const json = await res.json();
  if (json.error) {
    throw new Error(JSON.stringify(json.error));
  }
  const raw = json.result?.result;
  if (!raw) return 0;
  const decoded = Buffer.from(raw).toString('utf8');
  const n = Number.parseInt(JSON.parse(decoded), 10);
  return Number.isFinite(n) ? Math.max(0, n) : 0;
}

function accountsFromExtra(extraData) {
  if (!extraData) return [];
  try {
    const parsed = JSON.parse(extraData);
    if (!Array.isArray(parsed.accounts)) return [];
    return parsed.accounts
      .filter((value) => typeof value === 'string')
      .map((value) => value.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

async function main() {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  await client.connect();

  const limitSql = LIMIT > 0 ? `LIMIT ${LIMIT}` : '';
  const { rows } = await client.query(`
    SELECT collection_id, operation, accounts, extra_data, block_height, block_timestamp
    FROM scarces_events
    WHERE event_type = 'COLLECTION_UPDATE'
      AND operation IN ('allowlist_update', 'allowlist_remove')
      AND collection_id IS NOT NULL
      AND collection_id <> ''
    ORDER BY block_height ASC, id ASC
    ${limitSql}
  `);

  /** @type {Map<string, Set<string>>} */
  const candidates = new Map();
  for (const row of rows) {
    const collectionId = String(row.collection_id);
    let accounts = [];
    if (row.accounts) {
      try {
        const parsed = JSON.parse(row.accounts);
        if (Array.isArray(parsed)) {
          accounts = parsed.filter((v) => typeof v === 'string');
        }
      } catch {
        accounts = [];
      }
    }
    if (accounts.length === 0) {
      accounts = accountsFromExtra(row.extra_data);
    }
    if (!candidates.has(collectionId)) {
      candidates.set(collectionId, new Set());
    }
    const set = candidates.get(collectionId);
    for (const account of accounts) {
      const id = account.trim();
      if (!id) continue;
      if (row.operation === 'allowlist_remove') {
        set.delete(id);
      } else {
        set.add(id);
      }
    }
  }

  let upserts = 0;
  let skips = 0;
  for (const [collectionId, accounts] of candidates) {
    for (const accountId of accounts) {
      const allocation = await viewAllocation(collectionId, accountId);
      if (allocation <= 0) {
        skips += 1;
        continue;
      }
      const id = `${collectionId}:${accountId}`;
      console.log(`${id} -> ${allocation}`);
      if (!DRY_RUN) {
        await client.query(
          `
          INSERT INTO scarces_allowlist (
            id, collection_id, account_id, allocation,
            updated_block_height, updated_block_timestamp
          ) VALUES ($1, $2, $3, $4, 0, 0)
          ON CONFLICT (id) DO UPDATE SET
            allocation = EXCLUDED.allocation
          `,
          [id, collectionId, accountId, allocation]
        );
      }
      upserts += 1;
    }
  }

  console.log(
    DRY_RUN
      ? `DRY_RUN upserts=${upserts} skips=${skips}`
      : `upserts=${upserts} skips=${skips}`
  );
  await client.end();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
