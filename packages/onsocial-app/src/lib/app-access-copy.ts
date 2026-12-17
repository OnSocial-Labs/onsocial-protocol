import type { AppSocialSessionLifecycle } from '@/lib/app-social-session';

/** App access — sheet body, account menu hints, and shared vocabulary. */
export const APP_ACCESS_COPY = {
  active: 'Day-to-day OnSocial without a wallet prompt each time.',
  expired:
    'Expired on this device. Renew keeps this key, or remove access.',
  missing:
    'Allow access adds a session key on this device—post, stand, buy tickets, and more without a wallet prompt each time.',
  /** Shown under the status hint on the nested sheet only. */
  walletCaveat:
    'Allow, renew, or remove still opens your wallet. Some payments can too.',
  removeWalletHint: 'Your wallet will ask to delete this OnSocial session key.',
  menuCalm: 'Day-to-day OnSocial without a wallet prompt each time.',
  menuAttention: 'Allow access so this device can sign for you.',
  /** Wallet connect / session bootstrap success toast. */
  sessionReady: "You're set—no wallet prompt on every action.",
  /** Pending toast while the wallet shows AddKey during connect / Allow access. */
  walletAddKeyToast:
    'One more wallet step—day-to-day use without a prompt each time.',
  /** Session-required surfaces (DMs, push, notifications). */
  sessionRequired:
    'Allow App access in Account so this device can sign for you.',
  /** Gateway JWT when silent session auth is unavailable. */
  gatewaySessionRequired:
    'Allow App access in Account to use messages and alerts.',
  /** Log out confirm on the account shortcut dock. */
  logoutDisconnectBody:
    "You'll need to connect again to use OnSocial on this device.",
  /** Primary control label — wallet sheet and Show pass recovery. */
  allowAccessLabel: 'Allow access',
  sessionKeyNotOnChainYet:
    'Session key is not on-chain yet. Open Account → App access and approve it, then try again.',
  /** Show pass when wallet is connected but signing session is missing. */
  showPassEnableSession:
    'App access not ready. Allow access in Account, then sign your door code.',
} as const;

export function appAccessAttentionNeeded(
  hasSocialSession: boolean,
  lifecycle: AppSocialSessionLifecycle | null
): boolean {
  return (
    !hasSocialSession ||
    lifecycle === 'missing' ||
    lifecycle === 'expired'
  );
}

export function appAccessMenuHint(accessNeeded: boolean): string {
  return accessNeeded
    ? APP_ACCESS_COPY.menuAttention
    : APP_ACCESS_COPY.menuCalm;
}