import type { NearWalletBase } from '@hot-labs/near-connect';
import {
  ACTIVE_NEAR_NETWORK,
  GOVERNANCE_PROPOSAL_BOND,
} from '@/lib/app-config';
import { extractNearTransactionHashes, yoctoToNear } from '@/lib/app-near-rpc';
import {
  buildProtocolContractConfigPayload,
  buildProtocolFundSeasonPayload,
  buildProtocolOwnershipPayload,
  buildProtocolSeasonConfigPayload,
  buildProtocolSetBoostInfraAuthorityPayload,
  buildProtocolUpgradePayload,
  buildProtocolWithdrawBoostInfraPayload,
  type ProtocolContractConfigOpId,
} from '@/features/protocol/protocol-contracts';
import { daoRoleGroupMembers } from '@/features/protocol/protocol-dao-role-kind';
import { getProtocolProposalBond } from '@/features/protocol/protocol-eligibility';
import type {
  ProtocolDaoPolicy,
  ProtocolDaoRole,
} from '@/features/protocol/types';
import { normalizeNearAccountId } from '@/lib/app-near-account';
import { isProtocolFacePairDao } from '@/lib/portfolio-dao-entity';

/**
 * Outer `add_proposal` only stores the proposal + takes the bond — it does not
 * run FunctionCall actions. 100 TGas clears the wallet High Gas banner
 * (same band as storage share); unused prepaid is refunded.
 */
export const ADD_PROPOSAL_GAS = '100000000000000';
/**
 * Per-action gas when batching multiple `add_proposal` (N=2 → 240 TGas total).
 * Keep N small so the tx stays under the wallet High Gas UX ceiling (~300).
 */
export const ADD_PROPOSAL_BATCH_GAS = '120000000000000';

export type ProtocolCreateKind =
  | 'signal'
  | 'join_self'
  | 'add_member'
  | 'leave_self'
  | 'remove_member'
  | 'transfer'
  | 'fund_season_pool'
  | 'withdraw_boost_infra'
  | 'set_boost_infra_authority'
  | 'transfer_ownership'
  | 'contract_upgrade'
  | 'contract_config'
  | 'season_config';

export const PROTOCOL_CREATE_KIND_OPTIONS: Array<{
  id: ProtocolCreateKind;
  label: string;
  group: 'signaling' | 'membership' | 'treasury' | 'contracts';
  hint: string;
}> = [
  {
    id: 'signal',
    label: 'Signal',
    group: 'signaling',
    hint: 'Text-only · nothing executes.',
  },
  {
    id: 'join_self',
    label: 'Join role',
    group: 'membership',
    hint: 'Add yourself to a DAO role.',
  },
  {
    id: 'transfer',
    label: 'Transfer',
    group: 'treasury',
    hint: 'Send NEAR or FT from the DAO treasury.',
  },
  {
    id: 'add_member',
    label: 'Add member',
    group: 'membership',
    hint: 'Add another account to a role.',
  },
  {
    id: 'leave_self',
    label: 'Leave role',
    group: 'membership',
    hint: 'Remove yourself from a role.',
  },
  {
    id: 'remove_member',
    label: 'Remove member',
    group: 'membership',
    hint: 'Remove another account from a role.',
  },
  {
    id: 'fund_season_pool',
    label: 'Fund rally',
    group: 'treasury',
    hint: 'Move SOCIAL into a live season pool.',
  },
  {
    id: 'season_config',
    label: 'Start rally',
    group: 'treasury',
    hint: 'Open a new rally season.',
  },
  {
    id: 'withdraw_boost_infra',
    label: 'Withdraw boost',
    group: 'treasury',
    hint: 'Pull SOCIAL from the boost infra pool.',
  },
  {
    id: 'set_boost_infra_authority',
    label: 'Boost authority',
    group: 'contracts',
    hint: 'Set who can withdraw boost infra.',
  },
  {
    id: 'transfer_ownership',
    label: 'Ownership',
    group: 'contracts',
    hint: 'Transfer a managed contract owner.',
  },
  {
    id: 'contract_upgrade',
    label: 'Upgrade',
    group: 'contracts',
    hint: 'Publish a new contract code hash.',
  },
  {
    id: 'contract_config',
    label: 'Configure',
    group: 'contracts',
    hint: 'Update social-spend action routing.',
  },
];

