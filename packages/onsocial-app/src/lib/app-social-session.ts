import type { NearConnector_ConnectOptions } from '@hot-labs/near-connect';
import {
  FIRST_PARTY_METHOD_NAMES,
  generateEd25519Key,
  generateMlDsa65Key,
  nearConnectAdapter,
  persistSessionFromKey,
  resolveContractId,
  restoreSession,
  restoreSessionKey,
  revokeSession,
  sessionId,
  sessionKeyTypeFromPublicKey,
  type FunctionCallKeyLimits,
  type GeneratedSessionKey,
  type Session,
  type SessionKeyType,
  type StoredSession,
} from '@onsocial/sdk/advanced';
import type { NearWalletBase } from '@hot-labs/near-connect';
import { APP_ACCESS_COPY } from '@/lib/app-access-copy';
import { ACTIVE_NEAR_NETWORK } from '@/lib/app-config';
import { isWalletUserCancellation } from '@/lib/wallet-errors';
import { extractNearTransactionHashes } from '@/lib/app-near-rpc';
import { FULL_SESSION_KEY_ALLOWANCE_YOCTO } from '@/lib/app-session-sponsor';
import {
  listAccessKeyPublicKeys,
  viewFunctionCallAccessKey,
} from '@/lib/near-access-key';
import {
  readExplicitMlDsaWalletSupport,
  readSignedAccountCurve,
  walletCanAddAndDeleteMlDsaKey,
} from '@/lib/account-key-posture';
import {
  accountMlDsaKeyRejected,
  accountPrefersWalletDirectSigning,
  clearWalletDirectSigning,
  isEd25519FunctionCallKeyRejected,
  isMlDsaKeyRejected,
  rememberMlDsaKeyRejected,
  rememberWalletDirectSigning,
} from '@/lib/wallet-direct-signing';
import {
  accountNeedsAppSessionSponsor,
  fundAppSessionIfNeeded,
  resolveAppSessionKeyAllowanceYocto,
} from '@/lib/welcome-near';
import { appPasskeyLockSessionStore } from '@/lib/app-passkey-lock-session-store';
import {
  appPasskeyLockEnabled,
  appPasskeyLockUnlocked,
  openSecretJson,
  sealSecretJson,
} from '@/lib/app-passkey-lock';
import {
  readLocalItem,
  removeLocalItem,
  writeLocalItem,
} from '@/lib/browser-storage';

export const APP_SOCIAL_SESSION_TTL_MS = 90 * 24 * 60 * 60 * 1000;
const FUNCTION_CALL_KEY_ALLOWANCE_YOCTO =
  FULL_SESSION_KEY_ALLOWANCE_YOCTO.toString();
const SESSION_KEY_ON_CHAIN_POLL_MS = 500;
const SESSION_KEY_ON_CHAIN_TIMEOUT_MS = 15_000;
const PENDING_SESSION_KEY_PREFIX = 'onsocial.app.session.pending.';

export type AppSocialSessionLifecycle = 'active' | 'expired' | 'missing';

export interface AppSessionPlan {
  sessionReady: boolean;
  pendingSessionKey?: GeneratedSessionKey;
}

interface StoredPendingSessionKey {
  publicKey: string;
  secretSeedB64u: string;
}

export function getAppSocialSessionPath(accountId: string): string {
  return `${accountId}/`;
}

export function getAppSocialSessionStore() {
  return appPasskeyLockSessionStore();
}

function appSessionStorageId(accountId: string): string {
  return sessionId(accountId, 'core', getAppSocialSessionPath(accountId));
}

function pendingSessionStorageKey(accountId: string): string {
  return `${PENDING_SESSION_KEY_PREFIX}${accountId}`;
}

function appSessionFunctionCallKey(
  allowanceYocto: string | null = FUNCTION_CALL_KEY_ALLOWANCE_YOCTO
): FunctionCallKeyLimits {
  return {
    methodNames: [...FIRST_PARTY_METHOD_NAMES],
    allowanceYocto,
  };
}

