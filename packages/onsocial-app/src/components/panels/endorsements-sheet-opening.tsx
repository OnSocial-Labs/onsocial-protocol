'use client';

import { useEffect, useState, useSyncExternalStore } from 'react';
import { usePathname } from 'next/navigation';
import { EndorsementsOverlayFrame } from '@/components/overlay/endorsements-overlay-frame';
import { EndorsementListSkeleton } from '@/components/panels/endorsement-list-row';
import { EndorsementsPanel } from '@/components/panels/endorsements-panel';
import {
  getBrowserPath,
  getBrowserPathServerSnapshot,
  subscribeBrowserPath,
} from '@/lib/browser-path';
import { parseEndorsementsMode } from '@/lib/load-endorsements-page';
import type { EndorsementsMode } from '@/lib/endorsements-panel-data';
import { usePortfolioProfileSeed } from '@/contexts/portfolio-profile-seed-context';
import { accountIdFromPath, panelLabel } from '@/lib/overlay-routes';

/** Settled seat class while the list is still a skeleton (loading + Suspense). */
export function EndorsementsPanelSeat() {
  return (
    <div className="endorsements-panel">
      <EndorsementListSkeleton />
    </div>
  );
}

function endorsementsModeFromBrowser(): EndorsementsMode {
  if (typeof window === 'undefined') return 'received';
  return (
    parseEndorsementsMode(
      new URLSearchParams(window.location.search).get('mode')
    ) ?? 'received'
  );
}

/**
 * Soft-open chrome while `@overlay/(.)endorsements` RSC lags or aborts.
 * Paint the seat on the gesture, then hand off to the live client panel so
 * Endorse / menu / stubbed rows work even when OverlayInterceptRoot never
 * lands. Address bar wins over the layout accountId — same soft-URL rule as
 * StandingSheetOpening (face pair replaceState does not remount layout).
 */
export function EndorsementsSheetOpening({
  accountId: accountIdProp,
}: {
  accountId?: string;
} = {}) {
  const routerPath = usePathname() ?? '';
  const browserPath = useSyncExternalStore(
    subscribeBrowserPath,
    getBrowserPath,
    getBrowserPathServerSnapshot
  );
  const pathname = browserPath || routerPath;
  const accountId = accountIdFromPath(pathname) || accountIdProp;
  const seed = usePortfolioProfileSeed(accountId ?? '');
  const [live, setLive] = useState(false);
  const [initialMode, setInitialMode] = useState<EndorsementsMode>('received');
  useEffect(() => {
    setInitialMode(endorsementsModeFromBrowser());
    const frame = requestAnimationFrame(() => setLive(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  if (!accountId) {
    // Still paint the settled seat class so soft-open e2e / first paint
    // never wait on a missing account parse while the URL catches up.
    return <EndorsementsPanelSeat />;
  }
  const title = panelLabel('endorsements');

  return (
    <EndorsementsOverlayFrame ariaTitle={title} title={title}>
      {live ? (
        <EndorsementsPanel
          accountId={accountId}
          profileName={seed?.displayName ?? null}
          avatarUrl={seed?.avatarUrl ?? null}
          initialMode={initialMode}
        />
      ) : (
        <EndorsementsPanelSeat />
      )}
    </EndorsementsOverlayFrame>
  );
}
