'use client';

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { useAppWallet } from '@/contexts/app-wallet-context';
import {
  useComposeLauncher,
  useWriteDockPinned,
  useWriteDockMorph,
} from '@/contexts/compose-launcher-context';
import {
  resolveDockBackVisible,
  useDockBack,
  useDockRevealEpoch,
  useDockScrollRoot,
  useImmersiveChromeQuiet,
  type DockBackRegistration,
} from '@/contexts/dock-chrome-context';
import { OsWriteDock } from '@/components/os/os-write-dock';
import {
  useOsFaceLeave,
  useOsInAppBeginPop,
  useOsPreviousInAppHref,
} from '@/components/providers/os-face-leave-provider';
import { usePageContentDrawer } from '@/contexts/page-content-drawer-context';
import { usePortfolioFacePreview } from '@/contexts/portfolio-face-preview-context';
import { usePortfolioMoodPreview } from '@/contexts/portfolio-mood-preview-context';
import {
  getDaoProposalsOverlayOpen,
  subscribeDaoProposalsOverlayOpen,
} from '@/features/protocol/dao-proposals-overlay-open';
import { useDockAutoHide } from '@/hooks/use-dock-auto-hide';
import { useSummonDockOccupiedHeight } from '@/hooks/use-summon-dock-occupied-height';
import { useViewerDockMood } from '@/hooks/use-viewer-dock-mood';
import { accountIdsEqual } from '@/lib/account-match';
import { navigateAppHref } from '@/lib/profile-place-open';
import {
  livePortfolioPathname,
  portfolioSwipeOpensPage,
} from '@/lib/portfolio-feed-reveal';
import {
  pageContentDrawerPanelStyle,
  portfolioMoodShellStyle,
} from '@/lib/moods/resolve';
import { ownerPortfolioOsApps, visitorPortfolioOsApps } from '@/lib/os-apps';
import { CollectiblesNowPlayingDockChip } from '@/components/os/collectibles-now-playing-dock-chip';
import { SummonLauncher } from '@/components/os/summon-launcher';
import { PortfolioDockMarks } from '@/components/portfolio/portfolio-dock-marks';
import { PortfolioPageContentEntry } from '@/components/portfolio/portfolio-page-entry';
import { PortfolioSummonComposeButton } from '@/components/portfolio/portfolio-summon-compose-button';
import { OsDockBackZone } from '@/components/wallet/os-dock-back-zone';
import { OsDockPill } from '@/components/wallet/os-dock-pill';

const SWIPE_UP_PX = 28;

export interface PortfolioSummonDockProps {
  pageAccountId: string;
}

/**
 * One fixed launcher pill for the portfolio — overlays the face and the page
 * drawer (z-index lift while the sheet is open). Scroll-hide follows the drawer
 * body scroller when open, otherwise the main screen scroll.
 */
