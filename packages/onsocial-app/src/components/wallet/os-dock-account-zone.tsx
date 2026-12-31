'use client';

import { FingerprintIcon, PulsingDots } from '@onsocial/ui';
import { AccountAvatar } from '@/components/profile/account-avatar';
import { DOCK_CONNECT_CTA } from '@/components/wallet/dock-connect-voice';
import { useAppAccountSheet } from '@/contexts/app-account-sheet-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useViewerProfileShellContext } from '@/contexts/viewer-profile-shell-context';
import { useKnownWalletAccount } from '@/hooks/use-wallet-storage-hint';
import { fallbackLabel } from '@/lib/profile-display';

interface OsDockAccountZoneProps {
  pageAccountId?: string;
}

/** Left segment of the unified OS dock pill — account sheet or connect. */
export function OsDockAccountZone({ pageAccountId }: OsDockAccountZoneProps) {
  const { accountId, isConnected, isLoading, isConnecting, connect } =
    useAppWallet();
  const knownAccount = useKnownWalletAccount();
  const paintedAccountId =
    isConnected && accountId
      ? accountId
      : isLoading
        ? (accountId ?? knownAccount)
        : null;
  const { open, openAccountSheet } = useAppAccountSheet();
  const viewerShell = useViewerProfileShellContext();
  const avatarUrl = viewerShell?.avatarUrl ?? null;
  const shellLoading =
    Boolean(isLoading || viewerShell?.isLoading) && !avatarUrl;

  if (!paintedAccountId) {
    // No wallet hint: first HTML is signed out. Connect stays on the dock
    // while the connector is still settling, so the seat does not shimmer
    // and then swap.
    return (
      <button
        type="button"
        className="portfolio-summon-account is-connect"
        aria-label={DOCK_CONNECT_CTA}
        aria-busy={isConnecting || undefined}
        disabled={isConnecting}
        onClick={() => {
          void connect();
        }}
      >
        {isConnecting ? (
          <PulsingDots size="sm" label={DOCK_CONNECT_CTA} />
        ) : (
          <FingerprintIcon className="app-wallet-connect-glyph" aria-hidden />
        )}
      </button>
    );
  }

  const label = fallbackLabel(paintedAccountId);

  return (
    <button
      type="button"
      className="portfolio-summon-account is-you"
      aria-label={`You, @${label}`}
      aria-haspopup="dialog"
      aria-expanded={open}
      title={`@${label}`}
      onClick={() => {
        openAccountSheet({ pageAccountId });
      }}
    >
      <AccountAvatar
        accountId={paintedAccountId}
        kind={viewerShell?.kind}
        src={avatarUrl}
        fallbackInitial={label}
        shellLoading={shellLoading}
        size="sm"
        className="os-nav-face"
        priority="eager"
      />
    </button>
  );
}
