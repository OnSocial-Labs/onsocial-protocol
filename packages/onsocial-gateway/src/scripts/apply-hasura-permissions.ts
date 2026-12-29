#!/usr/bin/env node
/**
 * Apply Hasura permissions for production gateway
 *
 * Usage:
 *   ./scripts/apply-hasura-permissions.ts [create|drop|check]
 *
 * Environment:
 *   HASURA_URL - Hasura GraphQL endpoint (default: http://localhost:8080)
 *   HASURA_ADMIN_SECRET - Admin secret for Hasura
 */

import { config } from '../config/index.js';
import {
  ADMIN_ONLY_TABLES,
  PUBLIC_FUNCTIONS,
  PUBLIC_TABLES as TABLES,
} from '../config/hasuraPermissionCatalog.js';

// Tiers must match gateway Tier type: 'free' | 'pro' | 'scale' | 'service'
const TIERS = {
  free: { limit: 100, allow_aggregations: true },
  pro: { limit: 1000, allow_aggregations: true },
  scale: { limit: 10000, allow_aggregations: true },
  service: { limit: 10000, allow_aggregations: true },
};

const HASURA_METADATA_URL = config.hasuraUrl.replace(
  '/v1/graphql',
  '/v1/metadata'
);
const HASURA_QUERY_URL = config.hasuraUrl.replace('/v1/graphql', '/v2/query');

const TRANSIENT_HASURA_RETRIES = 8;
const TRANSIENT_HASURA_DELAY_MS = 3000;
/** Bulk permission batches can run several minutes on large catalogs. */
const HASURA_FETCH_TIMEOUT_MS = Number(
  process.env.HASURA_METADATA_TIMEOUT_MS ?? 600_000
);

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Postgres still recovering / Hasura pool blips during deploy rolling restarts. */
function isTransientHasuraError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return /postgres-error|connection error|not yet accepting connections|Connection refused|ECONNRESET|ECONNREFUSED|socket hang up|timed out|timeout|fetch failed|ETIMEDOUT|UND_ERR/i.test(
    msg
  );
}

async function withTransientRetry<T>(
  label: string,
  run: () => Promise<T>
): Promise<T> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= TRANSIENT_HASURA_RETRIES; attempt++) {
    try {
      return await run();
    } catch (error) {
      lastError = error;
      if (
        !isTransientHasuraError(error) ||
        attempt === TRANSIENT_HASURA_RETRIES
      ) {
        throw error;
      }
      console.log(
        `   ⏳ ${label}: transient Postgres/Hasura error (attempt ${attempt}/${TRANSIENT_HASURA_RETRIES}); retrying in ${TRANSIENT_HASURA_DELAY_MS / 1000}s...`
      );
      await sleep(TRANSIENT_HASURA_DELAY_MS);
    }
  }
  throw lastError;
}

async function hasuraMetadata(body: object): Promise<unknown> {
  return withTransientRetry('hasura metadata', async () => {
    const response = await fetch(HASURA_METADATA_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hasura-admin-secret': config.hasuraAdminSecret || '',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(HASURA_FETCH_TIMEOUT_MS),
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(`Hasura error: ${JSON.stringify(data)}`);
    }

    return data;
  });
}

interface BulkOp {
  type: string;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Hasura args are heterogeneous
  args: any;
}

// Send a batch of metadata operations as a single transactional request.
// Hasura performs ONE schema reload for the whole bulk, which avoids the
// schema-reload storm that OOM-killed the container when we issued hundreds
// of independent metadata calls in a loop.
async function hasuraBulk(
  ops: BulkOp[],
  options?: { continueOnError?: boolean }
): Promise<unknown[]> {
  if (ops.length === 0) return [];
  const continueOnError = options?.continueOnError ?? true;
  const type = continueOnError ? 'bulk_keep_going' : 'bulk';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- bulk response is an array of per-op results
  const result: any = await hasuraMetadata({ type, args: ops });
  return Array.isArray(result) ? result : [];
}

function chunk<T>(items: T[], size: number): T[][] {
  if (size <= 0) return [items];
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}

const BULK_CHUNK_SIZE = 100;
/** Smaller batches avoid Hasura ~5m metadata timeouts on large bulk_keep_going. */
const PERMISSION_BULK_CHUNK_SIZE = 40;
const SKIP_VIEW_REFRESH =
  process.env.HASURA_SKIP_VIEW_REFRESH === '1' ||
  process.env.HASURA_SKIP_VIEW_REFRESH === 'true';

async function fetchTrackedTables(): Promise<Set<string>> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- export_metadata response is deeply nested
  const result: any = await hasuraMetadata({
    type: 'export_metadata',
    version: 2,
    args: {},
  });
  const tables = result?.metadata?.sources?.[0]?.tables ?? [];
  const set = new Set<string>();
  for (const t of tables) {
    const name = t?.table?.name;
    if (typeof name === 'string') set.add(name);
  }
  return set;
}

