import type { CreatorAccess, TransferStayAs } from '@/features/scarces/apps-data';
import type { HubRosterRowActionId } from '@/features/scarces/hub-roster-row-actions';
import type { ProtocolProposalPayload } from '@/features/protocol/protocol-create';
import { scarcesContractIdForNetwork } from '@/features/scarces/drop-compose-draft';

/** Matches SDK `SCARCES_APPS_WALLET_GAS` — scarces `execute` via DAO Call. */
export const DAO_HUB_SCARCES_CALL_GAS = '100000000000000';

/** @deprecated Use `DAO_HUB_SCARCES_CALL_GAS`. */
export const DAO_HUB_REGISTER_CALL_GAS = DAO_HUB_SCARCES_CALL_GAS;

function encodeJsonArgs(args: unknown): string {
  const json = JSON.stringify(args);
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(json, 'utf8').toString('base64');
  }
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function normalizeHubAppId(appId: string): string {
  return appId.trim().toLowerCase();
}

function assertHubAppId(appId: string): string {
  const id = normalizeHubAppId(appId);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id) || id.length < 3) {
    throw new Error('Enter a valid hub ID.');
  }
  return id;
}

/**
 * Shared Call shell — scarces `execute` with 1 yocto confirmation deposit.
 * Predecessor after approve/finalize is the DAO.
 */
export function buildDaoHubScarcesExecutePayload(opts: {
  action: Record<string, unknown> & { type: string };
  description: string;
}): ProtocolProposalPayload {
  const description = opts.description.trim();
  if (!description) {
    throw new Error('Proposal description is required.');
  }
  return {
    proposal: {
      description,
      kind: {
        FunctionCall: {
          receiver_id: scarcesContractIdForNetwork(),
          actions: [
            {
              method_name: 'execute',
              args: encodeJsonArgs({
                request: { action: opts.action },
              }),
              deposit: '1',
              gas: DAO_HUB_SCARCES_CALL_GAS,
            },
          ],
        },
      },
    },
  };
}

/** Display name from hub metadata JSON, when present. */
export function hubNameFromMetadata(
  metadata: string | null | undefined
): string | null {
  if (!metadata?.trim()) return null;
  try {
    const parsed = JSON.parse(metadata) as { name?: unknown };
    const name = typeof parsed.name === 'string' ? parsed.name.trim() : '';
    return name || null;
  } catch {
    return null;
  }
}

/** Card / on-chain description for register_app — name when it differs from id. */
export function formatDaoHubRegisterDescription(opts: {
  appId: string;
  hubName?: string | null;
  daoLabel?: string;
}): string {
  const appId = opts.appId.trim().toLowerCase();
  const label = opts.daoLabel?.trim() || 'DAO';
  const name = opts.hubName?.trim() || null;
  if (name && name.toLowerCase() !== appId) {
    return `Register hub ${name} (${appId}) for ${label}.`;
  }
  return `Register hub ${appId} for ${label}.`;
}

/**
 * Build an `add_proposal` Call that registers a hub on scarces with the DAO
 * as owner (predecessor = DAO after approve/finalize).
 */
export function buildDaoHubRegisterProposalPayload(opts: {
  appId: string;
  primarySaleBps: number;
  creatorAccess: CreatorAccess;
  metadata: string;
  daoLabel?: string;
}): ProtocolProposalPayload {
  const appId = assertHubAppId(opts.appId);
  if (
    !Number.isFinite(opts.primarySaleBps) ||
    opts.primarySaleBps < 0 ||
    opts.primarySaleBps > 5000
  ) {
    throw new Error('Commission must be between 0 and 50%.');
  }
  const metadata = opts.metadata.trim();
  if (!metadata) {
    throw new Error('Hub metadata is required.');
  }

  return buildDaoHubScarcesExecutePayload({
    description: formatDaoHubRegisterDescription({
      appId,
      hubName: hubNameFromMetadata(metadata),
      daoLabel: opts.daoLabel,
    }),
    action: {
      type: 'register_app',
      app_id: appId,
      primary_sale_bps: opts.primarySaleBps,
      creator_access: opts.creatorAccess,
      metadata,
    },
  });
}

