import { describe, expect, it } from 'vitest';
import { nextAppAuthNonce, signExecuteAppAuth } from './app-auth.js';

describe('execute_app auth', () => {
  it('keeps two calls in the same millisecond on different nonces', () => {
    expect(nextAppAuthNonce(0, 1_700_000_000_000)).toBe(1_700_000_000_000);
    expect(nextAppAuthNonce(1_700_000_000_000, 1_700_000_000_000)).toBe(
      1_700_000_000_001
    );
  });

  it('puts a base64 signature next to the exact request string', async () => {
    const requestJson =
      '{"action":{"type":"set","data":{"apps/widget/item":"ok"}}}';
    const signed = await signExecuteAppAuth({
      requestJson,
      appId: 'widget',
      publicKey: 'ed25519:11111111111111111111111111111111',
      sign: async () => new Uint8Array(64).fill(7),
      contractId: 'core.onsocial.testnet',
      predecessorId: 'alice.testnet',
      nonce: 5,
    });
    expect(signed.request).toBe(requestJson);
    expect(signed.app_auth.public_key).toBe(
      'ed25519:11111111111111111111111111111111'
    );
    expect(signed.app_auth.app_id).toBe('widget');
    expect(signed.app_auth.nonce).toBe(5);
    expect(signed.app_auth.signature).toBe(
      btoa(String.fromCharCode(...new Uint8Array(64).fill(7)))
    );
    expect(signed.app_auth).not.toHaveProperty('alg');
  });
});