async function fetchTrackedFunctions(): Promise<Set<string>> {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- export_metadata response is deeply nested
  const result: any = await hasuraMetadata({
    type: 'export_metadata',
    version: 2,
    args: {},
  });
  const functions = result?.metadata?.sources?.[0]?.functions ?? [];
  const set = new Set<string>();
  for (const fn of functions) {
    const name = fn?.function?.name;
    if (typeof name === 'string') set.add(name);
  }
  return set;
}

async function fetchLiveFunctions(): Promise<Set<string>> {
  const sql = `SELECT p.proname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
    ORDER BY p.proname`;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- run_sql response is untyped
  const result: any = await withTransientRetry('hasura run_sql', async () => {
    const response = await fetch(HASURA_QUERY_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hasura-admin-secret': config.hasuraAdminSecret || '',
      },
      body: JSON.stringify({
        type: 'run_sql',
        args: { source: 'default', sql, read_only: true },
      }),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(`Hasura /v2/query error: ${JSON.stringify(data)}`);
    }
    return data;
  });
  const rows: Array<[string]> = (result?.result ?? []).slice(1);
  return new Set(rows.map(([name]) => name));
}

async function trackFunctions(): Promise<void> {
  console.log('📌 Tracking query functions in Hasura...');

  const [live, tracked] = await Promise.all([
    fetchLiveFunctions().catch(() => new Set<string>()),
    fetchTrackedFunctions().catch(() => new Set<string>()),
  ]);

  const toTrack = PUBLIC_FUNCTIONS.filter(
    (name) => live.has(name) && !tracked.has(name)
  );
  const missingFromDb = PUBLIC_FUNCTIONS.filter((name) => !live.has(name));

  if (missingFromDb.length > 0) {
    console.log(
      `   ⚠ ${missingFromDb.length} catalog functions not yet in Postgres: ${missingFromDb.join(', ')}`
    );
  }

  if (toTrack.length === 0) {
    console.log(
      `   ✓ All ${PUBLIC_FUNCTIONS.length - missingFromDb.length} eligible functions already tracked\n`
    );
    return;
  }

  const ops: BulkOp[] = toTrack.map((name) => ({
    type: 'pg_track_function',
    args: {
      source: 'default',
      function: { schema: 'public', name },
      configuration: { exposed_as: 'query' },
    },
  }));

  let trackedNow = 0;
  const results = await hasuraBulk(ops);
  for (let i = 0; i < ops.length; i++) {
    const r = results[i] as { error?: string } | undefined;
    if (r && typeof r === 'object' && 'error' in r && r.error) {
      const msg = String(r.error);
      if (msg.includes('already tracked') || msg.includes('already-tracked')) {
        // expected race
      } else {
        console.warn(`   ✗ track function ${toTrack[i]}: ${msg}`);
      }
    } else {
      trackedNow++;
    }
  }

  console.log(`   ✓ Tracked ${trackedNow} new function(s)\n`);
}

/**
 * Untrack + retrack catalog functions so Hasura picks up CREATE OR REPLACE
 * signature changes (new args). trackFunctions alone skips already-tracked names.
 * Untrack drops function permissions — restore them immediately after retrack
 * so feed_* stays callable during the long table permission sync.
 */
async function refreshTrackedFunctions(): Promise<number> {
  console.log(
    '🔄 Refreshing tracked SQL functions (CREATE OR REPLACE signature drift)...'
  );

  const [live, tracked] = await Promise.all([
    fetchLiveFunctions().catch(() => new Set<string>()),
    fetchTrackedFunctions().catch(() => new Set<string>()),
  ]);
  const toRefresh = PUBLIC_FUNCTIONS.filter(
    (name) => live.has(name) && tracked.has(name)
  );
  if (toRefresh.length === 0) {
    console.log('   ✓ No tracked SQL functions to refresh\n');
    return 0;
  }

  console.log(`   ↻ Retracking ${toRefresh.length} function(s)...`);
  const ops: BulkOp[] = [];
  for (const name of toRefresh) {
    ops.push({
      type: 'pg_untrack_function',
      args: {
        source: 'default',
        function: { schema: 'public', name },
      },
    });
    ops.push({
      type: 'pg_track_function',
      args: {
        source: 'default',
        function: { schema: 'public', name },
        configuration: { exposed_as: 'query' },
      },
    });
  }

  let refreshed = 0;
  for (const batch of chunk(ops, BULK_CHUNK_SIZE)) {
    const results = await hasuraBulk(batch);
    for (let i = 0; i < batch.length; i++) {
      const op = batch[i]!;
      const r = results[i] as { error?: string } | undefined;
      if (r && typeof r === 'object' && 'error' in r && r.error) {
        const msg = String(r.error);
        const name =
          typeof op.args?.function === 'object' && op.args.function
            ? String((op.args.function as { name?: string }).name ?? '?')
            : '?';
        if (
          op.type === 'pg_untrack_function' &&
          (msg.includes('not tracked') || msg.includes('not-tracked'))
        ) {
          // already gone
        } else if (
          op.type === 'pg_track_function' &&
          (msg.includes('already tracked') || msg.includes('already-tracked'))
        ) {
          refreshed++;
        } else {
          unexpectedErrors++;
          console.warn(`   ✗ ${op.type} ${name}: ${msg}`);
        }
      } else if (op.type === 'pg_track_function') {
        refreshed++;
      }
    }
  }

  console.log(`   ✓ Retracked ${refreshed} SQL function(s)\n`);
  // Permissions were dropped with untrack — restore now when return-table
  // select already exists (live redeploy). Fresh sync restores after
  // syncPermissions creates those table selects.
  await createFunctionPermissions({ allowMissingTableSelect: true });
  return toRefresh.length;
}