export function buildDaoHubSetConfigProposalPayload(opts: {
  appId: string;
  metadata?: string;
  primarySaleBps?: number;
  creatorAccess?: CreatorAccess;
  daoLabel?: string;
}): ProtocolProposalPayload {
  const appId = assertHubAppId(opts.appId);
  const action: Record<string, unknown> & { type: string } = {
    type: 'set_app_config',
    app_id: appId,
  };
  if (opts.metadata != null) {
    const metadata = opts.metadata.trim();
    if (!metadata) throw new Error('Hub metadata is required.');
    action.metadata = metadata;
  }
  if (opts.primarySaleBps != null) {
    if (
      !Number.isFinite(opts.primarySaleBps) ||
      opts.primarySaleBps < 0 ||
      opts.primarySaleBps > 5000
    ) {
      throw new Error('Commission must be between 0 and 50%.');
    }
    action.primary_sale_bps = opts.primarySaleBps;
  }
  if (opts.creatorAccess != null) {
    action.creator_access = opts.creatorAccess;
  }
  if (
    action.metadata == null &&
    action.primary_sale_bps == null &&
    action.creator_access == null
  ) {
    throw new Error('No hub settings to propose.');
  }

  const label = opts.daoLabel?.trim() || 'DAO';
  const focus =
    action.metadata != null
      ? 'look'
      : action.creator_access != null || action.primary_sale_bps != null
        ? 'access'
        : 'settings';
  return buildDaoHubScarcesExecutePayload({
    description: `Update hub ${appId} ${focus} for ${label}.`,
    action,
  });
}

export function buildDaoHubTransferProposalPayload(opts: {
  appId: string;
  newOwner: string;
  stayAs?: TransferStayAs;
  daoLabel?: string;
}): ProtocolProposalPayload {
  const appId = assertHubAppId(opts.appId);
  const newOwner = opts.newOwner.trim().toLowerCase();
  if (!newOwner) throw new Error('Enter a new owner account.');
  const label = opts.daoLabel?.trim() || 'DAO';
  return buildDaoHubScarcesExecutePayload({
    description: `Transfer hub ${appId} from ${label} to ${newOwner}.`,
    action: {
      type: 'transfer_app_ownership',
      app_id: appId,
      new_owner: newOwner,
      ...(opts.stayAs ? { stay_as: opts.stayAs } : {}),
    },
  });
}

export function buildDaoHubRosterProposalPayload(opts: {
  appId: string;
  accountId: string;
  actionId: Exclude<HubRosterRowActionId, 'copy-handle' | 'transfer-ownership'>;
  daoLabel?: string;
}): ProtocolProposalPayload {
  const appId = assertHubAppId(opts.appId);
  const accountId = opts.accountId.trim().toLowerCase();
  if (!accountId) throw new Error('Choose an account.');
  const label = opts.daoLabel?.trim() || 'DAO';

  const actionById: Record<
    typeof opts.actionId,
    { type: string; description: string }
  > = {
    'remove-moderator': {
      type: 'remove_moderator',
      description: `Remove moderator ${accountId} from hub ${appId} (${label}).`,
    },
    'remove-creator': {
      type: 'remove_approved_creator',
      description: `Remove creator ${accountId} from hub ${appId} (${label}).`,
    },
    'make-moderator': {
      type: 'add_moderator',
      description: `Add moderator ${accountId} to hub ${appId} (${label}).`,
    },
    'make-creator': {
      type: 'add_approved_creator',
      description: `Add creator ${accountId} to hub ${appId} (${label}).`,
    },
  };
  const mapped = actionById[opts.actionId];
  return buildDaoHubScarcesExecutePayload({
    description: mapped.description,
    action: {
      type: mapped.type,
      app_id: appId,
      account_id: accountId,
    },
  });
}

export function buildDaoHubAddRosterProposalPayload(opts: {
  appId: string;
  accountId: string;
  kind: 'moderator' | 'creator';
  daoLabel?: string;
}): ProtocolProposalPayload {
  return buildDaoHubRosterProposalPayload({
    appId: opts.appId,
    accountId: opts.accountId,
    actionId: opts.kind === 'moderator' ? 'make-moderator' : 'make-creator',
    daoLabel: opts.daoLabel,
  });
}

export type HubPublishReviewKind =
  | 'approve'
  | 'decline'
  | 'block'
  | 'unblock';

export function buildDaoHubPublishReviewProposalPayload(opts: {
  appId: string;
  accountId: string;
  kind: HubPublishReviewKind;
  daoLabel?: string;
}): ProtocolProposalPayload {
  const appId = assertHubAppId(opts.appId);
  const accountId = opts.accountId.trim().toLowerCase();
  if (!accountId) throw new Error('Choose an account.');
  const label = opts.daoLabel?.trim() || 'DAO';
  const byKind: Record<
    HubPublishReviewKind,
    { type: string; description: string }
  > = {
    approve: {
      type: 'add_approved_creator',
      description: `Approve ${accountId} to publish on hub ${appId} (${label}).`,
    },
    decline: {
      type: 'decline_publish_request',
      description: `Decline publish request from ${accountId} on hub ${appId} (${label}).`,
    },
    block: {
      type: 'block_publish_requester',
      description: `Block ${accountId} from requesting publish on hub ${appId} (${label}).`,
    },
    unblock: {
      type: 'unblock_publish_requester',
      description: `Unblock ${accountId} on hub ${appId} (${label}).`,
    },
  };
  const mapped = byKind[opts.kind];
  return buildDaoHubScarcesExecutePayload({
    description: mapped.description,
    action: {
      type: mapped.type,
      app_id: appId,
      account_id: accountId,
    },
  });
}