/**
 * Protocol-board-only compose kinds (Governance / Treasury).
 * Community DAO pickers omit these — chain filter alone is not the catalog.
 */
export const PROTOCOL_BOARD_CREATE_KINDS: ReadonlySet<ProtocolCreateKind> =
  new Set([
    'fund_season_pool',
    'season_config',
    'withdraw_boost_infra',
    'set_boost_infra_authority',
    'transfer_ownership',
    'contract_upgrade',
    'contract_config',
  ]);

/** Everyday kinds pinned for community DAOs. */
export const PROTOCOL_CREATE_KIND_COMMON: ProtocolCreateKind[] = [
  'signal',
  'join_self',
  'transfer',
];

/** Everyday kinds pinned for Governance / Treasury boards. */
export const PROTOCOL_CREATE_KIND_COMMON_PROTOCOL: ProtocolCreateKind[] = [
  'signal',
  'transfer',
  'season_config',
];

export const PROTOCOL_CREATE_KIND_GROUPS: Array<{
  id: 'signaling' | 'membership' | 'treasury' | 'contracts';
  label: string;
}> = [
  { id: 'signaling', label: 'Signal' },
  { id: 'membership', label: 'Membership' },
  { id: 'treasury', label: 'Treasury' },
  { id: 'contracts', label: 'Contracts' },
];

/** Catalog for this DAO — community vs protocol board. */
export function resolveProtocolCreateKindOptions(
  daoAccountId: string | null | undefined
): Array<(typeof PROTOCOL_CREATE_KIND_OPTIONS)[number]> {
  const protocolBoard = Boolean(
    daoAccountId && isProtocolFacePairDao(daoAccountId)
  );
  if (protocolBoard) return PROTOCOL_CREATE_KIND_OPTIONS;
  return PROTOCOL_CREATE_KIND_OPTIONS.filter(
    (option) => !PROTOCOL_BOARD_CREATE_KINDS.has(option.id)
  );
}

export function resolveProtocolCreateKindCommon(
  daoAccountId: string | null | undefined
): ProtocolCreateKind[] {
  return daoAccountId && isProtocolFacePairDao(daoAccountId)
    ? PROTOCOL_CREATE_KIND_COMMON_PROTOCOL
    : PROTOCOL_CREATE_KIND_COMMON;
}

export function protocolCreateKindLabel(kind: ProtocolCreateKind): string {
  return (
    PROTOCOL_CREATE_KIND_OPTIONS.find((option) => option.id === kind)?.label ??
    'Proposal'
  );
}

export function protocolCreateKindHint(kind: ProtocolCreateKind): string {
  return (
    PROTOCOL_CREATE_KIND_OPTIONS.find((option) => option.id === kind)?.hint ??
    ''
  );
}

/** Compose sheet — skip picker hints when the header whisper already guides the form. */
export function protocolCreateComposeKindHint(kind: ProtocolCreateKind): string {
  switch (kind) {
    case 'signal':
      return protocolCreateKindHint(kind);
    case 'transfer':
    case 'fund_season_pool':
    case 'withdraw_boost_infra':
    case 'set_boost_infra_authority':
    case 'transfer_ownership':
    case 'contract_upgrade':
    case 'season_config':
    case 'contract_config':
    case 'add_member':
    case 'remove_member':
    case 'join_self':
    case 'leave_self':
      return '';
    default:
      return protocolCreateKindHint(kind);
  }
}

