// ---------------------------------------------------------------------------
// OnSocial SDK — groups module (lifecycle, membership, governance)
// ---------------------------------------------------------------------------

import type { HttpClient } from '../internal/http.js';
import { resolveContractId } from '../internal/contracts.js';
import {
  composeAndSign,
  signAndRelay,
  type SessionGetter,
  type BroadcastGetter,
} from '../internal/session-bridge.js';
import type { GroupConfigV1 } from '../schema/v1.js';
import type {
  CustomProposalInput,
  GroupMemberData,
  GroupPostRef,
  GroupStats,
  JoinRequest,
  ListProposalsOptions,
  PermissionLevel,
  PostData,
  Proposal,
  ProposalCreateOptions,
  ProposalTally,
  RelayResponse,
  Vote,
  TransferOwnershipProposalOptions,
} from '../types.js';
import { buildPathPermissionGrantChanges } from '../advanced/actions.js';
import {
  buildGroupSponsorDefaultSetProposal,
  buildGroupSponsorQuotaSetProposal,
} from '../builders/storage-offer.js';
import {
  buildGroupPostSetData,
  buildGroupPostPath,
  buildGroupQuoteSetData,
  buildGroupRepostSetData,
  buildGroupReplySetData,
} from './social.js';

/**
 * Groups — lifecycle, membership, governance, and group content.
 *
 * ```ts
 * // Create a group
 * await os.groups.create('dao', { owner: 'alice.near', member_driven: true });
 *
 * // Manage members
 * await os.groups.join('dao');
 * await os.groups.addMember('dao', 'bob.near');
 *
 * // Governance
 * await os.groups.propose('dao', 'CustomProposal', {
 *   title: 'Upgrade logo',
 *   description: 'New branding',
 *   custom_data: {},
 * });
 * await os.groups.vote('dao', proposalId, true);
 *
 * // Read group state
 * const config = await os.groups.getConfig('dao');
 * const stats = await os.groups.getStats('dao');
 * const isMember = await os.groups.isMember('dao', 'bob.near');
 * ```
 *
 * @throws {SessionRequiredError} On writes when no session is attached and broadcast is not `'wallet'`.
 * @throws {RelayExecutionError} If the relayed transaction reverts on chain.
 */
export class GroupsModule {
  private _coreContract: string;
  private _resolveMedia: (post: PostData) => Promise<PostData>;

  constructor(
    private _http: HttpClient,
    private _getSession: SessionGetter,
    resolveMedia?: (post: PostData) => Promise<PostData>,
    private _getBroadcast?: BroadcastGetter
  ) {
    this._coreContract = resolveContractId(_http.network, 'core');
    this._resolveMedia = resolveMedia ?? ((p) => Promise.resolve(p));
  }

  private _signerAccountId(): string | undefined {
    const id = this._getSession()?.accountId;
    return typeof id === 'string' && id.length > 0 ? id : undefined;
  }

  private execute(
    action: Record<string, unknown>,
    methodLabel?: string
  ): Promise<RelayResponse> {
    const broadcast = this._getBroadcast?.();
    return signAndRelay(
      this._http,
      this._getSession(),
      action,
      this._coreContract,
      methodLabel ?? `groups.${String(action.type ?? 'unknown')}`,
      {
        wait: true,
        ...(broadcast !== undefined ? { broadcast } : {}),
      }
    );
  }

  private _broadcastOpts():
    | { broadcast: ReturnType<BroadcastGetter> }
    | undefined {
    const b = this._getBroadcast?.();
    return b !== undefined ? { broadcast: b } : undefined;
  }

  private normalizeConfig(config: GroupConfigV1): Record<string, unknown> {
    const { isPrivate, memberDriven, ...rest } = config;
    return {
      ...rest,
      is_private: isPrivate,
      ...(memberDriven !== undefined && { member_driven: memberDriven }),
    };
  }

  // ── Lifecycle ───────────────────────────────────────────────────────────

  async create(groupId: string, config: GroupConfigV1): Promise<RelayResponse> {
    return this.execute({
      type: 'create_group',
      group_id: groupId,
      config: this.normalizeConfig(config),
    });
  }