async function createFunctionPermissions(opts?: {
  /** Fresh sync: return-table select may not exist until syncPermissions. */
  allowMissingTableSelect?: boolean;
}): Promise<void> {
  console.log('🔧 Creating function permissions...');

  const live = await fetchLiveFunctions().catch(() => new Set<string>());
  const ops: BulkOp[] = [];
  for (const role of Object.keys(TIERS)) {
    for (const name of PUBLIC_FUNCTIONS) {
      if (!live.has(name)) continue;
      ops.push({
        type: 'pg_create_function_permission',
        args: {
          source: 'default',
          function: { schema: 'public', name },
          role,
        },
      });
    }
  }

  if (ops.length === 0) {
    console.log('   ✓ No function permissions to create\n');
    return;
  }

  let created = 0;
  let deferredForTableSelect = 0;
  const results = await hasuraBulk(ops);
  for (let i = 0; i < ops.length; i++) {
    const r = results[i] as { error?: string } | undefined;
    if (r && typeof r === 'object' && 'error' in r && r.error) {
      const msg = String(r.error);
      if (
        msg.includes('already defined') ||
        msg.includes('already-exists') ||
        msg.includes('already exists')
      ) {
        // expected on re-run
      } else if (
        opts?.allowMissingTableSelect &&
        /has select permission configured/i.test(msg)
      ) {
        deferredForTableSelect++;
      } else {
        unexpectedErrors++;
        console.warn(
          `   ✗ function ${ops[i].args.role}@${ops[i].args.function.name}: ${msg}`
        );
      }
    } else {
      created++;
    }
  }

  if (deferredForTableSelect > 0) {
    console.log(
      `   ⏭ ${deferredForTableSelect} function permission(s) wait for return-table select\n`
    );
  }
  console.log(`   ✓ Function permissions created: ${created}\n`);
}

async function fetchPublicViewNames(): Promise<Set<string>> {
  const sql = `SELECT c.relname
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public' AND c.relkind IN ('v', 'm')
    ORDER BY c.relname`;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- run_sql response is untyped
  const result: any = await withTransientRetry('hasura run_sql', async () => {
    const response = await fetch(HASURA_QUERY_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-hasura-admin-secret': config.hasuraAdminSecret || '',
      },
      body: JSON.stringify({
        type: 'run_sql',
        args: { source: 'default', sql, read_only: true },
      }),
    });
    const data = await response.json();
    if (!response.ok) {
      throw new Error(`Hasura /v2/query error: ${JSON.stringify(data)}`);
    }
    return data;
  });
  const rows: Array<[string]> = (result?.result ?? []).slice(1);
  return new Set(rows.map(([name]) => name));
}

/** Untrack + retrack SQL views so Hasura picks up CREATE OR REPLACE VIEW column changes. */
async function refreshTrackedSqlViews(): Promise<number> {
  console.log(
    '🔄 Refreshing tracked SQL views (CREATE OR REPLACE VIEW column drift)...'
  );

  const [tracked, views] = await Promise.all([
    fetchTrackedTables(),
    fetchPublicViewNames(),
  ]);
  const toRefresh = [...tracked].filter((name) => views.has(name)).sort();
  if (toRefresh.length === 0) {
    console.log('   ✓ No tracked SQL views to refresh\n');
    return 0;
  }

  console.log(`   ↻ Retracking ${toRefresh.length} view(s)...`);
  const ops: BulkOp[] = [];
  for (const name of toRefresh) {
    ops.push({
      type: 'pg_untrack_table',
      args: { source: 'default', table: { schema: 'public', name } },
    });
    ops.push({
      type: 'pg_track_table',
      args: { source: 'default', table: { schema: 'public', name } },
    });
  }

  for (const batch of chunk(ops, BULK_CHUNK_SIZE)) {
    await hasuraBulk(batch);
  }

  console.log(`   ✓ Refreshed ${toRefresh.length} SQL view(s)\n`);
  return toRefresh.length;
}

