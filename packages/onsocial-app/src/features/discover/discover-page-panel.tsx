'use client';

import { useCallback, useLayoutEffect, useRef, type RefObject } from 'react';
import { useRouter } from 'next/navigation';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { feedColumnSession } from '@/components/providers/feed-column-session';
import { useOsInAppPop } from '@/components/providers/os-face-leave-provider';
import { navigateAppHref } from '@/lib/profile-place-open';
import { DiscoverPanelContent } from '@/features/discover/discover-panel-content';
import {
  DiscoverHeaderTabs,
  DiscoverNavSearch,
} from '@/features/discover/discover-screen-chrome';
import { DiscoverPanelRoot } from '@/features/discover/discover-panel';
import {
  DISCOVER_TAB_QUERY_KEY,
  parseDiscoverTab,
} from '@/features/discover/discover-tabs';
import { usePlaceDepth } from '@/features/home/post-thread-layer';
import type { GuildSummaryCardModel } from '@/features/guilds/guild-summary-card';
import { APP_HOME_PATH } from '@/lib/app-routes';
import {
  discoverTabHistoryCanPop,
  resetDiscoverTabHistory,
} from '@/lib/discover-tab-history';
import type { DiscoverProfilesResponse } from '@/lib/discover-profiles';
import type { DiscoverTrendingSeed } from '@/lib/discover-trending-server';

function DiscoverPageScreen({
  scrollRootRef,
  backFallbackHref,
}: {
  scrollRootRef: RefObject<HTMLElement | null>;
  /** Cold open only. In the tab, Back pops the screen you left. */
  backFallbackHref: string;
}) {
  const router = useRouter();
  const popInApp = useOsInAppPop();
  const placeDepth = usePlaceDepth();
  const columnSession = feedColumnSession(placeDepth);
  useLayoutEffect(() => {
    const tab = parseDiscoverTab(
      new URLSearchParams(window.location.search).get(DISCOVER_TAB_QUERY_KEY)
    );
    // A fresh Moving open starts a new tab stack. A Hubs remount keeps the
    // See all step so Back still returns to Moving.
    if (tab === 'trending') resetDiscoverTabHistory();
  }, []);
  // Route skeleton lives only in `app/(app)/discover/loading.tsx`. Do not
  // stack a second route cover over painted SSR (that was the double flicker).
  const onDockBack = useCallback(() => {
    // Tab query is a native history step. router.back() skips it and leaves
    // Discover, so step the address bar while that tab entry is still there.
    if (discoverTabHistoryCanPop()) {
      window.history.back();
      return;
    }
    if (popInApp()) return;
    navigateAppHref(router, backFallbackHref);
  }, [backFallbackHref, popInApp, router]);

  return (
    <OsAppScreen
      title="Discover"
      compactChrome
      glassChrome
      scrollTuck="search"
      scrollRootRef={scrollRootRef}
      leading={null}
      dockBack
      onDockBack={onDockBack}
      backFallbackHref={backFallbackHref}
      feedSession={columnSession}
      heading={<DiscoverNavSearch />}
      toolbar={<DiscoverHeaderTabs />}
    >
      <DiscoverPanelContent />
    </OsAppScreen>
  );
}

export function DiscoverPagePanel({
  backFallbackHref,
  initialPage = null,
  initialTrending = null,
  initialGuilds = null,
}: {
  /**
   * Dock leave parent. Portfolio `/@account/discover` → that portfolio;
   * app `/discover` → Home (same as Market).
   */
  backFallbackHref?: string;
  initialPage?: DiscoverProfilesResponse | null;
  initialTrending?: DiscoverTrendingSeed | null;
  initialGuilds?: GuildSummaryCardModel[] | null;
}) {
  const scrollRootRef = useRef<HTMLElement>(null);
  const leaveHref = backFallbackHref ?? APP_HOME_PATH;

  return (
    <DiscoverPanelRoot
      shellVariant="page"
      scrollRootRef={scrollRootRef}
      initialPage={initialPage}
      initialTrending={initialTrending}
      initialGuilds={initialGuilds}
    >
      <DiscoverPageScreen
        scrollRootRef={scrollRootRef}
        backFallbackHref={leaveHref}
      />
    </DiscoverPanelRoot>
  );
}
