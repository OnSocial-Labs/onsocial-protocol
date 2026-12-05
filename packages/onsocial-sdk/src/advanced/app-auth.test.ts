import { describe, expect, it } from 'vitest';
import {
  APP_AUTH_TTL_NS,
  defaultAppAuthExpiresAt,
  nextAppAuthNonce,
  signExecuteAppAuth,
} from './app-auth.js';

describe('execute_app auth', () => {
  it('keeps two calls in the same millisecond on different nonces', () => {
    expect(nextAppAuthNonce(0, 1_700_000_000_000)).toBe(1_700_000_000_000);
    expect(nextAppAuthNonce(1_700_000_000_000, 1_700_000_000_000)).toBe(
      1_700_000_000_001
    );
  });

  it('defaults expires_at to nanoseconds, not milliseconds', () => {
    const nowMs = 1_700_000_000_000;
    const expiresAt = defaultAppAuthExpiresAt(nowMs);
    expect(APP_AUTH_TTL_NS).toBe(15n * 60n * 1_000_000_000n);
    expect(typeof expiresAt).toBe('string');
    expect(expiresAt).toBe(
      (BigInt(nowMs) * 1_000_000n + APP_AUTH_TTL_NS).toString()
    );
    expect(BigInt(expiresAt) > BigInt(nowMs) * 1_000_000n - 1_000_000n).toBe(
      true
    );
  });

  it('signs the same execute_app vector the contract verifies', async () => {
    const requestJson =
      '{"action":{"type":"set","data":{"apps/widget/item":"ok"}}}';
    const requestSha256 = new Uint8Array(
      await crypto.subtle.digest(
        'SHA-256',
        new TextEncoder().encode(requestJson)
      )
    );
    expect(toHex(requestSha256)).toBe(
      '010577e1ddedda6219cf4b6a302beb930f83331222a9cc940fd9696d1e066ee3'
    );

    const seed = new Uint8Array(32).fill(1);
    const publicKeyBytes = hexToBytes(
      '8a88e3dd7409f195fd52db2d3cba5d72ca6709bf1d94121bf3748801b40f6f5c'
    );
    const privateKey = await crypto.subtle.importKey(
      'jwk',
      {
        kty: 'OKP',
        crv: 'Ed25519',
        d: bytesToBase64Url(seed),
        x: bytesToBase64Url(publicKeyBytes),
      },
      { name: 'Ed25519' },
      false,
      ['sign']
    );
    let signedMessage = new Uint8Array();
    const signed = await signExecuteAppAuth({
      requestJson,
      appId: 'widget',
      publicKey: 'ed25519:AKnL4NNf3DGWZJS6cPknBuEGnVsV4A4m5tgebLHaRSZ9',
      contractId: 'core.onsocial.testnet',
      predecessorId: 'alice.testnet',
      nonce: 1_700_000_000_000,
      expiresAt: '1700000300000000000',
      sign: async (message) => {
        signedMessage = new Uint8Array(message);
        const signature = await crypto.subtle.sign(
          { name: 'Ed25519' },
          privateKey,
          signedMessage
        );
        return new Uint8Array(signature);
      },
    });

    expect(toHex(signedMessage)).toBe(
      '170000006f6e736f6369616c3a657865637574655f6170703a763115000000636f72652e6f6e736f6369616c2e746573746e65740d000000616c6963652e746573746e65740600000077696467657420000000010577e1ddedda6219cf4b6a302beb930f83331222a9cc940fd9696d1e066ee30068e5cf8b01000000b88e0f449d9717'
    );
    expect(signed.request).toBe(requestJson);
    expect(signed.app_auth.expires_at).toBe('1700000300000000000');
    expect(signed.app_auth.signature).toBe(
      bytesToBase64(
        hexToBytes(
          '44031a64e6699eb5a8d1ba5511a4a3778977147e13d1d8f51794612492be30727f6184c74141b4b35dff15a73dbd9c82fe9f538f074e1a9458e38ba412ccd10b'
        )
      )
    );
  });
});

function toHex(bytes: Uint8Array): string {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function bytesToBase64(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes));
}
