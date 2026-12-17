import { afterEach, describe, expect, it } from 'vitest';
import {
  KEYED_FASTNEAR_RPC_URLS,
  resolveConfiguredNearRpcProviders,
} from '../../../onsocial-rpc/src/index.ts';

describe('resolveConfiguredNearRpcProviders', () => {
  const previousNearRpc = process.env.NEAR_RPC_URL;
  const previousFastnear = process.env.FASTNEAR_API_KEY;
  const previousLava = process.env.LAVA_API_KEY;

  afterEach(() => {
    if (previousNearRpc == null) delete process.env.NEAR_RPC_URL;
    else process.env.NEAR_RPC_URL = previousNearRpc;
    if (previousFastnear == null) delete process.env.FASTNEAR_API_KEY;
    else process.env.FASTNEAR_API_KEY = previousFastnear;
    if (previousLava == null) delete process.env.LAVA_API_KEY;
    else process.env.LAVA_API_KEY = previousLava;
  });

  it('puts the private node first and keyed FastNear as backup', () => {
    delete process.env.NEAR_RPC_URL;
    delete process.env.LAVA_API_KEY;
    const privateNode = 'http://127.0.0.1:3030';
    const endpoints = resolveConfiguredNearRpcProviders('testnet', {
      publicOnly: false,
      primaryUrl: privateNode,
      fastnearApiKey: 'test-fastnear-key',
    });

    expect(endpoints[0]?.url).toBe(privateNode);
    expect(endpoints[1]?.url).toBe(KEYED_FASTNEAR_RPC_URLS.testnet);
    expect(endpoints[1]?.authorization).toBe('Bearer test-fastnear-key');
  });

  it('starts at keyed FastNear when no private node is configured', () => {
    delete process.env.NEAR_RPC_URL;
    delete process.env.LAVA_API_KEY;
    const endpoints = resolveConfiguredNearRpcProviders('testnet', {
      publicOnly: false,
      fastnearApiKey: 'test-fastnear-key',
    });

    expect(endpoints[0]?.url).toBe(KEYED_FASTNEAR_RPC_URLS.testnet);
    expect(endpoints[0]?.authorization).toBe('Bearer test-fastnear-key');
  });
});