  async join(groupId: string): Promise<RelayResponse> {
    return this.execute({ type: 'join_group', group_id: groupId });
  }

  async leave(groupId: string): Promise<RelayResponse> {
    return this.execute({ type: 'leave_group', group_id: groupId });
  }

  // ── Member management ─────────────────────────────────────────────────

  async addMember(groupId: string, memberId: string): Promise<RelayResponse> {
    return this.execute({
      type: 'add_group_member',
      group_id: groupId,
      member_id: memberId,
    });
  }

  async removeMember(
    groupId: string,
    memberId: string
  ): Promise<RelayResponse> {
    return this.execute({
      type: 'remove_group_member',
      group_id: groupId,
      member_id: memberId,
    });
  }

  async approveJoin(
    groupId: string,
    requesterId: string
  ): Promise<RelayResponse> {
    return this.execute({
      type: 'approve_join_request',
      group_id: groupId,
      requester_id: requesterId,
    });
  }

  async rejectJoin(
    groupId: string,
    requesterId: string,
    reason?: string
  ): Promise<RelayResponse> {
    return this.execute({
      type: 'reject_join_request',
      group_id: groupId,
      requester_id: requesterId,
      ...(reason !== undefined && { reason }),
    });
  }

  async cancelJoin(groupId: string): Promise<RelayResponse> {
    return this.execute({ type: 'cancel_join_request', group_id: groupId });
  }

  async blacklist(groupId: string, memberId: string): Promise<RelayResponse> {
    return this.execute({
      type: 'blacklist_group_member',
      group_id: groupId,
      member_id: memberId,
    });
  }

  async unblacklist(groupId: string, memberId: string): Promise<RelayResponse> {
    return this.execute({
      type: 'unblacklist_group_member',
      group_id: groupId,
      member_id: memberId,
    });
  }

  async transferOwnership(
    groupId: string,
    newOwner: string,
    removeOldOwner?: boolean
  ): Promise<RelayResponse> {
    return this.execute({
      type: 'transfer_group_ownership',
      group_id: groupId,
      new_owner: newOwner,
      ...(removeOldOwner !== undefined && {
        remove_old_owner: removeOldOwner,
      }),
    });
  }

  async setPrivacy(
    groupId: string,
    isPrivate: boolean
  ): Promise<RelayResponse> {
    return this.execute({
      type: 'set_group_privacy',
      group_id: groupId,
      is_private: isPrivate,
    });
  }

  /**
   * Update group metadata directly (owner-led guilds only).
   * Member-driven guilds must use {@link proposeMetadataUpdate}.
   */
  async updateMetadata(
    groupId: string,
    changes: Record<string, unknown>
  ): Promise<RelayResponse> {
    return this.execute({
      type: 'update_group_metadata',
      group_id: groupId,
      changes,
    });
  }

  // ── Group content ─────────────────────────────────────────────────────

  async post(
    groupId: string,
    post: PostData,
    postId?: string
  ): Promise<RelayResponse> {
    const id = postId ?? Date.now().toString();
    const resolved = await this._resolveMedia(post);
    const data = buildGroupPostSetData(
      groupId,
      resolved,
      id,
      undefined,
      this._signerAccountId()
    );
    const entries = Object.entries(data);
    const [path, value] = entries[0];
    return composeAndSign(
      this._http,
      this._getSession(),
      'set',
      {
        path,
        value: JSON.stringify(value),
        targetAccount: this._coreContract,
      },
      'groups.post',
      this._broadcastOpts()
    );
  }

  async reply(
    groupId: string,
    parentPath: string,
    post: PostData,
    replyId?: string
  ): Promise<RelayResponse> {
    const id = replyId ?? Date.now().toString();
    const resolved = await this._resolveMedia(post);
    const data = buildGroupReplySetData(
      groupId,
      parentPath,
      resolved,
      id,
      undefined,
      this._signerAccountId()
    );
    const [path, value] = Object.entries(data)[0];
    return composeAndSign(
      this._http,
      this._getSession(),
      'set',
      {
        path,
        value: JSON.stringify(value),
        targetAccount: this._coreContract,
      },
      'groups.reply',
      this._broadcastOpts()
    );
  }

