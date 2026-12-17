'use client';

import type { ReactNode } from 'react';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import { OsChromeListAlert } from '@/components/chrome/os-chrome-whisper';
import {
  LauncherHomeEmpty,
  LauncherHomeError,
} from '@/components/launcher-home/launcher-home-empty';

/** Section chrome shared by mine + activity blocks on launcher Homes. */
export function LauncherHomeSection({
  title,
  'aria-label': ariaLabel,
  children,
}: {
  title?: string;
  'aria-label'?: string;
  children: ReactNode;
}) {
  return (
    <section
      className="launcher-home-section"
      aria-label={ariaLabel ?? title}
    >
      {title ? <h2 className="launcher-home-heading">{title}</h2> : null}
      {children}
    </section>
  );
}

/**
 * Membership rail status: logged out → loading → soft-appear (empty / children).
 * Painted rows keep the rail on soft-fail (whisper overlay); cold fail is in-flow.
 */
export function LauncherHomeMineStatus({
  connected,
  walletSettling,
  loading,
  error,
  onRetry,
  emptyLoggedOut,
  emptyNone,
  loadingLabel,
  loadingSkeleton,
  hasItems,
  children,
}: {
  connected: boolean;
  /** Wallet restore in flight — hold shimmer, not logged-out copy. */
  walletSettling?: boolean;
  loading: boolean;
  error?: string | null;
  onRetry?: () => void;
  emptyLoggedOut: ReactNode;
  emptyNone: ReactNode;
  loadingLabel: ReactNode;
  /** Layout-accurate shimmer while membership loads. */
  loadingSkeleton?: ReactNode;
  hasItems: boolean;
  children: ReactNode;
}) {
  if (walletSettling) {
    if (loadingSkeleton) return <>{loadingSkeleton}</>;
    return <LauncherHomeEmpty>{loadingLabel}</LauncherHomeEmpty>;
  }
  if (!connected) {
    return <LauncherHomeEmpty>{emptyLoggedOut}</LauncherHomeEmpty>;
  }
  if (loading) {
    if (loadingSkeleton) return <>{loadingSkeleton}</>;
    return <LauncherHomeEmpty>{loadingLabel}</LauncherHomeEmpty>;
  }

  if (error && hasItems) {
    return (
      <OsPageBodyAppear>
        <OsChromeListAlert
          message={error}
          retryLabel="Retry"
          onRetry={onRetry}
        />
        {children}
      </OsPageBodyAppear>
    );
  }

  return (
    <OsPageBodyAppear>
      {error ? (
        onRetry ? (
          <LauncherHomeError message={error} onRetry={onRetry} />
        ) : (
          <LauncherHomeEmpty>{error}</LauncherHomeEmpty>
        )
      ) : !hasItems ? (
        <LauncherHomeEmpty>{emptyNone}</LauncherHomeEmpty>
      ) : (
        children
      )}
    </OsPageBodyAppear>
  );
}
