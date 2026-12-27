import type { GrantView, PermissionLevel } from '@onsocial/sdk';
import { PERMISSION } from '@onsocial/sdk';
import { accountIdsEqual } from '@/lib/account-match';
import { formatCompactBytes } from '@/lib/platform-storage-display';
import { isWalletUserCancellation } from '@/lib/wallet-errors';

export const GRANT_PAGE_LIMIT = 50;
export const GRANT_PAGE_GUARD = 40;

export const DELEGATE_POSTS_PATH = 'post/';

export const DELEGATE_ROLE_CREATE = PERMISSION.CREATE;
export const DELEGATE_ROLE_WRITE = PERMISSION.WRITE;

export const DELEGATE_STORAGE_PRESETS = [
  { id: '100kb', label: '100 KB', bytes: '100000' },
  { id: '1mb', label: '1 MB', bytes: '1000000' },
  { id: '10mb', label: '10 MB', bytes: '10000000' },
] as const;

export type DelegateScope = 'posts' | 'whole';
export type DelegateExpiryPreset = 'none' | '7d' | '30d';
export type DelegateRole = typeof DELEGATE_ROLE_CREATE | typeof DELEGATE_ROLE_WRITE;

export const DELEGATE_COPY = {
  empty: 'No delegates yet.',
  loadError: "Delegates didn't load.",
  loading: 'Loading delegates…',
  add: 'Add delegate',
  grantFailed: "That delegate didn't save.",
  revokeFailed: "That delegate didn't revoke.",
  walletCancelled: 'The wallet request was cancelled.',
  selfAccount: 'You cannot add yourself as a delegate.',
  accountMissing: 'That account was not found.',
  accountNeeded: 'Enter a full account.',
  network: 'Network error — try again in a moment.',
  wholeAccountNote:
    'Whole account covers all account data (profile, DMs, and posts), not just posts.',
  truncated: 'Some grants may be missing. This list stopped early.',
  otherGrantsRemain: 'Their other active grant(s) will remain active.',
} as const;

export type ListGrantsFn = (
  owner: string,
  opts: { fromKey?: string; limit?: number }
) => Promise<GrantView[]>;

export type OwnerGrantsPage = {
  grants: GrantView[];
  truncated: boolean;
};

/** Walk `listGrants` pages of 50 and stop on a short page or a stuck cursor. */
export async function listAllOwnerGrants(
  listGrants: ListGrantsFn,
  owner: string
): Promise<OwnerGrantsPage> {
  const out: GrantView[] = [];
  const seenCursors = new Set<string>();
  let fromKey: string | undefined;
  let truncated = false;

  for (let page = 0; page < GRANT_PAGE_GUARD; page += 1) {
    const rows = await listGrants(owner, {
      limit: GRANT_PAGE_LIMIT,
      ...(fromKey ? { fromKey } : {}),
    });
    if (!Array.isArray(rows) || rows.length === 0) {
      break;
    }
    out.push(...rows);
    if (rows.length < GRANT_PAGE_LIMIT) {
      break;
    }
    const lastKey = rows[rows.length - 1]?.key?.trim() ?? '';
    if (!lastKey || lastKey === fromKey || seenCursors.has(lastKey)) {
      break;
    }
    seenCursors.add(lastKey);
    fromKey = lastKey;
    if (page === GRANT_PAGE_GUARD - 1) {
      truncated = true;
    }
  }

  return { grants: out, truncated };
}

export function isGroupGrantPath(path: string, owner: string): boolean {
  const value = path.trim();
  if (!value) return false;
  if (value === 'groups' || value.startsWith('groups/')) return true;
  const ownerPrefix = `${owner.trim()}/groups`;
  return value === ownerPrefix || value.startsWith(`${ownerPrefix}/`);
}

/** Personal account grants only — hide key grants and group paths. */
export function isPersonalAccountGrant(
  grant: GrantView,
  owner: string
): boolean {
  const grantee = grant.grantee?.trim() ?? '';
  if (!grantee) return false;
  if (grant.public_key?.trim()) return false;
  return !isGroupGrantPath(grant.path ?? '', owner);
}