function appSessionBootstrapInput(
  accountId: string,
  functionCallKey?: FunctionCallKeyLimits
) {
  return {
    accountId,
    network: ACTIVE_NEAR_NETWORK,
    contract: 'core' as const,
    path: getAppSocialSessionPath(accountId),
    ttlMs: APP_SOCIAL_SESSION_TTL_MS,
    functionCallKey: functionCallKey ?? appSessionFunctionCallKey(),
    storageDepositYocto: '0',
    store: getAppSocialSessionStore(),
    firstParty: true,
  };
}

function coreContractIdForNetwork(): string | undefined {
  return resolveContractId(ACTIVE_NEAR_NETWORK, 'core');
}

/** Wallet connect options that add the session key in the same sheet. */
export function appSessionConnectOptions(
  pendingSessionKey: GeneratedSessionKey,
  allowanceYocto: string = FUNCTION_CALL_KEY_ALLOWANCE_YOCTO
): NearConnector_ConnectOptions | null {
  const coreContractId = coreContractIdForNetwork();
  if (!coreContractId) {
    return null;
  }

  return {
    addFunctionCallKey: {
      contractId: coreContractId,
      publicKey: pendingSessionKey.publicKey,
      allowMethods: {
        anyMethod: false,
        methodNames: [...FIRST_PARTY_METHOD_NAMES],
      },
      gasAllowance: { kind: 'limited', amount: allowanceYocto },
    },
  };
}

async function hydrateGeneratedSessionKey(
  stored: StoredPendingSessionKey
): Promise<GeneratedSessionKey> {
  const restored = await restoreSessionKey(
    stored.secretSeedB64u,
    stored.publicKey
  );
  return {
    publicKey: restored.publicKey,
    secretSeedB64u: stored.secretSeedB64u,
    sign: restored.sign,
  };
}

function parsePendingSessionKey(
  value: unknown
): StoredPendingSessionKey | null {
  if (!value || typeof value !== 'object') return null;
  const parsed = value as Partial<StoredPendingSessionKey>;
  if (
    typeof parsed.publicKey === 'string' &&
    typeof parsed.secretSeedB64u === 'string'
  ) {
    return {
      publicKey: parsed.publicKey,
      secretSeedB64u: parsed.secretSeedB64u,
    };
  }
  return null;
}

function readStoredPendingSessionKey(
  accountId: string
): StoredPendingSessionKey | null {
  const raw = readLocalItem(pendingSessionStorageKey(accountId));
  if (!raw) return null;
  try {
    return parsePendingSessionKey(JSON.parse(raw) as unknown);
  } catch {
    return null;
  }
}

async function readStoredPendingSessionKeyAsync(
  accountId: string
): Promise<StoredPendingSessionKey | null> {
  const raw = readLocalItem(pendingSessionStorageKey(accountId));
  if (!raw) return null;
  if (appPasskeyLockEnabled()) {
    if (!appPasskeyLockUnlocked()) return null;
    return parsePendingSessionKey(await openSecretJson(raw));
  }
  return readStoredPendingSessionKey(accountId);
}

async function writeStoredPendingSessionKey(
  accountId: string,
  key: Pick<GeneratedSessionKey, 'publicKey' | 'secretSeedB64u'>
): Promise<void> {
  const payload = {
    publicKey: key.publicKey,
    secretSeedB64u: key.secretSeedB64u,
  } satisfies StoredPendingSessionKey;
  if (!appPasskeyLockEnabled()) {
    writeLocalItem(
      pendingSessionStorageKey(accountId),
      JSON.stringify(payload)
    );
    return;
  }
  if (!appPasskeyLockUnlocked()) {
    throw new Error('Passkey lock is locked.');
  }
  writeLocalItem(
    pendingSessionStorageKey(accountId),
    await sealSecretJson(payload)
  );
}

/** Drop a pending gas key when connect lands on a different account. */
export function clearStoredPendingSessionKey(accountId: string): void {
  removeLocalItem(pendingSessionStorageKey(accountId));
}

