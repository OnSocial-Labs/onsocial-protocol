import { describe, expect, it } from 'vitest';
import { nextAppAuthNonce, signExecuteAppAuth } from './app-auth.js';

describe('execute_app auth', () => {
  it('keeps two calls in the same millisecond on different nonces', () => {
    expect(nextAppAuthNonce(0, 1_700_000_000_000)).toBe(1_700_000_000_000);
    expect(nextAppAuthNonce(1_700_000_000_000, 1_700_000_000_000)).toBe(
      1_700_000_000_001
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
      '170000006f6e736f6369616c3a657865637574655f6170703a763115000000636f72652e6f6e736f6369616c2e746573746e65740d000000616c6963652e746573746e65740600000077696467657420000000010577e1ddedda6219cf4b6a302beb930f83331222a9cc940fd9696d1e066ee30068e5cf8b010000'
    );
    expect(signed.request).toBe(requestJson);
    expect(signed.app_auth.signature).toBe(
      bytesToBase64(
        hexToBytes(
          '6b22210a03b573fcce853abb8f8154a81fb4e885cd50f2d6238a151f2ca215c947aaffe74d825b2c621e47513e05e06228c78639ed99549c35e752dc74603407'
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