export function filterPersonalAccountGrants(
  grants: readonly GrantView[],
  owner: string
): GrantView[] {
  return grants.filter((grant) => isPersonalAccountGrant(grant, owner));
}

function stripOwnerPrefix(path: string, owner: string): string {
  const value = path.trim();
  const id = owner.trim();
  if (!id) return value;
  if (value === id || value === `${id}/`) return '';
  if (value.startsWith(`${id}/`)) return value.slice(id.length + 1);
  return value;
}

export function isPostsGrantPath(path: string, owner: string): boolean {
  const rest = stripOwnerPrefix(path, owner);
  return rest === 'post' || rest === 'post/';
}

export function isWholeAccountGrantPath(path: string, owner: string): boolean {
  const value = path.trim();
  const id = owner.trim();
  return value === '' || value === id || value === `${id}/`;
}

export function delegateScopeLabel(path: string, owner: string): string {
  if (isPostsGrantPath(path, owner)) return 'Posts';
  if (isWholeAccountGrantPath(path, owner)) return 'Whole account';
  const rest = stripOwnerPrefix(path, owner).replace(/\/+$/, '');
  if (!rest) return 'Whole account';
  return rest.replace(/\//g, ' · ');
}

export function delegateRoleLabel(
  level: PermissionLevel | number,
  path?: string,
  owner?: string
): string {
  const whole =
    path != null && owner != null && isWholeAccountGrantPath(path, owner);
  if (level === PERMISSION.CREATE) {
    return whole ? 'Can add anywhere' : 'Can add new posts';
  }
  if (level === PERMISSION.WRITE) {
    return whole ? 'Can add, edit, and delete' : 'Can add and edit';
  }
  if (level === PERMISSION.MODERATE) return 'Can moderate';
  if (level === PERMISSION.MANAGE) return 'Can manage';
  return `Permission ${level}`;
}

export function delegateFormRoleLabel(
  role: DelegateRole,
  scope: DelegateScope
): string {
  if (scope === 'whole') {
    return role === DELEGATE_ROLE_WRITE
      ? 'Can add, edit, and delete'
      : 'Can add anywhere';
  }
  return role === DELEGATE_ROLE_WRITE ? 'Can add and edit' : 'Can add new posts';
}

export function delegateRevokeTargetLabel(path: string, owner: string): string {
  if (isPostsGrantPath(path, owner)) return 'Posts (post/)';
  if (isWholeAccountGrantPath(path, owner)) {
    return `Whole account (${owner.trim()})`;
  }
  const scope = delegateScopeLabel(path, owner);
  const listed = path.trim() || owner.trim();
  return `${scope} (${listed})`;
}

export function delegateHasOtherActiveGrants(
  grants: readonly GrantView[],
  grant: GrantView
): boolean {
  const grantee = grant.grantee?.trim() ?? '';
  if (!grantee) return false;
  return grants.some(
    (row) => row.key !== grant.key && (row.grantee?.trim() ?? '') === grantee
  );
}

export function delegateRevokeConfirmBody(
  grant: GrantView,
  owner: string,
  grants: readonly GrantView[]
): string {
  const grantee = grant.grantee?.trim() || 'This delegate';
  const target = delegateRevokeTargetLabel(grant.path, owner);
  const lead = `This removes ${target} for ${grantee}.`;
  if (!delegateHasOtherActiveGrants(grants, grant)) return lead;
  return `${lead} ${DELEGATE_COPY.otherGrantsRemain}`;
}

export function formatGrantExpiry(
  expiresAt: string | null | undefined,
  nowMs = Date.now()
): string {
  const raw = expiresAt?.trim() ?? '';
  if (!raw || raw === '0') return 'No expiry';
  try {
    const ns = BigInt(raw);
    if (ns <= 0n) return 'No expiry';
    const ms = Number(ns / 1_000_000n);
    if (!Number.isFinite(ms) || ms <= 0) return 'No expiry';
    const date = new Date(ms);
    if (Number.isNaN(date.getTime())) return 'No expiry';
    void nowMs;
    return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(
      date
    );
  } catch {
    return 'No expiry';
  }
}

function parseDecimalBytes(value: string | null | undefined): number | null {
  const raw = value?.trim() ?? '';
  if (!raw || !/^\d+$/.test(raw)) return null;
  try {
    const n = BigInt(raw);
    if (n < 0n) return null;
    if (n > BigInt(Number.MAX_SAFE_INTEGER)) return Number.MAX_SAFE_INTEGER;
    return Number(n);
  } catch {
    return null;
  }
}

/** Usage line only when `byte_cap` is set and non-zero. */
export function formatGrantStorageUsage(
  byteCap: string | null | undefined,
  bytesUsed: string | null | undefined
): string | null {
  const cap = parseDecimalBytes(byteCap);
  if (cap == null || cap <= 0) return null;
  const used = parseDecimalBytes(bytesUsed) ?? 0;
  return `${formatCompactBytes(used)} of ${formatCompactBytes(cap)}`;
}

export function delegateRowDescription(
  grant: GrantView,
  owner: string
): string {
  const parts = [
    delegateScopeLabel(grant.path, owner),
    delegateRoleLabel(grant.level, grant.path, owner),
    formatGrantExpiry(grant.expires_at),
  ];
  const usage = formatGrantStorageUsage(grant.byte_cap, grant.bytes_used);
  if (usage) parts.push(usage);
  return parts.join(' · ');
}

/**
 * Whole-account grants use the owner id. Core `set_permission` rejects an
 * empty path; `owner` and `owner/` both normalize to the account root.
 */
export function delegateGrantPath(scope: DelegateScope, owner: string): string {
  return scope === 'whole' ? owner.trim() : DELEGATE_POSTS_PATH;
}

export function delegateExpiryMs(
  preset: DelegateExpiryPreset,
  nowMs = Date.now()
): number | undefined {
  if (preset === '7d') return nowMs + 7 * 24 * 60 * 60 * 1000;
  if (preset === '30d') return nowMs + 30 * 24 * 60 * 60 * 1000;
  return undefined;
}

export interface DelegateGrantPayload {
  grantee: string;
  path: string;
  level: DelegateRole;
  expiresAt?: number;
  byteCap?: string;
}

export function buildDelegateGrantPayload(input: {
  owner: string;
  grantee: string;
  role?: DelegateRole;
  scope?: DelegateScope;
  expiry?: DelegateExpiryPreset;
  byteCap?: string | null;
  nowMs?: number;
}): DelegateGrantPayload {
  const role = input.role ?? DELEGATE_ROLE_CREATE;
  const scope = input.scope ?? 'posts';
  const expiry = input.expiry ?? 'none';
  const payload: DelegateGrantPayload = {
    grantee: input.grantee.trim(),
    path: delegateGrantPath(scope, input.owner),
    level: role,
  };
  const expiresAt = delegateExpiryMs(expiry, input.nowMs);
  if (expiresAt !== undefined) payload.expiresAt = expiresAt;
  const byteCap = input.byteCap?.trim() ?? '';
  if (byteCap && byteCap !== '0') payload.byteCap = byteCap;
  return payload;
}

export function isSelfDelegateAccount(owner: string, grantee: string): boolean {
  if (!owner.trim() || !grantee.trim()) return false;
  return accountIdsEqual(owner, grantee);
}

function looksLikeRawTransportError(message: string): boolean {
  if (!message) return true;
  if (message.length > 140) return true;
  if (/[{[]/.test(message)) return true;
  return /rpc|json|status code|execute_admin|e2e mock signer|smart contract panicked|failed to fetch/i.test(
    message
  );
}

export function mapDelegateWriteError(
  error: unknown,
  fallback: string
): string {
  if (isWalletUserCancellation(error)) {
    return DELEGATE_COPY.walletCancelled;
  }
  const message =
    error instanceof Error
      ? error.message.trim()
      : typeof error === 'string'
        ? error.trim()
        : '';
  if (message === 'Failed to fetch') return DELEGATE_COPY.network;
  if (looksLikeRawTransportError(message)) return fallback;
  return fallback;
}

export function mapDelegateReadError(): string {
  return DELEGATE_COPY.loadError;
}