export function isProtocolCreateMembershipKind(
  kind: ProtocolCreateKind
): boolean {
  return (
    kind === 'join_self' ||
    kind === 'leave_self' ||
    kind === 'add_member' ||
    kind === 'remove_member'
  );
}

/** Short compose (Signal / Join / Leave) — compact gesture hug, not tall task chrome. */
export function isProtocolCreateCompactKind(
  kind: ProtocolCreateKind
): boolean {
  return kind === 'signal' || kind === 'join_self' || kind === 'leave_self';
}

export function isProtocolCreateKind(value: string): value is ProtocolCreateKind {
  return PROTOCOL_CREATE_KIND_OPTIONS.some((option) => option.id === value);
}

const LAST_CREATE_KIND_KEY = 'onsocial.protocol.lastCreateKind';

export function readLastProtocolCreateKind(): ProtocolCreateKind | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(LAST_CREATE_KIND_KEY)?.trim() ?? '';
    return isProtocolCreateKind(raw) ? raw : null;
  } catch {
    return null;
  }
}

export function rememberProtocolCreateKind(kind: ProtocolCreateKind): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(LAST_CREATE_KIND_KEY, kind);
  } catch {
    // ignore quota / private mode
  }
}

export interface ProtocolProposalPayload {
  proposal: {
    description: string;
    kind: Record<string, unknown>;
  };
}

export function getCreatableProtocolRoleOptions(
  policy: ProtocolDaoPolicy | null | undefined
): string[] {
  const names =
    policy?.roles
      ?.filter((role) => daoRoleGroupMembers(role).length > 0)
      .map((role) => role.name?.trim())
      .filter((name): name is string => Boolean(name))
      .filter((name) => name !== 'delegated_proposers') ?? [];
  return [...new Set(names)].sort((left, right) => left.localeCompare(right));
}

export function buildProtocolSignalProposalPayload(
  description: string
): ProtocolProposalPayload {
  const proposalDescription = description.trim();
  if (!proposalDescription) {
    throw new Error('Signal description is required.');
  }
  return {
    proposal: {
      description: proposalDescription,
      kind: { Vote: null },
    },
  };
}

export function buildProtocolMemberProposalPayload(opts: {
  add: boolean;
  memberId: string;
  roleId: string;
  description?: string;
}): ProtocolProposalPayload {
  const memberId = opts.memberId.trim();
  const roleId = opts.roleId.trim();
  if (!memberId) throw new Error('Member account is required.');
  if (!roleId) throw new Error('Role is required.');
  const description =
    opts.description?.trim() ||
    (opts.add
      ? `Add ${memberId} to the ${roleId} role.`
      : `Remove ${memberId} from the ${roleId} role.`);
  return {
    proposal: {
      description,
      kind: opts.add
        ? { AddMemberToRole: { member_id: memberId, role: roleId } }
        : { RemoveMemberFromRole: { member_id: memberId, role: roleId } },
    },
  };
}

export function buildProtocolTransferProposalPayload(opts: {
  receiverId: string;
  amountYocto: string;
  tokenId?: string;
  description?: string;
}): ProtocolProposalPayload {
  const receiverId = opts.receiverId.trim();
  const amountYocto = opts.amountYocto.trim();
  if (!receiverId) throw new Error('Recipient account is required.');
  if (!/^\d+$/.test(amountYocto) || amountYocto === '0') {
    throw new Error('Enter a valid transfer amount.');
  }
  const tokenId = opts.tokenId?.trim() ?? '';
  const assetLabel = tokenId
    ? `${amountYocto} (${tokenId})`
    : `${yoctoToNear(amountYocto)} NEAR`;
  return {
    proposal: {
      description:
        opts.description?.trim() ||
        `Transfer ${assetLabel} from the DAO to ${receiverId}.`,
      kind: {
        Transfer: {
          token_id: tokenId,
          receiver_id: receiverId,
          amount: amountYocto,
        },
      },
    },
  };
}

