import type { NearConnector, NearWalletBase } from '@hot-labs/near-connect';

const SELECTED_WALLET_KEY = 'selected-wallet';
const NEAR_CLI_WALLET_ID = 'near-cli';

function readItem(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeItem(key: string, value: string | null): void {
  try {
    if (value == null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // ignore
  }
}

function takeCliStorage(prefix: string): Array<[string, string]> {
  try {
    const entries: Array<[string, string]> = [];
    for (const key of Object.keys(window.localStorage)) {
      if (!key.startsWith(prefix)) continue;
      const value = window.localStorage.getItem(key);
      if (value != null) entries.push([key, value]);
      window.localStorage.removeItem(key);
    }
    return entries;
  } catch {
    return [];
  }
}

export interface WalletSwitchAttempt {
  /** Keep the newly picked wallet and release the previous one. */
  commit: (nextWallet: NearWalletBase) => Promise<void>;
  /** Put back the wallet that was connected before Switch. */
  rollback: (options?: { abandoned?: boolean }) => void;
  /** A timed-out picker settled later; undo what it wrote unless superseded. */
  settleAbandoned: (superseded: boolean) => void;
}

/**
 * Switch keeps the current wallet until a new account is picked.
 * NEAR CLI reuses the account stored on this device, so only that wallet's
 * sign-in starts from empty storage; a failed switch restores it.
 */
export async function beginWalletSwitch(
  connector: NearConnector,
  previousWallet: NearWalletBase | null
): Promise<WalletSwitchAttempt> {
  await Promise.resolve(connector.whenManifestLoaded).catch(() => undefined);
  const previousSelected = readItem(SELECTED_WALLET_KEY);
  const cliPrefix = `${NEAR_CLI_WALLET_ID}:cli:${connector.network}:`;
  const cli = connector.wallets?.find(
    (wallet) => wallet.manifest?.id === NEAR_CLI_WALLET_ID
  );
  let stash: Array<[string, string]> | null = null;
  let rolledBack = false;

  const restore = () => {
    if (stash) {
      takeCliStorage(cliPrefix);
      for (const [key, value] of stash) writeItem(key, value);
    }
    writeItem(SELECTED_WALLET_KEY, previousSelected);
  };

  const originalSignIn = cli?.signIn;
  const switchSignIn: NearWalletBase['signIn'] = async (data) => {
    if (rolledBack) throw new Error('User rejected');
    stash ??= takeCliStorage(cliPrefix);
    return originalSignIn!.call(cli, data);
  };
  const unwrap = () => {
    if (cli && originalSignIn && cli.signIn === switchSignIn) {
      cli.signIn = originalSignIn;
    }
  };
  if (cli && originalSignIn) cli.signIn = switchSignIn;

  return {
    async commit(nextWallet) {
      unwrap();
      if (stash && nextWallet !== cli) {
        for (const [key, value] of stash) writeItem(key, value);
      }
      if (!previousWallet || previousWallet === nextWallet) return;
      // A slow sign-out on the old wallet must not hold up the new account.
      try {
        void Promise.resolve(
          previousWallet.signOut({ network: connector.network })
        ).catch(() => undefined);
      } catch {
        // The new wallet is already connected.
      }
    },
    rollback(options) {
      rolledBack = true;
      if (!options?.abandoned) unwrap();
      restore();
    },
    settleAbandoned(superseded) {
      unwrap();
      if (!superseded) restore();
    },
  };
}
