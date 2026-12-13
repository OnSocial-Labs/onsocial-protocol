import { describe, expect, it } from 'vitest';
import {
  classifyAccessKeyPosture,
  curveFromSignedPublicKey,
  mergeAccountKeyPosture,
  noteSignedAccountPublicKey,
  readSignedAccountCurve,
  walletCanAddAndDeleteMlDsaKey,
} from '@/lib/account-key-posture';

const ED = 'ed25519:11111111111111111111111111111111';
const PQ = 'ml-dsa-65-hash:7Xx2X4vHb9dG8pJ5tZqD3mN6kRfWcA1sLuYoP2eB4hT';
const FULL = 'ML-DSA-65:2Abc';

describe('account key posture', () => {
  it('classifies ed25519-only, mixed, and pq-only lists', () => {
    expect(classifyAccessKeyPosture([ED])).toBe('ed25519');
    expect(classifyAccessKeyPosture([ED, 'secp256k1:abc'])).toBe('ed25519');
    expect(classifyAccessKeyPosture([ED, PQ])).toBe('mixed');
    expect(classifyAccessKeyPosture([PQ])).toBe('pq');
    expect(classifyAccessKeyPosture([FULL])).toBe('pq');
    expect(classifyAccessKeyPosture([])).toBe('ed25519');
  });

  it('reads the curve from signedMessage.publicKey', () => {
    expect(curveFromSignedPublicKey(ED)).toBe('ed25519');
    expect(curveFromSignedPublicKey(FULL)).toBe('ml-dsa-65');
    expect(curveFromSignedPublicKey('secp256k1:abc')).toBeNull();
    expect(curveFromSignedPublicKey('')).toBeNull();
    noteSignedAccountPublicKey('Alice.Testnet', FULL);
    expect(readSignedAccountCurve('alice.testnet')).toBe('ml-dsa-65');
  });

  it('merges a chain list with the key that just signed', () => {
    expect(mergeAccountKeyPosture('ed25519', 'ml-dsa-65')).toBe('mixed');
    expect(mergeAccountKeyPosture('pq', 'ed25519')).toBe('mixed');
    expect(mergeAccountKeyPosture('mixed', 'ed25519')).toBe('mixed');
    expect(mergeAccountKeyPosture('pq', null)).toBe('pq');
    expect(mergeAccountKeyPosture('ed25519', null)).toBe('ed25519');
    expect(mergeAccountKeyPosture(null, 'ed25519')).toBe('ed25519');
    expect(mergeAccountKeyPosture(null, null)).toBeNull();
  });

  it('ignores a FunctionCall ml-dsa key for posture and the session gate', () => {
    const functionCall = { publicKey: PQ, permission: 'FunctionCall' as const };
    const fullAccess = { publicKey: FULL, permission: 'FullAccess' as const };
    expect(classifyAccessKeyPosture([functionCall])).toBe('ed25519');
    expect(classifyAccessKeyPosture([ED, functionCall])).toBe('ed25519');
    expect(classifyAccessKeyPosture([ED, fullAccess])).toBe('mixed');
    expect(classifyAccessKeyPosture([fullAccess])).toBe('pq');
    expect(walletCanAddAndDeleteMlDsaKey({ accessKeys: [functionCall] })).toBe(
      false
    );
    expect(walletCanAddAndDeleteMlDsaKey({ accessKeys: [PQ] })).toBe(false);
    expect(walletCanAddAndDeleteMlDsaKey({ accessKeys: [fullAccess] })).toBe(
      true
    );
    expect(
      walletCanAddAndDeleteMlDsaKey({
        accessKeys: [functionCall],
        signedCurve: 'ml-dsa-65',
      })
    ).toBe(true);
    expect(
      walletCanAddAndDeleteMlDsaKey({
        accessKeys: [functionCall],
        explicitWalletSupport: true,
      })
    ).toBe(true);
  });
});