async function preferredNewSessionKeyType(
  accountId: string
): Promise<SessionKeyType> {
  if (accountMlDsaKeyRejected(accountId)) return 'ed25519';
  let accessKeys: Awaited<ReturnType<typeof listAccessKeyPublicKeys>> = null;
  try {
    accessKeys = await listAccessKeyPublicKeys(accountId);
  } catch {
    accessKeys = null;
  }
  if (
    walletCanAddAndDeleteMlDsaKey({
      accessKeys: accessKeys ?? [],
      signedCurve: readSignedAccountCurve(accountId),
      explicitWalletSupport: readExplicitMlDsaWalletSupport(accountId),
    })
  ) {
    return 'ml-dsa-65';
  }
  return 'ed25519';
}

/** Same pending key across resume attempts so AddKey can complete. */
export async function loadOrCreatePendingSessionKey(
  accountId: string,
  keyType: SessionKeyType = 'ed25519'
): Promise<GeneratedSessionKey> {
  const stored = await readStoredPendingSessionKeyAsync(accountId);
  const storedType = stored
    ? sessionKeyTypeFromPublicKey(stored.publicKey)
    : null;
  const rejectedMlDsa =
    storedType === 'ml-dsa-65' && accountMlDsaKeyRejected(accountId);
  if (stored && !rejectedMlDsa) {
    try {
      return await hydrateGeneratedSessionKey(stored);
    } catch {
      clearStoredPendingSessionKey(accountId);
    }
  } else if (rejectedMlDsa) {
    clearStoredPendingSessionKey(accountId);
  }

  const generated =
    keyType === 'ml-dsa-65'
      ? await generateMlDsa65Key()
      : await generateEd25519Key();
  await writeStoredPendingSessionKey(accountId, generated);
  return generated;
}

async function resolveOnChainSessionAllowanceYocto(
  accountId: string,
  publicKey: string
): Promise<string | null> {
  const coreContractId = coreContractIdForNetwork();
  if (!coreContractId) {
    return FUNCTION_CALL_KEY_ALLOWANCE_YOCTO;
  }

  const onChain = await viewFunctionCallAccessKey(accountId, publicKey);
  if (!onChain || onChain.receiverId !== coreContractId) {
    return null;
  }

  return onChain.allowanceYocto ?? FUNCTION_CALL_KEY_ALLOWANCE_YOCTO;
}

async function sessionKeyValidOnChain(
  accountId: string,
  publicKey: string
): Promise<boolean> {
  const allowance = await resolveOnChainSessionAllowanceYocto(
    accountId,
    publicKey
  );
  return allowance !== null;
}

async function waitForSessionKeyOnChain(
  accountId: string,
  publicKey: string,
  timeoutMs = SESSION_KEY_ON_CHAIN_TIMEOUT_MS
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (await sessionKeyValidOnChain(accountId, publicKey)) {
      return true;
    }
    await new Promise((resolve) => {
      window.setTimeout(resolve, SESSION_KEY_ON_CHAIN_POLL_MS);
    });
  }
  return sessionKeyValidOnChain(accountId, publicKey);
}

async function peekStoredAppSocialSession(
  accountId: string
): Promise<StoredSession | null> {
  return getAppSocialSessionStore().get(appSessionStorageId(accountId));
}

/** Pure classifier for local session metadata (no RPC). */
function isCurrentFirstPartyMethodNames(
  methodNames: readonly string[] | undefined
): boolean {
  return methodNames?.length === 1 && methodNames[0] === 'execute_session';
}

export function classifyStoredSessionLifecycle(
  stored: Pick<StoredSession, 'expiresAtMs'> | null | undefined,
  nowMs = Date.now()
): AppSocialSessionLifecycle {
  if (!stored) return 'missing';
  if (stored.expiresAtMs != null && stored.expiresAtMs < nowMs) {
    return 'expired';
  }
  return 'active';
}

const lifecycleInflight = new Map<string, Promise<AppSocialSessionLifecycle>>();

