import {
  formatSocialFutureStamp,
  formatSocialRelativeTime,
} from '@onsocial/ui';
import { daoRoleGroupMembers } from '@/features/protocol/protocol-propose-gate';
import { getProtocolProposalPolicyLabel } from '@/features/protocol/protocol-proposal-presentation';
import { deriveProtocolProposalPresentation } from '@/features/protocol/protocol-proposal-presentation';
import { proposalPeriodNsToDays } from '@/features/protocol/protocol-policy';
import type {
  ProtocolApplication,
  ProtocolDaoAction,
  ProtocolDaoPolicy,
  ProtocolDaoProposal,
  ProtocolDaoProposalStatus,
  ProtocolDaoRole,
  ProtocolDaoVote,
  ProtocolDaoVotePolicy,
} from '@/features/protocol/types';

const KIND_BADGES: Record<string, string> = {
  FunctionCall: 'Call',
  Transfer: 'Transfer',
  AddMemberToRole: 'Join',
  RemoveMemberFromRole: 'Leave',
  ChangePolicy: 'Policy',
  ChangePolicyAddOrUpdateRole: 'Role',
  ChangePolicyRemoveRole: 'Role',
  ChangePolicyUpdateDefaultVotePolicy: 'Policy',
  ChangePolicyUpdateParameters: 'Policy',
  ChangeConfig: 'Config',
  SetStakingContract: 'Staking',
  Vote: 'Signal',
  Removed: 'Removed',
};

function normalizeAccount(accountId: string | null | undefined): string {
  return accountId?.trim().toLowerCase() ?? '';
}

function parseNanosecondsToMilliseconds(
  raw: string | null | undefined
): number | null {
  if (!raw?.trim()) return null;
  const value = raw.trim();
  if (/^\d+$/.test(value)) {
    const asBig = BigInt(value);
    // ns → ms when clearly nanoseconds; otherwise treat as ms.
    if (asBig > 1_000_000_000_000_000n) {
      return Number(asBig / 1_000_000n);
    }
    if (asBig > 1_000_000_000_000n) {
      return Number(asBig);
    }
    return Number(asBig);
  }
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatCountdownPhrase(targetMs: number, nowMs: number): string {
  if (targetMs <= nowMs) return formatSocialRelativeTime(targetMs, nowMs);
  const stamp = formatSocialFutureStamp(targetMs, nowMs);
  if (/^\d+[mhd]$/.test(stamp)) return `in ${stamp}`;
  return stamp;
}

function formatRelativeTimestamp(
  ms: number,
  nowMs = Date.now()
): {
  relative: string;
  absolute: string;
} {
  return {
    relative: formatSocialRelativeTime(ms, nowMs),
    absolute: new Date(ms).toLocaleString(),
  };
}

export function sumVoteCounts(
  voteCounts: Record<string, [string, string, string]> | null | undefined,
  index: 0 | 1 | 2
): number {
  if (!voteCounts) return 0;
  let total = 0;
  for (const counts of Object.values(voteCounts)) {
    const n = Number.parseInt(String(counts?.[index] ?? '0'), 10);
    if (Number.isFinite(n) && n > 0) total += n;
  }
  return total;
}

function normalizeVoteCountToken(value: unknown): string {
  if (value == null) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(Math.trunc(value));
  }
  if (typeof value === 'bigint') return value.toString();
  return String(value).trim();
}

function isLikelyRoleWeightVoteCount(value: unknown): boolean {
  const raw = normalizeVoteCountToken(value);
  if (!raw || !/^\d+$/.test(raw)) return false;
  // Head-count tallies stay small; token-weight buckets use yocto-scale strings.
  return raw.length <= 4;
}

function readRoleWeightVoteCount(
  voteCounts: Record<string, [string, string, string]> | null | undefined,
  roleName: string | null | undefined,
  index: 0 | 1 | 2
): number | null {
  const normalizedRole = roleName?.trim();
  if (!normalizedRole || !voteCounts?.[normalizedRole]) return null;
  const value = voteCounts[normalizedRole][index];
  if (!isLikelyRoleWeightVoteCount(value)) return null;
  return Number.parseInt(normalizeVoteCountToken(value), 10);
}

function countVotesFromProposalMap(
  votes: Record<string, ProtocolDaoVote> | undefined
): { approvals: number; rejects: number; removes: number } {
  let approvals = 0;
  let rejects = 0;
  let removes = 0;
  for (const vote of Object.values(votes ?? {})) {
    if (vote === 'Approve') approvals += 1;
    else if (vote === 'Reject') rejects += 1;
    else if (vote === 'Remove') removes += 1;
  }
  return { approvals, rejects, removes };
}

function readLegacyRoleWeightVoteTallies(
  voteCounts: Record<string, [string, string, string]> | null | undefined
): { approvals: number; rejects: number; removes: number } | null {
  if (!voteCounts) return null;
  for (const [roleName, counts] of Object.entries(voteCounts)) {
    if (roleName === 'all') continue;
    const approvals = isLikelyRoleWeightVoteCount(counts[0])
      ? Number.parseInt(normalizeVoteCountToken(counts[0]), 10)
      : 0;
    const rejects = isLikelyRoleWeightVoteCount(counts[1])
      ? Number.parseInt(normalizeVoteCountToken(counts[1]), 10)
      : 0;
    const removes = isLikelyRoleWeightVoteCount(counts[2])
      ? Number.parseInt(normalizeVoteCountToken(counts[2]), 10)
      : 0;
    if (approvals + rejects + removes > 0) {
      return { approvals, rejects, removes };
    }
  }
  return null;
}

export function resolveProtocolProposalVoteTallies(
  proposal: ProtocolDaoProposal | null | undefined,
  votingRole: ProtocolDaoRole | null,
  votePolicy: ProtocolDaoVotePolicy | null
): { approvals: number; rejects: number; removes: number } {
  if (!proposal) return { approvals: 0, rejects: 0, removes: 0 };

  const weightKind = votePolicy?.weight_kind ?? 'RoleWeight';
  if (weightKind !== 'RoleWeight') {
    return {
      approvals: sumVoteCounts(proposal.vote_counts, 0),
      rejects: sumVoteCounts(proposal.vote_counts, 1),
      removes: sumVoteCounts(proposal.vote_counts, 2),
    };
  }

  const roleApprovals = readRoleWeightVoteCount(
    proposal.vote_counts,
    votingRole?.name,
    0
  );
  if (roleApprovals != null) {
    return {
      approvals: roleApprovals,
      rejects:
        readRoleWeightVoteCount(proposal.vote_counts, votingRole?.name, 1) ?? 0,
      removes:
        readRoleWeightVoteCount(proposal.vote_counts, votingRole?.name, 2) ?? 0,
    };
  }

  const legacyTallies = readLegacyRoleWeightVoteTallies(proposal.vote_counts);
  if (legacyTallies) return legacyTallies;

  return countVotesFromProposalMap(proposal.votes);
}

/** DAO policy period, falling back to the proposal's submission-time snapshot. */
export function resolveProposalPeriodMs(
  proposal: ProtocolDaoProposal | null,
  daoPolicy: ProtocolDaoPolicy | null
): number | null {
  const periodNs =
    daoPolicy?.proposal_period?.trim() ||
    proposal?.policy_snapshot?.proposal_period?.trim() ||
    null;
  const days = proposalPeriodNsToDays(periodNs);
  if (!days) return null;
  const dayCount = Number(days);
  if (!Number.isFinite(dayCount) || dayCount <= 0) return null;
  return dayCount * 86_400_000;
}