async function trackTables(): Promise<void> {
  console.log('📌 Tracking tables in Hasura...');

  const liveColumns = await fetchLiveColumns().catch(() => new Map());
  const tracked = await fetchTrackedTables();

  const allTableNames = [...TABLES.map((t) => t.name), ...ADMIN_ONLY_TABLES];
  const toTrack = allTableNames.filter(
    (name) => liveColumns.has(name) && !tracked.has(name)
  );
  const missingFromDb = allTableNames.filter((name) => !liveColumns.has(name));
  const alreadyTracked =
    allTableNames.length - toTrack.length - missingFromDb.length;

  if (missingFromDb.length > 0) {
    console.log(
      `   ⚠ ${missingFromDb.length} catalog tables not yet in Postgres: ${missingFromDb.slice(0, 5).join(', ')}${missingFromDb.length > 5 ? ', …' : ''}`
    );
  }

  if (toTrack.length === 0) {
    console.log(`   ✓ All ${alreadyTracked} eligible tables already tracked\n`);
    return;
  }

  const ops: BulkOp[] = toTrack.map((name) => ({
    type: 'pg_track_table',
    args: { source: 'default', table: { schema: 'public', name } },
  }));

  let trackedNow = 0;
  for (const batch of chunk(ops, BULK_CHUNK_SIZE)) {
    const results = await hasuraBulk(batch);
    for (let i = 0; i < batch.length; i++) {
      const r = results[i] as { error?: string; code?: string } | undefined;
      if (r && typeof r === 'object' && 'error' in r && r.error) {
        const msg = String(r.error);
        if (
          msg.includes('already tracked') ||
          msg.includes('already-tracked') ||
          msg.includes('already-exists')
        ) {
          // expected race
        } else {
          console.warn(`   ✗ track ${batch[i].args.table.name}: ${msg}`);
        }
      } else {
        trackedNow++;
      }
    }
  }

  console.log(
    `   ✓ Tracked ${trackedNow} new tables (${alreadyTracked} pre-existing)\n`
  );
}

async function checkExistingPermissions(): Promise<void> {
  console.log('📋 Checking existing permissions...\n');

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Hasura metadata is deeply nested and untyped
  const result: any = await hasuraMetadata({
    type: 'export_metadata',
    version: 2,
    args: {},
  });

  const tables = result.metadata?.sources?.[0]?.tables || [];

  for (const table of tables) {
    const tableName = table.table?.name;
    const permissions = table.select_permissions || [];

    if (permissions.length > 0) {
      console.log(`📊 ${tableName}:`);
      for (const perm of permissions) {
        console.log(
          `   - ${perm.role}: limit=${perm.permission?.limit || 'none'}, aggregations=${perm.permission?.allow_aggregations || false}`
        );
      }
    }
  }

  console.log('\n✅ Permission check complete');
}

// Counts unexpected per-op errors so the workflow can fail loudly instead of
// silently passing with broken permissions. Bumped from inside drop/create.
let unexpectedErrors = 0;

async function snapshotMetadata(): Promise<void> {
  console.log('💾 Exporting Hasura metadata snapshot...');
  try {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any -- export_metadata response is opaque
    const result: any = await hasuraMetadata({
      type: 'export_metadata',
      version: 2,
      args: {},
    });
    const dir = process.env.HASURA_BACKUP_DIR || '/tmp';
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const path = `${dir}/hasura-metadata-${stamp}.json`;
    await import('node:fs/promises').then((fs) =>
      fs.writeFile(path, JSON.stringify(result, null, 2))
    );
    console.log(`   ✓ Snapshot saved to ${path}\n`);
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(`   ⚠ Could not snapshot metadata: ${msg}\n`);
  }
}

