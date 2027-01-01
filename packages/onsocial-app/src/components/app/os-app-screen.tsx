'use client';

import type { CSSProperties, ReactNode, RefObject } from 'react';
import {
  useCallback,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react';
import Link from 'next/link';
import { AppShellLauncher } from '@/components/os/summon-launcher';
import { guardCoveredFeedColumn } from '@/components/providers/feed-column-session';
import { useOsDockBack } from '@/components/providers/os-face-leave-provider';
import { useRegisterOsPortalHost } from '@/contexts/os-portal-host-context';
import {
  useRegisterDockBack,
  useRegisterDockScrollRoot,
  useRegisterHeaderOwnsConnect,
} from '@/contexts/dock-chrome-context';
import { useDockAutoHide } from '@/hooks/use-dock-auto-hide';
import { useOsScreenChromeHeightSync } from '@/hooks/use-os-screen-chrome-height-sync';
import { useViewerDockMood } from '@/hooks/use-viewer-dock-mood';
import { MoodThemeProvider } from '@onsocial/ui';
import { OS_INDEX_LEAVE_HREF } from '@/lib/os-leave';
import {
  isPortfolioShelfHop,
  subscribePortfolioShelfHop,
} from '@/lib/portfolio-shelf-hop';

const noShelfHop = () => false;

/** Scroll tuck target — search+chip screens tuck the nav search; toolbar-only screens tuck chips. */
export type OsAppScreenScrollTuck = 'search' | 'toolbar';

export interface OsAppScreenProps {
  title: string;
  /** When set, the title navigates here (e.g. guild name → guild page). */
  titleHref?: string;
  subtitle?: string;
  backFallbackHref?: string;
  /**
   * Optional header leading control. Overlay / place leave uses leading ‹
   * (`OsHeaderBack` / `SheetBackButton`). Drawer dismiss stays trailing ×.
   * Index leave stays `dockBack` with `leading={null}`.
   */
  leading?: ReactNode | null;
  /** Icon actions pinned opposite the back button (e.g. settings). */
  actions?: ReactNode;
  /** Replaces the default title/subtitle block (keep `title` for screen readers). */
  heading?: ReactNode;
  /** Overlay the header on page media; pair with `headerElevated` on scroll. */
  immersiveHeader?: boolean;
  /** Visual state for an immersive header after content scrolls. */
  headerElevated?: boolean;
  /**
   * Immersive elevate wash — CSS `url("…")` for `--os-immersive-header-banner`
   * (blurred banner behind elevated chrome).
   */
  immersiveHeaderBanner?: string | null;
  /**
   * Shared chrome glass: overlay the header (nav + toolbar rails) on the
   * scroller and frost it once content scrolls under — same recipe as the
   * guild chrome glass. The screen measures its own chrome height and
   * tracks elevation internally. Ignored when `immersiveHeader` is set
   * (immersive screens own their elevation / glass band).
   */
  glassChrome?: boolean;
  /**
   * Slim header — toolbar-only when possible; pairs with frosted glass chrome.
   * Hides the nav row when there is no heading/actions/subtitle and
   * `leading={null}` (toolbar-only). Omit `leading` with `dockBack` when the
   * title itself must stay visible.
   */
  compactChrome?: boolean;
  /**
   * Nested panes scroll under the absolute glass header (Messages inbox / thread).
   * Sets `data-nested-scroll-chrome` — body flush, frost samples nested scrollers.
   */
  nestedScrollChrome?: boolean;
  /**
   * Leave this place from the summon dock (parent href). Hidden while the
   * launcher is open.
   */
  dockBack?: boolean;
  /**
   * With `dockBack`, claim the leave slot without painting dock Back.
   * keepDock overlays whose header owns leave (e.g. Proposals detail) so the
   * face Back underneath cannot leak through.
   */
  dockBackHidden?: boolean;
  /** When set with `dockBack`, runs instead of history navigation (e.g. close thread). */
  onDockBack?: () => void;
  /**
   * Header already has Connect / Publish — hide the dock Connect hint.
   */
  headerOwnsConnect?: boolean;
  /**
   * Scroll tuck on compact glass chrome. `search` — chips stay, search row slides
   * away under them; `toolbar` — legacy chip-rail hide (Home toolbar-only).
   */
  scrollTuck?: OsAppScreenScrollTuck;
  /** Pin search tuck while a header menu is open (sort / filter). */
  scrollTuckPinned?: boolean;
  toolbar?: ReactNode;
  /**
   * Drawer-style dock outside the scroll body (GlassSheet footer recipe).
   * Overlay-pinned above the summon dock so body content frosts underneath.
   */
  footer?: ReactNode;
  /**
   * Absolute host over the column (reply drawer). Same seat as slide-over
   * `pane` — column is `position: relative`.
   */
  pane?: ReactNode;
  /**
   * Summon launcher. Index leave is `dockBack`; composer-first leave is
   * `OsHeaderBack` in `leading`. Footer / header CTAs own Connect via
   * `headerOwnsConnect` — do not turn the dock off to hide it.
   */
  launcher?: boolean;
  /**
   * Replaces the summon launcher. Post loading reserves the reply bar here
   * so the nav pill does not paint and then jump.
   */
  dock?: ReactNode;
  /** Scroll container for nested infinite lists (`.os-app-screen-body`). */
  scrollRootRef?: RefObject<HTMLElement | null>;
  /**
   * Home covers the feed column on this scroll root while a place screen
   * is open. Probes walk up from the scroller, so the attribute lives here.
   */
  feedSession?: 'covered' | null;
  /**
   * Nested panes that scroll outside `.os-app-screen-body` (e.g. Messages
   * inbox / thread). OR'd with body scrollTop for glass frost elevation.
   */
  glassScrollElevated?: boolean;
  /**
   * Force `is-elevated` without waiting for scroll (Messages panes).
   * Glass frost itself is always on via CSS; this is for elevate-only chrome.
   */
  glassChromeAlwaysElevated?: boolean;
  /**
   * Mood wash in the app column (`data-mood` + CSS vars).
   * `undefined` (default) → connected viewer mood via `useViewerDockMood`.
   * `null` → flat screen base (no mood).
   * string → explicit mood id (rare override).
   */
  moodId?: string | null;
  /** CSS vars; defaults with viewer mood when `moodId` is omitted. */
  moodStyle?: CSSProperties;
  style?: CSSProperties;
  /** Nested in OsPageSheet / overlay — skip summon launcher + flat host fill. */
  embedded?: boolean;
  /** Opt the body out of Lenis (native overflow only). Rare — home stays on Lenis. */
  nativeScroll?: boolean;
  /** Extra class on the root `.os-app-screen`. */
  className?: string;
  children: ReactNode;
}

export function OsAppScreen({
  title,
  titleHref,
  subtitle,
  backFallbackHref = OS_INDEX_LEAVE_HREF,
  leading,
  actions,
  heading,
  immersiveHeader = false,
  headerElevated = false,
  immersiveHeaderBanner = null,
  glassChrome = false,
  compactChrome = false,
  nestedScrollChrome = false,
  dockBack = false,
  dockBackHidden = false,
  onDockBack,
  headerOwnsConnect = false,
  scrollTuck,
  scrollTuckPinned = false,
  toolbar,
  footer,
  pane = null,
  launcher = true,
  dock = null,
  scrollRootRef,
  feedSession,
  glassScrollElevated = false,
  glassChromeAlwaysElevated = false,
  moodId,
  moodStyle,
  style,
  embedded = false,
  nativeScroll = false,
  className,
  children,
}: OsAppScreenProps) {
  const glassMode = glassChrome && !immersiveHeader;
  const headerRef = useRef<HTMLElement | null>(null);
  const bodyRef = useRef<HTMLElement | null>(null);
  const [dockScrollEl, setDockScrollEl] = useState<HTMLElement | null>(null);
  const fallbackScrollRef = useRef<HTMLElement | null>(null);
  const tuckScrollRef = scrollRootRef ?? fallbackScrollRef;
  const searchTucked = useDockAutoHide(
    scrollTuck !== 'search' || scrollTuckPinned,
    scrollTuck === 'search' ? tuckScrollRef : null
  );
  const searchChromeTucked =
    scrollTuck === 'search' && searchTucked && Boolean(toolbar && heading);
  const portalHostRef = useRegisterOsPortalHost<HTMLDivElement>();
  const [glassElevated, setGlassElevated] = useState(false);
  const hasFooter = footer != null;
  // A writing hop keeps the article under the next screen usable.
  const shelfHop = useSyncExternalStore(
    subscribePortfolioShelfHop,
    isPortfolioShelfHop,
    noShelfHop
  );
  const columnCovered = feedSession === 'covered' && !shelfHop;
  useLayoutEffect(() => {
    const body = bodyRef.current;
    if (!columnCovered || !body) return;
    return guardCoveredFeedColumn(body);
  }, [columnCovered]);
  const viewerMood = useViewerDockMood();
  const resolvedMoodId = moodId !== undefined ? moodId : viewerMood.moodId;
  const resolvedMoodStyle =
    moodStyle !== undefined ? moodStyle : viewerMood.style;
  const hasMood = Boolean(resolvedMoodId);
  const defaultDockBack = useOsDockBack(backFallbackHref);
  const effectiveDockBack = onDockBack ?? defaultDockBack;
  const dockBackEntry = useMemo(
    () =>
      dockBack
        ? {
            fallbackHref: backFallbackHref,
            ariaLabel: 'Back',
            ...(dockBackHidden ? { hidden: true } : {}),
            onBack: effectiveDockBack,
          }
        : null,
    [backFallbackHref, dockBack, dockBackHidden, effectiveDockBack]
  );
  useRegisterDockBack(dockBackEntry);
  useRegisterHeaderOwnsConnect(headerOwnsConnect);
  useRegisterDockScrollRoot(dockScrollEl, embedded);
  const navBackInDock = dockBack && !dockBackHidden && leading === undefined;
  const headerBack = Boolean(leading != null && (!dockBack || dockBackHidden));
  const showNavRow =
    !compactChrome ||
    Boolean(actions || subtitle || heading) ||
    leading != null ||
    navBackInDock;

  /* Stable ref callback — a new function each render re-attaches the ref
     (null → node) and setDockScrollEl loops past React’s update depth. */
  const setBodyRef = useCallback(
    (node: HTMLElement | null) => {
      bodyRef.current = node;
      fallbackScrollRef.current = node;
      if (scrollRootRef) scrollRootRef.current = node;
      setDockScrollEl((current) => (current === node ? current : node));
    },
    [scrollRootRef]
  );

  useOsScreenChromeHeightSync({ enabled: glassMode, headerRef });

  useLayoutEffect(() => {
    if (!glassMode) return;
    const body = bodyRef.current;
    if (!body) return;
    const syncElevated = () => {
      const next = body.scrollTop > 8 || glassScrollElevated;
      // Class before React paint — land / fast flick must not show a clear bar.
      headerRef.current?.classList.toggle('is-elevated', next);
      setGlassElevated((prev) => (prev === next ? prev : next));
    };
    syncElevated();
    body.addEventListener('scroll', syncElevated, { passive: true });
    return () => {
      body.removeEventListener('scroll', syncElevated);
    };
  }, [glassMode, glassScrollElevated]);

  const screenStyle: CSSProperties = {
    ...resolvedMoodStyle,
    ...(immersiveHeaderBanner != null && immersiveHeaderBanner !== ''
      ? { ['--os-immersive-header-banner' as string]: immersiveHeaderBanner }
      : null),
    ...style,
  };

  const elevated =
    headerElevated ||
    (glassMode && (glassChromeAlwaysElevated || glassElevated));

  const screen = (
    <div
      ref={embedded ? undefined : portalHostRef}
      className={`os-app-screen app-surface${hasMood ? ' os-app-screen--mood' : ''}${embedded ? ' os-app-screen--embedded' : ''}${className ? ` ${className}` : ''}`}
      data-tone="os"
      data-immersive-header={immersiveHeader ? 'true' : undefined}
      data-immersive-banner={immersiveHeaderBanner ? 'true' : undefined}
      data-glass-chrome={glassMode ? 'true' : undefined}
      data-compact-chrome={compactChrome ? 'true' : undefined}
      data-nested-scroll-chrome={
        glassMode && nestedScrollChrome ? 'true' : undefined
      }
      data-dock-back={dockBack ? 'true' : undefined}
      data-header-back={headerBack ? 'true' : undefined}
      data-header-owns-connect={headerOwnsConnect ? '' : undefined}
      data-scroll-tuck={scrollTuck}
      data-screen-footer={hasFooter ? 'true' : undefined}
      data-launcher={launcher ? undefined : 'off'}
      data-mood={hasMood ? resolvedMoodId! : undefined}
      style={screenStyle}
      // `data-os-chrome` is written before hydration.
      suppressHydrationWarning
    >
      <div className="os-app-screen-column">
        <header
          ref={headerRef}
          className={`os-app-screen-header${elevated ? ' is-elevated' : ''}${
            searchChromeTucked ? ' is-search-tucked' : ''
          }`}
          data-os-chrome-tucked={searchChromeTucked ? '' : undefined}
          suppressHydrationWarning
        >
          {showNavRow ? (
            <div className="os-app-screen-nav-row" suppressHydrationWarning>
              {navBackInDock ? null : leading}
              <div className="os-app-screen-heading" suppressHydrationWarning>
                {heading ? (
                  <h1 className="sr-only">{title}</h1>
                ) : (
                  <h1 className="os-app-screen-title">
                    {titleHref ? (
                      <Link
                        href={titleHref}
                        className="os-app-screen-title-link"
                        title={title}
                        scroll={false}
                      >
                        {title}
                      </Link>
                    ) : (
                      title
                    )}
                  </h1>
                )}
                {heading ?? null}
                {!heading && subtitle ? (
                  <p className="os-app-screen-subtitle">{subtitle}</p>
                ) : null}
              </div>
              {actions ? (
                <div className="os-app-screen-actions">{actions}</div>
              ) : null}
            </div>
          ) : null}
          {toolbar ? (
            <div className="os-app-screen-toolbar" suppressHydrationWarning>
              {!showNavRow ? <h1 className="sr-only">{title}</h1> : null}
              {toolbar}
            </div>
          ) : null}
        </header>
        <main
          ref={setBodyRef}
          className="os-app-screen-body os-stable-scroll"
          data-feed-session={feedSession ?? undefined}
          data-native-scroll={nativeScroll ? '' : undefined}
          // Lenis may add `lenis` before nested hydration finishes.
          suppressHydrationWarning
        >
          {children}
        </main>
        {hasFooter ? (
          <div className="os-app-screen-footer">{footer}</div>
        ) : null}
        {pane}
      </div>
      {embedded ? null : dock != null ? (
        dock
      ) : launcher ? (
        <AppShellLauncher />
      ) : null}
    </div>
  );

  if (!hasMood || !resolvedMoodId) return screen;
  return (
    <MoodThemeProvider moodId={resolvedMoodId} style={resolvedMoodStyle}>
      {screen}
    </MoodThemeProvider>
  );
}