export function resolveLiveProposal(
  application: ProtocolApplication | null | undefined
): ProtocolDaoProposal | null {
  if (!application) return null;
  const snap = application.governance_proposal?.snapshot ?? null;
  if (snap && typeof snap === 'object') return snap;
  const gp = application.governance_proposal;
  if (gp?.proposal_id == null) return null;
  const kind =
    (gp.kind && typeof gp.kind === 'object' ? gp.kind : null) ??
    ({} as Record<string, unknown>);
  return {
    id: gp.proposal_id ?? undefined,
    proposer: gp.proposer?.trim() || 'unknown',
    description: gp.description?.trim() || application.description || '',
    kind,
    status: (gp.status as ProtocolDaoProposalStatus) || 'InProgress',
    vote_counts: {},
    votes: {},
    submission_time: gp.submitted_at ?? application.created_at,
  };
}

export function proposalKindKey(proposal: ProtocolDaoProposal | null): string {
  if (!proposal?.kind || typeof proposal.kind !== 'object') return 'Proposal';
  return Object.keys(proposal.kind)[0] || 'Proposal';
}

export function proposalActionBadge(
  proposal: ProtocolDaoProposal | null,
  protocolKind?: string | null
): string {
  if (protocolKind?.trim().toLowerCase() === 'signaling') return 'Signal';
  const key = proposalKindKey(proposal);
  return KIND_BADGES[key] ?? key.replace(/([a-z])([A-Z])/g, '$1 $2');
}

export function proposalHeadline(application: ProtocolApplication): string {
  const subject = application.protocol_subject?.trim();
  if (subject) return subject;
  const label = application.label?.trim();
  if (label) return label;
  const description =
    application.governance_proposal?.description?.trim() ||
    application.description?.trim();
  if (description) {
    return description.length > 96
      ? `${description.slice(0, 93).trimEnd()}…`
      : description;
  }
  const id = application.governance_proposal?.proposal_id;
  return id != null ? `Proposal #${id}` : 'Proposal';
}

export function proposalDescription(
  application: ProtocolApplication,
  proposal: ProtocolDaoProposal | null
): string {
  return (
    proposal?.description?.trim() ||
    application.governance_proposal?.description?.trim() ||
    application.description?.trim() ||
    ''
  );
}

/** Auto hub-register proposal line (slug-only or name + id). */
export function isHubRegisterAutoDescription(
  value: string | null | undefined
): boolean {
  return /^Register hub .+/i.test(value?.trim() || '');
}

export function statusLabel(
  status: ProtocolDaoProposalStatus | null | undefined
): string {
  switch (status) {
    case 'InProgress':
      return 'In review';
    case 'Approved':
      return 'Approved';
    case 'Rejected':
      return 'Rejected';
    case 'Removed':
      return 'Removed';
    case 'Expired':
      return 'Expired';
    case 'Failed':
      return 'Retry';
    case 'Moved':
      return 'Moved';
    default:
      return 'Proposal';
  }
}

export type ProtocolStatusTone =
  | 'review'
  | 'approved'
  | 'rejected'
  | 'removed'
  | 'expired'
  | 'neutral';

export function statusTone(
  status: ProtocolDaoProposalStatus | null | undefined,
  expired = false
): ProtocolStatusTone {
  const effective =
    expired && status === 'InProgress' ? 'Expired' : (status ?? null);
  switch (effective) {
    case 'Approved':
      return 'approved';
    case 'Rejected':
      return 'rejected';
    case 'Removed':
      return 'removed';
    case 'Expired':
    case 'Failed':
      return 'expired';
    case 'InProgress':
      return 'review';
    default:
      return 'neutral';
  }
}

function getGroupMembers(role: ProtocolDaoRole): string[] {
  return daoRoleGroupMembers(role).map((id) => normalizeAccount(id));
}

function findViewerRole(
  policy: ProtocolDaoPolicy | null,
  accountId: string | null | undefined
): ProtocolDaoRole | null {
  const viewer = normalizeAccount(accountId);
  if (!viewer || !policy?.roles?.length) return null;
  return (
    policy.roles.find((role) => getGroupMembers(role).includes(viewer)) ?? null
  );
}

function snapshotRecordsVoteRule(snapshot: ProtocolDaoPolicy): boolean {
  if (snapshot.default_vote_policy) return true;
  return (snapshot.roles ?? []).some(
    (role) => (role.permissions?.length ?? 0) > 0 || role.vote_policy != null
  );
}

function resolveEffectiveDaoPolicy(
  proposal: ProtocolDaoProposal | null,
  daoPolicy: ProtocolDaoPolicy | null
): ProtocolDaoPolicy | null {
  const snapshot = proposal?.policy_snapshot;
  // A stored terminal card uses the council captured at the finalize block.
  // A member-list-only snapshot still supplies the pool through the vote-time
  // role lookup, and keeps the live vote rule. InProgress stays on the live
  // policy, including after the review window.
  if (
    isTerminalProtocolProposalStatus(proposal?.status) &&
    (snapshot?.roles?.length ?? 0) > 0 &&
    snapshot &&
    (snapshotRecordsVoteRule(snapshot) || !daoPolicy)
  ) {
    return snapshot;
  }
  return daoPolicy ?? snapshot ?? null;
}

function hasFrozenProposalPolicySnapshot(
  proposal: ProtocolDaoProposal | null
): boolean {
  return Boolean(proposal?.policy_snapshot);
}

function findProtocolRoleByName(
  policy: ProtocolDaoPolicy | null,
  roleId: string | null | undefined
): ProtocolDaoRole | null {
  const normalized = roleId?.trim().toLowerCase();
  if (!normalized || !policy?.roles?.length) return null;
  return (
    policy.roles.find(
      (role) => role.name?.trim().toLowerCase() === normalized
    ) ?? null
  );
}

function getProposalPolicyLabel(proposal: ProtocolDaoProposal | null): string {
  return getProtocolProposalPolicyLabel(proposal?.kind ?? null);
}

function getRoleSize(role: ProtocolDaoRole): number | null {
  const members = getGroupMembers(role);
  return members.length > 0 ? members.length : null;
}

type MembershipProposalInfo = {
  kind: 'add' | 'remove';
  memberId: string;
  roleId: string | null;
};

function readMembershipProposalMemberId(
  proposal: ProtocolDaoProposal | null
): MembershipProposalInfo | null {
  if (!proposal?.kind || typeof proposal.kind !== 'object') return null;
  const kindKey = Object.keys(proposal.kind)[0];
  if (kindKey !== 'AddMemberToRole' && kindKey !== 'RemoveMemberFromRole') {
    return null;
  }
  const payload = proposal.kind[kindKey];
  if (!payload || typeof payload !== 'object') return null;
  const memberId =
    'member_id' in payload && typeof payload.member_id === 'string'
      ? normalizeAccount(payload.member_id)
      : null;
  const roleId =
    'role' in payload && typeof payload.role === 'string'
      ? payload.role.trim()
      : null;
  if (!memberId) return null;
  return {
    kind: kindKey === 'AddMemberToRole' ? 'add' : 'remove',
    memberId,
    roleId,
  };
}

/**
 * Membership target (e.g. Gods) is display-only. Threshold math uses the role
 * that can VoteApprove — often a different Group (e.g. World).
 */