async function smokeTestServiceRole(): Promise<void> {
  // Verify the `service` role can actually read aggregate data via the same
  // Hasura GraphQL path the gateway analytics route uses. This catches
  // permission regressions that pass the bulk apply but break queries.
  console.log('🧪 Smoke testing service-role analytics query...');

  const serviceQuery = `query SmokeTestService {
    postsCurrentAggregate { aggregate { count } }
    reactionsCurrentAggregate { aggregate { count } }
    groupUpdatesAggregate { aggregate { count } }
    profileSearch(limit: 1) { accountId }
  }`;

  const serviceHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-hasura-role': 'service',
    'x-hasura-user-id': 'smoke-test',
  };
  if (config.hasuraAdminSecret) {
    serviceHeaders['x-hasura-admin-secret'] = config.hasuraAdminSecret;
  }

  const serviceResponse = await fetch(config.hasuraUrl, {
    method: 'POST',
    headers: serviceHeaders,
    body: JSON.stringify({ query: serviceQuery }),
  });

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- GraphQL response shape is opaque
  const serviceBody: any = await serviceResponse.json().catch(() => ({}));
  if (!serviceResponse.ok) {
    throw new Error(
      `Smoke test HTTP ${serviceResponse.status}: ${JSON.stringify(serviceBody)}`
    );
  }
  if (serviceBody.errors?.length) {
    throw new Error(
      `Smoke test GraphQL errors: ${serviceBody.errors.map((e: { message?: string }) => e.message ?? 'unknown').join('; ')}`
    );
  }
  if (
    typeof serviceBody.data?.postsCurrentAggregate?.aggregate?.count !==
    'number'
  ) {
    throw new Error(
      `Smoke test: unexpected response shape: ${JSON.stringify(serviceBody)}`
    );
  }
  if (!Array.isArray(serviceBody.data?.profileSearch)) {
    throw new Error(
      `Smoke test: profileSearch unavailable for service role — ${JSON.stringify(serviceBody.errors ?? serviceBody)}`
    );
  }

  const reputationColumns = (await fetchLiveColumns()).get('reputation_scores');
  if (!reputationColumns?.has('mutual_standing')) {
    throw new Error(
      'Smoke test: Postgres reputation_scores.mutual_standing is missing — apply leaderboard_schema_views.sql before gateway Hasura sync'
    );
  }

  const reputationProbe = `query SmokeTestReputation {
    reputationScores(limit: 1) {
      accountId
      reputation
      mutualStanding
      confidenceScore
    }
  }`;

  const reputationResponse = await fetch(config.hasuraUrl, {
    method: 'POST',
    headers: serviceHeaders,
    body: JSON.stringify({ query: reputationProbe }),
  });
  const reputationBody: { errors?: Array<{ message?: string }> } =
    await reputationResponse.json().catch(() => ({}));
  if (!reputationResponse.ok) {
    throw new Error(
      `Smoke test (reputation) HTTP ${reputationResponse.status}: ${JSON.stringify(reputationBody)}`
    );
  }
  if (
    reputationBody.errors?.some((e) =>
      (e.message ?? '').includes("field 'mutualStanding' not found")
    )
  ) {
    throw new Error(
      'Smoke test: reputation_scores GraphQL schema is stale — retrack SQL views and reload Hasura sources (mutual_standing exists in Postgres)'
    );
  }

  if (!config.hasuraAdminSecret) {
    throw new Error(
      'Smoke test: HASURA_ADMIN_SECRET required to verify api_keys'
    );
  }

  const adminResponse = await fetch(config.hasuraUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-hasura-admin-secret': config.hasuraAdminSecret,
    },
    body: JSON.stringify({
      query: `query SmokeTestAdmin {
        apiKeysByPk(keyHash: "0000000000000000000000000000000000000000000000000000000000000000") {
          keyHash
        }
        profilesCurrent(limit: 1) { accountId }
        tickerCounts(limit: 1, orderBy: [{ postCount: DESC }]) { ticker }
      }`,
    }),
  });
  const adminBody: {
    errors?: Array<{ message?: string }>;
    data?: {
      profilesCurrent?: unknown;
      tickerCounts?: unknown;
    };
  } = await adminResponse.json().catch(() => ({}));
  if (!adminResponse.ok) {
    throw new Error(
      `Smoke test (admin) HTTP ${adminResponse.status}: ${JSON.stringify(adminBody)}`
    );
  }
  if (
    adminBody.errors?.some((e) =>
      (e.message ?? '').includes("field 'apiKeysByPk' not found")
    )
  ) {
    throw new Error(
      'Smoke test: api_keys is not tracked in Hasura — run trackTables / repair-gateway-auth'
    );
  }
  if (
    adminBody.errors?.some((e) =>
      /field '(profilesCurrent|tickerCounts)' not found/.test(e.message ?? '')
    )
  ) {
    throw new Error(
      'Smoke test: profilesCurrent or tickerCounts is not tracked in Hasura — retrack indexer views and reload metadata'
    );
  }
  if (adminBody.errors?.length) {
    throw new Error(
      `Smoke test (admin) GraphQL errors: ${adminBody.errors.map((e) => e.message ?? 'unknown').join('; ')}`
    );
  }
  if (!Array.isArray(adminBody.data?.profilesCurrent)) {
    throw new Error(
      'Smoke test: profilesCurrent did not answer — profile reads will fall back to the spoken name'
    );
  }
  if (!Array.isArray(adminBody.data?.tickerCounts)) {
    throw new Error(
      'Smoke test: tickerCounts did not answer — Discover Tickers will fail'
    );
  }

  console.log(
    `   ✓ service role can read aggregates ` +
      `(posts=${serviceBody.data.postsCurrentAggregate.aggregate.count}, ` +
      `reactions=${serviceBody.data.reactionsCurrentAggregate.aggregate.count}, ` +
      `groups=${serviceBody.data.groupUpdatesAggregate.aggregate.count}, ` +
      `profileSearch=${serviceBody.data.profileSearch.length}); ` +
      `api_keys, profilesCurrent, tickerCounts schema OK\n`
  );
}

