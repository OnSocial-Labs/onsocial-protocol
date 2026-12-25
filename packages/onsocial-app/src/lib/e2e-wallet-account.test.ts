import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  clearE2eWalletAccountId,
  E2E_WALLET_ACCOUNT_KEY,
  e2eWalletPaintAllowed,
  readE2eWalletAccountId,
} from './e2e-wallet-account';

describe('e2eWalletPaintAllowed', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('allows paint outside production', () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('NEXT_PUBLIC_E2E_WALLET', '');
    expect(e2eWalletPaintAllowed()).toBe(true);
  });

  it('blocks production without the public flag', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_E2E_WALLET', '');
    expect(e2eWalletPaintAllowed()).toBe(false);
  });

  it('allows production when CI sets NEXT_PUBLIC_E2E_WALLET=1', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('NEXT_PUBLIC_E2E_WALLET', '1');
    expect(e2eWalletPaintAllowed()).toBe(true);
  });
});

describe('clearE2eWalletAccountId', () => {
  it('drops the paint seed so Switch and Log out can leave', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, value: string) => {
          store.set(key, value);
        },
        removeItem: (key: string) => {
          store.delete(key);
        },
      },
    });
    window.localStorage.setItem(E2E_WALLET_ACCOUNT_KEY, 'holder.testnet');
    expect(readE2eWalletAccountId()).toBe('holder.testnet');
    clearE2eWalletAccountId();
    expect(readE2eWalletAccountId()).toBeNull();
    vi.unstubAllGlobals();
  });
});