function membershipAdjustsVotingPool(
  role: ProtocolDaoRole,
  membership: MembershipProposalInfo | null
): membership is MembershipProposalInfo {
  if (!membership?.roleId) return false;
  return (
    role.name?.trim().toLowerCase() === membership.roleId.trim().toLowerCase()
  );
}

function listVoteApproveRoles(
  policy: ProtocolDaoPolicy | null,
  proposalPolicyLabel: string
): ProtocolDaoRole[] {
  return (policy?.roles ?? []).filter((role) =>
    roleAllowsAction(role, proposalPolicyLabel, 'VoteApprove')
  );
}

/** Prefer kind-scoped VoteApprove over *:VoteApprove / *:* when several match. */
function voteApproveSpecificity(
  role: ProtocolDaoRole,
  proposalPolicyLabel: string
): number {
  const permissions = role.permissions ?? [];
  if (permissions.includes(`${proposalPolicyLabel}:VoteApprove`)) return 3;
  if (permissions.includes('*:VoteApprove')) return 2;
  if (permissions.includes('*:*')) return 1;
  return 0;
}

function voteCountBucketTotal(
  counts: [string, string, string] | undefined
): number {
  if (!counts) return 0;
  let total = 0;
  for (const index of [0, 1, 2] as const) {
    const n = Number.parseInt(String(counts[index] ?? '0'), 10);
    if (Number.isFinite(n) && n > 0) total += n;
  }
  return total;
}

function roleVoteCountTotal(
  voteCounts: Record<string, [string, string, string]> | null | undefined,
  roleName: string | null | undefined
): number {
  const normalized = roleName?.trim().toLowerCase();
  if (!normalized || !voteCounts) return 0;
  for (const [rawKey, counts] of Object.entries(voteCounts)) {
    if (rawKey.trim().toLowerCase() === normalized) {
      return voteCountBucketTotal(counts);
    }
  }
  return 0;
}

function pickVotingRoleFromCandidates(
  candidates: ProtocolDaoRole[],
  proposal: ProtocolDaoProposal | null,
  proposalPolicyLabel: string
): ProtocolDaoRole | null {
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0] ?? null;

  const maxSpecificity = Math.max(
    ...candidates.map((role) =>
      voteApproveSpecificity(role, proposalPolicyLabel)
    )
  );
  const specific = candidates.filter(
    (role) =>
      voteApproveSpecificity(role, proposalPolicyLabel) === maxSpecificity
  );
  const pool = specific.length > 0 ? specific : candidates;

  const voterAccounts = new Set(
    Object.keys(proposal?.votes ?? {}).map((id) => normalizeAccount(id))
  );
  if (voterAccounts.size > 0) {
    const withBallots = pool.find((role) =>
      getGroupMembers(role).some((member) => voterAccounts.has(member))
    );
    if (withBallots) return withBallots;
  }

  const countKeys = Object.keys(proposal?.vote_counts ?? {})
    .map((key) => key.trim().toLowerCase())
    .filter((key) => key && key !== 'all');
  if (countKeys.length > 0) {
    const matching = pool.filter((role) =>
      countKeys.includes(role.name?.trim().toLowerCase() ?? '')
    );
    const withTallies = matching.filter(
      (role) => roleVoteCountTotal(proposal?.vote_counts, role.name) > 0
    );
    const fromCounts = withTallies[0] ?? matching[0];
    if (fromCounts) return fromCounts;
  }

  return pool[0] ?? null;
}

function getProposalVotingRole(
  proposal: ProtocolDaoProposal | null,
  policy: ProtocolDaoPolicy | null,
  viewerRole: ProtocolDaoRole | null,
  proposalPolicyLabel: string,
  votingClosed = false
): ProtocolDaoRole | null {
  const approveRoles = listVoteApproveRoles(policy, proposalPolicyLabel);

  // Prefer roles named in on-chain vote_counts that can approve this kind.
  // When several keys exist, prefer non-zero tallies so Gods [0,0,0] does not
  // beat World [1,0,0] just because Object.keys order listed Gods first.
  const countedRoles: ProtocolDaoRole[] = [];
  for (const rawKey of Object.keys(proposal?.vote_counts ?? {})) {
    const key = rawKey.trim();
    if (!key || key.toLowerCase() === 'all') continue;
    const counted = findProtocolRoleByName(policy, key);
    if (
      counted &&
      roleAllowsAction(counted, proposalPolicyLabel, 'VoteApprove')
    ) {
      countedRoles.push(counted);
    }
  }
  if (countedRoles.length > 0) {
    const withTallies = countedRoles.filter(
      (role) => roleVoteCountTotal(proposal?.vote_counts, role.name) > 0
    );
    const preferred =
      withTallies.length > 0 ? withTallies : countedRoles;
    return (
      pickVotingRoleFromCandidates(
        preferred,
        proposal,
        proposalPolicyLabel
      ) ??
      preferred[0] ??
      null
    );
  }

  const fromPermissions = pickVotingRoleFromCandidates(
    approveRoles,
    proposal,
    proposalPolicyLabel
  );
  if (fromPermissions) return fromPermissions;

  const preferVoteTimePolicyRole =
    votingClosed && hasFrozenProposalPolicySnapshot(proposal);

  return preferVoteTimePolicyRole ? null : viewerRole;
}

function getVotingPoolSize(
  role: ProtocolDaoRole,
  proposal: ProtocolDaoProposal | null,
  votingClosed = false
): number | null {
  const baseSize = getRoleSize(role);
  if (baseSize === null) return null;

  const membership = readMembershipProposalMemberId(proposal);
  // Only when council votes on changing itself — not World voting on Gods.
  if (membershipAdjustsVotingPool(role, membership)) {
    const members = getGroupMembers(role);
    const subjectInGroup = members.includes(membership.memberId);
    const votesCast = Object.keys(proposal?.votes ?? {}).length;

    if (membership.kind === 'add') {
      if (subjectInGroup && votingClosed && proposal?.status === 'Approved') {
        return Math.max(baseSize - 1, 0);
      }
      const voteTimePool = members.filter(
        (member) => member !== membership.memberId
      ).length;
      return voteTimePool > 0 ? voteTimePool : baseSize;
    }

    if (membership.kind === 'remove') {
      if (subjectInGroup) return baseSize;
      if (votingClosed && proposal?.status === 'Approved') {
        return baseSize <= votesCast ? baseSize + 1 : baseSize;
      }
      return baseSize + 1;
    }
  }

  if (
    hasFrozenProposalPolicySnapshot(proposal) &&
    votingClosed &&
    proposal &&
    isTerminalProtocolProposalStatus(proposal.status)
  ) {
    return baseSize;
  }

  return baseSize;
}