  async replyToPost(
    groupId: string,
    parent: GroupPostRef,
    post: PostData,
    replyId?: string
  ): Promise<RelayResponse> {
    return this.reply(groupId, buildGroupPostPath(parent), post, replyId);
  }

  async quote(
    groupId: string,
    refPath: string,
    post: PostData,
    quoteId?: string
  ): Promise<RelayResponse> {
    const id = quoteId ?? Date.now().toString();
    const resolved = await this._resolveMedia(post);
    const data = buildGroupQuoteSetData(
      groupId,
      refPath,
      resolved,
      id,
      undefined,
      this._signerAccountId()
    );
    const [path, value] = Object.entries(data)[0];
    return composeAndSign(
      this._http,
      this._getSession(),
      'set',
      {
        path,
        value: JSON.stringify(value),
        targetAccount: this._coreContract,
      },
      'groups.quote',
      this._broadcastOpts()
    );
  }

  async quotePost(
    groupId: string,
    ref: GroupPostRef,
    post: PostData,
    quoteId?: string
  ): Promise<RelayResponse> {
    return this.quote(groupId, buildGroupPostPath(ref), post, quoteId);
  }

  async repost(
    groupId: string,
    refPath: string,
    post: PostData = { text: '' },
    repostId?: string
  ): Promise<RelayResponse> {
    const id = repostId ?? Date.now().toString();
    const resolved = await this._resolveMedia(post);
    const data = buildGroupRepostSetData(
      groupId,
      refPath,
      resolved,
      id,
      undefined,
      this._signerAccountId()
    );
    const [path, value] = Object.entries(data)[0];
    return composeAndSign(
      this._http,
      this._getSession(),
      'set',
      {
        path,
        value: JSON.stringify(value),
        targetAccount: this._coreContract,
      },
      'groups.repost',
      this._broadcastOpts()
    );
  }

  async repostPost(
    groupId: string,
    ref: GroupPostRef,
    post: PostData = { text: '' },
    repostId?: string
  ): Promise<RelayResponse> {
    return this.repost(groupId, buildGroupPostPath(ref), post, repostId);
  }

  // ── Governance ────────────────────────────────────────────────────────

  async propose(
    groupId: string,
    proposalType: string,
    changes: Record<string, unknown>,
    opts?: ProposalCreateOptions
  ): Promise<RelayResponse> {
    return this.execute({
      type: 'create_proposal',
      group_id: groupId,
      proposal_type: proposalType,
      changes,
      ...(opts?.autoVote !== undefined && { auto_vote: opts.autoVote }),
      ...(opts?.description !== undefined && {
        description: opts.description,
      }),
    });
  }

  async proposeInviteMember(
    groupId: string,
    targetUser: string,
    opts?: ProposalCreateOptions & { message?: string }
  ): Promise<RelayResponse> {
    return this.propose(
      groupId,
      'member_invite',
      {
        target_user: targetUser,
        ...(opts?.message !== undefined && { message: opts.message }),
      },
      opts
    );
  }

  async proposeGroupSponsorQuotaSet(
    groupId: string,
    targetId: string,
    args: {
      enabled: boolean;
      dailyRefillBytes: number;
      allowanceMaxBytes: number;
    },
    opts?: ProposalCreateOptions
  ): Promise<RelayResponse> {
    return this.propose(
      groupId,
      'group_update',
      buildGroupSponsorQuotaSetProposal(targetId, args),
      opts
    );
  }

  async proposeGroupSponsorDefaultSet(
    groupId: string,
    args: {
      enabled: boolean;
      dailyRefillBytes: number;
      allowanceMaxBytes: number;
    },
    opts?: ProposalCreateOptions
  ): Promise<RelayResponse> {
    return this.propose(
      groupId,
      'group_update',
      buildGroupSponsorDefaultSetProposal(args),
      opts
    );
  }

