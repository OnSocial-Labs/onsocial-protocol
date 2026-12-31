'use client';

import { FingerprintIcon, PulsingDots } from '@onsocial/ui';
import { AccountAvatar } from '@/components/profile/account-avatar';
import { DOCK_CONNECT_CTA } from '@/components/wallet/dock-connect-voice';
import { useAppAccountSheet } from '@/contexts/app-account-sheet-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useViewerProfileShellContext } from '@/contexts/viewer-profile-shell-context';
import { fallbackLabel } from '@/lib/profile-display';

/** Home leading control — opens account sheet (same as dock account zone). */
export function HomeFeedMeAvatar() {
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
        <span className="home-feed-me-avatar" aria-hidden>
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
        className="home-feed-me-avatar is-connect"
        aria-label={DOCK_CONNECT_CTA}
        aria-busy={isConnecting || undefined}
        disabled={isConnecting}
        onClick={() => void connect()}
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
      className="home-feed-me-avatar is-you"
      aria-label={`You, @${label}`}
      aria-haspopup="dialog"
      aria-expanded={open}
      title={`@${label}`}
      onClick={() => openAccountSheet()}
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