function getEligibleVotersForProposal(
  role: ProtocolDaoRole | null,
  proposal: ProtocolDaoProposal | null
): string[] {
  const membership = readMembershipProposalMemberId(proposal);
  // Past-period InProgress is still open on chain. Keep every live guardian,
  // including people who have not voted. Only a terminal chain status may
  // fall back to the ballots on record.
  const terminal =
    proposal != null && isTerminalProtocolProposalStatus(proposal.status);

  if (terminal && role && membershipAdjustsVotingPool(role, membership)) {
    const members = getGroupMembers(role);
    if (membership.kind === 'add') {
      if (members.includes(membership.memberId)) {
        return members.filter((member) => member !== membership.memberId);
      }
      const snapshotMembers = snapshotVotingMembers(proposal, role).filter(
        (member) => member !== membership.memberId
      );
      if (snapshotMembers.length > 0) {
        return snapshotMembers.sort((left, right) => left.localeCompare(right));
      }
      return Object.keys(proposal?.votes ?? {})
        .map((account) => normalizeAccount(account))
        .sort((left, right) => left.localeCompare(right));
    }
    if (members.includes(membership.memberId)) {
      return members;
    }
    const poolSize = getVotingPoolSize(role, proposal, true);
    const voters = Object.keys(proposal?.votes ?? {}).map((account) =>
      normalizeAccount(account)
    );
    const voterSet = new Set(voters);
    const candidateUnion = [...new Set([...members, membership.memberId])];
    if (poolSize != null && candidateUnion.length > poolSize) {
      const eligible = [...voters];
      for (const member of members) {
        if (eligible.length >= poolSize) break;
        if (!voterSet.has(member)) {
          eligible.push(member);
        }
      }
      if (
        eligible.length < poolSize &&
        !eligible.includes(membership.memberId)
      ) {
        eligible.push(membership.memberId);
      }
      return sortEligibleRemoveMembers(eligible, membership.memberId);
    }
    return sortEligibleRemoveMembers(
      [...new Set([...members, membership.memberId])],
      membership.memberId
    );
  }

  if (terminal) {
    const snapshotMembers = snapshotVotingMembers(proposal, role);
    if (snapshotMembers.length > 0) {
      return [...snapshotMembers].sort((left, right) =>
        left.localeCompare(right)
      );
    }
    return Object.keys(proposal?.votes ?? {})
      .map((account) => normalizeAccount(account))
      .sort((left, right) => left.localeCompare(right));
  }

  if (!role) return [];

  const members = getGroupMembers(role);
  if (!membershipAdjustsVotingPool(role, membership)) return members;

  if (membership.kind === 'add') {
    return members.filter((member) => member !== membership.memberId);
  }

  if (members.includes(membership.memberId)) {
    return members;
  }

  return [...members, membership.memberId];
}

function sortEligibleRemoveMembers(
  accounts: string[],
  subjectId: string
): string[] {
  const subject = normalizeAccount(subjectId);
  return [...accounts].sort((left, right) => {
    const leftId = normalizeAccount(left);
    const rightId = normalizeAccount(right);
    if (leftId === subject) return 1;
    if (rightId === subject) return -1;
    return leftId.localeCompare(rightId);
  });
}

function snapshotVotingMembers(
  proposal: ProtocolDaoProposal | null,
  role: ProtocolDaoRole | null
): string[] {
  const snapshotRole = findSnapshotVotingRole(proposal, role);
  if (!snapshotRole) return [];
  return getGroupMembers(snapshotRole);
}

function findSnapshotVotingRole(
  proposal: ProtocolDaoProposal | null,
  role: ProtocolDaoRole | null
): ProtocolDaoRole | null {
  const roles = proposal?.policy_snapshot?.roles;
  if (!roles?.length) return null;

  const preferredName = role?.name?.trim().toLowerCase();
  if (preferredName) {
    const exact = roles.find(
      (entry) => entry.name?.trim().toLowerCase() === preferredName
    );
    if (exact) return exact;
  }

  for (const legacyName of ['guardians', 'council'] as const) {
    const legacy = roles.find(
      (entry) => entry.name?.trim().toLowerCase() === legacyName
    );
    if (legacy) return legacy;
  }

  return null;
}

function getSnapshotRolePoolSize(
  proposal: ProtocolDaoProposal | null,
  role: ProtocolDaoRole | null,
  membership: MembershipProposalInfo | null
): number | null {
  const snapshotRole = findSnapshotVotingRole(proposal, role);
  if (!snapshotRole) return null;
  const members = getGroupMembers(snapshotRole);
  if (members.length === 0) return null;
  if (
    membershipAdjustsVotingPool(snapshotRole, membership) &&
    membership.kind === 'add'
  ) {
    const voteTimePool = members.filter(
      (member) => member !== membership.memberId
    ).length;
    return voteTimePool > 0 ? voteTimePool : members.length;
  }
  if (
    membershipAdjustsVotingPool(snapshotRole, membership) &&
    membership.kind === 'remove'
  ) {
    if (members.includes(membership.memberId)) return members.length;
    return members.length + 1;
  }
  return members.length;
}

function resolveVoteTimePoolSize(
  role: ProtocolDaoRole,
  proposal: ProtocolDaoProposal,
  currentPoolSize: number,
  votesCast: number,
  votingClosed: boolean
): number {
  const membership = readMembershipProposalMemberId(proposal);
  const selfMembership = membershipAdjustsVotingPool(role, membership)
    ? membership
    : null;
  if (selfMembership?.kind === 'remove') {
    return currentPoolSize;
  }

  // Pruned Removed stubs often lack a freeze until policy hydrates. Use the
  // effective council size (live or snapshot) — never collapse to votes cast.
  if (proposalKindKey(proposal) === 'Removed') {
    return currentPoolSize;
  }

  // A stored InProgress proposal keeps the live council after the period
  // ends. Shrinking the pool to ballots already cast invents a 1/1 rule.
  if (proposal.status === 'InProgress') {
    return currentPoolSize;
  }

  const terminal =
    isTerminalProtocolProposalStatus(proposal.status) || votingClosed;
  if (!terminal || votesCast <= 0 || votesCast >= currentPoolSize) {
    return currentPoolSize;
  }

  if (selfMembership?.kind === 'add') {
    const members = getGroupMembers(role);
    const subjectInGroup = members.includes(selfMembership.memberId);
    if (subjectInGroup && proposal.status === 'Approved') {
      return Math.max(members.length - 1, votesCast);
    }
    if (!subjectInGroup) {
      const snapshotPool = getSnapshotRolePoolSize(
        proposal,
        role,
        selfMembership
      );
      if (snapshotPool != null && snapshotPool > votesCast) return snapshotPool;
      return votesCast;
    }
    return currentPoolSize;
  }

  const snapshotPool = getSnapshotRolePoolSize(proposal, role, selfMembership);
  if (snapshotPool != null && snapshotPool > votesCast) {
    return snapshotPool;
  }

  return votesCast;
}

function toThresholdWeight(
  threshold: ProtocolDaoVotePolicy['threshold'],
  totalWeight: number
): number {
  if (typeof threshold === 'string') {
    const n = Number(threshold);
    return Number.isFinite(n) ? Math.min(n, totalWeight) : 0;
  }
  if (!Array.isArray(threshold) || threshold.length < 2) return 0;
  const [numerator, denominator] = threshold;
  if (!denominator) return totalWeight;
  if (numerator >= denominator) return totalWeight;
  return Math.min(
    Math.floor((numerator * totalWeight) / denominator) + 1,
    totalWeight
  );
}

function getVotingProgress(
  role: ProtocolDaoRole | null,
  policy: ProtocolDaoPolicy | null,
  proposalPolicyLabel: string,
  approvals: number,
  rejects: number,
  removes: number,
  proposal: ProtocolDaoProposal | null,
  votingClosed = false
): {
  threshold: number | null;
  totalWeight: number | null;
  approvals: number;
  rejects: number;
  removes: number;
} {
  if (!role) {
    return {
      threshold: null,
      totalWeight: null,
      approvals,
      rejects,
      removes,
    };
  }

  const votePolicy = resolveVotePolicy(role, policy, proposalPolicyLabel);
  const currentPoolSize = getVotingPoolSize(role, proposal, votingClosed);
  const votesCast = approvals + rejects + removes;
  const voteTimePoolSize =
    proposal && currentPoolSize != null
      ? resolveVoteTimePoolSize(
          role,
          proposal,
          currentPoolSize,
          votesCast,
          votingClosed
        )
      : currentPoolSize;
  const poolForThreshold = voteTimePoolSize;
  const displayTotalWeight = voteTimePoolSize;

  if (
    !votePolicy ||
    votePolicy.weight_kind !== 'RoleWeight' ||
    poolForThreshold === null
  ) {
    return {
      threshold: null,
      totalWeight: displayTotalWeight,
      approvals,
      rejects,
      removes,
    };
  }

  const threshold = Math.max(
    Number.parseInt(votePolicy.quorum ?? '0', 10) || 0,
    toThresholdWeight(votePolicy.threshold, poolForThreshold)
  );

  return {
    threshold,
    totalWeight: displayTotalWeight,
    approvals,
    rejects,
    removes,
  };
}