async function readAppSocialSessionLifecycle(
  accountId: string,
  nowMs: number
): Promise<AppSocialSessionLifecycle> {
  const stored = await peekStoredAppSocialSession(accountId);
  const local = classifyStoredSessionLifecycle(stored, nowMs);
  if (local === 'missing' || !stored) return 'missing';

  let onChain = false;
  try {
    onChain = await sessionKeyValidOnChain(accountId, stored.publicKey);
  } catch (error) {
    console.warn('OnSocial session key check failed', error);
    throw error;
  }

  if (!onChain) {
    // Key gone from the account — drop stale local material.
    await clearAppSocialSession(accountId);
    return 'missing';
  }

  return local;
}

/**
 * Local + on-chain lifecycle. Expired keeps the secret so renew can reuse the
 * same FunctionCall key instead of minting an orphan replacement.
 * Concurrent callers for the same account share one in-flight check.
 */
export async function getAppSocialSessionLifecycle(
  accountId: string,
  nowMs?: number
): Promise<AppSocialSessionLifecycle> {
  if (nowMs != null) {
    return readAppSocialSessionLifecycle(accountId, nowMs);
  }

  const existing = lifecycleInflight.get(accountId);
  if (existing) return existing;

  const pending = readAppSocialSessionLifecycle(accountId, Date.now()).finally(
    () => {
      if (lifecycleInflight.get(accountId) === pending) {
        lifecycleInflight.delete(accountId);
      }
    }
  );
  lifecycleInflight.set(accountId, pending);
  return pending;
}

export async function restoreAppSocialSession(
  accountId: string
): Promise<Session | null> {
  const stored = await peekStoredAppSocialSession(accountId);
  if (!stored) {
    return null;
  }

  // Keep the secret when the 90-day local TTL lapses — renew reuses this key.
  if (classifyStoredSessionLifecycle(stored) === 'expired') {
    return null;
  }

  let remainingAllowanceYocto: string | null;
  try {
    remainingAllowanceYocto = await resolveOnChainSessionAllowanceYocto(
      accountId,
      stored.publicKey
    );
  } catch (error) {
    // Transient RPC failures must not wipe a valid local session.
    console.warn('OnSocial session key check failed', error);
    throw error;
  }

  if (remainingAllowanceYocto === null) {
    await clearAppSocialSession(accountId);
    return null;
  }

  if (!isCurrentFirstPartyMethodNames(stored.methodNames)) {
    await clearAppSocialSession(accountId);
    return null;
  }

  return restoreSession({
    store: getAppSocialSessionStore(),
    accountId,
    contract: 'core',
    path: getAppSocialSessionPath(accountId),
    startingNonce: Date.now(),
    remainingAllowanceYocto,
  });
}

export async function clearAppSocialSession(accountId: string): Promise<void> {
  await getAppSocialSessionStore().delete(appSessionStorageId(accountId));
}

/** Local session public key when metadata is present (including expired). */
export async function getAppSocialSessionPublicKey(
  accountId: string
): Promise<string | null> {
  const stored = await peekStoredAppSocialSession(accountId);
  return stored?.publicKey ?? null;
}

/**
 * DeleteKey-only. Local store is cleared by the caller after chain confirm.
 */
export async function revokeAppSocialSession(input: {
  accountId: string;
  wallet: NearWalletBase;
}): Promise<string[]> {
  const publicKey = await getAppSocialSessionPublicKey(input.accountId);
  if (!publicKey) {
    throw new Error('No OnSocial session key to remove.');
  }
  if (publicKey.toLowerCase().startsWith('ml-dsa-65-hash:')) {
    throw new Error(
      'Cannot remove this session key: DeleteKey needs the full ml-dsa-65 public key.'
    );
  }

  const adapter = nearConnectAdapter(input.wallet, input.accountId, {
    network: ACTIVE_NEAR_NETWORK,
  });

  const result = await revokeSession({
    wallet: adapter,
    publicKey,
    contract: 'core',
    path: getAppSocialSessionPath(input.accountId),
    network: ACTIVE_NEAR_NETWORK,
    accountId: input.accountId,
    clearKeyPermission: false,
    clearStore: false,
  });
  const failure = sessionRevokeFailure(result);
  if (failure) {
    throw new Error(failure);
  }
  return extractNearTransactionHashes(result);
}