  async proposeRemoveMember(
    groupId: string,
    targetUser: string,
    opts?: ProposalCreateOptions & { reason?: string }
  ): Promise<RelayResponse> {
    return this.propose(
      groupId,
      'group_update',
      {
        update_type: 'remove_member',
        target_user: targetUser,
        ...(opts?.reason !== undefined && { reason: opts.reason }),
      },
      opts
    );
  }

  async proposeTransferOwnership(
    groupId: string,
    newOwner: string,
    opts?: TransferOwnershipProposalOptions & { reason?: string }
  ): Promise<RelayResponse> {
    return this.propose(
      groupId,
      'group_update',
      {
        update_type: 'transfer_ownership',
        new_owner: newOwner,
        ...(opts?.removeOldOwner !== undefined && {
          remove_old_owner: opts.removeOldOwner,
        }),
        ...(opts?.reason !== undefined && { reason: opts.reason }),
      },
      opts
    );
  }

  async proposeCustom(
    groupId: string,
    proposal: CustomProposalInput,
    opts?: ProposalCreateOptions
  ): Promise<RelayResponse> {
    return this.propose(
      groupId,
      'custom_proposal',
      {
        title: proposal.title,
        ...(proposal.description !== undefined && {
          description: proposal.description,
        }),
        ...(proposal.customData !== undefined && {
          custom_data: proposal.customData,
        }),
      },
      opts
    );
  }

  /**
   * Propose granting a path-scoped permission to a target user via group
   * governance.
   *
   * Use this for **member-driven groups** (where `member_driven: true`),
   * because direct calls to `os.permissions.grant()` are rejected by the
   * contract for `groups/{id}/...` paths in such groups — only proposals
   * approved by members can mutate group permissions.
   *
   * For non-member-driven groups (the default), prefer the direct
   * `os.permissions.grant()` API for lower latency.
   *
   * @param args.expiresAt Unix milliseconds. A positive value is written as
   * `expires_at`, nanoseconds in a decimal string. Omit it, or pass `0`, for
   * a grant that does not expire. A negative, `NaN`, or non-finite value throws.
   * @see {@link isMemberDriven} to detect which mode applies.
   */
  async proposePermissionGrant(
    groupId: string,
    args: {
      targetUser: string;
      path: string;
      level: PermissionLevel;
      reason: string;
      expiresAt?: number;
    },
    opts?: ProposalCreateOptions
  ): Promise<RelayResponse> {
    return this.propose(
      groupId,
      'path_permission_grant',
      {
        ...buildPathPermissionGrantChanges({
          targetUser: args.targetUser,
          path: args.path,
          level: args.level,
          reason: args.reason,
          expiresAt: args.expiresAt,
        }),
      },
      opts
    );
  }

  /**
   * Propose revoking a path-scoped permission from a target user via group
   * governance. Companion to {@link proposePermissionGrant}.
   */
  async proposePermissionRevoke(
    groupId: string,
    args: { targetUser: string; path: string; reason: string },
    opts?: ProposalCreateOptions
  ): Promise<RelayResponse> {
    return this.propose(
      groupId,
      'path_permission_revoke',
      {
        target_user: args.targetUser,
        path: args.path,
        reason: args.reason,
      },
      opts
    );
  }

  /**
   * Propose changing a member's group-level permission level (e.g. promote a
   * member to moderator/admin or demote them). Resolves to a
   * `permission_change` proposal — distinct from path-scoped grants.
   */
  async proposePermissionChange(
    groupId: string,
    args: {
      targetUser: string;
      level: PermissionLevel;
      reason?: string;
    },
    opts?: ProposalCreateOptions
  ): Promise<RelayResponse> {
    return this.propose(
      groupId,
      'permission_change',
      {
        target_user: args.targetUser,
        level: args.level,
        ...(args.reason !== undefined && { reason: args.reason }),
      },
      opts
    );
  }