/** Widths for the proposal vote bar. The denominator is the voting council. */
export function protocolVoteBarModel(progress: {
  threshold: number | null;
  totalWeight: number | null;
  approvals: number;
  rejects: number;
  removes: number;
}): {
  showVoteRule: boolean;
  denominator: number;
  approvePct: number;
  rejectPct: number;
  removePct: number;
  pendingPct: number;
  thresholdPct: number | null;
} {
  const votesCast = progress.approvals + progress.rejects + progress.removes;
  const showVoteRule =
    progress.threshold != null &&
    progress.totalWeight != null &&
    progress.totalWeight > 0;
  const denominator = showVoteRule
    ? progress.totalWeight!
    : votesCast > 0
      ? votesCast
      : 0;
  const share = (count: number) =>
    denominator > 0 ? (count / denominator) * 100 : 0;
  const approvePct = share(progress.approvals);
  const rejectPct = share(progress.rejects);
  const removePct = share(progress.removes);
  return {
    showVoteRule,
    denominator,
    approvePct,
    rejectPct,
    removePct,
    pendingPct:
      showVoteRule && denominator > 0
        ? Math.max(100 - approvePct - rejectPct - removePct, 0)
        : 0,
    thresholdPct:
      showVoteRule && progress.threshold != null && progress.totalWeight! > 0
        ? (progress.threshold / progress.totalWeight!) * 100
        : null,
  };
}

function roleAllowsAction(
  role: ProtocolDaoRole,
  proposalPolicyLabel: string,
  action: ProtocolDaoAction
): boolean {
  const permissions = role.permissions ?? [];
  return permissions.some(
    (permission) =>
      permission === '*:*' ||
      permission === `*:${action}` ||
      permission === `${proposalPolicyLabel}:${action}`
  );
}

function resolveVotePolicy(
  role: ProtocolDaoRole | null,
  policy: ProtocolDaoPolicy | null,
  proposalPolicyLabel: string
): ProtocolDaoVotePolicy | null {
  if (!role) return null;
  return (
    role.vote_policy?.[proposalPolicyLabel] ??
    policy?.default_vote_policy ??
    null
  );
}

export function deriveProtocolProposalView(opts: {
  application: ProtocolApplication;
  accountId: string | null | undefined;
  daoPolicy: ProtocolDaoPolicy | null;
  nowMs?: number;
}): {
  proposal: ProtocolDaoProposal | null;
  proposalId: number | null;
  headline: string;
  description: string;
  actionBadge: string;
  status: ProtocolDaoProposalStatus | null;
  statusLabel: string;
  statusTone: ProtocolStatusTone;
  targetAccount: string | null;
  targetMethod: string | null;
  targetKind: string | null;
  targetValue: string | null;
  subjectAccount: string | null;
  subjectText: string | null;
  subjectEyebrow: string | null;
  showProposerSeparately: boolean;
  showProposerAsSelf: boolean;
  onChainAction: string | null;
  onChainActionKind: 'policy' | 'method' | null;
  proposer: string | null;
  submission: { relative: string; absolute: string } | null;
  deadline: {
    relative: string;
    absolute: string;
    expired: boolean;
    prefix: string;
  } | null;
  currentVote: ProtocolDaoVote | null;
  canApprove: boolean;
  canReject: boolean;
  canRemove: boolean;
  canFinalize: boolean;
  finalizeLabel: string;
  approveVotes: number;
  rejectVotes: number;
  removeVotes: number;
  voteEntries: Array<[string, ProtocolDaoVote]>;
  eligibleVoters: string[];
  votingProgress: {
    threshold: number | null;
    totalWeight: number | null;
    approvals: number;
    rejects: number;
    removes: number;
  };
  /** InProgress with no resolvable RoleWeight rule. Never invent n/n. */
  thresholdUnknown: boolean;
  roleName: string | null;
} {
  const { application, accountId, daoPolicy } = opts;
  const nowMs = opts.nowMs ?? Date.now();
  const proposal = resolveLiveProposal(application);
  const presentation = deriveProtocolProposalPresentation({
    kind: proposal?.kind ?? application.governance_proposal?.kind ?? null,
    description: proposalDescription(application, proposal),
    proposer:
      proposal?.proposer?.trim() ||
      application.governance_proposal?.proposer ||
      null,
    fallbackHeadline: proposalHeadline(application),
    fallbackBadge: proposalActionBadge(proposal, application.protocol_kind),
  });
  const proposalId =
    proposal?.id ?? application.governance_proposal?.proposal_id ?? null;
  const effectiveDaoPolicy = resolveEffectiveDaoPolicy(proposal, daoPolicy);
  const proposalPolicyLabel = getProposalPolicyLabel(proposal);
  const viewerRole = findViewerRole(effectiveDaoPolicy, accountId);
  const viewer = normalizeAccount(accountId);
  const currentVote =
    viewer && proposal?.votes
      ? (Object.entries(proposal.votes).find(
          ([id]) => normalizeAccount(id) === viewer
        )?.[1] ?? null)
      : null;

  const submissionMs = proposal
    ? parseNanosecondsToMilliseconds(proposal.submission_time)
    : null;
  const periodMs = resolveProposalPeriodMs(proposal, effectiveDaoPolicy);
  const expiresAtMs =
    submissionMs != null && periodMs != null ? submissionMs + periodMs : null;
  const expired =
    proposal?.status === 'Expired' ||
    proposal?.status === 'Failed' ||
    (proposal?.status === 'InProgress' &&
      expiresAtMs != null &&
      expiresAtMs <= nowMs);

  const votingClosed =
    isTerminalProtocolProposalStatus(proposal?.status ?? null) ||
    (proposal?.status === 'InProgress' && expired);
  const votingRole = getProposalVotingRole(
    proposal,
    effectiveDaoPolicy,
    viewerRole,
    proposalPolicyLabel,
    votingClosed
  );

  let deadline: {
    relative: string;
    absolute: string;
    expired: boolean;
    prefix: string;
  } | null = null;
  if (
    expiresAtMs != null &&
    proposal &&
    (proposal.status === 'InProgress' ||
      proposal.status === 'Expired' ||
      proposal.status === 'Failed')
  ) {
    deadline = {
      relative: formatCountdownPhrase(expiresAtMs, nowMs),
      absolute: new Date(expiresAtMs).toLocaleString(),
      expired,
      prefix: expired ? 'Closed' : 'Closes',
    };
  }

  const status = proposal?.status ?? null;
  const effectiveStatus =
    expired && status === 'InProgress' ? 'Expired' : status;
  const removedFromChain =
    proposalKindKey(proposal) === 'Removed' ||
    application.protocol_target_method?.trim().toLowerCase() === 'removed';
  const canApprove =
    !!viewerRole &&
    !!proposal &&
    status === 'InProgress' &&
    !votingClosed &&
    !currentVote &&
    roleAllowsAction(viewerRole, proposalPolicyLabel, 'VoteApprove');
  const canReject =
    !!viewerRole &&
    !!proposal &&
    status === 'InProgress' &&
    !votingClosed &&
    !currentVote &&
    roleAllowsAction(viewerRole, proposalPolicyLabel, 'VoteReject');
  const canRemove =
    !!viewerRole &&
    !!proposal &&
    status === 'InProgress' &&
    !votingClosed &&
    !currentVote &&
    roleAllowsAction(viewerRole, proposalPolicyLabel, 'VoteRemove');
  const votePolicy = resolveVotePolicy(
    votingRole,
    effectiveDaoPolicy,
    proposalPolicyLabel
  );
  const voteTallies = resolveProtocolProposalVoteTallies(
    proposal,
    votingRole,
    votePolicy
  );
  const approveVotes = voteTallies.approvals;
  const rejectVotes = voteTallies.rejects;
  const removeVotes = voteTallies.removes;
  const eligibleVoters = getEligibleVotersForProposal(votingRole, proposal);
  const votingProgress = getVotingProgress(
    votingRole,
    effectiveDaoPolicy,
    proposalPolicyLabel,
    approveVotes,
    rejectVotes,
    removeVotes,
    proposal,
    votingClosed
  );
  const thresholdMet =
    votingProgress.threshold != null &&
    votingProgress.approvals >= votingProgress.threshold;
  const canFinalize =
    !!viewerRole &&
    !!proposal &&
    (status === 'Expired' ||
      status === 'Failed' ||
      (status === 'InProgress' && (expired || thresholdMet))) &&
    roleAllowsAction(viewerRole, proposalPolicyLabel, 'Finalize');
  const votesIn = status === 'InProgress' && thresholdMet && !expired;

  const voteEntries = Object.entries(proposal?.votes ?? {}).sort(
    ([left], [right]) => {
      if (viewer && normalizeAccount(left) === viewer) return -1;
      if (viewer && normalizeAccount(right) === viewer) return 1;
      return left.localeCompare(right);
    }
  ) as Array<[string, ProtocolDaoVote]>;

  const onChainDescription = proposalDescription(application, proposal);
  const actionBadge =
    presentation.actionBadge ??
    proposalActionBadge(proposal, application.protocol_kind);
  // Hub register: upgraded headline replaces the auto on-chain line — keep one copy.
  const description =
    actionBadge === 'Hub' &&
    isHubRegisterAutoDescription(onChainDescription) &&
    isHubRegisterAutoDescription(presentation.headline)
      ? presentation.headline
      : onChainDescription;

  return {
    proposal,
    proposalId,
    headline: presentation.headline,
    description,
    actionBadge,
    status,
    statusLabel: votesIn ? 'Votes in' : statusLabel(effectiveStatus),
    statusTone: votesIn ? 'approved' : statusTone(status, expired),
    targetAccount: removedFromChain
      ? null
      : (presentation.targetAccountId ??
        application.protocol_target_account?.trim() ??
        null),
    targetMethod: removedFromChain
      ? null
      : application.protocol_target_method?.trim() || null,
    targetKind: presentation.targetKind,
    targetValue: presentation.targetValue,
    subjectAccount: presentation.subjectAccount,
    subjectText: presentation.subjectText,
    subjectEyebrow: presentation.subjectEyebrow,
    showProposerSeparately: presentation.showProposerSeparately,
    showProposerAsSelf: presentation.showProposerAsSelf,
    onChainAction: presentation.onChainAction,
    onChainActionKind: presentation.onChainActionKind,
    proposer: proposal?.proposer?.trim() || null,
    submission:
      submissionMs != null
        ? formatRelativeTimestamp(submissionMs, nowMs)
        : null,
    deadline,
    currentVote,
    canApprove,
    canReject,
    canRemove,
    canFinalize,
    finalizeLabel: effectiveStatus === 'Failed' ? 'Retry' : 'Finalize',
    approveVotes,
    rejectVotes,
    removeVotes,
    voteEntries,
    eligibleVoters,
    votingProgress,
    thresholdUnknown:
      status === 'InProgress' && votingProgress.threshold == null,
    roleName: viewerRole?.name?.trim() || votingRole?.name?.trim() || null,
  };
}

