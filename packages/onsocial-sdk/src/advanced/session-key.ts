// Shared session key types.

/**
 * Signer over raw message bytes.
 *
 * The signer receives the raw `message` bytes. Ed25519 returns 64 bytes.
 * ML-DSA-65 returns 3309 bytes. For NEP-366 the message is a SHA-256 digest;
 * for other call sites it may be the raw message — see each caller.
 */
export type SignerFn = (
  message: Uint8Array
) => Uint8Array | Promise<Uint8Array>;

/** Client-held session key. */
export interface SessionKey {
  publicKey: string;
  sign: SignerFn;
  scope?: string;
  expiresAtMs?: number;
}

export type SessionKeyType = 'ed25519' | 'ml-dsa-65';

export function sessionKeyTypeFromPublicKey(
  publicKey: string
): SessionKeyType | null {
  const colon = publicKey.indexOf(':');
  if (colon <= 0) return null;
  const curve = publicKey.slice(0, colon).toLowerCase();
  if (curve === 'ed25519' || curve === 'ml-dsa-65') return curve;
  return null;
}

/** Full `ml-dsa-65:` keys and `ml-dsa-65-hash:` handles. */
export function isMlDsaSessionPublicKey(publicKey: string): boolean {
  const colon = publicKey.indexOf(':');
  if (colon <= 0) return false;
  const curve = publicKey.slice(0, colon).toLowerCase();
  return curve === 'ml-dsa-65' || curve === 'ml-dsa-65-hash';
}
