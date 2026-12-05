import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  generateEd25519Key,
  sessionId,
  type StoredSession,
} from '@onsocial/sdk/advanced';

const rows = new Map<string, StoredSession>();

vi.mock('@/lib/near-rpc', () => ({
  viewFunctionCallAccessKey: vi.fn(async () => ({
    receiverId: 'core.onsocial.testnet',
    methodNames: ['execute_session'],
    allowanceYocto: '1',
  })),
}));

vi.mock('@onsocial/sdk/advanced', async () => {
  const actual = await vi.importActual<typeof import('@onsocial/sdk/advanced')>(
    '@onsocial/sdk/advanced'
  );
  return {
    ...actual,
    localStorageKeyStore: () => ({
      get: async (id: string) => rows.get(id) ?? null,
      set: async (id: string, value: StoredSession) => {
        rows.set(id, value);
      },
      delete: async (id: string) => {
        rows.delete(id);
      },
    }),
  };
});

import { restorePortalSocialSession } from '@/lib/portal-social-session';

const accountId = 'alice.testnet';

async function storeSession(methodNames: string[] | undefined) {
  const key = await generateEd25519Key();
  const id = sessionId(accountId, 'core', `${accountId}/`);
  const stored: StoredSession = {
    v: 2,
    accountId,
    contract: 'core',
    contractId: 'core.onsocial.testnet',
    network: 'testnet',
    publicKey: key.publicKey,
    secretSeedB64u: key.secretSeedB64u,
    path: `${accountId}/`,
    lastNonce: 1,
    methodNames,
  };
  rows.set(id, stored);
  return id;
}

describe('restorePortalSocialSession method list', () => {
  beforeEach(() => {
    rows.clear();
  });

  it('clears a legacy execute session', async () => {
    const id = await storeSession(['execute']);
    await expect(restorePortalSocialSession(accountId)).resolves.toBeNull();
    expect(rows.has(id)).toBe(false);
  });

  it('clears a session with no methodNames', async () => {
    const id = await storeSession(undefined);
    await expect(restorePortalSocialSession(accountId)).resolves.toBeNull();
    expect(rows.has(id)).toBe(false);
  });

  it('keeps an execute_session session', async () => {
    const id = await storeSession(['execute_session']);
    const session = await restorePortalSocialSession(accountId);
    expect(session).not.toBeNull();
    expect(rows.has(id)).toBe(true);
  });
});
