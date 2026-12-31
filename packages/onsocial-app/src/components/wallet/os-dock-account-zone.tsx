'use client';

import { FingerprintIcon, PulsingDots } from '@onsocial/ui';
import { AccountAvatar } from '@/components/profile/account-avatar';
import { DOCK_CONNECT_CTA } from '@/components/wallet/dock-connect-voice';
import { useAppAccountSheet } from '@/contexts/app-account-sheet-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useViewerProfileShellContext } from '@/contexts/viewer-profile-shell-context';
import { fallbackLabel } from '@/lib/profile-display';

interface OsDockAccountZoneProps {
  pageAccountId?: string;
}

/** Left segment of the unified OS dock pill — account sheet or connect. */
export function OsDockAccountZone({ pageAccountId }: OsDockAccountZoneProps) {
  const { accountId, isConnected, isLoading, isConnecting, connect } =
    useAppWallet();
  const { open, openAccountSheet } = useAppAccountSheet();
  const viewerShell = useViewerProfileShellContext();
  const avatarUrl = viewerShell?.avatarUrl ?? null;
  const shellLoading =
    Boolean(isLoading || viewerShell?.isLoading) && !avatarUrl;

  if (!isConnected || !accountId) {
    if (isLoading) {
      return (
        <span className="portfolio-summon-account" aria-hidden>
          <AccountAvatar
            className="os-nav-face"
            size="sm"
            shellLoading
            priority="eager"
          />
        </span>
      );
    }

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

  const label = fallbackLabel(accountId);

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
        accountId={accountId}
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
