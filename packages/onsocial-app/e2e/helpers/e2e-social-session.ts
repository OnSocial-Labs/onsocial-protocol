import {
  generateEd25519Key,
  sessionId,
} from '../../../onsocial-sdk/dist/advanced/index.js';
import type { Page } from '@playwright/test';
import { E2E_AUTH_SESSION_KEY } from '../../src/lib/e2e-auth-session-key';

const SESSION_PREFIX = 'onsocial.app.session.';
const CORE_TESTNET = 'core.onsocial.testnet';
const sessionPublicKeys = new WeakMap<Page, string>();

/**
 * Restorable App session for signed-in e2e. Call after `seedE2eMockSigner`,
 * which clears leftover session rows. Pair with a FunctionCall access-key
 * stub so restore can keep the session.
 */
export async function seedE2eSocialSession(
  page: Page,
  accountId: string
): Promise<void> {
  const sessionKey = await generateEd25519Key();
  const path = `${accountId}/`;
  const storedSession = {
    v: 2 as const,
    accountId,
    contract: 'core' as const,
    contractId: CORE_TESTNET,
    network: 'testnet' as const,
    publicKey: sessionKey.publicKey,
    secretSeedB64u: sessionKey.secretSeedB64u,
    path,
    lastNonce: 0,
    methodNames: ['execute_session'],
    expiresAtMs: Date.now() + 60 * 60 * 1000,
  };
  const storageId = sessionId(accountId, 'core', path);
  sessionPublicKeys.set(page, sessionKey.publicKey);
  await page.addInitScript(
    ([authKey, sessionKeyName, session, id]) => {
      window.localStorage.setItem(authKey, '1');
      window.localStorage.setItem(
        `${sessionKeyName}${id}`,
        JSON.stringify(session)
      );
    },
    [E2E_AUTH_SESSION_KEY, SESSION_PREFIX, storedSession, storageId] as const
  );
}

/** Session restore looks up a FunctionCall key, not FullAccess. */
export const E2E_SESSION_ACCESS_KEY_PERMISSION = {
  FunctionCall: {
    receiver_id: CORE_TESTNET,
    method_names: ['execute_session'],
    allowance: '250000000000000000000000',
  },
};

/** Device listing keeps only FullAccess keys. Session restore needs FunctionCall. */
export function e2eAccessKeyPermission(
  page: Page,
  publicKey: string | undefined
): 'FullAccess' | typeof E2E_SESSION_ACCESS_KEY_PERMISSION {
  const sessionKey = sessionPublicKeys.get(page);
  if (sessionKey && publicKey === sessionKey) {
    return E2E_SESSION_ACCESS_KEY_PERMISSION;
  }
  return 'FullAccess';
}