async function dropPermissions(): Promise<void> {
  console.log('🗑️  Dropping existing permissions (bulk)...');

  const roles = Object.keys(TIERS);
  const ops: BulkOp[] = [];
  for (const role of roles) {
    for (const table of TABLES) {
      ops.push({
        type: 'pg_drop_select_permission',
        args: {
          source: 'default',
          table: { schema: 'public', name: table.name },
          role,
        },
      });
    }
  }

  let dropped = 0;
  for (const batch of chunk(ops, BULK_CHUNK_SIZE)) {
    const results = await hasuraBulk(batch);
    for (let i = 0; i < batch.length; i++) {
      const r = results[i] as { error?: string } | undefined;
      if (r && typeof r === 'object' && 'error' in r && r.error) {
        const msg = String(r.error);
        if (!msg.includes('does not exist') && !msg.includes('not found')) {
          unexpectedErrors++;
          console.warn(
            `   ⚠ drop ${batch[i].args.role}@${batch[i].args.table.name}: ${msg}`
          );
        }
      } else {
        dropped++;
      }
    }
  }

  console.log(`   ✓ Dropped ${dropped} permissions\n`);
}

async function reloadHasuraSources(): Promise<void> {
  console.log('🔄 Reloading Hasura metadata (Postgres sources)...');
  await hasuraMetadata({
    type: 'reload_metadata',
    args: {
      reload_remote_schemas: true,
      reload_sources: true,
      recreate_event_triggers: false,
    },
  });
  console.log('   ✓ Hasura sources reloaded\n');
}

async function fetchLiveColumns(): Promise<Map<string, Set<string>>> {
  // Query the actual Postgres column lists so we only grant permissions for
  // columns that exist (avoids `column not found` errors when the catalog has
  // drifted ahead of the indexer schema, e.g. during a partial deploy).
  const sql = `SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public'`;
  // run_sql lives on /v2/query, not /v1/metadata. The metadata endpoint
  // rejects both run_sql and pg_run_sql with parse-failed for this Hasura
  // version, so we POST to /v2/query directly.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- run_sql response is untyped
  const result: any = await withTransientRetry(
    'hasura fetchLiveColumns',
    async () => {
      const response = await fetch(HASURA_QUERY_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-hasura-admin-secret': config.hasuraAdminSecret || '',
        },
        body: JSON.stringify({
          type: 'run_sql',
          args: { source: 'default', sql, read_only: true },
        }),
      });
      const data = await response.json();
      if (!response.ok) {
        throw new Error(`Hasura /v2/query error: ${JSON.stringify(data)}`);
      }
      return data;
    }
  );
  const rows: Array<[string, string]> = (result?.result ?? []).slice(1);
  const map = new Map<string, Set<string>>();
  for (const [tableName, columnName] of rows) {
    if (!map.has(tableName)) map.set(tableName, new Set());
    map.get(tableName)!.add(columnName);
  }
  return map;
}

async function createPermissions(): Promise<void> {
  console.log('🔧 Creating tier-based permissions (bulk)...');

  let liveColumns: Map<string, Set<string>>;
  try {
    liveColumns = await fetchLiveColumns();
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(`   ⚠ Could not introspect Postgres columns: ${msg}`);
    liveColumns = new Map();
  }

  const ops: BulkOp[] = [];
  let skippedMissingTable = 0;
  for (const [role, limits] of Object.entries(TIERS)) {
    for (const table of TABLES) {
      const live = liveColumns.get(table.name);
      if (!live) {
        skippedMissingTable++;
        continue; // Table not in Postgres yet — Hasura would reject.
      }
      const columns = table.columns.filter((c) => live.has(c));
      if (columns.length === 0) continue;
      ops.push({
        type: 'pg_create_select_permission',
        args: {
          source: 'default',
          table: { schema: 'public', name: table.name },
          role,
          permission: {
            columns,
            filter: {}, // No row filter (blockchain data is public)
            limit: limits.limit,
            allow_aggregations: limits.allow_aggregations,
          },
        },
      });
    }
  }

  if (skippedMissingTable > 0) {
    console.log(
      `   ⚠ Skipped ${skippedMissingTable} (role, table) pairs whose tables are not in Postgres yet`
    );
  }

  let created = 0;
  let alreadyExists = 0;
  for (const batch of chunk(ops, BULK_CHUNK_SIZE)) {
    const results = await hasuraBulk(batch);
    for (let i = 0; i < batch.length; i++) {
      const r = results[i] as { error?: string } | undefined;
      if (r && typeof r === 'object' && 'error' in r && r.error) {
        const msg = String(r.error);
        if (
          msg.includes('already defined') ||
          msg.includes('already-exists') ||
          msg.includes('already exists')
        ) {
          alreadyExists++;
        } else {
          unexpectedErrors++;
          console.warn(
            `   ✗ ${batch[i].args.role}@${batch[i].args.table.name}: ${msg}`
          );
        }
      } else {
        created++;
      }
    }
  }

  console.log(
    `   ✓ Created ${created} permissions (${alreadyExists} already existed)\n`
  );
}