export function isProtocolApplicationSoftExpired(
  application: ProtocolApplication,
  daoPolicy: ProtocolDaoPolicy | null,
  nowMs = Date.now()
): boolean {
  const proposal = resolveLiveProposal(application);
  if (!proposal || proposal.status !== 'InProgress') return false;
  const submissionMs = parseNanosecondsToMilliseconds(proposal.submission_time);
  const periodMs = resolveProposalPeriodMs(proposal, daoPolicy);
  if (submissionMs == null || periodMs == null) return false;
  return submissionMs + periodMs <= nowMs;
}

export function actionLabel(action: ProtocolDaoAction): string {
  switch (action) {
    case 'VoteApprove':
      return 'approval vote';
    case 'VoteReject':
      return 'rejection vote';
    case 'VoteRemove':
      return 'remove vote';
    case 'Finalize':
      return 'finalize';
    default:
      return 'governance action';
  }
}

/**
 * Eligible seats with no ballot on record. For Removed proposals, only list
 * abstainers when recorded Remove ballots already meet threshold — otherwise
 * a missing seat is incomplete prune evidence, not a proven non-vote.
 */
export function resolveProtocolVoterAbstainers(opts: {
  status: ProtocolDaoProposalStatus | null;
  eligibleVoters: string[];
  voteEntries: Array<[string, ProtocolDaoVote]>;
  removeThreshold: number | null;
}): string[] {
  const voted = new Set(
    opts.voteEntries.map(([id]) => normalizeAccount(id)).filter(Boolean)
  );
  const missing = opts.eligibleVoters.filter(
    (id) => !voted.has(normalizeAccount(id))
  );
  if (opts.status !== 'Removed') return missing;
  const threshold = opts.removeThreshold;
  if (threshold == null || threshold <= 0) return [];
  const removeBallots = opts.voteEntries.filter(
    ([, vote]) => vote === 'Remove'
  ).length;
  if (removeBallots < threshold) return [];
  return missing;
}

/** Pool denominator on “Votes · N/M” — hide when Removed evidence is incomplete. */
export function protocolVotersPoolDenominatorVisible(opts: {
  status: ProtocolDaoProposalStatus | null;
  voteCount: number;
  poolSize: number;
  removeThreshold: number | null;
  removeBallots: number;
}): boolean {
  if (opts.poolSize <= 0) return false;
  if (opts.voteCount >= opts.poolSize) return true;
  if (opts.status !== 'Removed') return true;
  const threshold = opts.removeThreshold;
  if (threshold == null || threshold <= 0) return false;
  return opts.removeBallots >= threshold;
}

export function getProtocolProposalVotesCast(
  proposal: ProtocolDaoProposal | null | undefined
): number {
  if (!proposal) return 0;
  const mapTotal = Object.keys(proposal.votes ?? {}).length;
  if (mapTotal > 0) return mapTotal;
  return (
    sumVoteCounts(proposal.vote_counts, 0) +
    sumVoteCounts(proposal.vote_counts, 1) +
    sumVoteCounts(proposal.vote_counts, 2)
  );
}

