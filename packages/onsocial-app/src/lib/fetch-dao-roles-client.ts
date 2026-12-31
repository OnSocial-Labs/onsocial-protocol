import { createAppCache } from '@/lib/app-cache';
import { formatDaoRoleLabel } from '@/lib/page-drawer-meta';
import type {
  ProtocolDaoCouncilRole,
  ProtocolDaoMemberships,
  ProtocolDaoProposerFlags,
} from '@/lib/protocol-dao-memberships';
import {
  EMPTY_PROTOCOL_DAO_MEMBERSHIPS,
  EMPTY_PROTOCOL_DAO_PROPOSER_FLAGS,
} from '@/lib/protocol-dao-memberships';

export type DaoRolesClientPayload = {
  accountId: string;
  daoRoleIds: string[];
  daoRoleLabels: string[];
  memberships: ProtocolDaoMemberships;
};

const CACHE_TTL_MS = 5 * 60 * 1000;
const CACHE_VERSION = 'v3';
/**
 * One payload per account. Name-trailing soft-fill misses the feed page
 * seed (standing, discover, profile faces). A few minutes of those lists is
 * a couple hundred accounts — same order as the scarce-embed seed cap.
 * `fetchDaoRolesPage` does not write this map. Reads do not refresh recency.
 */
export const DAO_ROLES_CLIENT_CACHE_MAX = 200;

const cache = createAppCache<DaoRolesClientPayload>({
  name: 'dao-roles',
  max: DAO_ROLES_CLIENT_CACHE_MAX,
  ttlMs: CACHE_TTL_MS,
});

/** Memberships from page batches, so a face mark joins the page read. */
const pageMemberships = createAppCache<ProtocolDaoMemberships>({
  name: 'dao-roles-page',
  max: DAO_ROLES_CLIENT_CACHE_MAX,
  ttlMs: CACHE_TTL_MS,
});

export function clearDaoRolesClientCacheForTests(): void {
  cache.clear();
  pageMemberships.clear();
}

function normalizeAccountId(accountId: string): string {
  return accountId.trim().toLowerCase();
}

function cacheKey(accountId: string): string {
  return `${CACHE_VERSION}:${normalizeAccountId(accountId)}`;
}

function emptyPayload(accountId: string): DaoRolesClientPayload {
  return {
    accountId,
    daoRoleIds: [],
    daoRoleLabels: [],
    memberships: { ...EMPTY_PROTOCOL_DAO_MEMBERSHIPS },
  };
}

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  );
}

function parseProposerFlags(value: unknown): ProtocolDaoProposerFlags {
  if (!value || typeof value !== 'object') {
    return EMPTY_PROTOCOL_DAO_PROPOSER_FLAGS;
  }
  const record = value as Record<string, unknown>;
  return {
    governance: record.governance === true,
    treasury: record.treasury === true,
  };
}

function parseCouncilRole(value: unknown): ProtocolDaoCouncilRole | null {
  return value === 'guardians' || value === 'council' ? value : null;
}

/**
 * Soft-fill DAO roles for face mark + Joined facts.
 * Dedupes in-flight requests and caches briefly so face + Joined share one hit.
 * A consumer `signal` only cancels that waiter: the small shared request
 * finishes so a remount (Strict Mode / virtualized lists) reads it warm.
 */
