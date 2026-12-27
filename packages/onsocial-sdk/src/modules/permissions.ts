// ---------------------------------------------------------------------------
// OnSocial SDK — permissions module (account + key permissions)
// ---------------------------------------------------------------------------

import type { HttpClient } from '../internal/http.js';
import { resolveContractId } from '../internal/contracts.js';
import type { GrantView, PermissionLevel, RelayResponse } from '../types.js';
import {
  signAndRelay,
  type SessionGetter,
  type BroadcastGetter,
} from '../internal/session-bridge.js';
import {
  buildPathPermissionGrantChanges,
  buildSetKeyPermissionAction,
  buildSetPermissionAction,
} from '../advanced/actions.js';
import { NeedsWalletConfirmationError } from '../advanced/session.js';

/**
 * Named permission level constants (matches the contract's
 * `permissions/kv/types.rs`):
 *
 * - `NONE` (0) — revokes any prior grant.
 * - `WRITE` (1) — read + write (a.k.a. "post" or basic content).
 * - `MODERATE` (2) — write + remove others' content.
 * - `MANAGE` (3) — moderate + delegate lower levels (cannot delegate MANAGE).
 * - `CREATE` (4) — create-only writes. Not valid on `groups/` paths.
 *
 * Use these instead of magic numbers:
 *
 * ```ts
 * import { PERMISSION } from '@onsocial/sdk';
 * await os.permissions.grant(bob, 'profile/', PERMISSION.WRITE);
 * ```
 */
export const PERMISSION = {
  NONE: 0,
  WRITE: 1,
  MODERATE: 2,
  MANAGE: 3,
  CREATE: 4,
} as const satisfies Record<string, PermissionLevel>;

export type PermissionName = keyof typeof PERMISSION;

/**
 * Permissions — read and manage account-level and key-level permissions.
 *
 * ```ts
 * const canWrite = await os.permissions.has('alice.near', 'bob.near', 'post', 2);
 * const level = await os.permissions.get('alice.near', 'bob.near', 'post');
 * const isAdmin = await os.permissions.hasGroupAdmin('dao', 'alice.near');
 * ```
 */
export class PermissionsModule {
  private _coreContract: string;

  constructor(
    private _http: HttpClient,
    private _getSession: SessionGetter,
    private _getBroadcast?: BroadcastGetter
  ) {
    this._coreContract = resolveContractId(_http.network, 'core');
  }

  /**
   * Privileged actions (`set_permission`, `set_key_permission`) are routed
   * through the contract's `execute_admin` entrypoint. Session FunctionCall
   * keys are scoped to `execute` only, so these calls require an explicit
   * wallet-paid broadcast target; session-relayed admin grants will be
   * rejected by the user's access key. Governance actions (proposals, votes)
   * keep the regular `execute` path.
   */
  private execute(action: Record<string, unknown>): Promise<RelayResponse> {
    const type = String(action.type ?? '');
    const isAdmin = type === 'set_permission' || type === 'set_key_permission';
    const broadcast = this._getBroadcast?.();
    if (
      isAdmin &&
      (typeof broadcast !== 'object' || broadcast.kind !== 'wallet')
    ) {
      // Admin actions hit `execute_admin`, which the contract gates with
      // `requires_full_access()`. A session FunctionCall key (scoped to
      // `methodNames: ['execute']`) literally cannot sign this — the NEAR
      // runtime rejects it before the contract ever sees it. Surface the
      // wallet requirement instead of attempting a doomed relay.
      throw new NeedsWalletConfirmationError(
        `permissions.${type} requires a wallet-signed transaction (execute_admin / FullAccess key). ` +
          `Configure OnSocial with { defaultBroadcast: { kind: 'wallet', signer } } or pass an explicit ` +
          `wallet broadcast target.`,
        'wrong_method'
      );
    }
    return signAndRelay(
      this._http,
      this._getSession(),
      action,
      this._coreContract,
      `permissions.${type || 'unknown'}`,
      {
        wait: true,
        ...(isAdmin && { methodName: 'execute_admin' }),
        ...(broadcast !== undefined && { broadcast }),
      }
    );
  }

