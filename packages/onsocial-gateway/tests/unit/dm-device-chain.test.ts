import { beforeEach, describe, expect, it } from 'vitest';
import { DmRegistrationError } from '@onsocial/sdk';
import { DmMailboxError } from '../../src/services/dm/errors.js';
import {
  __setDmDeviceCacheLimitForTests,
  __setDmDeviceChainVerifierForTests,
  __setDmDeviceLookupLimitForTests,
  requireOnChainDmDevice,
} from '../../src/services/dm/device-chain.js';

describe('DM v1 device chain cache', () => {
  beforeEach(() => {
    __setDmDeviceChainVerifierForTests(async () => ({ ok: true }));
    __setDmDeviceCacheLimitForTests(2_000);
    __setDmDeviceLookupLimitForTests(30);
  });

  it('evicts the oldest device record once the cache is full', async () => {
    __setDmDeviceCacheLimitForTests(2);
    const seen: string[] = [];
    __setDmDeviceChainVerifierForTests(async ({ deviceId }) => {
      seen.push(deviceId);
      return { ok: true };
    });
    await requireOnChainDmDevice('alice.near', 'aa');
    await requireOnChainDmDevice('alice.near', 'bb');
    await requireOnChainDmDevice('alice.near', 'cc');
    await requireOnChainDmDevice('alice.near', 'aa');
    expect(seen).toEqual(['aa', 'bb', 'cc', 'aa']);
  });

  it('does not cache an RPC failure', async () => {
    let calls = 0;
    __setDmDeviceChainVerifierForTests(async () => {
      calls += 1;
      throw new DmRegistrationError(
        'NEAR access-key verification failed.',
        'RPC_FAILED'
      );
    });
    await expect(
      requireOnChainDmDevice('alice.near', 'aa')
    ).rejects.toMatchObject({
      status: 503,
      code: 'RPC_UNAVAILABLE',
    });
    await expect(
      requireOnChainDmDevice('alice.near', 'aa')
    ).rejects.toBeInstanceOf(DmMailboxError);
    expect(calls).toBe(2);
  });

  it('stops public lookups after the per-account limit', async () => {
    __setDmDeviceLookupLimitForTests(2);
    let calls = 0;
    __setDmDeviceChainVerifierForTests(async () => {
      calls += 1;
      return { ok: false, reason: 'missing' };
    });
    await expect(
      requireOnChainDmDevice('alice.near', 'aa', '10.0.0.1')
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      requireOnChainDmDevice('alice.near', 'bb', '10.0.0.1')
    ).rejects.toMatchObject({ status: 401 });
    await expect(
      requireOnChainDmDevice('alice.near', 'cc', '10.0.0.1')
    ).rejects.toMatchObject({ status: 429, code: 'DEVICE_LOOKUP_LIMIT' });
    expect(calls).toBe(2);
  });
});