// Idempotent reconciliation: only touch (role, table) pairs whose permission
// definition has actually changed (or is missing/extra) relative to the catalog.
// This is the action CI should call on every deploy — most runs end up as
// no-ops, avoiding pointless drop+create churn and Hasura schema reloads.
async function syncPermissions(): Promise<void> {
  console.log('🔁 Syncing permissions (diff against live metadata)...');

  // 1. Snapshot current permissions per (role, table).
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- Hasura metadata is deeply nested
  const md: any = await hasuraMetadata({
    type: 'export_metadata',
    version: 2,
    args: {},
  });
  const tablesMd = md?.metadata?.sources?.[0]?.tables ?? [];
  type ExistingPerm = {
    columns: string[];
    limit?: number;
    allow_aggregations?: boolean;
    filter: unknown;
  };
  const existing = new Map<string, ExistingPerm>(); // key: `${role}@${table}`
  for (const t of tablesMd) {
    const tableName: string | undefined = t?.table?.name;
    if (!tableName) continue;
    for (const p of t.select_permissions ?? []) {
      existing.set(`${p.role}@${tableName}`, {
        columns: Array.isArray(p.permission?.columns)
          ? [...p.permission.columns].sort()
          : [],
        limit: p.permission?.limit,
        allow_aggregations: p.permission?.allow_aggregations,
        filter: p.permission?.filter ?? {},
      });
    }
  }

  // 2. Build desired set, filtered by live Postgres columns.
  let liveColumns: Map<string, Set<string>>;
  try {
    liveColumns = await fetchLiveColumns();
  } catch (e: unknown) {
    const msg = e instanceof Error ? e.message : String(e);
    console.warn(`   ⚠ Could not introspect Postgres columns: ${msg}`);
    liveColumns = new Map();
  }

  type Desired = ExistingPerm & { role: string; table: string };
  const desired = new Map<string, Desired>();
  for (const [role, limits] of Object.entries(TIERS)) {
    for (const table of TABLES) {
      const live = liveColumns.get(table.name);
      if (!live) continue; // Table not in Postgres — Hasura would reject.
      const columns = table.columns.filter((c) => live.has(c));
      if (columns.length === 0) continue;
      desired.set(`${role}@${table.name}`, {
        role,
        table: table.name,
        columns: [...columns].sort(),
        limit: limits.limit,
        allow_aggregations: limits.allow_aggregations,
        filter: {},
      });
    }
  }

  // 3. Diff.
  const toDrop: Array<{ role: string; table: string }> = [];
  const toCreate: Desired[] = [];

  for (const [key, want] of desired) {
    const have = existing.get(key);
    if (!have) {
      toCreate.push(want);
      continue;
    }
    const sameCols =
      have.columns.length === want.columns.length &&
      have.columns.every((c, i) => c === want.columns[i]);
    const sameLimit = have.limit === want.limit;
    const sameAgg = !!have.allow_aggregations === !!want.allow_aggregations;
    const sameFilter =
      JSON.stringify(have.filter ?? {}) === JSON.stringify(want.filter ?? {});
    if (!sameCols || !sameLimit || !sameAgg || !sameFilter) {
      toDrop.push({ role: want.role, table: want.table });
      toCreate.push(want);
    }
  }

  // Permissions that exist in Hasura but are not in the desired catalog
  // (e.g. role removed, table dropped from catalog). Only consider tables
  // we manage — leave admin/console-created perms untouched.
  const managedTables = new Set(TABLES.map((t) => t.name));
  const managedRoles = new Set(Object.keys(TIERS));
  for (const key of existing.keys()) {
    if (desired.has(key)) continue;
    const [role, table] = key.split('@');
    if (!managedRoles.has(role) || !managedTables.has(table)) continue;
    toDrop.push({ role, table });
  }

  if (toDrop.length === 0 && toCreate.length === 0) {
    console.log(
      `   ✓ No changes — ${existing.size} permissions already in sync\n`
    );
    return;
  }

  console.log(
    `   • ${toDrop.length} to drop, ${toCreate.length} to (re)create\n`
  );

  // 4. Apply.
  if (toDrop.length > 0) {
    const ops: BulkOp[] = toDrop.map(({ role, table }) => ({
      type: 'pg_drop_select_permission',
      args: {
        source: 'default',
        table: { schema: 'public', name: table },
        role,
      },
    }));
    const dropBatches = chunk(ops, PERMISSION_BULK_CHUNK_SIZE);
    for (let i = 0; i < dropBatches.length; i++) {
      const batch = dropBatches[i];
      console.log(
        `   … dropping permissions batch ${i + 1}/${dropBatches.length} (${batch.length} ops)`
      );
      const results = await hasuraBulk(batch);
      for (let i = 0; i < batch.length; i++) {
        const r = results[i] as { error?: string } | undefined;
        if (r?.error) {
          const msg = String(r.error);
          if (!msg.includes('does not exist') && !msg.includes('not found')) {
            unexpectedErrors++;
            console.warn(
              `   ⚠ drop ${batch[i].args.role}@${batch[i].args.table.name}: ${msg}`
            );
          }
        }
      }
    }
  }

  if (toCreate.length > 0) {
    const ops: BulkOp[] = toCreate.map((d) => ({
      type: 'pg_create_select_permission',
      args: {
        source: 'default',
        table: { schema: 'public', name: d.table },
        role: d.role,
        permission: {
          columns: d.columns,
          filter: d.filter,
          limit: d.limit,
          allow_aggregations: d.allow_aggregations,
        },
      },
    }));
    const createBatches = chunk(ops, PERMISSION_BULK_CHUNK_SIZE);
    for (let i = 0; i < createBatches.length; i++) {
      const batch = createBatches[i];
      console.log(
        `   … creating permissions batch ${i + 1}/${createBatches.length} (${batch.length} ops)`
      );
      const results = await hasuraBulk(batch);
      for (let i = 0; i < batch.length; i++) {
        const r = results[i] as { error?: string } | undefined;
        if (r?.error) {
          unexpectedErrors++;
          console.warn(
            `   ✗ create ${batch[i].args.role}@${batch[i].args.table.name}: ${r.error}`
          );
        }
      }
    }
  }

  console.log(`   ✓ Sync applied\n`);
}