  /**
   * Propose recording a join request as a vote-driven proposal. Normally
   * `join()` auto-creates this in member-driven groups; this helper is for
   * cases where a third party files the request on behalf of a user.
   */
  async proposeJoinRequest(
    groupId: string,
    requester: string,
    opts?: ProposalCreateOptions & { message?: string }
  ): Promise<RelayResponse> {
    return this.propose(
      groupId,
      'join_request',
      {
        requester,
        ...(opts?.message !== undefined && { message: opts.message }),
      },
      opts
    );
  }

  /**
   * Propose banning a member from the group. Resolves to a
   * `group_update` proposal with `update_type: "ban"`.
   */
  async proposeBan(
    groupId: string,
    targetUser: string,
    opts?: ProposalCreateOptions & { reason?: string }
  ): Promise<RelayResponse> {
    return this.propose(
      groupId,
      'group_update',
      {
        update_type: 'ban',
        target_user: targetUser,
        ...(opts?.reason !== undefined && { reason: opts.reason }),
      },
      opts
    );
  }

  /**
   * Propose unbanning a previously-banned member. Resolves to a
   * `group_update` proposal with `update_type: "unban"`.
   */
  async proposeUnban(
    groupId: string,
    targetUser: string,
    opts?: ProposalCreateOptions & { reason?: string }
  ): Promise<RelayResponse> {
    return this.propose(
      groupId,
      'group_update',
      {
        update_type: 'unban',
        target_user: targetUser,
        ...(opts?.reason !== undefined && { reason: opts.reason }),
      },
      opts
    );
  }

  /**
   * Propose updating group metadata (name, banner, description, ...).
   * Resolves to a `group_update` proposal with `update_type: "metadata"`.
   */
  async proposeMetadataUpdate(
    groupId: string,
    metadata: Record<string, unknown>,
    opts?: ProposalCreateOptions & { reason?: string }
  ): Promise<RelayResponse> {
    return this.propose(
      groupId,
      'group_update',
      {
        update_type: 'metadata',
        changes: metadata,
        ...(opts?.reason !== undefined && { reason: opts.reason }),
      },
      opts
    );
  }

  /**
   * Propose changing the group's voting config — quorum, majority threshold,
   * and/or voting period. Self-referential: the proposal is itself
   * evaluated under the *current* config. All fields optional; only those
   * provided are changed.
   */
  async proposeVotingConfigChange(
    groupId: string,
    changes: {
      participationQuorumBps?: number;
      majorityThresholdBps?: number;
      votingPeriod?: string | number;
    },
    opts?: ProposalCreateOptions & { reason?: string }
  ): Promise<RelayResponse> {
    const payload: Record<string, unknown> = {};
    if (changes.participationQuorumBps !== undefined)
      payload.participation_quorum_bps = changes.participationQuorumBps;
    if (changes.majorityThresholdBps !== undefined)
      payload.majority_threshold_bps = changes.majorityThresholdBps;
    if (changes.votingPeriod !== undefined)
      payload.voting_period = String(changes.votingPeriod);
    if (opts?.reason !== undefined) payload.reason = opts.reason;
    return this.propose(groupId, 'voting_config_change', payload, opts);
  }

  /**
   * Returns true when the group's config has `member_driven: true`. In that
   * mode, all permission mutations on `groups/{id}/...` paths must go through
   * proposals (see {@link proposePermissionGrant} /
   * {@link proposePermissionRevoke}).
   */
  async isMemberDriven(groupId: string): Promise<boolean> {
    const config = await this.getConfig(groupId);
    return Boolean(
      config && (config as { member_driven?: unknown }).member_driven
    );
  }

  async vote(
    groupId: string,
    proposalId: string,
    approve: boolean
  ): Promise<RelayResponse> {
    return this.execute({
      type: 'vote_on_proposal',
      group_id: groupId,
      proposal_id: proposalId,
      approve,
    });
  }

  async cancelProposal(
    groupId: string,
    proposalId: string
  ): Promise<RelayResponse> {
    return this.execute({
      type: 'cancel_proposal',
      group_id: groupId,
      proposal_id: proposalId,
    });
  }

  /** Permissionless: finalize an Active proposal whose voting period has elapsed. */
  async expireProposal(
    groupId: string,
    proposalId: string
  ): Promise<RelayResponse> {
    return this.execute({
      type: 'expire_proposal',
      group_id: groupId,
      proposal_id: proposalId,
    });
  }

