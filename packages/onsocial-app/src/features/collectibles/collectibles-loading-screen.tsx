'use client';

import { useParams } from 'next/navigation';
import { useSyncExternalStore } from 'react';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { CollectiblesHeaderActions } from '@/features/collectibles/collectibles-header-actions';
import { CollectiblesLibrarySkeleton } from '@/features/collectibles/collectibles-library-skeleton';
import {
  CollectiblesFilterToolbar,
  CollectiblesSearchHeading,
} from '@/features/collectibles/collectibles-page-chrome';
import type { MarketMediumFilter } from '@/features/market/market-medium';
import { peekOwnedVaultPage } from '@/features/market/owned-vault-cache';
import { APP_HOME_PATH } from '@/lib/app-routes';
import { VAULT_PAGE_CLASS } from '@/lib/os-chrome-page';
import { normalizeAccountRoute } from '@/lib/account-route';
import {
  collectiblesVaultKnownEmpty,
  collectiblesVaultShowJump,
  resolveCollectiblesHeldKinds,
} from '@/lib/collectibles-held-kinds';
import { COLLECTIBLES_LIBRARY_JUMP_MIN } from '@/lib/portfolio-holdings';
import {
  EMPTY_COLLECTIBLES_PAGE_QUERY,
  collectiblesAccountIdFromPathname,
  collectiblesToolbarFromQuery,
  parseCollectiblesPageQueryFromSearch,
  type CollectiblesPageQuery,
} from '@/lib/load-collectibles-page';
import { usePortfolioVaultDockBack } from '@/hooks/use-portfolio-vault-dock-back';
import { portfolioCollectionDrawerPath } from '@/features/collectibles/collectibles-vault-leave';
import { accountIdsEqual } from '@/lib/account-match';
import { APP_WALLET_ACCOUNT_KEY } from '@/lib/gate-return';
import {
  APP_WALLET_ACCOUNT_HINT_COOKIE,
  walletAccountHintFromCookie,
} from '@/lib/wallet-account-hint';

function subscribeNoop() {
  return () => undefined;
}

function locationSearchSnapshot() {
  return window.location.search;
}

function locationPathnameSnapshot() {
  return window.location.pathname;
}

function emptySnapshot() {
  return '';
}

function documentCookieSnapshot() {
  return document.cookie;
}

function walletStorageSnapshot() {
  try {
    return window.localStorage.getItem(APP_WALLET_ACCOUNT_KEY) ?? '';
  } catch {
    return '';
  }
}

function walletHintFromCookieSource(cookieSource: string): string | null {
  const parts = cookieSource.split(';');
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed.startsWith(`${APP_WALLET_ACCOUNT_HINT_COOKIE}=`)) continue;
    return walletAccountHintFromCookie(
      trimmed.slice(APP_WALLET_ACCOUNT_HINT_COOKIE.length + 1)
    );
  }
  return null;
}

function routeAccountId(accountId: unknown): string {
  return typeof accountId === 'string'
    ? (normalizeAccountRoute(accountId) ?? '')
    : '';
}

/**
 * Full vault shell for route `loading.tsx` and the connected OS hop.
 * Server loading passes URL query + last held kinds so hard refresh matches ready.
 */