  // ── Write methods ─────────────────────────────────────────────────────

  /**
   * Grant a path-scoped permission directly via `set_permission`.
   *
   * **Member-driven groups:** When `path` targets `groups/{id}/...` and the
   * group has `member_driven: true`, use `grantOrPropose()` so the SDK files
   * a governance proposal instead. Direct grants use `execute_admin`, so they
   * require an explicit wallet broadcast target.
   *
   * Use `os.groups.isMemberDriven(groupId)` to detect which mode applies.
   *
   * @param expiresAt Unix milliseconds. A positive value is written on-chain
   * as nanoseconds. Omit it to leave `expires_at` off the action. `0` is
   * written unchanged as the no-expiry sentinel.
   * @param byteCap Optional byte quota. Serialized as a decimal u64 string.
   * Omit to leave `byte_cap` off the action so a re-grant clears a stale quota.
   */
  async grant(
    grantee: string,
    path: string,
    level: PermissionLevel,
    expiresAt?: number,
    byteCap?: string | number
  ): Promise<RelayResponse> {
    return this.execute(
      buildSetPermissionAction({
        grantee,
        path,
        level,
        ...(expiresAt !== undefined && { expiresAtMs: expiresAt }),
        ...(byteCap !== undefined && { byteCap }),
      })
    );
  }

  /**
   * @param expiresAt Unix milliseconds. A positive value is written on-chain
   * as nanoseconds. Omit it to leave `expires_at` off the action. `0` is
   * written unchanged as the no-expiry sentinel.
   * @param byteCap Optional byte quota. Serialized as a decimal u64 string.
   * Omit to leave `byte_cap` off the action so a re-grant clears a stale quota.
   */
  async grantKey(
    publicKey: string,
    path: string,
    level: PermissionLevel,
    expiresAt?: number,
    byteCap?: string | number
  ): Promise<RelayResponse> {
    return this.execute(
      buildSetKeyPermissionAction({
        publicKey,
        path,
        level,
        ...(expiresAt !== undefined && { expiresAtMs: expiresAt }),
        ...(byteCap !== undefined && { byteCap }),
      })
    );
  }

  /**
   * Revoke a previously granted account permission. Equivalent to calling
   * `grant(grantee, path, 0)` but reads more clearly at call sites.
   */
  revoke(grantee: string, path: string): Promise<RelayResponse> {
    return this.grant(grantee, path, 0);
  }

  /**
   * Revoke a previously granted key permission. Equivalent to calling
   * `grantKey(publicKey, path, 0)` but reads more clearly at call sites.
   */
  revokeKey(publicKey: string, path: string): Promise<RelayResponse> {
    return this.grantKey(publicKey, path, 0);
  }

  /**
   * Smart router for `groups/{id}/...` paths: detects whether the group is
   * member-driven and either calls `grant()` directly or files a governance
   * proposal via `path_permission_grant`.
   *
   * For non-group paths, behaves exactly like `grant()`.
   *
   * Set `level: 0` (or use `revokeOrPropose`) to revoke.
   *
   * `expiresAt` is Unix milliseconds. On a direct grant it is forwarded to
   * `grant()`. On a member-driven `path_permission_grant` a positive value is
   * written as `expires_at`, nanoseconds in a decimal string. Omit it, or
   * pass `0`, for a grant that does not expire. A negative, `NaN`, or
   * non-finite value throws the same `Error` as `buildSetPermissionAction`.
   * `level: 0` files `path_permission_revoke` and ignores `expiresAt`.
   *
   * ```ts
   * await os.permissions.grantOrPropose(bob, `groups/${id}/content/`, 1, {
   *   reason: 'New content moderator',
   * });
   * ```
   */
  async grantOrPropose(
    grantee: string,
    path: string,
    level: PermissionLevel,
    opts: { reason?: string; expiresAt?: number } = {}
  ): Promise<RelayResponse> {
    if (isGroupGrantPath(path) && level === PERMISSION.CREATE) {
      throw new Error('CREATE_ONLY is not supported on groups/ paths');
    }
    const groupId = extractGroupId(path);
    if (!groupId) {
      return this.grant(grantee, path, level, opts.expiresAt);
    }

    const memberDriven = await this._isGroupMemberDriven(groupId);
    if (!memberDriven) {
      return this.grant(grantee, path, level, opts.expiresAt);
    }

    if (level === 0) {
      return this.execute({
        type: 'create_proposal',
        group_id: groupId,
        proposal_type: 'path_permission_revoke',
        changes: {
          target_user: grantee,
          path,
          reason: opts.reason ?? 'Revoke path permission',
        },
      });
    }

    return this.execute({
      type: 'create_proposal',
      group_id: groupId,
      proposal_type: 'path_permission_grant',
      changes: buildPathPermissionGrantChanges({
        targetUser: grantee,
        path,
        level,
        reason: opts.reason ?? 'Grant path permission',
        expiresAt: opts.expiresAt,
      }),
    });
  }