function sessionRevokeFailure(result: unknown): string | null {
  let text = '';
  try {
    text = JSON.stringify(result ?? null);
  } catch {
    return null;
  }
  if (!text.includes('"Failure"')) return null;
  return 'Removing the session key failed.';
}

export type AppSessionConnectFn = (
  options: NearConnector_ConnectOptions
) => Promise<unknown>;

/**
 * Renew: on-chain key → local TTL only. Missing key → same
 * `addFunctionCallKey` connect sheet as first-time Allow / connect.
 */
export async function renewAppSocialSession(input: {
  accountId: string;
  connectWithOptions: AppSessionConnectFn;
}): Promise<boolean> {
  const stored = await peekStoredAppSocialSession(input.accountId);
  if (!stored?.publicKey || !stored.secretSeedB64u) {
    return false;
  }

  let sessionKey: GeneratedSessionKey;
  try {
    sessionKey = await hydrateGeneratedSessionKey({
      publicKey: stored.publicKey,
      secretSeedB64u: stored.secretSeedB64u,
    });
  } catch {
    await clearAppSocialSession(input.accountId);
    return false;
  }

  if (await sessionKeyValidOnChain(input.accountId, sessionKey.publicKey)) {
    await persistAppSessionAfterSignIn(input.accountId, sessionKey);
    return true;
  }

  if (accountPrefersWalletDirectSigning(input.accountId)) return false;

  await fundAppSessionIfNeeded(input.accountId);
  return approveAppSessionKey(
    input.accountId,
    sessionKey,
    input.connectWithOptions
  );
}

/** Allow access — same `addFunctionCallKey` path as connect. */
export async function grantAppSocialSession(input: {
  accountId: string;
  connectWithOptions: AppSessionConnectFn;
}): Promise<boolean> {
  clearWalletDirectSigning(input.accountId);
  if (await restoreAppSocialSession(input.accountId)) {
    clearStoredPendingSessionKey(input.accountId);
    return true;
  }

  if ((await getAppSocialSessionLifecycle(input.accountId)) === 'expired') {
    return renewAppSocialSession(input);
  }

  return bootstrapAppSocialSession(input.accountId, input.connectWithOptions);
}

export async function resolveAppSessionPlan(
  accountId: string
): Promise<AppSessionPlan> {
  if (await restoreAppSocialSession(accountId)) {
    return { sessionReady: true };
  }

  // Expired material must not mint a replacement pending key.
  if ((await getAppSocialSessionLifecycle(accountId)) === 'expired') {
    return { sessionReady: false };
  }

  return {
    sessionReady: false,
    pendingSessionKey: await loadOrCreatePendingSessionKey(
      accountId,
      await preferredNewSessionKeyType(accountId)
    ),
  };
}

async function persistAppSessionAfterSignIn(
  accountId: string,
  sessionKey: GeneratedSessionKey
): Promise<Session> {
  const allowanceYocto = await resolveOnChainSessionAllowanceYocto(
    accountId,
    sessionKey.publicKey
  );
  if (allowanceYocto === null) {
    throw new Error(APP_ACCESS_COPY.sessionKeyNotOnChainYet);
  }

  const session = await persistSessionFromKey({
    ...appSessionBootstrapInput(
      accountId,
      appSessionFunctionCallKey(allowanceYocto)
    ),
    sessionKey,
  });
  clearStoredPendingSessionKey(accountId);
  return session;
}

export async function completeAppSessionAfterConnect(
  accountId: string,
  pendingSessionKey: GeneratedSessionKey
): Promise<void> {
  if (await restoreAppSocialSession(accountId)) {
    clearStoredPendingSessionKey(accountId);
    return;
  }

  if (await waitForSessionKeyOnChain(accountId, pendingSessionKey.publicKey)) {
    await persistAppSessionAfterSignIn(accountId, pendingSessionKey);
  }
}