export function buildProtocolCreatePayload(opts: {
  kind: ProtocolCreateKind;
  accountId: string | null;
  description: string;
  roleId?: string;
  memberId?: string;
  receiverId?: string;
  amountYocto?: string;
  tokenId?: string;
  seasonId?: string;
  contractId?: string;
  newOwnerId?: string;
  codeHash?: string;
  authorityId?: string;
  configOpId?: ProtocolContractConfigOpId;
  treasuryBps?: number;
  seasonPoolBps?: number;
  targetBps?: number;
  burnBps?: number;
  minAmountYocto?: string;
  seasonLabel?: string;
  seasonActive?: boolean;
  seasonDurationDays?: string;
}): ProtocolProposalPayload {
  switch (opts.kind) {
    case 'signal':
      return buildProtocolSignalProposalPayload(opts.description);
    case 'join_self':
      return buildProtocolMemberProposalPayload({
        add: true,
        memberId: opts.accountId ?? '',
        roleId: opts.roleId ?? '',
        description: opts.description,
      });
    case 'add_member':
      return buildProtocolMemberProposalPayload({
        add: true,
        memberId: opts.memberId ?? '',
        roleId: opts.roleId ?? '',
        description: opts.description,
      });
    case 'leave_self':
      return buildProtocolMemberProposalPayload({
        add: false,
        memberId: opts.accountId ?? '',
        roleId: opts.roleId ?? '',
        description: opts.description,
      });
    case 'remove_member':
      return buildProtocolMemberProposalPayload({
        add: false,
        memberId: opts.memberId ?? '',
        roleId: opts.roleId ?? '',
        description: opts.description,
      });
    case 'transfer':
      return buildProtocolTransferProposalPayload({
        receiverId: opts.receiverId ?? '',
        amountYocto: opts.amountYocto ?? '',
        tokenId: opts.tokenId,
        description: opts.description,
      });
    case 'fund_season_pool':
      return buildProtocolFundSeasonPayload({
        seasonId: opts.seasonId ?? '',
        amountYocto: opts.amountYocto ?? '',
        description: opts.description,
      });
    case 'withdraw_boost_infra':
      return buildProtocolWithdrawBoostInfraPayload({
        amountYocto: opts.amountYocto ?? '',
        receiverId: opts.receiverId,
        description: opts.description,
      });
    case 'set_boost_infra_authority':
      return buildProtocolSetBoostInfraAuthorityPayload({
        authorityId: opts.authorityId,
        description: opts.description,
      });
    case 'transfer_ownership':
      return buildProtocolOwnershipPayload({
        contractId: opts.contractId ?? '',
        newOwnerId: opts.newOwnerId ?? '',
        description: opts.description,
      });
    case 'contract_upgrade':
      return buildProtocolUpgradePayload({
        contractId: opts.contractId ?? '',
        codeHash: opts.codeHash ?? '',
        description: opts.description,
      });
    case 'contract_config':
      return buildProtocolContractConfigPayload({
        operationId: opts.configOpId ?? 'support_profile',
        treasuryBps: opts.treasuryBps ?? 100,
        seasonPoolBps: opts.seasonPoolBps ?? 0,
        targetBps: opts.targetBps ?? 9_900,
        burnBps: opts.burnBps ?? 0,
        minAmountYocto: opts.minAmountYocto ?? '',
        description: opts.description,
      });
    case 'season_config':
      return buildProtocolSeasonConfigPayload({
        seasonId: opts.seasonId ?? '',
        label: opts.seasonLabel ?? '',
        active: opts.seasonActive ?? true,
        durationDays: opts.seasonDurationDays ?? '',
        description: opts.description,
      });
    default: {
      const exhaustive: never = opts.kind;
      throw new Error(`Unsupported proposal kind: ${exhaustive}`);
    }
  }
}