  /** Companion to `grantOrPropose` for revocations. */
  revokeOrPropose(
    grantee: string,
    path: string,
    opts: { reason?: string } = {}
  ): Promise<RelayResponse> {
    return this.grantOrPropose(grantee, path, 0, opts);
  }

  private async _isGroupMemberDriven(groupId: string): Promise<boolean> {
    const p = new URLSearchParams({ groupId });
    const cfg = await this._http.get<Record<string, unknown> | null>(
      `/data/group-config?${p}`
    );
    return Boolean(cfg && (cfg as { member_driven?: unknown }).member_driven);
  }

  // ── View reads ────────────────────────────────────────────────────────

  async has(
    owner: string,
    grantee: string,
    path: string,
    level: PermissionLevel
  ): Promise<boolean> {
    const p = new URLSearchParams({
      owner,
      grantee,
      path,
      level: String(level),
    });
    return this._http.get<boolean>(`/data/has-permission?${p}`);
  }

  async get(owner: string, grantee: string, path: string): Promise<number> {
    const p = new URLSearchParams({ owner, grantee, path });
    return this._http.get<number>(`/data/permissions?${p}`);
  }

  async getKeyPermissions(
    owner: string,
    publicKey: string,
    path: string
  ): Promise<number> {
    const p = new URLSearchParams({ owner, publicKey, path });
    return this._http.get<number>(`/data/key-permissions?${p}`);
  }

  async hasKeyPermission(
    owner: string,
    publicKey: string,
    path: string,
    level: PermissionLevel
  ): Promise<boolean> {
    const p = new URLSearchParams({
      owner,
      publicKey,
      path,
      level: String(level),
    });
    return this._http.get<boolean>(`/data/has-key-permission?${p}`);
  }

  async hasGroupAdmin(groupId: string, userId: string): Promise<boolean> {
    const p = new URLSearchParams({ groupId, userId });
    return this._http.get<boolean>(`/data/has-group-admin?${p}`);
  }

  async hasGroupModerate(groupId: string, userId: string): Promise<boolean> {
    const p = new URLSearchParams({ groupId, userId });
    return this._http.get<boolean>(`/data/has-group-moderate?${p}`);
  }

  /**
   * Live grants for `owner`. `GrantView.key` is the exact `fromKey` cursor
   * for the next page.
   */
  async listGrants(
    owner: string,
    opts: { fromKey?: string; limit?: number } = {}
  ): Promise<GrantView[]> {
    const p = new URLSearchParams({ owner });
    if (opts.fromKey) p.set('fromKey', opts.fromKey);
    if (opts.limit !== undefined) p.set('limit', String(opts.limit));
    return this._http.get<GrantView[]>(`/data/grants?${p}`);
  }
}

/**
 * Extracts the `{id}` from a path that begins with `groups/{id}/...`.
 * Returns `null` for non-group paths.
 */
function extractGroupId(path: string): string | null {
  const match = /^groups\/([^/]+)\//.exec(path);
  return match ? match[1] : null;
}

function isGroupGrantPath(path: string): boolean {
  return /^groups\//.test(path) || /^[^/]+\/groups\//.test(path);
}