export function PortfolioSummonDock({
  pageAccountId,
}: PortfolioSummonDockProps) {
  const {
    open: openPageDrawer,
    isOpen: pageDrawerOpen,
    closing: pageDrawerClosing,
    scrollNode,
  } = usePageContentDrawer();
  const daoProposalsOpen = useSyncExternalStore(
    subscribeDaoProposalsOverlayOpen,
    getDaoProposalsOverlayOpen,
    () => false
  );
  const concealPageChevron =
    daoProposalsOpen || (pageDrawerOpen && !pageDrawerClosing);
  const { accountId, isConnected } = useAppWallet();
  const compose = useComposeLauncher();
  const dockRef = useRef<HTMLDivElement>(null);
  useSummonDockOccupiedHeight(dockRef, true);
  const writePinned = useWriteDockPinned();
  const writeMorph = useWriteDockMorph();
  const write = compose?.type === 'write' ? compose.entry : null;
  const registeredDockBack = useDockBack();
  const { leaveHref: faceLeaveHref, consumeLeave } = useOsFaceLeave();
  const previousInAppHref = useOsPreviousInAppHref();
  const beginInAppPop = useOsInAppBeginPop();
  const router = useRouter();
  const swipeOpens = portfolioSwipeOpensPage(
    livePortfolioPathname(usePathname())
  );
  const leaveToOrigin = useCallback(() => {
    const href = consumeLeave();
    // The screen right under this one has to come back the way browser Back
    // brings it: a push remounts it, so a postcard or drop it was restoring
    // is lost, and this face stays in history as a forward entry.
    if (href === previousInAppHref() && beginInAppPop()) {
      router.back();
      return;
    }
    navigateAppHref(router, href);
  }, [beginInAppPop, consumeLeave, previousInAppHref, router]);
  const faceDockBack = useMemo<DockBackRegistration>(
    () => ({
      fallbackHref: faceLeaveHref,
      ariaLabel: 'Back',
      onBack: leaveToOrigin,
    }),
    [faceLeaveHref, leaveToOrigin]
  );
  const dockBack = registeredDockBack ?? faceDockBack;

  const immersiveChromeQuiet = useImmersiveChromeQuiet();
  const { effectiveMood, isPreviewingMood } = usePortfolioMoodPreview();
  const { isPreviewing: isPreviewingFace } = usePortfolioFacePreview();
  const viewerDockMood = useViewerDockMood(pageAccountId);
  const [osOpen, setOsOpen] = useState(false);
  const [openPinned, setOpenPinned] = useState(false);
  const showDockBack =
    !write &&
    resolveDockBackVisible({
      dockBack,
      launcherOpen: osOpen,
    });

  const previewPinned = isPreviewingMood || isPreviewingFace;

  useEffect(() => {
    if (!pageDrawerOpen) {
      const frame = requestAnimationFrame(() => setOpenPinned(false));
      return () => cancelAnimationFrame(frame);
    }

    const showFrame = requestAnimationFrame(() => setOpenPinned(true));
    const timer = window.setTimeout(() => setOpenPinned(false), 450);
    return () => {
      cancelAnimationFrame(showFrame);
      window.clearTimeout(timer);
    };
  }, [pageDrawerOpen]);

  const registeredScrollRoot = useDockScrollRoot();
  const scrollRoot = pageDrawerOpen ? scrollNode : registeredScrollRoot;
  // Sheet Back reveals via dockRevealEpoch (useRegisterDockBack / claim).
  // Face leave alone must not pin — that would kill hide on every visit.
  // A page drawer keeps its own scroller. Otherwise the top screen does.
  const dockRevealEpoch = useDockRevealEpoch();
  const autoHide = useDockAutoHide(
    previewPinned ||
      openPinned ||
      writePinned ||
      Boolean(write) ||
      (pageDrawerOpen && !scrollNode),
    scrollRoot,
    0,
    dockRevealEpoch,
    pageDrawerOpen ? 'element' : 'subtree'
  );
  const scrollHidden =
    !osOpen && (immersiveChromeQuiet || (autoHide && !write));

  const pointerStart = useRef<{ x: number; y: number } | null>(null);
  const suppressGripClickRef = useRef(false);

  const isOwner =
    isConnected &&
    Boolean(accountId) &&
    accountIdsEqual(accountId!, pageAccountId);
  const apps = isOwner
    ? ownerPortfolioOsApps(pageAccountId)
    : visitorPortfolioOsApps(pageAccountId, accountId);

  // Dock = viewer mood everywhere. Own-face mood preview is the only override
  // so try-on paints face + bar together before save.
  const dockMoodId =
    isOwner && isPreviewingMood
      ? String(effectiveMood.id)
      : viewerDockMood.moodId;
  const dockMoodStyle = useMemo(() => {
    if (isOwner && isPreviewingMood) {
      return {
        ...portfolioMoodShellStyle(effectiveMood.cssVars),
        ...pageContentDrawerPanelStyle(effectiveMood.cssVars),
      } as CSSProperties;
    }
    return viewerDockMood.style;
  }, [effectiveMood.cssVars, isOwner, isPreviewingMood, viewerDockMood.style]);

  const openLauncher = useCallback(() => {
    setOsOpen(true);
  }, []);

  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      pointerStart.current = {
        x: event.clientX,
        y: event.clientY,
      };
    },
    []
  );

  const finishPointer = useCallback(
    (event: ReactPointerEvent<HTMLButtonElement>) => {
      const start = pointerStart.current;
      pointerStart.current = null;
      if (!start || pageDrawerOpen || daoProposalsOpen) return;

      const dx = Math.abs(event.clientX - start.x);
      const dy = start.y - event.clientY;
      if (swipeOpens && dy > SWIPE_UP_PX && dx < 48) {
        suppressGripClickRef.current = true;
        openPageDrawer();
      }
    },
    [daoProposalsOpen, openPageDrawer, pageDrawerOpen, swipeOpens]
  );

  const handleGripClick = useCallback(
    (event: ReactMouseEvent<HTMLButtonElement>) => {
      if (suppressGripClickRef.current) {
        suppressGripClickRef.current = false;
        event.preventDefault();
        return;
      }
      openLauncher();
    },
    [openLauncher]
  );

  return (
    <>
      <div
        ref={dockRef}
        suppressHydrationWarning
        className={`portfolio-summon-dock${osOpen ? ' is-launcher-open' : ''}${
          scrollHidden ? ' is-scroll-hidden' : ''
        }${pageDrawerOpen ? ' is-drawer-overlay' : ''}${
          concealPageChevron ? ' is-chevron-concealed' : ''
        }${write ? ' is-writing' : ''}`}
        data-mood={dockMoodId ?? undefined}
        style={dockMoodStyle}
      >
        <div className="portfolio-summon-line">
          {write || !swipeOpens ? null : (
            <PortfolioPageContentEntry
              open={pageDrawerOpen}
              concealed={concealPageChevron}
              onOpen={openPageDrawer}
            />
          )}
          <OsDockPill
            pageAccountId={pageAccountId}
            writeMorph={writeMorph}
            navBack={
              showDockBack ? (
                <OsDockBackZone
                  fallbackHref={dockBack.fallbackHref}
                  ariaLabel={dockBack.ariaLabel}
                  onBack={dockBack.onBack}
                />
              ) : undefined
            }
            grip={
              <button
                type="button"
                className="portfolio-summon-grip-zone is-interactive is-gesture-host"
                aria-haspopup="dialog"
                aria-expanded={osOpen}
                aria-label="Open launcher"
                onPointerDown={handlePointerDown}
                onPointerUp={finishPointer}
                onPointerCancel={finishPointer}
                onClick={handleGripClick}
                onContextMenu={(event) => event.preventDefault()}
              >
                <span className="portfolio-summon-grip" aria-hidden />
              </button>
            }
            nowPlaying={<CollectiblesNowPlayingDockChip />}
            write={
              write ? (
                <OsWriteDock
                  key="write"
                  placeholder={write.placeholder}
                  ariaLabel={write.ariaLabel}
                  disabled={write.disabled}
                  pending={write.pending}
                  accessPending={write.accessPending}
                  error={write.error}
                  above={write.above}
                  accept={write.accept}
                  draftKey={write.draftKey}
                  onExpand={write.onExpand}
                  onClearReply={write.onClearReply}
                  onSubmit={write.onSubmit}
                />
              ) : undefined
            }
            action={
              compose?.type === 'action' ? (
                <PortfolioSummonComposeButton compose={compose.entry} />
              ) : undefined
            }
          />
          {write ? null : <PortfolioDockMarks />}
        </div>
      </div>

      <SummonLauncher
        apps={apps}
        pageAccountId={pageAccountId}
        showMyPage={!isOwner}
        open={osOpen}
        onOpenChange={setOsOpen}
        hideTrigger
      />
    </>
  );
}