export function CollectiblesLoadingScreen({
  pageAccountId: pageAccountIdProp,
  query: queryProp,
  heldKinds: heldKindsProp,
  creatorCount: creatorCountProp,
  walletHintAccountId = null,
}: {
  pageAccountId?: string | null;
  query?: CollectiblesPageQuery;
  heldKinds?: MarketMediumFilter[] | null;
  creatorCount?: number | null;
  walletHintAccountId?: string | null;
} = {}) {
  const params = useParams();
  const walletStorage = useSyncExternalStore(
    subscribeNoop,
    walletStorageSnapshot,
    emptySnapshot
  );
  const locationSearch = useSyncExternalStore(
    subscribeNoop,
    locationSearchSnapshot,
    emptySnapshot
  );
  const locationPathname = useSyncExternalStore(
    subscribeNoop,
    locationPathnameSnapshot,
    emptySnapshot
  );
  const cookieSource = useSyncExternalStore(
    subscribeNoop,
    documentCookieSnapshot,
    emptySnapshot
  );
  const pageAccountId =
    pageAccountIdProp?.trim() ||
    routeAccountId(params.accountId) ||
    collectiblesAccountIdFromPathname(locationPathname) ||
    '';
  const query =
    queryProp ??
    (locationSearch
      ? parseCollectiblesPageQueryFromSearch(locationSearch)
      : EMPTY_COLLECTIBLES_PAGE_QUERY);
  const toolbar = collectiblesToolbarFromQuery(query);
  const cachedPage = pageAccountId ? peekOwnedVaultPage(pageAccountId) : null;
  const cachedItems = cachedPage?.items ?? [];
  const heldKinds = resolveCollectiblesHeldKinds({
    items: cachedItems,
    selected: toolbar.kind,
    accountId: pageAccountId,
    seedHeldKinds: heldKindsProp,
    cookieSource,
  });
  const urlDiscoveryActive =
    toolbar.q.trim().length > 0 ||
    toolbar.kind !== 'all' ||
    toolbar.facets.length > 0 ||
    Boolean(toolbar.audioFormat) ||
    Boolean(toolbar.creator) ||
    Boolean(toolbar.series);
  const knownEmpty =
    collectiblesVaultKnownEmpty({
      items: cachedItems,
      seedHeldKinds: heldKindsProp,
      accountId: pageAccountId,
      cookieSource,
      discoveryActive: urlDiscoveryActive,
    }) ||
    Boolean(cachedPage && cachedPage.items.length === 0 && !cachedPage.hasMore);
  // Unknown inventory must not paint search / kinds / Filter that an empty
  // vault then removes. Cookie or cache is the only proof this vault holds.
  const inventoryKnownHeld =
    cachedItems.length > 0 || heldKinds.some((id) => id !== 'all');
  const showDiscoveryChrome =
    !knownEmpty && (inventoryKnownHeld || urlDiscoveryActive);
  const showJump = collectiblesVaultShowJump({
    items: cachedItems,
    seedCreatorCount: creatorCountProp,
    accountId: pageAccountId,
    cookieSource,
    minCreators: COLLECTIBLES_LIBRARY_JUMP_MIN,
  });
  const walletHint =
    walletAccountHintFromCookie(walletStorage) ||
    walletHintFromCookieSource(cookieSource) ||
    walletHintAccountId ||
    null;
  const reserveMenu =
    Boolean(pageAccountId) &&
    Boolean(walletHint) &&
    accountIdsEqual(pageAccountId, walletHint!);
  const backHref = pageAccountId
    ? portfolioCollectionDrawerPath(pageAccountId)
    : APP_HOME_PATH;
  const onDockBack = usePortfolioVaultDockBack(pageAccountId, backHref);

  return (
    <OsAppScreen
      title="Collectibles"
      className="collectibles-screen"
      compactChrome
      scrollTuck="search"
      dockBack
      leading={null}
      glassChrome
      onDockBack={onDockBack}
      backFallbackHref={backHref}
      heading={
        showDiscoveryChrome ? (
          <CollectiblesSearchHeading query={toolbar.q} interactive={false} />
        ) : undefined
      }
      actions={
        <CollectiblesHeaderActions
          pageAccountId={pageAccountId || null}
          showMarketLink={!knownEmpty}
        />
      }
      toolbar={
        showDiscoveryChrome ? (
          <CollectiblesFilterToolbar
            inert
            medium={toolbar.kind}
            audioFormat={toolbar.audioFormat}
            selectedFacets={toolbar.facets}
            selectedCreator={toolbar.creator}
            selectedSeries={toolbar.series}
            sort={toolbar.sort}
            heldKinds={heldKinds}
          />
        ) : undefined
      }
    >
      <div
        className={VAULT_PAGE_CLASS}
        aria-busy="true"
        aria-live="polite"
        data-collectibles-loading-screen
        data-collectibles-back={backHref}
      >
        <p className="sr-only">Loading collectibles…</p>
        <section className="market-section collectibles-library">
          {knownEmpty ? null : (
            <CollectiblesLibrarySkeleton
              reserveMenu={reserveMenu}
              showJump={showJump && showDiscoveryChrome}
            />
          )}
        </section>
      </div>
    </OsAppScreen>
  );
}