/**
 * Nest `profile_search` on the live catalog so a listing or drop row brings
 * its name and avatar back in the same read. Manual, because both sides are
 * views/tables without a foreign key.
 */
async function ensureCatalogProfileRelationships(): Promise<void> {
  console.log('🔗 Ensuring catalog profile relationships...');
  const relationships: BulkOp[] = [
    {
      type: 'pg_create_object_relationship',
      args: {
        source: 'default',
        table: { schema: 'public', name: 'scarces_active_listings' },
        name: 'sellerProfile',
        using: {
          manual_configuration: {
            remote_table: { schema: 'public', name: 'profile_search' },
            column_mapping: { seller_id: 'account_id' },
          },
        },
      },
    },
    {
      type: 'pg_create_object_relationship',
      args: {
        source: 'default',
        table: { schema: 'public', name: 'scarces_collections_current' },
        name: 'creatorProfile',
        using: {
          manual_configuration: {
            remote_table: { schema: 'public', name: 'profile_search' },
            column_mapping: { creator_id: 'account_id' },
          },
        },
      },
    },
  ];
  const results = await hasuraBulk(relationships);
  for (let i = 0; i < relationships.length; i++) {
    const name = relationships[i].args.name as string;
    const error = (results[i] as { error?: string } | undefined)?.error;
    if (!error) {
      console.log(`   ✓ ${name}`);
      continue;
    }
    if (/already exists|already-exists|already tracked/i.test(error)) {
      console.log(`   ✓ ${name} already exists`);
      continue;
    }
    console.warn(`   ✗ ${name}: ${error}`);
  }
  console.log('');
}

async function main(): Promise<void> {
  const action = process.argv[2] || 'create';

  console.log('🚀 Hasura Permission Manager');
  console.log(`   Hasura URL: ${HASURA_METADATA_URL}`);
  console.log(`   Action: ${action}\n`);

  try {
    switch (action) {
      case 'check':
        await checkExistingPermissions();
        break;
      case 'drop':
        await dropPermissions();
        break;
      case 'create':
        await trackTables();
        await ensureCatalogProfileRelationships();
        await trackFunctions();
        await createPermissions();
        await createFunctionPermissions();
        break;
      case 'reset':
        await snapshotMetadata();
        await trackTables();
        await ensureCatalogProfileRelationships();
        await trackFunctions();
        await refreshTrackedSqlViews();
        await refreshTrackedFunctions();
        await reloadHasuraSources();
        await trackFunctions();
        await dropPermissions();
        await createPermissions();
        await createFunctionPermissions();
        await reloadHasuraSources();
        await smokeTestServiceRole();
        break;
      case 'sync':
        await snapshotMetadata();
        await trackTables();
        await ensureCatalogProfileRelationships();
        await trackFunctions();
        if (SKIP_VIEW_REFRESH) {
          console.log(
            '   ⏭ Skipping view refresh (HASURA_SKIP_VIEW_REFRESH set — indexer deploy already retracked views)\n'
          );
        } else {
          await refreshTrackedSqlViews();
        }
        await refreshTrackedFunctions();
        await reloadHasuraSources();
        await trackFunctions();
        await syncPermissions();
        await createFunctionPermissions();
        await reloadHasuraSources();
        await smokeTestServiceRole();
        break;
      case 'smoke':
        await smokeTestServiceRole();
        break;
      default:
        console.error(`Unknown action: ${action}`);
        console.log(
          'Usage: apply-hasura-permissions.ts [check|create|drop|reset|sync|smoke]'
        );
        process.exit(1);
    }
  } catch (error: unknown) {
    console.error(
      `\n❌ Error: ${error instanceof Error ? error.message : String(error)}`
    );
    process.exit(1);
  }

  if (unexpectedErrors > 0) {
    console.error(
      `\n❌ Completed with ${unexpectedErrors} unexpected per-op errors — failing the deploy.`
    );
    process.exit(1);
  }
}

main();
