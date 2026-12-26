import { describe, expect, it } from 'vitest';
import { resolveIndexerNearcoreVersion } from '../../src/services/live-health.js';

describe('live health probe nearcore version', () => {
  it('reports the version from our distinct primary node', () => {
    expect(
      resolveIndexerNearcoreVersion({
        nodeIsDistinct: true,
        rpcWasPrimary: true,
        rpcVersion: '2.15.0-rc.1',
        ourNodeVersion: null,
      })
    ).toBe('2.15.0-rc.1');
  });

  it('returns null when RPC fell back to the public endpoint', () => {
    expect(
      resolveIndexerNearcoreVersion({
        nodeIsDistinct: true,
        rpcWasPrimary: false,
        rpcVersion: '2.14.0',
        ourNodeVersion: null,
      })
    ).toBeNull();
  });

  it('can still read our node after a public fallback, never the fallback version', () => {
    expect(
      resolveIndexerNearcoreVersion({
        nodeIsDistinct: true,
        rpcWasPrimary: false,
        rpcVersion: '9.9.9-public',
        ourNodeVersion: '2.15.0-rc.1',
      })
    ).toBe('2.15.0-rc.1');
  });

  it('returns null when our RPC is not distinct from the public chain', () => {
    expect(
      resolveIndexerNearcoreVersion({
        nodeIsDistinct: false,
        rpcWasPrimary: true,
        rpcVersion: '2.15.0-rc.1',
        ourNodeVersion: '2.15.0-rc.1',
      })
    ).toBeNull();
  });
});
