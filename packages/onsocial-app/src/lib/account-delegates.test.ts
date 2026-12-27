import { describe, expect, it, vi } from 'vitest';
import type { GrantView } from '@onsocial/sdk';
import { PERMISSION } from '@onsocial/sdk';
import {
  DELEGATE_COPY,
  DELEGATE_ROLE_CREATE,
  DELEGATE_ROLE_WRITE,
  GRANT_PAGE_LIMIT,
  buildDelegateGrantPayload,
  delegateExpiryMs,
  delegateGrantPath,
  delegateRoleLabel,
  delegateRowDescription,
  delegateScopeLabel,
  filterPersonalAccountGrants,
  formatGrantExpiry,
  formatGrantStorageUsage,
  isPersonalAccountGrant,
  isSelfDelegateAccount,
  listAllOwnerGrants,
  mapDelegateReadError,
  mapDelegateWriteError,
} from '@/lib/account-delegates';

const OWNER = 'alice.testnet';

function grant(partial: Partial<GrantView> & Pick<GrantView, 'key'>): GrantView {
  return {
    grantee: 'bob.testnet',
    public_key: null,
    path: `${OWNER}/post/`,
    level: PERMISSION.CREATE,
    expires_at: '0',
    ...partial,
  };
}

describe('personal grant filtering', () => {
  it('keeps personal account grants and hides key grants and group paths', () => {
    const rows: GrantView[] = [
      grant({ key: 'personal-post' }),
      grant({
        key: 'whole',
        path: OWNER,
        level: PERMISSION.WRITE,
      }),
      grant({
        key: 'key-grant',
        grantee: null,
        public_key: 'ed25519:abc',
        path: `${OWNER}/post/`,
      }),
      grant({
        key: 'groups-direct',
        path: 'groups/dao/content/',
      }),
      grant({
        key: 'groups-owned',
        path: `${OWNER}/groups/dao/content/`,
      }),
      grant({
        key: 'no-grantee',
        grantee: null,
      }),
    ];

    expect(filterPersonalAccountGrants(rows, OWNER).map((row) => row.key)).toEqual(
      ['personal-post', 'whole']
    );
    expect(isPersonalAccountGrant(rows[2]!, OWNER)).toBe(false);
    expect(isPersonalAccountGrant(rows[3]!, OWNER)).toBe(false);
    expect(isPersonalAccountGrant(rows[4]!, OWNER)).toBe(false);
  });
});

describe('grant pagination', () => {
  it('pages with the last row key while a page returns 50 rows', async () => {
    const first = Array.from({ length: GRANT_PAGE_LIMIT }, (_, index) =>
      grant({ key: `k${index}` })
    );
    const second = [grant({ key: 'k50', grantee: 'carol.testnet' })];
    const listGrants = vi
      .fn()
      .mockResolvedValueOnce(first)
      .mockResolvedValueOnce(second);

    const listed = await listAllOwnerGrants(listGrants, OWNER);
    expect(listed).toHaveLength(GRANT_PAGE_LIMIT + 1);
    expect(listGrants).toHaveBeenNthCalledWith(1, OWNER, {
      limit: GRANT_PAGE_LIMIT,
    });
    expect(listGrants).toHaveBeenNthCalledWith(2, OWNER, {
      limit: GRANT_PAGE_LIMIT,
      fromKey: 'k49',
    });
  });

  it('stops when the cursor is empty, repeats, or does not advance', async () => {
    const stuck = Array.from({ length: GRANT_PAGE_LIMIT }, (_, index) =>
      grant({ key: index === GRANT_PAGE_LIMIT - 1 ? '' : `k${index}` })
    );
    const emptyCursor = vi.fn().mockResolvedValue(stuck);
    await expect(listAllOwnerGrants(emptyCursor, OWNER)).resolves.toHaveLength(
      GRANT_PAGE_LIMIT
    );
    expect(emptyCursor).toHaveBeenCalledTimes(1);

    const loopPage = Array.from({ length: GRANT_PAGE_LIMIT }, (_, index) =>
      grant({ key: `loop${index}` })
    );
    const looping = vi.fn().mockResolvedValue(loopPage);
    await listAllOwnerGrants(looping, OWNER);
    expect(looping).toHaveBeenCalledTimes(2);
    expect(looping).toHaveBeenLastCalledWith(OWNER, {
      limit: GRANT_PAGE_LIMIT,
      fromKey: 'loop49',
    });
  });
});

