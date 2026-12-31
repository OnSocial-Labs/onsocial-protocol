export type AppNearNetwork = 'testnet' | 'mainnet';

export const ACTIVE_NEAR_NETWORK: AppNearNetwork =
  process.env.NEXT_PUBLIC_NEAR_NETWORK === 'mainnet' ? 'mainnet' : 'testnet';

export const ACTIVE_API_URL =
  process.env.NEXT_PUBLIC_API_URL ??
  (ACTIVE_NEAR_NETWORK === 'mainnet'
    ? 'https://api.onsocial.id'
    : 'https://testnet.onsocial.id');

export const ACTIVE_BACKEND_URL =
  process.env.NEXT_PUBLIC_BACKEND_URL ??
  (ACTIVE_NEAR_NETWORK === 'mainnet'
    ? 'https://api.onsocial.id'
    : 'https://testnet.onsocial.id');

export const ACTIVE_NEAR_EXPLORER_URL =
  ACTIVE_NEAR_NETWORK === 'mainnet'
    ? 'https://nearblocks.io'
    : 'https://testnet.nearblocks.io';

/** Nearblocks txn URL, or null when no hash. */
export function nearExplorerTxHref(
  txHash: string | null | undefined
): string | null {
  const hash = typeof txHash === 'string' ? txHash.trim() : '';
  if (!hash) return null;
  return `${ACTIVE_NEAR_EXPLORER_URL}/txns/${hash}`;
}

const NEAR_RECEIPT_ID = /^[1-9A-HJ-NP-Za-km-z]{32,64}$/;

/**
 * Nearblocks opens a receipt at `/hash/{id}` and lands on its transaction.
 * Stub ids from tests are not receipt ids.
 */
export function nearExplorerReceiptHref(
  receiptId: string | null | undefined
): string | null {
  const id = typeof receiptId === 'string' ? receiptId.trim() : '';
  if (!NEAR_RECEIPT_ID.test(id)) return null;
  return `${ACTIVE_NEAR_EXPLORER_URL}/hash/${id}`;
}

export const SOCIAL_TOKEN_CONTRACT =
  ACTIVE_NEAR_NETWORK === 'mainnet'
    ? 'token.onsocial.near'
    : 'token.onsocial.testnet';

export const SOCIAL_SPEND_CONTRACT =
  ACTIVE_NEAR_NETWORK === 'mainnet'
    ? 'social-spend.onsocial.near'
    : 'social-spend.onsocial.testnet';

/** Lock-and-earn boost contract (portfolio boost sheet). */
export const BOOST_CONTRACT =
  ACTIVE_NEAR_NETWORK === 'mainnet'
    ? 'boost.onsocial.near'
    : 'boost.onsocial.testnet';

export const APP_REWARDS_CONTRACT =
  ACTIVE_NEAR_NETWORK === 'mainnet'
    ? 'rewards.onsocial.near'
    : 'rewards.onsocial.testnet';

/** Same on-chain app_id as portal platform credits. */
export const APP_REWARDS_CONTRACT_APP_ID = 'onsocial_portal';

/** Outer signer for session-relayed (NEP-366) transactions. */
export const RELAYER_ACCOUNT =
  ACTIVE_NEAR_NETWORK === 'mainnet'
    ? 'relayer.onsocial.near'
    : 'relayer.onsocial.testnet';

/** Protocol governance DAO (Sputnik). */
export const GOVERNANCE_DAO_ACCOUNT =
  process.env.NEXT_PUBLIC_GOVERNANCE_DAO_ACCOUNT ??
  (ACTIVE_NEAR_NETWORK === 'mainnet'
    ? 'governance.onsocial.near'
    : 'governance.onsocial.testnet');

/** Protocol treasury DAO (Sputnik). */
export const TREASURY_DAO_ACCOUNT =
  process.env.NEXT_PUBLIC_TREASURY_DAO_ACCOUNT ??
  (ACTIVE_NEAR_NETWORK === 'mainnet'
    ? 'treasury.onsocial.near'
    : 'treasury.onsocial.testnet');

/** Sputnik staking contract wired to governance DAO delegation. */
export const STAKING_GOVERNANCE_DAO_ACCOUNT =
  process.env.NEXT_PUBLIC_STAKING_GOVERNANCE_DAO_ACCOUNT ??
  (ACTIVE_NEAR_NETWORK === 'mainnet'
    ? 'staking-governance.onsocial.near'
    : 'staking-governance.onsocial.testnet');

/** Sputnik staking contract wired to treasury DAO delegation. */
export const STAKING_TREASURY_DAO_ACCOUNT =
  process.env.NEXT_PUBLIC_STAKING_TREASURY_DAO_ACCOUNT ??
  (ACTIVE_NEAR_NETWORK === 'mainnet'
    ? 'staking-treasury.onsocial.near'
    : 'staking-treasury.onsocial.testnet');

/** Fallback proposal bond when DAO policy is unavailable (1 NEAR). */
export const GOVERNANCE_PROPOSAL_BOND =
  process.env.NEXT_PUBLIC_GOVERNANCE_PROPOSAL_BOND ??
  '1000000000000000000000000';

/**
 * Sputnik DAO factory — `create` deploys `{slug}.{factory}`.
 * Mainnet: `name.sputnik-dao.near` · Testnet: `name.sputnikv2.testnet`.
 */
export const SPUTNIK_DAO_FACTORY =
  process.env.NEXT_PUBLIC_SPUTNIK_DAO_FACTORY ??
  (ACTIVE_NEAR_NETWORK === 'mainnet'
    ? 'sputnik-dao.near'
    : 'sputnikv2.testnet');

/** Attached deposit for factory `create` (6 NEAR — storage for classic deploy). */
export const SPUTNIK_DAO_FACTORY_CREATE_DEPOSIT =
  process.env.NEXT_PUBLIC_SPUTNIK_DAO_FACTORY_CREATE_DEPOSIT ??
  '6000000000000000000000000';

/** Human NEAR amount matching `SPUTNIK_DAO_FACTORY_CREATE_DEPOSIT` (UI copy). */
export const SPUTNIK_DAO_FACTORY_CREATE_DEPOSIT_NEAR = '6';

/** Default proposal bond baked into factory-create policy (0.1 NEAR). */
export const SPUTNIK_DAO_FACTORY_PROPOSAL_BOND_NEAR = '0.1';
