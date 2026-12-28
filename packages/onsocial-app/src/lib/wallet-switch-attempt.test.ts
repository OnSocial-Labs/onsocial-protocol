import type { NearConnector, NearWalletBase } from '@hot-labs/near-connect';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { beginWalletSwitch } from '@/lib/wallet-switch-attempt';

const CLI_ACCOUNT = 'near-cli:cli:testnet:accountId';
const CLI_KEY = 'near-cli:cli:testnet:functionCallKey';

function memoryStorage() {
  const store: Record<string, string> = {};
  Object.defineProperties(store, {
    getItem: { value: (key: string) => store[key] ?? null },
    setItem: {
      value: (key: string, value: string) => {
        store[key] = value;
      },
    },
    removeItem: {
      value: (key: string) => {
        delete store[key];
      },
    },
  });
  return store as unknown as Storage;
}

function wallet(id: string, storage: Storage) {
  return {
    manifest: { id },
    signIn: vi.fn(async () => [
      { accountId: storage.getItem(CLI_ACCOUNT) ?? 'fresh.testnet' },
    ]),
    signOut: vi.fn(async () => {}),
  } as unknown as NearWalletBase;
}

describe('wallet switch attempt', () => {
  let storage: Storage;
  let cli: NearWalletBase;
  let other: NearWalletBase;
  let connector: NearConnector;

  beforeEach(() => {
    storage = memoryStorage();
    vi.stubGlobal('window', { localStorage: storage });
    storage.setItem('selected-wallet', 'near-cli');
    storage.setItem(CLI_ACCOUNT, 'alice.testnet');
    storage.setItem(CLI_KEY, '{}');
    cli = wallet('near-cli', storage);
    other = wallet('meteor-wallet', storage);
    connector = {
      network: 'testnet',
      wallets: [other, cli],
      whenManifestLoaded: Promise.resolve(),
    } as unknown as NearConnector;
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('lets NEAR CLI pick a new account and restores it on cancel', async () => {
    const original = cli.signIn;
    const attempt = await beginWalletSwitch(connector, cli);
    expect(storage.getItem(CLI_ACCOUNT)).toBe('alice.testnet');
    await expect(cli.signIn({})).resolves.toEqual([
      { accountId: 'fresh.testnet' },
    ]);
    storage.setItem(CLI_ACCOUNT, 'partial.testnet');
    attempt.rollback();
    expect(storage.getItem(CLI_ACCOUNT)).toBe('alice.testnet');
    expect(storage.getItem(CLI_KEY)).toBe('{}');
    expect(cli.signIn).toBe(original);
    expect(cli.signOut).not.toHaveBeenCalled();
  });

  it('restores the selected wallet when another wallet is cancelled', async () => {
    const attempt = await beginWalletSwitch(connector, cli);
    storage.setItem('selected-wallet', 'meteor-wallet');
    await other.signIn({});
    expect(storage.getItem(CLI_ACCOUNT)).toBe('alice.testnet');
    attempt.rollback();
    expect(storage.getItem('selected-wallet')).toBe('near-cli');
  });

  it('releases the previous wallet only after a different one is picked', async () => {
    const attempt = await beginWalletSwitch(connector, cli);
    storage.setItem('selected-wallet', 'meteor-wallet');
    await attempt.commit(other);
    expect(cli.signOut).toHaveBeenCalledWith({ network: 'testnet' });
    expect(storage.getItem('selected-wallet')).toBe('meteor-wallet');
  });

  it('undoes a timed-out picker that settles later', async () => {
    const original = cli.signIn;
    const attempt = await beginWalletSwitch(connector, cli);
    attempt.rollback({ abandoned: true });
    storage.setItem('selected-wallet', 'near-cli');
    await expect(cli.signIn({})).rejects.toThrow('User rejected');
    storage.setItem('selected-wallet', 'meteor-wallet');
    attempt.settleAbandoned(false);
    expect(storage.getItem('selected-wallet')).toBe('near-cli');
    expect(cli.signIn).toBe(original);
  });
});