export function isTerminalProtocolProposalStatus(
  status: ProtocolDaoProposalStatus | null | undefined
): boolean {
  return (
    status === 'Approved' ||
    status === 'Rejected' ||
    status === 'Removed' ||
    status === 'Failed' ||
    status === 'Expired' ||
    status === 'Moved'
  );
}

function parseVoteCountBucket(value: unknown): number {
  return Number.parseInt(String(value ?? '0'), 10) || 0;
}

function isSparseProtocolProposalSnapshot(
  proposal: ProtocolDaoProposal | null | undefined
): boolean {
  if (!proposal) return true;
  return (
    Object.keys(proposal.votes ?? {}).length === 0 &&
    Object.keys(proposal.vote_counts ?? {}).length === 0
  );
}

export function protocolProposalContainsVotes(
  haystack: ProtocolDaoProposal | null | undefined,
  needle: ProtocolDaoProposal | null | undefined
): boolean {
  if (!needle?.votes) return true;
  const incomingVotes = haystack?.votes ?? {};
  return Object.entries(needle.votes).every(([account, vote]) =>
    Object.entries(incomingVotes).some(
      ([id, incomingVote]) =>
        normalizeAccount(id) === normalizeAccount(account) &&
        incomingVote === vote
    )
  );
}

function mergeProtocolProposalVoteMaps(
  current: Record<string, ProtocolDaoVote> | null | undefined,
  incoming: Record<string, ProtocolDaoVote> | null | undefined
): Record<string, ProtocolDaoVote> {
  const merged: Record<string, ProtocolDaoVote> = { ...(current ?? {}) };
  for (const [account, vote] of Object.entries(incoming ?? {})) {
    const existingKey = Object.keys(merged).find(
      (id) => normalizeAccount(id) === normalizeAccount(account)
    );
    if (!existingKey) merged[account] = vote;
  }
  return merged;
}

function mergeProtocolProposalVoteCounts(
  current: ProtocolDaoProposal['vote_counts'] | null | undefined,
  incoming: ProtocolDaoProposal['vote_counts'] | null | undefined
): ProtocolDaoProposal['vote_counts'] {
  const roles = new Set([
    ...Object.keys(current ?? {}),
    ...Object.keys(incoming ?? {}),
  ]);
  const merged: ProtocolDaoProposal['vote_counts'] = {};
  for (const role of roles) {
    const currentCounts = current?.[role] ?? (['0', '0', '0'] as const);
    const incomingCounts = incoming?.[role] ?? (['0', '0', '0'] as const);
    merged[role] = [
      String(
        Math.max(
          parseVoteCountBucket(currentCounts[0]),
          parseVoteCountBucket(incomingCounts[0])
        )
      ),
      String(
        Math.max(
          parseVoteCountBucket(currentCounts[1]),
          parseVoteCountBucket(incomingCounts[1])
        )
      ),
      String(
        Math.max(
          parseVoteCountBucket(currentCounts[2]),
          parseVoteCountBucket(incomingCounts[2])
        )
      ),
    ];
  }
  return merged;
}

function pickForwardProtocolProposalStatus(
  current: ProtocolDaoProposalStatus,
  incoming: ProtocolDaoProposalStatus
): ProtocolDaoProposalStatus {
  if (current === incoming) return incoming;
  const incomingTerminal = isTerminalProtocolProposalStatus(incoming);
  const currentTerminal = isTerminalProtocolProposalStatus(current);
  if (incomingTerminal && !currentTerminal) return incoming;
  if (currentTerminal && !incomingTerminal) return current;
  if (current === 'Approved' && incoming === 'Failed') return 'Failed';
  if (currentTerminal && incomingTerminal) return current;
  return incoming;
}

/**
 * Sputnik RoleWeight conclude: approve/remove at threshold, else reject when
 * remaining weight cannot pass. Kind-agnostic. TokenWeight stays InProgress.
 */
export function concludeProtocolProposal(
  proposal: ProtocolDaoProposal,
  daoPolicy: ProtocolDaoPolicy | null = null
): ProtocolDaoProposal {
  if (isTerminalProtocolProposalStatus(proposal.status)) return proposal;

  const effectivePolicy = resolveEffectiveDaoPolicy(proposal, daoPolicy);
  const proposalPolicyLabel = getProposalPolicyLabel(proposal);
  const votingRole = getProposalVotingRole(
    proposal,
    effectivePolicy,
    null,
    proposalPolicyLabel
  );
  if (!votingRole) return proposal;

  const votePolicy = resolveVotePolicy(
    votingRole,
    effectivePolicy,
    proposalPolicyLabel
  );
  if (!votePolicy || votePolicy.weight_kind !== 'RoleWeight') return proposal;

  const pool = getVotingPoolSize(votingRole, proposal, false);
  if (pool == null || pool <= 0) return proposal;

  const tallies = resolveProtocolProposalVoteTallies(
    proposal,
    votingRole,
    votePolicy
  );
  const votesCast = tallies.approvals + tallies.rejects + tallies.removes;
  const remaining = Math.max(pool - votesCast, 0);
  const threshold = Math.max(
    Number.parseInt(votePolicy.quorum ?? '0', 10) || 0,
    toThresholdWeight(votePolicy.threshold, pool)
  );
  if (threshold <= 0) return proposal;

  let status: ProtocolDaoProposalStatus = 'InProgress';
  if (tallies.removes >= threshold) {
    status = 'Removed';
  } else if (tallies.approvals >= threshold) {
    status = 'Approved';
  } else if (
    tallies.approvals + remaining < threshold &&
    tallies.removes + remaining < threshold
  ) {
    // Reject only when neither Approve nor Remove can still reach threshold.
    status = 'Rejected';
  }
  if (status === proposal.status) return proposal;
  return { ...proposal, status };
}

export function protocolProposalCaughtUp(
  locked: ProtocolDaoProposal,
  incoming: ProtocolDaoProposal
): boolean {
  if (!protocolProposalContainsVotes(incoming, locked)) return false;
  if (
    getProtocolProposalVotesCast(incoming) <
    getProtocolProposalVotesCast(locked)
  ) {
    return false;
  }
  if (!isTerminalProtocolProposalStatus(locked.status)) return true;
  return isTerminalProtocolProposalStatus(incoming.status);
}

export function shouldAdoptProtocolProposalSnapshot(
  current: ProtocolDaoProposal | null | undefined,
  incoming: ProtocolDaoProposal | null | undefined
): boolean {
  if (!incoming) return false;
  if (!current) return true;

  const incomingTerminal = isTerminalProtocolProposalStatus(incoming.status);
  const currentTerminal = isTerminalProtocolProposalStatus(current.status);

  if (incomingTerminal && !currentTerminal) return true;
  if (currentTerminal && !incomingTerminal) return false;
  if (
    isSparseProtocolProposalSnapshot(incoming) &&
    !isSparseProtocolProposalSnapshot(current)
  ) {
    return false;
  }
  if (!protocolProposalContainsVotes(incoming, current)) return false;

  if (incoming.status !== current.status) return incomingTerminal;

  return (
    getProtocolProposalVotesCast(incoming) >=
    getProtocolProposalVotesCast(current)
  );
}