export interface AppSessionBootstrapHooks {
  /** Balance is short. The sponsor gift is about to be sent. */
  onFunding?: () => void;
  /** The next wallet sheet is the session key. */
  onWalletPrompt?: () => void;
  /** Wallet returned. Stay pending while the key is confirmed. */
  onConfirming?: () => void;
}

export async function bootstrapAppSocialSession(
  accountId: string,
  connectWithOptions: (
    options: NearConnector_ConnectOptions
  ) => Promise<unknown>,
  hooks?: AppSessionBootstrapHooks
): Promise<boolean> {
  if (await restoreAppSocialSession(accountId)) {
    clearStoredPendingSessionKey(accountId);
    return true;
  }

  // Expired sessions need an explicit renew (same key) — do not AddKey a twin.
  if ((await getAppSocialSessionLifecycle(accountId)) === 'expired') {
    return false;
  }

  const pendingSessionKey = await loadOrCreatePendingSessionKey(
    accountId,
    await preferredNewSessionKeyType(accountId)
  );

  // User may have approved AddKey earlier while local session metadata was lost.
  if (await sessionKeyValidOnChain(accountId, pendingSessionKey.publicKey)) {
    await persistAppSessionAfterSignIn(accountId, pendingSessionKey);
    return true;
  }

  if (accountPrefersWalletDirectSigning(accountId)) return false;

  if (await accountNeedsAppSessionSponsor(accountId)) {
    hooks?.onFunding?.();
    await fundAppSessionIfNeeded(accountId);
  }

  return approveAppSessionKey(
    accountId,
    pendingSessionKey,
    connectWithOptions,
    hooks
  );
}

async function approveAppSessionKey(
  accountId: string,
  sessionKey: GeneratedSessionKey,
  connectWithOptions: AppSessionConnectFn,
  hooks?: AppSessionBootstrapHooks
): Promise<boolean> {
  const allowanceYocto = await resolveAppSessionKeyAllowanceYocto(accountId);
  const addKeyOptions = appSessionConnectOptions(sessionKey, allowanceYocto);
  if (!addKeyOptions) return false;

  hooks?.onWalletPrompt?.();
  try {
    await connectWithOptions(addKeyOptions);
  } catch (error) {
    if (isWalletUserCancellation(error)) throw error;
    if (
      sessionKeyTypeFromPublicKey(sessionKey.publicKey) === 'ml-dsa-65' &&
      isMlDsaKeyRejected(error)
    ) {
      rememberMlDsaKeyRejected(accountId);
      return retryEd25519SessionKey(accountId, connectWithOptions, hooks);
    }
    if (!isEd25519FunctionCallKeyRejected(error)) throw error;
    rememberWalletDirectSigning(accountId);
    return false;
  }
  hooks?.onConfirming?.();
  await completeAppSessionAfterConnect(accountId, sessionKey);
  return Boolean(await restoreAppSocialSession(accountId));
}

async function retryEd25519SessionKey(
  accountId: string,
  connectWithOptions: AppSessionConnectFn,
  hooks?: AppSessionBootstrapHooks
): Promise<boolean> {
  clearStoredPendingSessionKey(accountId);
  const sessionKey = await generateEd25519Key();
  await writeStoredPendingSessionKey(accountId, sessionKey);
  const allowanceYocto = await resolveAppSessionKeyAllowanceYocto(accountId);
  const addKeyOptions = appSessionConnectOptions(sessionKey, allowanceYocto);
  if (!addKeyOptions) return false;
  try {
    await connectWithOptions(addKeyOptions);
  } catch (error) {
    if (isWalletUserCancellation(error)) throw error;
    if (isMlDsaKeyRejected(error)) throw error;
    if (!isEd25519FunctionCallKeyRejected(error)) throw error;
    rememberWalletDirectSigning(accountId);
    return false;
  }
  hooks?.onConfirming?.();
  await completeAppSessionAfterConnect(accountId, sessionKey);
  return Boolean(await restoreAppSocialSession(accountId));
}
