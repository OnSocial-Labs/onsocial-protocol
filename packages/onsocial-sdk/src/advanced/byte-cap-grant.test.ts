import { describe, expect, it } from 'vitest';
import {
  PERMISSION_LEVEL,
  buildSetKeyPermissionAction,
  buildSetPermissionAction,
} from './actions.js';

const grant = {
  grantee: 'bob.test.near',
  path: 'profile/',
  level: PERMISSION_LEVEL.WRITE,
};

const U64_MAX = '18446744073709551615';

describe('byte_cap grant serialization', () => {
  it('serializes byteCap as a decimal string on the wire JSON', () => {
    const action = buildSetPermissionAction({ ...grant, byteCap: '80' });
    expect(action).toEqual({
      type: 'set_permission',
      grantee: 'bob.test.near',
      path: 'profile/',
      level: PERMISSION_LEVEL.WRITE,
      byte_cap: '80',
    });
    expect(JSON.stringify(action)).toContain('"byte_cap":"80"');
    expect(JSON.stringify(action)).not.toContain('"byte_cap":80');
  });

  it('accepts u64::MAX and rejects values outside the u64 range', () => {
    expect(
      buildSetPermissionAction({ ...grant, byteCap: U64_MAX }).byte_cap
    ).toBe(U64_MAX);
    expect(() =>
      buildSetPermissionAction({
        ...grant,
        byteCap: '18446744073709551616',
      })
    ).toThrow(/u64 range/);
  });

  it('rejects unsafe numeric byteCap values and accepts MAX_SAFE_INTEGER', () => {
    expect(() =>
      buildSetPermissionAction({
        ...grant,
        byteCap: Number.MAX_SAFE_INTEGER + 1,
      })
    ).toThrow('byteCap above Number.MAX_SAFE_INTEGER must be a decimal string');
    expect(() =>
      buildSetPermissionAction({
        ...grant,
        byteCap: 2 ** 53 + 2,
      })
    ).toThrow('byteCap above Number.MAX_SAFE_INTEGER must be a decimal string');
    expect(
      buildSetPermissionAction({
        ...grant,
        byteCap: Number.MAX_SAFE_INTEGER,
      }).byte_cap
    ).toBe(String(Number.MAX_SAFE_INTEGER));
    expect(
      buildSetPermissionAction({ ...grant, byteCap: '18446744073709551615' })
        .byte_cap
    ).toBe('18446744073709551615');
  });

  it('rejects negative, float, and NaN byteCap values', () => {
    expect(() => buildSetPermissionAction({ ...grant, byteCap: -1 })).toThrow(
      'byteCap must be a non-negative integer'
    );
    expect(() => buildSetPermissionAction({ ...grant, byteCap: 1.5 })).toThrow(
      'byteCap must be a non-negative integer'
    );
    expect(() =>
      buildSetPermissionAction({ ...grant, byteCap: Number.NaN })
    ).toThrow('byteCap must be a non-negative integer');
    expect(() => buildSetPermissionAction({ ...grant, byteCap: '-1' })).toThrow(
      'byteCap must be a non-negative integer'
    );
  });

  it('omits byte_cap when byteCap is undefined so a re-grant can clear quota', () => {
    const action = buildSetPermissionAction(grant);
    expect(action).toEqual({
      type: 'set_permission',
      grantee: 'bob.test.near',
      path: 'profile/',
      level: PERMISSION_LEVEL.WRITE,
    });
    expect(action).not.toHaveProperty('byte_cap');
  });

  it('keeps positional expiresAtMs callers working with an optional byteCap', () => {
    expect(
      buildSetPermissionAction({
        ...grant,
        expiresAtMs: 123,
        byteCap: 80,
      })
    ).toEqual({
      type: 'set_permission',
      grantee: 'bob.test.near',
      path: 'profile/',
      level: PERMISSION_LEVEL.WRITE,
      expires_at: '123000000',
      byte_cap: '80',
    });
  });

  it('rejects byteCap and CREATE on relative and owner-prefixed group paths', () => {
    for (const path of [
      'groups/dao/content/',
      'alice.test.near/groups/dao/content/',
    ]) {
      expect(() =>
        buildSetPermissionAction({ ...grant, path, byteCap: '80' })
      ).toThrow('byte_cap is not supported on groups/ paths');
      expect(() =>
        buildSetPermissionAction({
          ...grant,
          path,
          level: PERMISSION_LEVEL.CREATE,
        })
      ).toThrow('CREATE_ONLY is not supported on groups/ paths');
      expect(() =>
        buildSetKeyPermissionAction({
          publicKey: 'ed25519:abc',
          path,
          level: PERMISSION_LEVEL.WRITE,
          byteCap: '40',
        })
      ).toThrow('byte_cap is not supported on groups/ paths');
      expect(() =>
        buildSetKeyPermissionAction({
          publicKey: 'ed25519:abc',
          path,
          level: PERMISSION_LEVEL.CREATE,
        })
      ).toThrow('CREATE_ONLY is not supported on groups/ paths');
    }
  });

  it('allows CREATE on a non-group path', () => {
    expect(
      buildSetPermissionAction({
        ...grant,
        level: PERMISSION_LEVEL.CREATE,
        byteCap: '10',
      })
    ).toMatchObject({
      level: 4,
      byte_cap: '10',
    });
  });
});