export function mergeProtocolProposalSnapshot(
  current: ProtocolDaoProposal | null | undefined,
  incoming: ProtocolDaoProposal | null | undefined
): ProtocolDaoProposal | null {
  if (!incoming) return current ?? null;
  if (!current) return incoming;

  const body = shouldAdoptProtocolProposalSnapshot(current, incoming)
    ? incoming
    : current;
  return {
    ...body,
    votes: mergeProtocolProposalVoteMaps(current.votes, incoming.votes),
    vote_counts: mergeProtocolProposalVoteCounts(
      current.vote_counts,
      incoming.vote_counts
    ),
    status: pickForwardProtocolProposalStatus(current.status, incoming.status),
    policy_snapshot:
      incoming.policy_snapshot ??
      current.policy_snapshot ??
      body.policy_snapshot ??
      null,
  };
}

export function protocolApplicationProposalId(
  application: ProtocolApplication
): number | null {
  const live = resolveLiveProposal(application);
  const id = live?.id ?? application.governance_proposal?.proposal_id ?? null;
  return typeof id === 'number' && Number.isFinite(id) ? id : null;
}

export function applyProtocolProposalSnapshot(
  row: ProtocolApplication,
  snapshot: ProtocolDaoProposal
): ProtocolApplication {
  const gp = row.governance_proposal;
  const previousSnapshot = gp?.snapshot ?? null;
  if (!gp) {
    return {
      ...row,
      governance_proposal: {
        proposal_id: snapshot.id ?? null,
        status: snapshot.status,
        proposer: snapshot.proposer,
        description: snapshot.description,
        dao_account: null,
        tx_hash: null,
        submitted_at: snapshot.submission_time,
        kind: snapshot.kind,
        snapshot,
      },
    };
  }
  return {
    ...row,
    governance_proposal: {
      ...gp,
      status: snapshot.status,
      snapshot: {
        ...snapshot,
        policy_snapshot:
          snapshot.policy_snapshot ?? previousSnapshot?.policy_snapshot ?? null,
      },
      kind: snapshot.kind,
      description: snapshot.description,
    },
  };
}

function mergeProtocolApplicationRow(
  previous: ProtocolApplication | undefined,
  row: ProtocolApplication
): ProtocolApplication {
  if (!previous?.governance_proposal?.snapshot && !row.governance_proposal) {
    return row;
  }
  const gp = row.governance_proposal ?? previous?.governance_proposal;
  if (!gp) return row;
  const mergedSnapshot = mergeProtocolProposalSnapshot(
    resolveLiveProposal(previous ?? row),
    resolveLiveProposal(row)
  );
  if (!mergedSnapshot) return row;
  return applyProtocolProposalSnapshot(row, mergedSnapshot);
}

export function mergeProtocolFeedApplications(
  current: ProtocolApplication[],
  incoming: ProtocolApplication[]
): ProtocolApplication[] {
  const currentByProposalId = new Map<number, ProtocolApplication>();
  const currentByAppId = new Map<string, ProtocolApplication>();
  for (const row of current) {
    currentByAppId.set(row.app_id, row);
    const id = protocolApplicationProposalId(row);
    if (id != null) currentByProposalId.set(id, row);
  }

  const seenProposalIds = new Set<number>();
  const seenAppIds = new Set<string>();
  const merged = incoming.map((row) => {
    const id = protocolApplicationProposalId(row);
    const previous =
      (id != null ? currentByProposalId.get(id) : undefined) ??
      currentByAppId.get(row.app_id);
    if (id != null) seenProposalIds.add(id);
    seenAppIds.add(row.app_id);
    if (previous) seenAppIds.add(previous.app_id);
    return mergeProtocolApplicationRow(previous, row);
  });

  const extras = current.filter((row) => {
    const id = protocolApplicationProposalId(row);
    if (id != null && seenProposalIds.has(id)) return false;
    return !seenAppIds.has(row.app_id);
  });

  return extras.length > 0 ? [...merged, ...extras] : merged;
}

/**
 * A vote that passes is terminal before the chain attaches the vote-time
 * policy. Freeze the council that is voting now, at whatever size it is,
 * so the bar stays on that pool instead of collapsing to the votes already
 * cast and sliding back when the snapshot arrives.
 */
function freezeLiveCouncilOnConclude(
  before: ProtocolDaoProposal,
  concluded: ProtocolDaoProposal,
  daoPolicy: ProtocolDaoPolicy | null
): ProtocolDaoProposal {
  if (concluded.policy_snapshot?.roles?.length) return concluded;
  if (!daoPolicy?.roles?.length) return concluded;
  if (!isTerminalProtocolProposalStatus(concluded.status)) return concluded;
  if (isTerminalProtocolProposalStatus(before.status)) return concluded;
  return { ...concluded, policy_snapshot: daoPolicy };
}

export function applyOptimisticVote(
  proposal: ProtocolDaoProposal,
  accountId: string,
  vote: ProtocolDaoVote,
  daoPolicy: ProtocolDaoPolicy | null = null
): ProtocolDaoProposal {
  const viewer = normalizeAccount(accountId);
  if (
    viewer &&
    proposal.votes &&
    Object.entries(proposal.votes).some(
      ([id]) => normalizeAccount(id) === viewer
    )
  ) {
    return freezeLiveCouncilOnConclude(
      proposal,
      concludeProtocolProposal(proposal, daoPolicy),
      daoPolicy
    );
  }

  const viewerRole = findViewerRole(daoPolicy, accountId);
  const votingRole = getProposalVotingRole(
    proposal,
    daoPolicy,
    viewerRole,
    getProposalPolicyLabel(proposal)
  );
  const roleName = votingRole?.name?.trim() ?? 'council';
  const vote_counts = { ...proposal.vote_counts };
  const existing =
    vote_counts[roleName] ?? (['0', '0', '0'] as [string, string, string]);
  const next: [string, string, string] = [
    String(Number.parseInt(existing[0], 10) || 0),
    String(Number.parseInt(existing[1], 10) || 0),
    String(Number.parseInt(existing[2], 10) || 0),
  ];
  const idx = vote === 'Approve' ? 0 : vote === 'Reject' ? 1 : 2;
  next[idx] = String((Number.parseInt(next[idx], 10) || 0) + 1);
  vote_counts[roleName] = next;
  const withVote: ProtocolDaoProposal = {
    ...proposal,
    votes: {
      ...proposal.votes,
      [accountId.trim()]: vote,
    },
    vote_counts,
  };
  return freezeLiveCouncilOnConclude(
    proposal,
    concludeProtocolProposal(withVote, daoPolicy),
    daoPolicy
  );
}

export function applyOptimisticFinalize(
  proposal: ProtocolDaoProposal,
  daoPolicy: ProtocolDaoPolicy | null = null
): ProtocolDaoProposal {
  if (isTerminalProtocolProposalStatus(proposal.status)) return proposal;
  const concluded = concludeProtocolProposal(proposal, daoPolicy);
  if (concluded.status !== 'InProgress') {
    return freezeLiveCouncilOnConclude(proposal, concluded, daoPolicy);
  }

  const effectivePolicy = resolveEffectiveDaoPolicy(proposal, daoPolicy);
  const proposalPolicyLabel = getProposalPolicyLabel(proposal);
  const votingRole = getProposalVotingRole(
    proposal,
    effectivePolicy,
    null,
    proposalPolicyLabel,
    true
  );
  const votePolicy = resolveVotePolicy(
    votingRole,
    effectivePolicy,
    proposalPolicyLabel
  );
  if (!votePolicy || votePolicy.weight_kind !== 'RoleWeight') return proposal;
  const pool = votingRole
    ? getVotingPoolSize(votingRole, proposal, true)
    : null;
  if (pool == null) return proposal;
  return freezeLiveCouncilOnConclude(
    proposal,
    { ...proposal, status: 'Rejected' },
    daoPolicy
  );
}
