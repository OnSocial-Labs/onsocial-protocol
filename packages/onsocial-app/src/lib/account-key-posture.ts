/** No post-quantum key on the account. The status pill stays unmounted. */
export type AccountKeyPosture = 'ed25519' | 'mixed' | 'pq';

export type AccountKeyCurve = 'ed25519' | 'ml-dsa-65';

const CURVE_EVENT = 'onsocial:account-key-curve';

const signedCurveByAccount = new Map<string, AccountKeyCurve>();

function keyCurve(publicKey: string): AccountKeyCurve | 'other' | null {
  const colon = publicKey.indexOf(':');
  if (colon <= 0) return null;
  const curve = publicKey.slice(0, colon).toLowerCase();
  if (curve === 'ed25519') return 'ed25519';
  if (curve === 'ml-dsa-65' || curve === 'ml-dsa-65-hash') return 'ml-dsa-65';
  return 'other';
}

/** Curve prefix on `signedMessage.publicKey`. Ignores connector `Account.publicKey`. */
export function curveFromSignedPublicKey(
  publicKey: string | null | undefined
): AccountKeyCurve | null {
  if (!publicKey) return null;
  const curve = keyCurve(publicKey.trim());
  return curve === 'ed25519' || curve === 'ml-dsa-65' ? curve : null;
}

/**
 * `ed25519` means no ML-DSA key (including secp256k1-only accounts).
 * Mixed is at least one classical key and one `ml-dsa-65` / `ml-dsa-65-hash`.
 */
export function classifyAccessKeyPosture(
  publicKeys: readonly string[]
): AccountKeyPosture {
  let classical = false;
  let postQuantum = false;
  for (const publicKey of publicKeys) {
    const curve = keyCurve(publicKey.trim());
    if (curve === 'ml-dsa-65') postQuantum = true;
    else if (curve === 'ed25519' || curve === 'other') classical = true;
  }
  if (postQuantum && classical) return 'mixed';
  if (postQuantum) return 'pq';
  return 'ed25519';
}

export function mergeAccountKeyPosture(
  chain: AccountKeyPosture | null,
  signed: AccountKeyCurve | null
): AccountKeyPosture | null {
  if (chain === 'mixed') return 'mixed';
  if (chain === 'pq' && signed === 'ed25519') return 'mixed';
  if (chain === 'ed25519' && signed === 'ml-dsa-65') return 'mixed';
  if (chain) return chain;
  if (signed === 'ml-dsa-65') return 'pq';
  if (signed === 'ed25519') return 'ed25519';
  return null;
}

export function noteSignedAccountPublicKey(
  accountId: string,
  publicKey: string | null | undefined
): void {
  const curve = curveFromSignedPublicKey(publicKey);
  if (!curve) return;
  signedCurveByAccount.set(accountId.trim().toLowerCase(), curve);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(CURVE_EVENT));
  }
}

export function readSignedAccountCurve(
  accountId: string
): AccountKeyCurve | null {
  return signedCurveByAccount.get(accountId.trim().toLowerCase()) ?? null;
}

export function subscribeAccountKeyCurve(onChange: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener(CURVE_EVENT, onChange);
  return () => window.removeEventListener(CURVE_EVENT, onChange);
}