function decodeProposalId(result: unknown): number | null {
  const successValue = (result as { status?: { SuccessValue?: string } })
    ?.status?.SuccessValue;
  if (typeof successValue !== 'string') return null;
  const decoded = atob(successValue).trim().replace(/^"|"$/g, '');
  return /^\d+$/.test(decoded) ? Number(decoded) : null;
}

export async function submitProtocolProposal(opts: {
  wallet: NearWalletBase;
  accountId: string;
  daoAccountId: string;
  payload: ProtocolProposalPayload;
}): Promise<{ proposalId: number | null; txHashes: string[] }> {
  const batched = await submitProtocolProposals({
    wallet: opts.wallet,
    accountId: opts.accountId,
    daoAccountId: opts.daoAccountId,
    payloads: [opts.payload],
  });
  return {
    proposalId: batched.proposalIds[0] ?? null,
    txHashes: batched.txHashes,
  };
}

/**
 * One wallet sign · N `add_proposal` actions (e.g. ChangeConfig + OnSocial Call).
 * Each action deposits the DAO proposal bond.
 */
export async function submitProtocolProposals(opts: {
  wallet: NearWalletBase;
  accountId: string;
  daoAccountId: string;
  payloads: ProtocolProposalPayload[];
}): Promise<{ proposalIds: Array<number | null>; txHashes: string[] }> {
  const payloads = opts.payloads.filter(Boolean);
  if (payloads.length === 0) {
    throw new Error('No proposals to submit.');
  }

  const proposalBond =
    (await getProtocolProposalBond(opts.daoAccountId).catch(() => null)) ??
    GOVERNANCE_PROPOSAL_BOND;
  const gas =
    payloads.length === 1 ? ADD_PROPOSAL_GAS : ADD_PROPOSAL_BATCH_GAS;

  const result = await opts.wallet.signAndSendTransaction({
    network: ACTIVE_NEAR_NETWORK,
    signerId: opts.accountId,
    receiverId: opts.daoAccountId,
    actions: payloads.map((payload) => ({
      type: 'FunctionCall' as const,
      params: {
        methodName: 'add_proposal',
        args: payload,
        gas,
        deposit: proposalBond,
      },
    })),
  });

  const txHashes = extractNearTransactionHashes(result);
  const lastId = decodeProposalId(result);
  // Wallet receipts usually surface the last SuccessValue only.
  const proposalIds = payloads.map((_, index) =>
    index === payloads.length - 1 ? lastId : null
  );

  return { proposalIds, txHashes };
}

export async function submitProtocolSignalProposal(opts: {
  wallet: NearWalletBase;
  accountId: string;
  daoAccountId: string;
  description: string;
}): Promise<{ proposalId: number | null; txHashes: string[] }> {
  return submitProtocolProposal({
    ...opts,
    payload: buildProtocolSignalProposalPayload(opts.description),
  });
}

export function findProtocolRole(
  policy: ProtocolDaoPolicy | null | undefined,
  roleId: string
): ProtocolDaoRole | null {
  const normalized = roleId.trim().toLowerCase();
  if (!normalized) return null;
  return (
    policy?.roles?.find(
      (role) => role.name?.trim().toLowerCase() === normalized
    ) ?? null
  );
}

/** Group-role members eligible for remove-member proposals (excludes proposer). */
export function getProtocolRoleMemberOptions(
  policy: ProtocolDaoPolicy | null | undefined,
  roleId: string,
  options?: { excludeAccountId?: string }
): string[] {
  const role = findProtocolRole(policy, roleId);
  const exclude = normalizeNearAccountId(options?.excludeAccountId ?? '');
  const group = role ? daoRoleGroupMembers(role) : [];
  const members = group
    .map((member) => member.trim())
    .filter((member): member is string => Boolean(member))
    .filter(
      (member) => !exclude || normalizeNearAccountId(member) !== exclude
    );

  return [...new Set(members)].sort((left, right) =>
    left.localeCompare(right)
  );
}