export async function fetchDaoRolesClient(
  accountId: string,
  signal?: AbortSignal
): Promise<DaoRolesClientPayload> {
  const key = cacheKey(accountId);
  if (!normalizeAccountId(accountId)) return emptyPayload(accountId);

  const hit = cache.peek(key);
  if (hit) return hit;

  const load = cache.load(
    key,
    async () => {
      const res = await fetch(
        `/api/profile/dao-roles?accountId=${encodeURIComponent(accountId)}`,
        { cache: 'no-store' }
      );
      if (!res.ok) return emptyPayload(accountId);
      const body = (await res.json().catch(() => null)) as {
        daoRoleIds?: string[];
        daoRoleLabels?: string[];
        memberships?: {
          governance?: unknown;
          treasury?: unknown;
          proposer?: unknown;
        };
      } | null;

      const daoRoleIds = Array.isArray(body?.daoRoleIds)
        ? body.daoRoleIds.filter((id): id is string => typeof id === 'string')
        : [];
      const daoRoleLabels = Array.isArray(body?.daoRoleLabels)
        ? body.daoRoleLabels.filter(
            (label): label is string => typeof label === 'string'
          )
        : daoRoleIds.map(formatDaoRoleLabel).filter(Boolean);

      return {
        accountId,
        daoRoleIds,
        daoRoleLabels,
        memberships: {
          governance: parseCouncilRole(body?.memberships?.governance),
          treasury: parseCouncilRole(body?.memberships?.treasury),
          proposer: parseProposerFlags(body?.memberships?.proposer),
        },
      };
    },
    { signal, finish: true }
  );

  try {
    return await load;
  } catch (error) {
    // Consumer abort must not clear the shared entry or invent empty roles.
    if (isAbortError(error)) throw error;
    return emptyPayload(accountId);
  }
}

export function daoRolesPageQuery(accountIds: string[]): string {
  const params = new URLSearchParams();
  for (const id of accountIds) params.append('accountIds', id);
  return params.toString();
}

/** One `/api/profile/dao-roles` round-trip for a page of authors. */
export async function fetchDaoRolesPage(
  accountIds: string[],
  signal?: AbortSignal
): Promise<Record<string, ProtocolDaoMemberships>> {
  const ids = [
    ...new Set(
      accountIds
        .map((id) => normalizeAccountId(id))
        .filter((id) => id.length > 0)
    ),
  ].sort();
  if (ids.length === 0 || signal?.aborted) return {};
  const read = readDaoRolesPage(ids, signal);
  for (const id of ids) {
    const key = cacheKey(id);
    pageMemberships.delete(key);
    pageMemberships
      .load(key, async () => {
        const memberships = (await read)[id];
        if (!memberships) throw new Error('DAO roles unavailable');
        return memberships;
      })
      .catch(() => undefined);
  }
  return read;
}

/** Warm memberships without starting a read. Safe during render. */
export function peekDaoMembershipsClient(
  accountId: string
): ProtocolDaoMemberships | undefined {
  const key = cacheKey(accountId);
  if (!normalizeAccountId(accountId)) return undefined;
  return pageMemberships.peek(key) ?? cache.peek(key)?.memberships;
}

/** Face-mark memberships: joins a page batch before asking per account. */
export async function fetchDaoMembershipsClient(
  accountId: string,
  signal?: AbortSignal
): Promise<ProtocolDaoMemberships> {
  const key = cacheKey(accountId);
  const hit = pageMemberships.peek(key) ?? cache.peek(key)?.memberships;
  if (hit) return hit;
  if (pageMemberships.keys().includes(key)) {
    try {
      return await pageMemberships.load(
        key,
        () => Promise.reject(new Error('DAO roles unavailable')),
        { signal, finish: true }
      );
    } catch (error) {
      if (signal?.aborted) throw error;
    }
  }
  return (await fetchDaoRolesClient(accountId, signal)).memberships;
}

async function readDaoRolesPage(
  ids: string[],
  signal?: AbortSignal
): Promise<Record<string, ProtocolDaoMemberships>> {
  let res: Response;
  try {
    res = await fetch(`/api/profile/dao-roles?${daoRolesPageQuery(ids)}`, {
      cache: 'no-store',
      signal,
    });
  } catch {
    // Abort and other failures store nothing. A later load asks again.
    return {};
  }
  if (signal?.aborted) return {};
  if (!res.ok) return {};
  const body = (await res.json().catch(() => null)) as {
    accounts?: Array<{
      accountId?: string;
      memberships?: ProtocolDaoMemberships;
    }>;
  } | null;
  const out: Record<string, ProtocolDaoMemberships> = {};
  for (const row of body?.accounts ?? []) {
    const id = normalizeAccountId(row.accountId ?? '');
    if (!id || !row.memberships) continue;
    out[id] = row.memberships;
  }
  return out;
}
