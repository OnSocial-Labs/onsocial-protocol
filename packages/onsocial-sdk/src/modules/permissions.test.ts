import { describe, expect, it, vi } from 'vitest';
import { PermissionsModule } from './permissions.js';
import { __resetLatestBlockCache } from '../internal/session-bridge.js';
import { NeedsWalletConfirmationError } from '../advanced/session.js';

interface HarnessOpts {
  network?: 'mainnet' | 'testnet';
  /** When true, expose a wallet broadcast getter (for admin-action tests). */
  walletBroadcast?: boolean;
}

function makeHarness(opts: HarnessOpts = {}) {
  __resetLatestBlockCache();
  const network = opts.network ?? 'mainnet';
  const signed: Array<{
    action: Record<string, unknown>;
    targetContract: string;
  }> = [];

  const get = vi.fn(async (path: string): Promise<unknown> => {
    if (path === '/relay/latest-block') return { block_height: 100 };
    throw new Error(`unexpected GET ${path}`);
  });
  const post = vi.fn(async (path: string) => {
    if (path === '/relay/delegate?wait=true') return { txHash: 'tx_signed' };
    throw new Error(`unexpected POST ${path}`);
  });

  const session = {
    signComposeDelegate: vi.fn(
      async (args: {
        action: Record<string, unknown>;
        targetContract: string;
      }) => {
        signed.push({
          action: args.action,
          targetContract: args.targetContract,
        });
        return { base64: 'BASE64_DELEGATE_BLOB', nonce: 1 };
      }
    ),
  };

  const walletSigner = vi.fn(
    async (_req: {
      receiverId: string;
      actions: Array<{
        type: 'FunctionCall';
        methodName: string;
        args: Record<string, unknown>;
        gas: string;
        deposit: string;
      }>;
    }) => ({ txHash: 'tx_wallet' })
  );

  const http = { post, get, network } as never;
  const getBroadcast = opts.walletBroadcast
    ? () =>
        ({
          kind: 'wallet' as const,
          signer: walletSigner,
        }) as never
    : undefined;
  const permissions = new PermissionsModule(
    http,
    () => session as never,
    getBroadcast
  );
  return { permissions, post, get, signed, walletSigner };
}

const CORE_MAINNET = 'core.onsocial.near';

