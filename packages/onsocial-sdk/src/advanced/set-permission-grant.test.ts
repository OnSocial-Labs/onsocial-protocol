import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { PERMISSION_LEVEL, buildSetPermissionAction } from './actions.js';

const sharedAccountGrant = JSON.parse(
  readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      'set-permission-grant.fixture.json'
    ),
    'utf8'
  )
);

const grant = {
  grantee: 'bob.test.near',
  path: 'profile/',
  level: PERMISSION_LEVEL.WRITE,
};

describe('account permission grants', () => {
  it('matches the shared account-grant fixture for year 2100', () => {
    expect(
      buildSetPermissionAction({
        ...grant,
        expiresAtMs: 4_102_444_800_000,
      })
    ).toEqual(sharedAccountGrant);
  });

  it('accepts the largest millisecond expiry that fits in a u64', () => {
    const maxMs = 18_446_744_073_709;

    expect(
      buildSetPermissionAction({ ...grant, expiresAtMs: maxMs }).expires_at
    ).toBe('18446744073709000000');
    expect(
      buildSetPermissionAction({
        ...grant,
        expiresAtMs: String(maxMs),
      }).expires_at
    ).toBe('18446744073709000000');
    expect(() =>
      buildSetPermissionAction({ ...grant, expiresAtMs: maxMs + 1 })
    ).toThrow(/u64 nanosecond range/);
    expect(() =>
      buildSetPermissionAction({
        ...grant,
        expiresAtMs: String(maxMs + 1),
      })
    ).toThrow(/u64 nanosecond range/);
  });

  it('keeps a zero expiry as the no-expiry sentinel and omits an absent one', () => {
    expect(buildSetPermissionAction({ ...grant, expiresAtMs: 0 })).toEqual({
      type: 'set_permission',
      grantee: 'bob.test.near',
      path: 'profile/',
      level: PERMISSION_LEVEL.WRITE,
      expires_at: '0',
    });
    expect(buildSetPermissionAction({ ...grant, expiresAtMs: '0' })).toEqual({
      type: 'set_permission',
      grantee: 'bob.test.near',
      path: 'profile/',
      level: PERMISSION_LEVEL.WRITE,
      expires_at: '0',
    });
    expect(buildSetPermissionAction(grant)).toEqual({
      type: 'set_permission',
      grantee: 'bob.test.near',
      path: 'profile/',
      level: PERMISSION_LEVEL.WRITE,
    });
  });
});
