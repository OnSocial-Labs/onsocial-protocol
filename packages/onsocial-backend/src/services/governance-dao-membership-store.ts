import { pool, query } from '../db/index.js';
import type { GovernanceDaoPolicySnapshot } from './governance-proposal-policy-snapshot.js';
import {
  countGroupRolesInPolicy,
  extractGroupMembershipsFromPolicy,
} from './governance-dao-membership.js';

export type DaoMembershipRow = {
  accountId: string;
  daoAccountId: string;
  roleNames: string[];
  updatedAt: string;
};

export type DaoPolicySyncRow = {
  daoAccountId: string;
  syncedAt: string;
  roleCount: number;
  memberCount: number;
};

function normalizeAccountId(value: string | null | undefined): string {
  return value?.trim().toLowerCase() ?? '';
}

function normalizeDaoAccountId(value: string | null | undefined): string {
  return value?.trim().toLowerCase() ?? '';
}

export { extractGroupMembershipsFromPolicy } from './governance-dao-membership.js';

/**
 * Replace current membership rows for one DAO from a live policy snapshot.
 * Removals stay correct because the set is wholesale-replaced.
 */
export async function replaceDaoMembershipsFromPolicy(
  daoAccountIdInput: string,
  policy: GovernanceDaoPolicySnapshot | null
): Promise<{ roleCount: number; memberCount: number }> {
  const daoAccountId = normalizeDaoAccountId(daoAccountIdInput);
  if (!daoAccountId) {
    return { roleCount: 0, memberCount: 0 };
  }

  const memberships = extractGroupMembershipsFromPolicy(policy);
  const roleCount = countGroupRolesInPolicy(policy);
  const memberCount = memberships.size;

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(
      `DELETE FROM governance_dao_memberships WHERE dao_account_id = $1`,
      [daoAccountId]
    );

    for (const [accountId, roleNames] of memberships) {
      await client.query(
        `INSERT INTO governance_dao_memberships (
           account_id, dao_account_id, role_names, updated_at
         ) VALUES ($1, $2, $3::text[], now())`,
        [accountId, daoAccountId, roleNames]
      );
    }

    await client.query(
      `INSERT INTO governance_dao_policy_sync (
         dao_account_id, synced_at, role_count, member_count
       ) VALUES ($1, now(), $2, $3)
       ON CONFLICT (dao_account_id) DO UPDATE SET
         synced_at = excluded.synced_at,
         role_count = excluded.role_count,
         member_count = excluded.member_count`,
      [daoAccountId, roleCount, memberCount]
    );

    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }

  return { roleCount, memberCount };
}

export async function listMyDaoMemberships(accountIdInput: string): Promise<
  Array<
    DaoMembershipRow & {
      name: string | null;
      purpose: string | null;
      metadata: string | null;
    }
  >
> {
  const accountId = normalizeAccountId(accountIdInput);
  if (!accountId) return [];

  const result = await query<{
    account_id: string;
    dao_account_id: string;
    role_names: string[] | null;
    updated_at: string | Date;
    name: string | null;
    purpose: string | null;
    metadata: string | null;
  }>(
    `SELECT m.account_id,
            m.dao_account_id,
            m.role_names,
            m.updated_at,
            c.name,
            c.purpose,
            c.metadata
       FROM governance_dao_memberships m
       LEFT JOIN governance_dao_catalog c
         ON c.dao_account_id = m.dao_account_id
      WHERE m.account_id = $1
      ORDER BY m.updated_at DESC, m.dao_account_id ASC`,
    [accountId]
  );

  return result.rows.map((row) => ({
    accountId: row.account_id,
    daoAccountId: row.dao_account_id,
    roleNames: Array.isArray(row.role_names) ? row.role_names : [],
    updatedAt:
      row.updated_at instanceof Date
        ? row.updated_at.toISOString()
        : String(row.updated_at),
    name: row.name,
    purpose: row.purpose,
    metadata: row.metadata,
  }));
}

/** Current Group-role member account ids for a DAO (notification fan-out). */
export async function listDaoMemberAccountIds(
  daoAccountIdInput: string
): Promise<string[]> {
  const daoAccountId = normalizeDaoAccountId(daoAccountIdInput);
  if (!daoAccountId) return [];

  const result = await query<{ account_id: string }>(
    `SELECT account_id
       FROM governance_dao_memberships
      WHERE dao_account_id = $1
      ORDER BY account_id ASC`,
    [daoAccountId]
  );

  return result.rows
    .map((row) => normalizeAccountId(row.account_id))
    .filter(Boolean);
}

export async function listIndexedDaoAccountIds(): Promise<string[]> {
  const result = await query<{ dao_account_id: string }>(
    `SELECT dao_account_id
       FROM governance_dao_policy_sync
      ORDER BY synced_at DESC, dao_account_id ASC`
  );
  return result.rows.map((row) => row.dao_account_id);
}

/**
 * Catalog DAOs whose Group membership index is missing or older than
 * `staleBefore`. Never-synced rows come first.
 */
export async function listDaoAccountsNeedingMembershipSync(opts: {
  limit: number;
  staleBefore: Date;
}): Promise<string[]> {
  const limit = Math.min(Math.max(Math.trunc(opts.limit) || 0, 1), 100);
  const result = await query<{ dao_account_id: string }>(
    `SELECT c.dao_account_id
       FROM governance_dao_catalog c
       LEFT JOIN governance_dao_policy_sync s
         ON s.dao_account_id = c.dao_account_id
      WHERE s.synced_at IS NULL OR s.synced_at < $1
      ORDER BY s.synced_at ASC NULLS FIRST, c.dao_account_id ASC
      LIMIT $2`,
    [opts.staleBefore.toISOString(), limit]
  );
  return result.rows
    .map((row) => normalizeDaoAccountId(row.dao_account_id))
    .filter(Boolean);
}

/** Policy-sync timestamps for a set of DAOs (for my-daos soft refresh). */
export async function listDaoMembershipSyncAges(
  daoAccountIds: string[]
): Promise<Map<string, string>> {
  const ids = Array.from(
    new Set(
      daoAccountIds.map((id) => normalizeDaoAccountId(id)).filter(Boolean)
    )
  );
  if (ids.length === 0) return new Map();

  const result = await query<{
    dao_account_id: string;
    synced_at: string | Date;
  }>(
    `SELECT dao_account_id, synced_at
       FROM governance_dao_policy_sync
      WHERE dao_account_id = ANY($1::text[])`,
    [ids]
  );

  const out = new Map<string, string>();
  for (const row of result.rows) {
    const id = normalizeDaoAccountId(row.dao_account_id);
    if (!id) continue;
    out.set(
      id,
      row.synced_at instanceof Date
        ? row.synced_at.toISOString()
        : String(row.synced_at)
    );
  }
  return out;
}