describe('PermissionsModule transport (signed actions)', () => {
  it('routes set_permission through wallet (execute_admin) when broadcast=wallet', async () => {
    const { permissions, walletSigner } = makeHarness({
      walletBroadcast: true,
    });

    await permissions.grant('bob.near', 'profile/', 1, 123);

    expect(walletSigner).toHaveBeenCalledTimes(1);
    const call = walletSigner.mock.calls[0][0];
    expect(call.receiverId).toBe(CORE_MAINNET);
    expect(call.actions).toHaveLength(1);
    expect(call.actions[0]).toMatchObject({
      type: 'FunctionCall',
      methodName: 'execute_admin',
    });
    expect(call.actions[0].args).toEqual({
      request: {
        action: {
          type: 'set_permission',
          grantee: 'bob.near',
          path: 'profile/',
          level: 1,
          expires_at: '123000000',
        },
      },
    });
  });

  it('routes set_key_permission through wallet (execute_admin) when broadcast=wallet', async () => {
    const { permissions, walletSigner } = makeHarness({
      walletBroadcast: true,
    });

    await permissions.grantKey('ed25519:abc', 'settings/', 2);

    expect(walletSigner).toHaveBeenCalledTimes(1);
    const call = walletSigner.mock.calls[0][0];
    expect(call.actions[0].methodName).toBe('execute_admin');
    expect(call.actions[0].args).toEqual({
      request: {
        action: {
          type: 'set_key_permission',
          public_key: 'ed25519:abc',
          path: 'settings/',
          level: 2,
        },
      },
    });
  });

  it('throws NeedsWalletConfirmationError when admin actions are attempted without a wallet broadcast', async () => {
    const { permissions } = makeHarness();
    await expect(
      permissions.grant('bob.near', 'profile/', 1)
    ).rejects.toBeInstanceOf(NeedsWalletConfirmationError);
    await expect(
      permissions.grantKey('ed25519:abc', 'settings/', 2)
    ).rejects.toBeInstanceOf(NeedsWalletConfirmationError);
  });

  it('encodes read query parameters for account permission checks', async () => {
    const { permissions, get } = makeHarness();
    get.mockResolvedValue(true);

    const allowed = await permissions.has(
      'alice.near',
      'bob+mod.near',
      'groups/devs/content/',
      1
    );

    expect(allowed).toBe(true);
    expect(get).toHaveBeenCalledWith(
      '/data/has-permission?owner=alice.near&grantee=bob%2Bmod.near&path=groups%2Fdevs%2Fcontent%2F&level=1'
    );
  });

  it('writes a positive grant expiry in nanoseconds and keeps the zero sentinel', async () => {
    const { permissions, walletSigner } = makeHarness({
      walletBroadcast: true,
    });
    const maxMs = 18_446_744_073_709;

    await permissions.grant('bob.near', 'profile/', 1, maxMs);
    expect(walletSigner.mock.calls[0][0].actions[0].args).toEqual({
      request: {
        action: {
          type: 'set_permission',
          grantee: 'bob.near',
          path: 'profile/',
          level: 1,
          expires_at: '18446744073709000000',
        },
      },
    });

    await permissions.grant('bob.near', 'profile/', 1, 0);
    expect(walletSigner.mock.calls[1][0].actions[0].args).toEqual({
      request: {
        action: {
          type: 'set_permission',
          grantee: 'bob.near',
          path: 'profile/',
          level: 1,
          expires_at: '0',
        },
      },
    });

    await permissions.grant('bob.near', 'profile/', 1);
    expect(walletSigner.mock.calls[2][0].actions[0].args).toEqual({
      request: {
        action: {
          type: 'set_permission',
          grantee: 'bob.near',
          path: 'profile/',
          level: 1,
        },
      },
    });

    await expect(
      permissions.grant('bob.near', 'profile/', 1, maxMs + 1)
    ).rejects.toThrow(/u64 nanosecond range/);
  });

  it('writes a positive key grant expiry in nanoseconds and keeps the zero sentinel', async () => {
    const { permissions, walletSigner } = makeHarness({
      walletBroadcast: true,
    });
    const maxMs = 18_446_744_073_709;

    await permissions.grantKey('ed25519:abc', 'settings/', 2, maxMs);
    expect(walletSigner.mock.calls[0][0].actions[0].args).toEqual({
      request: {
        action: {
          type: 'set_key_permission',
          public_key: 'ed25519:abc',
          path: 'settings/',
          level: 2,
          expires_at: '18446744073709000000',
        },
      },
    });

    await permissions.grantKey('ed25519:abc', 'settings/', 2, 0);
    expect(walletSigner.mock.calls[1][0].actions[0].args).toEqual({
      request: {
        action: {
          type: 'set_key_permission',
          public_key: 'ed25519:abc',
          path: 'settings/',
          level: 2,
          expires_at: '0',
        },
      },
    });

    await permissions.grantKey('ed25519:abc', 'settings/', 2);
    expect(walletSigner.mock.calls[2][0].actions[0].args).toEqual({
      request: {
        action: {
          type: 'set_key_permission',
          public_key: 'ed25519:abc',
          path: 'settings/',
          level: 2,
        },
      },
    });

    await expect(
      permissions.grantKey('ed25519:abc', 'settings/', 2, maxMs + 1)
    ).rejects.toThrow(/u64 nanosecond range/);
  });

  it('revoke is grant with level=0 (wallet-routed)', async () => {
    const { permissions, walletSigner } = makeHarness({
      walletBroadcast: true,
    });

    await permissions.revoke('bob.near', 'profile/');

    expect(walletSigner.mock.calls[0][0].actions[0].args).toEqual({
      request: {
        action: {
          type: 'set_permission',
          grantee: 'bob.near',
          path: 'profile/',
          level: 0,
        },
      },
    });
  });

  it('revokeKey is grantKey with level=0 (wallet-routed)', async () => {
    const { permissions, walletSigner } = makeHarness({
      walletBroadcast: true,
    });

    await permissions.revokeKey('ed25519:abc', 'settings/');

    expect(walletSigner.mock.calls[0][0].actions[0].args).toEqual({
      request: {
        action: {
          type: 'set_key_permission',
          public_key: 'ed25519:abc',
          path: 'settings/',
          level: 0,
        },
      },
    });
  });

  describe('grantOrPropose', () => {
    it('falls through to grant() for non-group paths (wallet-routed)', async () => {
      const { permissions, walletSigner, get } = makeHarness({
        walletBroadcast: true,
      });

      await permissions.grantOrPropose('bob.near', 'profile/', 1);

      // Only the latest-block GET should fire (no group-config lookup)
      expect(
        get.mock.calls.filter(
          ([p]) => typeof p === 'string' && p.includes('group-config')
        )
      ).toHaveLength(0);
      expect(walletSigner.mock.calls[0][0].actions[0].methodName).toBe(
        'execute_admin'
      );
    });

    it('uses direct grant on a non-member-driven group path (wallet-routed)', async () => {
      const { permissions, walletSigner, get } = makeHarness({
        walletBroadcast: true,
      });
      get.mockImplementation(async (path: string) => {
        if (path === '/relay/latest-block') return { block_height: 100 };
        if (typeof path === 'string' && path.includes('group-config'))
          return { member_driven: false };
        throw new Error(`unexpected GET ${path}`);
      });

      await permissions.grantOrPropose('bob.near', 'groups/dao/content/', 1);

      expect(get).toHaveBeenCalledWith(expect.stringContaining('group-config'));
      expect(walletSigner.mock.calls[0][0].actions[0].methodName).toBe(
        'execute_admin'
      );
    });

    it('files a path_permission_grant proposal in member-driven groups', async () => {
      const { permissions, signed, get } = makeHarness();
      get.mockImplementation(async (path: string) => {
        if (path === '/relay/latest-block') return { block_height: 100 };
        if (typeof path === 'string' && path.includes('group-config'))
          return { member_driven: true };
        throw new Error(`unexpected GET ${path}`);
      });

      await permissions.grantOrPropose('bob.near', 'groups/dao/content/', 2, {
        reason: 'promote',
      });

      expect(signed[0]).toEqual({
        action: {
          type: 'create_proposal',
          group_id: 'dao',
          proposal_type: 'path_permission_grant',
          changes: {
            target_user: 'bob.near',
            path: 'groups/dao/content/',
            level: 2,
            reason: 'promote',
          },
        },
        targetContract: CORE_MAINNET,
      });
    });

    it('passes expiresAt through as a nanosecond string on a member-driven grant proposal', async () => {
      const { permissions, signed, get } = makeHarness();
      get.mockImplementation(async (path: string) => {
        if (path === '/relay/latest-block') return { block_height: 100 };
        if (typeof path === 'string' && path.includes('group-config'))
          return { member_driven: true };
        throw new Error(`unexpected GET ${path}`);
      });

      await permissions.grantOrPropose('bob.near', 'groups/dao/content/', 2, {
        reason: 'promote',
        expiresAt: 1_700_000_000_000,
      });

      expect(signed[0]).toEqual({
        action: {
          type: 'create_proposal',
          group_id: 'dao',
          proposal_type: 'path_permission_grant',
          changes: {
            target_user: 'bob.near',
            path: 'groups/dao/content/',
            level: 2,
            reason: 'promote',
            expires_at: '1700000000000000000',
          },
        },
        targetContract: CORE_MAINNET,
      });
    });

    it('rejects a negative or non-finite expiresAt on a member-driven grant proposal', async () => {
      const { permissions, signed, get } = makeHarness();
      get.mockImplementation(async (path: string) => {
        if (path === '/relay/latest-block') return { block_height: 100 };
        if (typeof path === 'string' && path.includes('group-config'))
          return { member_driven: true };
        throw new Error(`unexpected GET ${path}`);
      });

      await expect(
        permissions.grantOrPropose('bob.near', 'groups/dao/content/', 2, {
          expiresAt: -1,
        })
      ).rejects.toThrow('expiresAtMs must be a non-negative integer');
      await expect(
        permissions.grantOrPropose('bob.near', 'groups/dao/content/', 2, {
          expiresAt: Number.NaN,
        })
      ).rejects.toThrow('expiresAtMs must be a non-negative integer');
      await expect(
        permissions.grantOrPropose('bob.near', 'groups/dao/content/', 2, {
          expiresAt: Number.POSITIVE_INFINITY,
        })
      ).rejects.toThrow('expiresAtMs must be a non-negative integer');
      expect(signed).toHaveLength(0);
    });

    it('files a member-driven grant proposal when expiry is 0', async () => {
      const { permissions, signed, get } = makeHarness();
      get.mockImplementation(async (path: string) => {
        if (path === '/relay/latest-block') return { block_height: 100 };
        if (typeof path === 'string' && path.includes('group-config'))
          return { member_driven: true };
        throw new Error(`unexpected GET ${path}`);
      });

      await permissions.grantOrPropose('bob.near', 'groups/dao/content/', 2, {
        reason: 'promote',
        expiresAt: 0,
      });

      expect(signed[0]?.action).toEqual({
        type: 'create_proposal',
        group_id: 'dao',
        proposal_type: 'path_permission_grant',
        changes: {
          target_user: 'bob.near',
          path: 'groups/dao/content/',
          level: 2,
          reason: 'promote',
        },
      });
    });

    it('ignores expiresAt when level 0 files a revoke proposal', async () => {
      const { permissions, signed, get } = makeHarness();
      get.mockImplementation(async (path: string) => {
        if (path === '/relay/latest-block') return { block_height: 100 };
        if (typeof path === 'string' && path.includes('group-config'))
          return { member_driven: true };
        throw new Error(`unexpected GET ${path}`);
      });

      await permissions.grantOrPropose('bob.near', 'groups/dao/content/', 0, {
        reason: 'demote',
        expiresAt: 1_700_000_000_000,
      });

      expect(signed[0]?.action).toEqual({
        type: 'create_proposal',
        group_id: 'dao',
        proposal_type: 'path_permission_revoke',
        changes: {
          target_user: 'bob.near',
          path: 'groups/dao/content/',
          reason: 'demote',
        },
      });
    });

    it('still grants with an expiry on a non-member-driven path', async () => {
      const { permissions, walletSigner, get } = makeHarness({
        walletBroadcast: true,
      });
      get.mockImplementation(async (path: string) => {
        if (path === '/relay/latest-block') return { block_height: 100 };
        if (typeof path === 'string' && path.includes('group-config'))
          return { member_driven: false };
        throw new Error(`unexpected GET ${path}`);
      });

      await permissions.grantOrPropose('bob.near', 'groups/dao/content/', 1, {
        expiresAt: 1_700_000_000_000,
      });

      expect(walletSigner.mock.calls[0][0].actions[0].args).toEqual({
        request: {
          action: {
            type: 'set_permission',
            grantee: 'bob.near',
            path: 'groups/dao/content/',
            level: 1,
            expires_at: '1700000000000000000',
          },
        },
      });
    });

    it('rejects CREATE on both relative and owner-prefixed group paths', async () => {
      const { permissions, signed, get } = makeHarness({
        walletBroadcast: true,
      });

      await expect(
        permissions.grantOrPropose('bob.near', 'groups/dao/content/', 4)
      ).rejects.toThrow('CREATE_ONLY is not supported on groups/ paths');
      await expect(
        permissions.grantOrPropose(
          'bob.near',
          'alice.near/groups/dao/content/',
          4
        )
      ).rejects.toThrow('CREATE_ONLY is not supported on groups/ paths');
      expect(signed).toHaveLength(0);
      expect(
        get.mock.calls.filter(
          ([p]) => typeof p === 'string' && p.includes('group-config')
        )
      ).toHaveLength(0);
    });

    it('files a path_permission_revoke proposal when level=0 in member-driven groups', async () => {
      const { permissions, signed, get } = makeHarness();
      get.mockImplementation(async (path: string) => {
        if (path === '/relay/latest-block') return { block_height: 100 };
        if (typeof path === 'string' && path.includes('group-config'))
          return { member_driven: true };
        throw new Error(`unexpected GET ${path}`);
      });

      await permissions.revokeOrPropose('bob.near', 'groups/dao/content/', {
        reason: 'demote',
      });

      expect(signed[0]).toEqual({
        action: {
          type: 'create_proposal',
          group_id: 'dao',
          proposal_type: 'path_permission_revoke',
          changes: {
            target_user: 'bob.near',
            path: 'groups/dao/content/',
            reason: 'demote',
          },
        },
        targetContract: CORE_MAINNET,
      });
    });
  });

  it('serializes byteCap as a decimal string and omits it when undefined', async () => {
    const { permissions, walletSigner } = makeHarness({
      walletBroadcast: true,
    });

    await permissions.grant('bob.near', 'profile/', 1, undefined, '80');
    expect(walletSigner.mock.calls[0][0].actions[0].args).toEqual({
      request: {
        action: {
          type: 'set_permission',
          grantee: 'bob.near',
          path: 'profile/',
          level: 1,
          byte_cap: '80',
        },
      },
    });
    expect(
      JSON.stringify(walletSigner.mock.calls[0][0].actions[0].args)
    ).toContain('"byte_cap":"80"');

    await permissions.grant('bob.near', 'profile/', 1, 123);
    expect(walletSigner.mock.calls[1][0].actions[0].args).toEqual({
      request: {
        action: {
          type: 'set_permission',
          grantee: 'bob.near',
          path: 'profile/',
          level: 1,
          expires_at: '123000000',
        },
      },
    });
    const omitted = walletSigner.mock.calls[1][0].actions[0].args as {
      request: { action: Record<string, unknown> };
    };
    expect(omitted.request.action).not.toHaveProperty('byte_cap');
  });

  it('rejects CREATE and byteCap on relative and owner-prefixed group paths', async () => {
    const { permissions } = makeHarness({ walletBroadcast: true });

    await expect(
      permissions.grant('bob.near', 'groups/dao/content/', 4)
    ).rejects.toThrow('CREATE_ONLY is not supported on groups/ paths');
    await expect(
      permissions.grant('bob.near', 'alice.near/groups/dao/content/', 4)
    ).rejects.toThrow('CREATE_ONLY is not supported on groups/ paths');
    await expect(
      permissions.grant('bob.near', 'groups/dao/content/', 1, undefined, '80')
    ).rejects.toThrow('byte_cap is not supported on groups/ paths');
    await expect(
      permissions.grant(
        'bob.near',
        'alice.near/groups/dao/content/',
        1,
        undefined,
        '80'
      )
    ).rejects.toThrow('byte_cap is not supported on groups/ paths');
    await expect(
      permissions.grantKey('ed25519:abc', 'groups/dao/content/', 4)
    ).rejects.toThrow('CREATE_ONLY is not supported on groups/ paths');
    await expect(
      permissions.grantKey(
        'ed25519:abc',
        'alice.near/groups/dao/content/',
        1,
        undefined,
        '40'
      )
    ).rejects.toThrow('byte_cap is not supported on groups/ paths');
  });

  it('lists grants through GET /data/grants with pagination params', async () => {
    const { permissions, get } = makeHarness();
    const page = [
      {
        key: 'alice.near/permissions/bob.near/profile/',
        grantee: 'bob.near',
        public_key: null,
        path: 'alice.near/profile/',
        level: 1,
        expires_at: '0',
        byte_cap: '80',
        bytes_used: '3',
      },
    ];
    get.mockResolvedValue(page);

    const listed = await permissions.listGrants('alice.near', {
      fromKey: 'alice.near/permissions/bob.near/profile/',
      limit: 10,
    });
    expect(listed).toEqual(page);
    expect(get).toHaveBeenCalledWith(
      '/data/grants?owner=alice.near&fromKey=alice.near%2Fpermissions%2Fbob.near%2Fprofile%2F&limit=10'
    );

    await permissions.listGrants('alice.near');
    expect(get).toHaveBeenCalledWith('/data/grants?owner=alice.near');
  });
});
