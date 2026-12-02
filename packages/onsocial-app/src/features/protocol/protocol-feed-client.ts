import type {
  ProtocolDaoPolicy,
  ProtocolDaoProposal,
  ProtocolFeedResponse,
} from '@/features/protocol/types';
import {
  normalizeProtocolDaoAccountIds,
  PROTOCOL_PROPOSAL_PEEK_DAO_LIMIT,
  PROTOCOL_PROPOSAL_PEEK_LIMIT,
} from '@/features/protocol/protocol-proposal-peek-limits';

const ACCOUNT_ID_PATTERN = /^[a-z0-9][a-z0-9._-]{1,63}$/;

function assertDaoAccountId(daoAccountId: string): string {
  const id = daoAccountId.trim().toLowerCase();
  if (!ACCOUNT_ID_PATTERN.test(id)) {
    throw new Error('Invalid DAO account id.');
  }
  return id;
}

async function readJson<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(detail || `Request failed (${response.status})`);
  }
  return (await response.json()) as T;
}

export async function fetchProtocolFeed(
  daoAccountId: string,
  scope: 'protocol' | 'all' = 'protocol'
): Promise<ProtocolFeedResponse> {
  const dao = assertDaoAccountId(daoAccountId);
  const search = new URLSearchParams({
    scope,
    daoAccountId: dao,
  });
  const body = await readJson<{
    success?: boolean;
    applications?: ProtocolFeedResponse['applications'];
    daoPolicy?: ProtocolDaoPolicy | null;
    daoAccountId?: string;
    syncing?: boolean;
    error?: string;
  }>(
    await fetch(`/api/governance?${search.toString()}`, {
      cache: 'no-store',
    })
  );
  if (body.success === false) {
    throw new Error(body.error || 'Governance feed unavailable.');
  }
  return {
    applications: Array.isArray(body.applications) ? body.applications : [],
    daoPolicy: body.daoPolicy ?? null,
    daoAccountId: body.daoAccountId?.trim() || dao,
    syncing: Boolean(body.syncing),
  };
}

/** Sputnik deletes Removed proposals — live `get_proposal` fails with 400. */
function isPrunedDaoProposalError(
  status: number,
  detail: string
): boolean {
  if (status !== 400 && status !== 404) return false;
  return /get_proposal|ERR_NO_PROPOSAL|no.?proposal|not found/i.test(detail);
}

export async function fetchProtocolProposal(opts: {
  daoAccountId: string;
  proposalId: number;
  live?: boolean;
}): Promise<{
  proposal: ProtocolDaoProposal | null;
  daoPolicy: ProtocolDaoPolicy | null;
}> {
  const dao = assertDaoAccountId(opts.daoAccountId);
  const search = new URLSearchParams({
    daoAccountId: dao,
    proposalId: String(opts.proposalId),
  });
  if (opts.live) search.set('live', 'true');
  const response = await fetch(`/api/governance/proposal?${search.toString()}`, {
    cache: 'no-store',
  });
  const detail = await response.text().catch(() => '');
  type ProposalDetailBody = {
    success?: boolean;
    proposal?: ProtocolDaoProposal | null;
    daoPolicy?: ProtocolDaoPolicy | null;
    error?: string;
  };
  let body: ProposalDetailBody | null = null;
  try {
    body = detail ? (JSON.parse(detail) as ProposalDetailBody) : null;
  } catch {
    body = null;
  }

  if (!response.ok) {
    if (isPrunedDaoProposalError(response.status, detail)) {
      return { proposal: null, daoPolicy: null };
    }
    throw new Error(detail || `Request failed (${response.status})`);
  }
  if (body?.success === false) {
    if (isPrunedDaoProposalError(400, body.error || detail)) {
      return { proposal: null, daoPolicy: null };
    }
    throw new Error(body.error || 'Proposal unavailable.');
  }
  return {
    proposal: body?.proposal ?? null,
    daoPolicy: body?.daoPolicy ?? null,
  };
}

export type ProtocolProposalPeek = {
  daoAccountId: string;
  daoName: string;
  proposalId: number;
  proposer: string;
  label: string;
  status: string;
  createdAt: string;
  open: boolean;
};

/** Multi-DAO Home peeks — one backend snapshot query (not N× full feeds). */
export async function fetchProtocolProposalPeeks(
  daoAccountIds: string[],
  limit = PROTOCOL_PROPOSAL_PEEK_LIMIT
): Promise<ProtocolProposalPeek[]> {
  const ids = normalizeProtocolDaoAccountIds(
    daoAccountIds,
    PROTOCOL_PROPOSAL_PEEK_DAO_LIMIT
  );

  if (ids.length === 0) {
    return [];
  }

  const search = new URLSearchParams({
    daoAccountIds: ids.join(','),
    limit: String(Math.min(Math.max(limit, 1), PROTOCOL_PROPOSAL_PEEK_LIMIT)),
  });
  const body = await readJson<{
    success?: boolean;
    peeks?: ProtocolProposalPeek[];
    error?: string;
  }>(
    await fetch(`/api/governance/proposal-peeks?${search.toString()}`, {
      cache: 'no-store',
    })
  );
  if (body.success === false) {
    throw new Error(body.error || 'Proposal peeks unavailable.');
  }
  return Array.isArray(body.peeks) ? body.peeks : [];
}