describe('grant labels', () => {
  it('maps posts, whole-account, and fallback paths', () => {
    expect(delegateScopeLabel('post/', OWNER)).toBe('Posts');
    expect(delegateScopeLabel(`${OWNER}/post/`, OWNER)).toBe('Posts');
    expect(delegateScopeLabel('', OWNER)).toBe('Whole account');
    expect(delegateScopeLabel(OWNER, OWNER)).toBe('Whole account');
    expect(delegateScopeLabel(`${OWNER}/`, OWNER)).toBe('Whole account');
    expect(delegateScopeLabel(`${OWNER}/profile/`, OWNER)).toBe('profile');
  });

  it('maps create, write, and other roles', () => {
    expect(delegateRoleLabel(PERMISSION.CREATE)).toBe('Can add new posts');
    expect(delegateRoleLabel(PERMISSION.WRITE)).toBe('Can add and edit');
    expect(delegateRoleLabel(PERMISSION.MODERATE)).toBe('Can moderate');
    expect(delegateRoleLabel(9)).toBe('Permission 9');
  });

  it('formats expiry from nanoseconds and treats 0 as none', () => {
    expect(formatGrantExpiry('0')).toBe('No expiry');
    expect(formatGrantExpiry('')).toBe('No expiry');
    const label = formatGrantExpiry('1893456000000000000');
    expect(label).not.toBe('No expiry');
    expect(label.length).toBeGreaterThan(4);
  });

  it('shows storage usage only when byte_cap is set and non-zero', () => {
    expect(formatGrantStorageUsage(null, '12')).toBeNull();
    expect(formatGrantStorageUsage('0', '12')).toBeNull();
    expect(formatGrantStorageUsage('1000000', '12000')).toBe('12 KB of 1 MB');
    expect(
      delegateRowDescription(
        grant({
          key: 'usage',
          expires_at: '0',
          byte_cap: '1000000',
          bytes_used: '12000',
        }),
        OWNER
      )
    ).toBe('Posts · Can add new posts · No expiry · 12 KB of 1 MB');
  });
});

describe('add delegate payload', () => {
  it('uses locked defaults and omits expiry and byte cap', () => {
    expect(
      buildDelegateGrantPayload({
        owner: OWNER,
        grantee: 'bob.testnet',
      })
    ).toEqual({
      grantee: 'bob.testnet',
      path: 'post/',
      level: DELEGATE_ROLE_CREATE,
    });
    expect(delegateGrantPath('whole', OWNER)).toBe(OWNER);
  });

  it('passes custom role, whole-account path, expiry ms, and decimal byte caps', () => {
    const nowMs = 1_700_000_000_000;
    expect(
      buildDelegateGrantPayload({
        owner: OWNER,
        grantee: 'bob.testnet',
        role: DELEGATE_ROLE_WRITE,
        scope: 'whole',
        expiry: '7d',
        byteCap: '1000000',
        nowMs,
      })
    ).toEqual({
      grantee: 'bob.testnet',
      path: OWNER,
      level: DELEGATE_ROLE_WRITE,
      expiresAt: nowMs + 7 * 24 * 60 * 60 * 1000,
      byteCap: '1000000',
    });
    expect(delegateExpiryMs('30d', nowMs)).toBe(
      nowMs + 30 * 24 * 60 * 60 * 1000
    );
    expect(
      buildDelegateGrantPayload({
        owner: OWNER,
        grantee: 'bob.testnet',
        byteCap: '0',
      }).byteCap
    ).toBeUndefined();
  });

  it('rejects the owner as a delegate', () => {
    expect(isSelfDelegateAccount(OWNER, 'alice.testnet')).toBe(true);
    expect(isSelfDelegateAccount(OWNER, 'bob.testnet')).toBe(false);
  });
});

describe('error mapping', () => {
  it('hides raw RPC and JSON and keeps wallet cancel readable', () => {
    expect(mapDelegateReadError()).toBe(DELEGATE_COPY.loadError);
    expect(
      mapDelegateWriteError(
        new Error('{"error":"upstream 502"}'),
        DELEGATE_COPY.grantFailed
      )
    ).toBe(DELEGATE_COPY.grantFailed);
    expect(
      mapDelegateWriteError(
        new Error('User rejected the request'),
        DELEGATE_COPY.grantFailed
      )
    ).toBe(DELEGATE_COPY.walletCancelled);
    expect(
      mapDelegateWriteError(
        new Error('E2E mock signer — not broadcast'),
        DELEGATE_COPY.revokeFailed
      )
    ).toBe(DELEGATE_COPY.revokeFailed);
  });
});
