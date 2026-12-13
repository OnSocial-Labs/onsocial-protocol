/** No post-quantum key on the account. The status pill stays unmounted. */
export type AccountKeyPosture = 'ed25519' | 'mixed' | 'pq';

export type AccountKeyCurve = 'ed25519' | 'ml-dsa-65';

export type AccountAccessKeyPermission = 'FullAccess' | 'FunctionCall';

/** Chain list entry. A bare string has no permission and still counts as PQ. */
export type AccountAccessKeyRecord =
  | string
  | {
      publicKey: string;
      permission?: AccountAccessKeyPermission;
    };

const CURVE_EVENT = 'onsocial:account-key-curve';

const signedCurveByAccount = new Map<string, AccountKeyCurve>();
const explicitMlDsaWallet = new Set<string>();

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

function recordPublicKey(entry: AccountAccessKeyRecord): string {
  return typeof entry === 'string' ? entry : entry.publicKey;
}

function recordPermission(
  entry: AccountAccessKeyRecord
): AccountAccessKeyPermission | undefined {
  return typeof entry === 'string' ? undefined : entry.permission;
}

/**
 * A FunctionCall ML-DSA key is this app's own session key. It must not
 * flip posture. String entries have no permission and still count.
 */
function countsAsPostQuantum(entry: AccountAccessKeyRecord): boolean {
  const curve = keyCurve(recordPublicKey(entry).trim());
  if (curve !== 'ml-dsa-65') return false;
  return recordPermission(entry) !== 'FunctionCall';
}

/**
 * `ed25519` means no qualifying ML-DSA key (including secp256k1-only accounts).
 * Mixed is at least one classical key and one FullAccess `ml-dsa-65` /
 * `ml-dsa-65-hash`. A FunctionCall ML-DSA key does not count.
 */
export function classifyAccessKeyPosture(
  publicKeys: readonly AccountAccessKeyRecord[]
): AccountKeyPosture {
  let classical = false;
  let postQuantum = false;
  for (const entry of publicKeys) {
    if (countsAsPostQuantum(entry)) {
      postQuantum = true;
      continue;
    }
    const curve = keyCurve(recordPublicKey(entry).trim());
    if (curve === 'ed25519' || curve === 'other') classical = true;
  }
  if (postQuantum && classical) return 'mixed';
  if (postQuantum) return 'pq';
  return 'ed25519';
}

/**
 * The wallet can AddKey an ml-dsa-65 session key and later DeleteKey it.
 * Only a FullAccess PQ key, an ml-dsa NEP-413 signed curve, or explicit
 * wallet support qualifies. A FunctionCall key cannot satisfy its own gate.
 */
export function walletCanAddAndDeleteMlDsaKey(input: {
  accessKeys?: readonly AccountAccessKeyRecord[];
  signedCurve?: AccountKeyCurve | null;
  explicitWalletSupport?: boolean;
}): boolean {
  if (input.explicitWalletSupport) return true;
  if (input.signedCurve === 'ml-dsa-65') return true;
  return (input.accessKeys ?? []).some((entry) => {
    if (recordPermission(entry) !== 'FullAccess') return false;
    return keyCurve(recordPublicKey(entry).trim()) === 'ml-dsa-65';
  });
}

export function noteExplicitMlDsaWalletSupport(accountId: string): void {
  explicitMlDsaWallet.add(accountId.trim().toLowerCase());
}

export function readExplicitMlDsaWalletSupport(accountId: string): boolean {
  return explicitMlDsaWallet.has(accountId.trim().toLowerCase());
}

export function clearExplicitMlDsaWalletSupport(accountId?: string): void {
  if (!accountId) {
    explicitMlDsaWallet.clear();
    return;
  }
  explicitMlDsaWallet.delete(accountId.trim().toLowerCase());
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
