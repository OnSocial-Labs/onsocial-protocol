'use client';

import {
  createContext,
  Suspense,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { useRouter } from 'next/navigation';
import {
  readProfilePlace,
  subscribeProfilePlace,
} from '@/lib/profile-place-open';
import { DaoFaceEligibilityProvider } from '@/contexts/dao-face-eligibility-context';
import { PortfolioFacePreviewProvider } from '@/contexts/portfolio-face-preview-context';
import {
  PortfolioDrawerDataProvider,
  usePortfolioDrawerData,
} from '@/contexts/portfolio-drawer-data-context';
import {
  PortfolioMoodPreviewProvider,
  usePortfolioMoodPreview,
} from '@/contexts/portfolio-mood-preview-context';
import {
  usePortfolioProfileSaveCommitBannerMedia,
  usePortfolioProfileSaveCommitForFace,
} from '@/contexts/portfolio-profile-save-commit-context';
import { PageContentDrawerProvider } from '@/contexts/page-content-drawer-context';
import { PortfolioPostPeeksProvider } from '@/contexts/portfolio-post-peeks-context';
import { PortfolioPostsSeedProvider } from '@/contexts/portfolio-posts-seed-context';
import { PortfolioShelfProvider } from '@/contexts/portfolio-shelf-context';
import { PortfolioFacePreviewBar } from '@/components/portfolio/portfolio-face-preview-bar';
import { PortfolioMoodPreviewBar } from '@/components/portfolio/portfolio-mood-preview-bar';
import { PageContentDrawer } from '@/components/portfolio/page-content-drawer';
import { PortfolioPageDock } from '@/components/portfolio/portfolio-page-dock';
import { PortfolioDrawerScrollTrigger } from '@/components/portfolio/portfolio-drawer-scroll-trigger';
import { PortfolioPersonalComposer } from '@/components/portfolio/portfolio-personal-composer';
import { DismissWalletForPagePreview } from '@/components/portfolio/dismiss-wallet-for-page-preview';
import { ViewerWalletMoodSync } from '@/components/wallet/viewer-wallet-mood-sync';
import { PortfolioCustomize } from '@/components/portfolio/portfolio-customize';
import { PortfolioBookMarkProvider } from '@/components/portfolio/portfolio-book-mark';
import { PortfolioShell } from '@/components/portfolio/portfolio-shell';
import { PortfolioSongMarkProvider } from '@/components/portfolio/portfolio-song-mark';
import {
  resolvePageAvatarMode,
  type PageAvatarMode,
  type PageHeroSource,
  type PublicPageConfig,
  type PublicPageStats,
  type ResolvedPageHero,
} from '@/lib/page-data';
import type { ProfileGuildSummary } from '@/lib/profile-guilds';
import type { PageDrawerMeta } from '@/lib/page-drawer-meta';
import type { ProfileKind } from '@onsocial/sdk';
import type { ResolvedMood } from '@/lib/moods/types';
import { usePortfolioFacePreview } from '@/contexts/portfolio-face-preview-context';
import {
  readPageHeroSourceExplicit,
  readPinnedBookId,
  readPinnedSongId,
  readPinnedSongStart,
  resolvePageFace,
} from '@/lib/page-face';

const PortfolioCoverLayoutContext = createContext(false);

export function usePortfolioCoverLayout(): boolean {
  return useContext(PortfolioCoverLayoutContext);
}
import {
  portfolioMoodShellStyle,
  resolvePortfolioMood,
} from '@/lib/moods/resolve';
import { fetchPageConfigFromBrowserProxy } from '@/lib/read-page-config';
import { e2eWalletPaintAllowed } from '@/lib/e2e-wallet-account';
import {
  installE2eAppRouterPush,
  markPortfolioClientReady,
  unmarkPortfolioClientReady,
} from '@/lib/e2e-portfolio-ready';

interface PortfolioShellRootProps {
  mood: ResolvedMood;
  pageAccountId: string;
  /** Protocol / catalog DAO workspace — tools and standing, not face CSS. */
  isDao?: boolean;
  /** Optional `profile/kind` for avatar geometry. */
  profileKind?: ProfileKind | null;
  avatarMedia?: ResolvedPageHero | null;
  bannerMedia?: ResolvedPageHero | null;
  committedAvatarMode: PageAvatarMode;
  committedHeroSource: PageHeroSource;
  initialAvatarMode: PageAvatarMode;
  layoutKnown?: boolean;
  moodKnown?: boolean;
  skipConfigSoftFill?: boolean;
  /** True on the ephemeral in-app cover so it does not mount interactive sheets. */
  isCover?: boolean;
  config: PublicPageConfig;
  stats: PublicPageStats;
  /** SSR seed only — live guild rows stream in via the deferred shelf. */
  guilds?: ProfileGuildSummary[];
  profileName?: string | null;
  /** SSR seed only — joined/updated/scarce meta streams in via the shelf. */
  drawerMeta: PageDrawerMeta;
  /** Streamed below-fold peeks (Suspense). */
  deferredShelf?: ReactNode;
  initialSongView?:
    | import('@/features/scarces/collections-data').CollectionView
    | null;
  initialBookView?:
    | import('@/features/scarces/collections-data').CollectionView
    | null;
  initialSongHoldsCopy?: boolean | null;
  initialBookHoldsCopy?: boolean | null;
  children: ReactNode;
}

function PortfolioShellPreviewBridge({
  pageAccountId,
  isDao = false,
  profileKind = null,
  avatarMedia,
  bannerMedia,
  config,
  stats,
  profileName,
  deferredShelf = null,
  layoutKnown = true,
  moodKnown = true,
  isCover = false,
  initialSongView = null,
  initialBookView = null,
  initialSongHoldsCopy = null,
  initialBookHoldsCopy = null,
  children,
}: Omit<
  PortfolioShellRootProps,
  | 'mood'
  | 'committedAvatarMode'
  | 'committedHeroSource'
  | 'initialAvatarMode'
  | 'drawerMeta'
  | 'guilds'
>) {
  const { drawerMeta } = usePortfolioDrawerData();
  const faceShell = usePortfolioProfileSaveCommitForFace(pageAccountId, {
    name: profileName,
    kind: profileKind,
  });
  const liveProfileName = faceShell.name ?? profileName;
  const liveProfileKind = faceShell.kind ?? profileKind;
  const liveBannerMedia = usePortfolioProfileSaveCommitBannerMedia(
    pageAccountId,
    bannerMedia
  );
  const {
    effectiveAvatarMode,
    effectiveHeroSource,
    isPreviewing: isPreviewingFace,
  } = usePortfolioFacePreview();
  const { effectiveMood, isPreviewingMood } = usePortfolioMoodPreview();
  const isPreviewing = isPreviewingFace || isPreviewingMood;
  const previewConfig = {
    ...config,
    face: {
      ...config.face,
      heroSource: effectiveHeroSource,
    },
  };
  const { hero, isCoverLayout } = resolvePageFace({
    config: previewConfig,
    avatarMode: effectiveAvatarMode,
    avatarMedia: avatarMedia ?? null,
    bannerMedia: liveBannerMedia ?? null,
  });
  const hasBanner = Boolean(hero);
  const coverLayout = layoutKnown && isCoverLayout;
  const songId = readPinnedSongId(previewConfig);
  const bookId = readPinnedBookId(previewConfig);
  const openProfilePlace = useSyncExternalStore(
    subscribeProfilePlace,
    readProfilePlace,
    () => null
  );
  const occludedByProfilePlace = !isCover && Boolean(openProfilePlace);

  return (
    <PortfolioPostPeeksProvider initialPostPeeks={[]}>
      <PortfolioPostsSeedProvider>
        <PortfolioShelfProvider>
          <PortfolioSongMarkProvider
            collectionId={songId}
            pageAccountId={pageAccountId}
            songStart={readPinnedSongStart(previewConfig)}
            initialView={
              initialSongView?.collectionId === songId ? initialSongView : null
            }
            initialHoldsCopy={songId ? initialSongHoldsCopy : null}
          >
            <PortfolioBookMarkProvider
              collectionId={bookId}
              pageAccountId={pageAccountId}
              initialView={
                initialBookView?.collectionId === bookId
                  ? initialBookView
                  : null
              }
              initialHoldsCopy={bookId ? initialBookHoldsCopy : null}
            >
              <>
                <PortfolioCoverLayoutContext.Provider value={coverLayout}>
                  <PortfolioShell
                    pageAccountId={pageAccountId}
                    isDao={isDao}
                    profileKind={liveProfileKind}
                    mood={effectiveMood}
                    config={previewConfig}
                    avatarMode={effectiveAvatarMode}
                    avatarMedia={avatarMedia}
                    bannerMedia={liveBannerMedia}
                    isPreviewing={isPreviewing}
                    isPreviewingMood={isPreviewingMood}
                    layoutKnown={layoutKnown}
                    moodKnown={moodKnown}
                  >
                    {children}
                  </PortfolioShell>
                </PortfolioCoverLayoutContext.Provider>
                <DismissWalletForPagePreview />
                <ViewerWalletMoodSync
                  pageAccountId={pageAccountId}
                  mood={effectiveMood}
                />
                <div
                  className="portfolio-os-layer"
                  data-mood={effectiveMood.id}
                  data-mood-preview={isPreviewingMood ? 'true' : undefined}
                  data-has-banner={hasBanner ? 'true' : undefined}
                  data-mood-only={hasBanner ? undefined : 'true'}
                  aria-hidden={occludedByProfilePlace || undefined}
                  inert={occludedByProfilePlace}
                  style={
                    portfolioMoodShellStyle(
                      effectiveMood.cssVars
                    ) as CSSProperties
                  }
                >
                  {isCover ? null : (
                    <PortfolioCustomize
                      pageAccountId={pageAccountId}
                      isDao={isDao}
                      config={config}
                    />
                  )}
                  <PortfolioPersonalComposer
                    pageAccountId={pageAccountId}
                    isDao={isDao}
                  />
                  <PortfolioDrawerScrollTrigger />
                  <PortfolioPageDock pageAccountId={pageAccountId} />
                  <PageContentDrawer
                    pageAccountId={pageAccountId}
                    mood={effectiveMood}
                    profileName={liveProfileName}
                    drawerMeta={drawerMeta}
                    avatarUrl={avatarMedia?.url ?? null}
                    stats={stats}
                  />
                  <PortfolioFacePreviewBar
                    pageAccountId={pageAccountId}
                    config={config}
                  />
                  <PortfolioMoodPreviewBar
                    pageAccountId={pageAccountId}
                    config={config}
                    isDao={isDao}
                  />
                </div>
                {/* Suspense owned here — keys on prop-passed elements are ignored. */}
                {deferredShelf != null ? (
                  <Suspense fallback={null}>{deferredShelf}</Suspense>
                ) : null}
              </>
            </PortfolioBookMarkProvider>
          </PortfolioSongMarkProvider>
        </PortfolioShelfProvider>
      </PortfolioPostsSeedProvider>
    </PortfolioPostPeeksProvider>
  );
}

export function PortfolioShellRoot({
  committedAvatarMode,
  committedHeroSource,
  initialAvatarMode,
  mood,
  config,
  pageAccountId,
  drawerMeta,
  guilds = [],
  skipConfigSoftFill = false,
  layoutKnown = true,
  moodKnown = true,
  ...props
}: PortfolioShellRootProps) {
  // Soft-fill only when SSR config was empty (indexer lag). Once props have
  // data, always prefer them — including after router.refresh() post-save.
  const [softFillConfig, setSoftFillConfig] = useState<PublicPageConfig | null>(
    null
  );
  const router = useRouter();

  useEffect(() => {
    markPortfolioClientReady();
    const uninstallPush = e2eWalletPaintAllowed()
      ? installE2eAppRouterPush((href) => {
          router.push(href, { scroll: false });
        })
      : undefined;
    return () => {
      uninstallPush?.();
      unmarkPortfolioClientReady();
    };
  }, [router]);

  useEffect(() => {
    if (skipConfigSoftFill || Object.keys(config).length > 0) return;
    let cancelled = false;
    void fetchPageConfigFromBrowserProxy(pageAccountId)
      .then((next) => {
        if (cancelled || Object.keys(next).length === 0) return;
        setSoftFillConfig(next as PublicPageConfig);
      })
      .catch(() => {
        // Keep SSR default mood/theme.
      });
    return () => {
      cancelled = true;
    };
  }, [config, pageAccountId, skipConfigSoftFill]);

  const liveConfig =
    Object.keys(config).length > 0 ? config : (softFillConfig ?? config);
  const liveMood =
    Object.keys(config).length > 0
      ? mood
      : softFillConfig
        ? resolvePortfolioMood(softFillConfig)
        : mood;
  const liveCommittedAvatarMode =
    Object.keys(config).length > 0
      ? committedAvatarMode
      : softFillConfig
        ? resolvePageAvatarMode(softFillConfig, null)
        : committedAvatarMode;
  const liveCommittedHeroSource =
    Object.keys(config).length > 0
      ? committedHeroSource
      : softFillConfig
        ? readPageHeroSourceExplicit(softFillConfig)
        : committedHeroSource;

  return (
    <PortfolioDrawerDataProvider
      initialDrawerMeta={drawerMeta}
      initialGuilds={guilds}
    >
      <PageContentDrawerProvider>
        <PortfolioFacePreviewProvider
          committedAvatarMode={liveCommittedAvatarMode}
          committedHeroSource={liveCommittedHeroSource}
          initialAvatarMode={
            Object.keys(config).length > 0
              ? initialAvatarMode
              : liveCommittedAvatarMode
          }
        >
          <PortfolioMoodPreviewProvider
            committedMood={liveMood}
            config={liveConfig}
          >
            {props.isDao ? (
              <DaoFaceEligibilityProvider daoAccountId={pageAccountId}>
                <PortfolioShellPreviewBridge
                  config={liveConfig}
                  pageAccountId={pageAccountId}
                  layoutKnown={layoutKnown}
                  moodKnown={moodKnown}
                  {...props}
                />
              </DaoFaceEligibilityProvider>
            ) : (
              <PortfolioShellPreviewBridge
                config={liveConfig}
                pageAccountId={pageAccountId}
                layoutKnown={layoutKnown}
                moodKnown={moodKnown}
                {...props}
              />
            )}
          </PortfolioMoodPreviewProvider>
        </PortfolioFacePreviewProvider>
      </PageContentDrawerProvider>
    </PortfolioDrawerDataProvider>
  );
}