  // ── View reads ────────────────────────────────────────────────────────

  async getConfig(groupId: string): Promise<Record<string, unknown> | null> {
    const p = new URLSearchParams({ groupId });
    return this._http.get(`/data/group-config?${p}`);
  }

  async getMember(
    groupId: string,
    memberId: string
  ): Promise<GroupMemberData | null> {
    const p = new URLSearchParams({ groupId, memberId });
    return this._http.get(`/data/group-member?${p}`);
  }

  async isMember(groupId: string, memberId: string): Promise<boolean> {
    const p = new URLSearchParams({ groupId, memberId });
    return this._http.get<boolean>(`/data/group-is-member?${p}`);
  }

  async isOwner(groupId: string, userId: string): Promise<boolean> {
    const p = new URLSearchParams({ groupId, userId });
    return this._http.get<boolean>(`/data/group-is-owner?${p}`);
  }

  async isBlacklisted(groupId: string, userId: string): Promise<boolean> {
    const p = new URLSearchParams({ groupId, userId });
    return this._http.get<boolean>(`/data/group-is-blacklisted?${p}`);
  }

  async getJoinRequest(
    groupId: string,
    requesterId: string
  ): Promise<JoinRequest | null> {
    const p = new URLSearchParams({ groupId, requesterId });
    return this._http.get(`/data/group-join-request?${p}`);
  }

  async getStats(groupId: string): Promise<GroupStats | null> {
    const p = new URLSearchParams({ groupId });
    return this._http.get(`/data/group-stats?${p}`);
  }

  // ── Governance views ──────────────────────────────────────────────────

  async getProposal(
    groupId: string,
    proposalId: string
  ): Promise<Proposal | null> {
    const p = new URLSearchParams({ groupId, proposalId });
    return this._http.get(`/data/proposal?${p}`);
  }

  async getProposalTally(
    groupId: string,
    proposalId: string
  ): Promise<ProposalTally | null> {
    const p = new URLSearchParams({ groupId, proposalId });
    return this._http.get(`/data/proposal-tally?${p}`);
  }

  async getVote(
    groupId: string,
    proposalId: string,
    voter: string
  ): Promise<Vote | null> {
    const p = new URLSearchParams({ groupId, proposalId, voter });
    return this._http.get(`/data/vote?${p}`);
  }

  async getProposalBySequence(
    groupId: string,
    sequence: number
  ): Promise<Proposal | null> {
    const p = new URLSearchParams({
      groupId,
      sequence: String(sequence),
    });
    return this._http.get(`/data/proposal-by-sequence?${p}`);
  }

  async getProposalCount(groupId: string): Promise<number> {
    const p = new URLSearchParams({ groupId });
    return this._http.get<number>(`/data/proposal-count?${p}`);
  }

  async listProposals(
    groupId: string,
    opts?: ListProposalsOptions
  ): Promise<Proposal[]> {
    const p = new URLSearchParams({ groupId });
    if (opts?.fromSequence !== undefined)
      p.set('fromSequence', String(opts.fromSequence));
    if (opts?.limit !== undefined) p.set('limit', String(opts.limit));
    return this._http.get<Proposal[]>(`/data/proposals?${p}`);
  }

  // ── Permission helpers ─────────────────────────────────────────────────
  // Convenience wrappers — these belong on `os.groups` semantically; the
  // raw endpoints also remain on `os.permissions.hasGroupAdmin/Moderate`.

  /** True if `userId` has admin rights inside `groupId`. */
  async isAdmin(groupId: string, userId: string): Promise<boolean> {
    const p = new URLSearchParams({ groupId, userId });
    return this._http.get<boolean>(`/data/has-group-admin?${p}`);
  }

  /** True if `userId` may moderate content in `groupId`. */
  async canModerate(groupId: string, userId: string): Promise<boolean> {
    const p = new URLSearchParams({ groupId, userId });
    return this._http.get<boolean>(`/data/has-group-moderate?${p}`);
  }
}
