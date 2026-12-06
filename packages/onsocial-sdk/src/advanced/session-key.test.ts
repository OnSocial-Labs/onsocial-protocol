import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  PERMISSION_LEVEL,
  buildSessionKeyGrantAction,
  buildSetKeyPermissionAction,
} from './actions.js';

const sharedKeyGrant = JSON.parse(
  readFileSync(
    join(
      dirname(fileURLToPath(import.meta.url)),
      'set-key-permission-grant.fixture.json'
    ),
    'utf8'
  )
);

describe('session key grants', () => {
  it('defaults to 24h WRITE-level grant', () => {
    const now = 1_700_000_000_000;
    const action = buildSessionKeyGrantAction({
      publicKey: 'ed25519:abc',
      path: 'profile',
      now,
    });

    expect(action).toEqual({
      type: 'set_key_permission',
      public_key: 'ed25519:abc',
      path: 'profile',
      level: PERMISSION_LEVEL.WRITE,
      expires_at: (
        (BigInt(now) + BigInt(24 * 60 * 60 * 1000)) *
        1_000_000n
      ).toString(),
    });
  });

  it('respects custom level and ttl', () => {
    const now = 1_700_000_000_000;
    const action = buildSessionKeyGrantAction({
      publicKey: 'ed25519:abc',
      path: 'apps/myapp',
      level: PERMISSION_LEVEL.MANAGE,
      ttlMs: 60_000,
      now,
    });

    expect(action).toEqual({
      type: 'set_key_permission',
      public_key: 'ed25519:abc',
      path: 'apps/myapp',
      level: PERMISSION_LEVEL.MANAGE,
      expires_at: ((BigInt(now) + 60_000n) * 1_000_000n).toString(),
    });
  });

  it('matches buildSetKeyPermissionAction output', () => {
    const now = 1_700_000_000_000;
    const grant = buildSessionKeyGrantAction({
      publicKey: 'ed25519:abc',
      path: 'profile',
      now,
    });
    const direct = buildSetKeyPermissionAction({
      publicKey: 'ed25519:abc',
      path: 'profile',
      level: PERMISSION_LEVEL.WRITE,
      expiresAtMs: now + 24 * 60 * 60 * 1000,
    });

    expect(grant).toEqual(direct);
  });

  it('accepts the largest millisecond expiry that fits in a u64', () => {
    const maxMs = 18_446_744_073_709;
    const grant = {
      publicKey: 'ed25519:abc',
      path: 'profile',
      level: PERMISSION_LEVEL.WRITE,
    };

    expect(
      buildSetKeyPermissionAction({ ...grant, expiresAtMs: maxMs }).expires_at
    ).toBe('18446744073709000000');
    expect(
      buildSetKeyPermissionAction({
        ...grant,
        expiresAtMs: String(maxMs),
      }).expires_at
    ).toBe('18446744073709000000');
    expect(() =>
      buildSetKeyPermissionAction({ ...grant, expiresAtMs: maxMs + 1 })
    ).toThrow(/u64 nanosecond range/);
    expect(() =>
      buildSetKeyPermissionAction({
        ...grant,
        expiresAtMs: String(maxMs + 1),
      })
    ).toThrow(/u64 nanosecond range/);
  });

  it('matches the shared key-grant fixture for year 2100', () => {
    expect(
      buildSetKeyPermissionAction({
        publicKey: 'ed25519:AKnL4NNf3DGWZJS6cPknBuEGnVsV4A4m5tgebLHaRSZ9',
        path: 'apps/widget/',
        level: PERMISSION_LEVEL.WRITE,
        expiresAtMs: 4_102_444_800_000,
      })
    ).toEqual(sharedKeyGrant);
  });
});
