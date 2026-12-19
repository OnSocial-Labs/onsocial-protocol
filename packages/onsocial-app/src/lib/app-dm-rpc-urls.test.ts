import { describe, expect, it } from 'vitest';
import { defaultDmRpcUrls } from '@onsocial/sdk';
import { appDmRpcUrls } from './app-dm-rpc-urls';

describe('appDmRpcUrls', () => {
  it('puts the OnSocial RPC first and keeps the public fallback', () => {
    const urls = appDmRpcUrls();
    expect(urls[0]).toMatch(/\/api\/near\/rpc$/);
    expect(urls.slice(1)).toEqual([...defaultDmRpcUrls('testnet')]);
    expect(urls[0]).not.toContain('fastnear');
  });
});
