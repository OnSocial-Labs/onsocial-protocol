'use client';

/**
 * Full-screen page layer — same glass surface as `OsAppScreen` (feed / create).
 * Opens with the compose `appear` pop (opacity), not a side slide.
 * Registered on the sheet stack so a drawer on top of it pushes or covers.
 * Close with × (same as sheets). Leave a place is the dock chevron.
 *
 * Portals into the registered `OsPortalHost` (OS / portfolio card with
 * overflow clip) so the panel is clipped to that card. When that host is
 * still empty, the card already in the DOM is used before `document.body`.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { publishDockLayer, readDockLayer } from '@/lib/dock-layer';
import {
  ChevronRightIcon,
  MultiplyIcon,
  OsIconAction,
  useGlassSheetHistory,
  useOverlayStackZ,
  useScrollLock,
  useSheetFocusTrap,
  useSheetStackEntry,
} from '@onsocial/ui';
import { closeTopDrawer } from '@/lib/drawer-back';
import { useRegisterDockScrollRoot } from '@/contexts/dock-chrome-context';
import { useOsPortalHost } from '@/contexts/os-portal-host-context';
import { probeOsCardHost, resolveOsOverlayPortal } from '@/lib/os-card-host';
import { onCloseThisMediaFace } from '@/lib/media-face-session';
import { readMotionAppearMs } from '@/lib/os-motion-appear';
import { useOsScreenChromeHeightSync } from '@/hooks/use-os-screen-chrome-height-sync';
import { useViewerDockMood } from '@/hooks/use-viewer-dock-mood';

const clientMountedSubscribe = () => () => {};
const getClientMountedSnapshot = () => true;
const getServerMountedSnapshot = () => false;

const OsSlideOverCloseContext = createContext<(() => void) | null>(null);

/** Same close as the slide × and Escape — use when the jacket owns the X. */
export function useOsSlideOverClose(): (() => void) | null {
  return useContext(OsSlideOverCloseContext);
}

export interface OsSlideOverScreenProps {
  open: boolean;
  onClose: () => void;
  /** After the exit slide finishes and the layer unmounts. */
  onClosed?: () => void;
  /**
   * Called before close / Escape starts the exit slide.
   * Return `false` to keep the layer open (e.g. show discard confirm).
   */
  onBeforeClose?: () => boolean;
  title: string;
  subtitle?: string;
  /** Icon actions opposite the close control. */
  actions?: ReactNode;
  /** Replaces the default title/subtitle block (keep `title` for screen readers). */
  heading?: ReactNode;
  /**
   * Hide the nav row (close + title). Keep `title` for the dialog name.
   * Use when the sheet already has a title and close in the body.
   */
  hideNav?: boolean;
  /**
   * Mount on the window (`document.body`), not the OS phone card.
   * Reading should use the glass — browser and PWA already have navigation.
   */
  viewport?: boolean;
  toolbar?: ReactNode;
  footer?: ReactNode;
  /** Pinned over the column, outside the scroll (reply thread on a reader). */
  pane?: ReactNode;
  children: ReactNode;
  /**
   * Overlay chrome on top media (guild page recipe). Banner starts at the
   * screen top; close + title sit on frost. Default is glass chrome with
   * body offset — use this for cover/identity editors.
   */
  immersiveHeader?: boolean;
  /** Scroll-elevated immersive header (title handoff). */
  headerElevated?: boolean;
  /**
   * Glass chrome (absolute frost header + scroll elevate). Media slides
   * (Listen / pass / thought) pass false — plain in-flow header so × matches
   * hug drawers (theme `--fg`, no frost chip).
   */
  elevateChrome?: boolean;
  /** Same compact nav band as Post (`data-compact-chrome`). */
  compactChrome?: boolean;
  zIndex?: number;
  closeAriaLabel?: string;
  /** When true, close + Escape do nothing (e.g. post pending). */
  closeDisabled?: boolean;
  /**
   * Close control glyph:
   * - `'multiply'` (default): classic ×, same as compose.
   * - `'chevron-right'`: Mage chevron pointing right.
   * Or pass a custom ReactNode.
   */
  closeIcon?: 'chevron-right' | 'multiply' | ReactNode;
  /**
   * Mood wash under glass (`data-mood` + CSS vars).
   * `undefined` (default) → connected viewer mood; `null` → flat screen base.
   */
  moodId?: string | null;
  /** CSS vars; defaults with viewer mood when `moodId` is omitted. */
  moodStyle?: CSSProperties;
  style?: CSSProperties;
  /** Extra class on the root `.os-app-screen` layer. */
  className?: string;
  /** Extra class on the padded content wrapper inside the body. */
  contentClassName?: string;
  /** Scroll container for nested lists (`.os-app-screen-body`). */
  scrollRootRef?: RefObject<HTMLElement | null>;
  /**
   * Painted stack z (after open-order lift). Photo zoom uses this plus one
   * so the flight stays above the face.
   */
  onPaintedZ?: (z: number) => void;
  /**
   * Keep the summon dock visible above this slide (video transport / reply).
   * Sets `data-keep-dock` so global tuck rules skip this layer.
   */
  keepDock?: boolean;
  /**
   * Leave the overlay and hide this layer. The node stays mounted so a
   * playing film can keep its playhead under the reply already on screen.
   */
  yielded?: boolean;
  /** Stable id so a later cover tap can find this film instead of opening another. */
  mediaPostKey?: string | null;
  /** The player that owns this film. The sound element stays in the card. */
  faceOwnerId?: string | null;
  /**
   * Dummy history so browser Back closes this slide-over. Default true.
   * Place Reads, Discover articles, and media faces pass false — those
   * seats already own Back.
   */
  history?: boolean;
}

/**
 * Portaled page-layer shell — feed chrome, viewer mood, × to dismiss.
 */
export function OsSlideOverScreen({
  open,
  onClose,
  onClosed,
  onBeforeClose,
  title,
  subtitle,
  actions,
  heading,
  hideNav = false,
  viewport = false,
  toolbar,
  footer,
  pane = null,
  children,
  immersiveHeader = false,
  headerElevated = false,
  elevateChrome = true,
  compactChrome = false,
  zIndex = 70,
  closeAriaLabel = 'Close',
  closeDisabled = false,
  closeIcon = 'multiply',
  moodId,
  moodStyle,
  style,
  className,
  contentClassName,
  scrollRootRef,
  keepDock = false,
  onPaintedZ,
  yielded = false,
  mediaPostKey = null,
  faceOwnerId = null,
  history = true,
}: OsSlideOverScreenProps) {
  const titleId = useId();
  useSheetStackEntry(open, 'page');
  const headerRef = useRef<HTMLElement | null>(null);
  const bodyRef = useRef<HTMLElement | null>(null);
  const [dockScrollEl, setDockScrollEl] = useState<HTMLElement | null>(null);
  const slideRootRef = useRef<HTMLDivElement>(null);
  const [closing, setClosing] = useState(false);
  const [entered, setEntered] = useState(false);
  /** Keep mounted through exit when parent sets `open` false. */
  const [renderOpen, setRenderOpen] = useState(open);
  const [wasOpen, setWasOpen] = useState(open);
  const [glassElevated, setGlassElevated] = useState(false);
  const mounted = useSyncExternalStore(
    clientMountedSubscribe,
    getClientMountedSnapshot,
    getServerMountedSnapshot
  );
  const registeredHost = useOsPortalHost();
  /**
   * Stay on the screen that opened this layer. A later screen (the author)
   * must not pull an open article out of the hidden feed.
   */
  const [portalHost, setPortalHost] = useState<HTMLElement | null>(null);
  let nextPortalHost = portalHost;
  if (!renderOpen || viewport) {
    nextPortalHost = null;
  } else if (portalHost == null || !portalHost.isConnected) {
    nextPortalHost = registeredHost ?? probeOsCardHost();
  }
  if (nextPortalHost !== portalHost) {
    setPortalHost(nextPortalHost);
  }
  const viewerMood = useViewerDockMood();
  const resolvedMoodId = moodId !== undefined ? moodId : viewerMood.moodId;
  const resolvedMoodStyle =
    moodStyle !== undefined ? moodStyle : viewerMood.style;
  const hasMood = Boolean(resolvedMoodId);
  const useGlassChrome = !immersiveHeader && elevateChrome;

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setRenderOpen(true);
      setClosing(false);
      setEntered(false);
    } else if (renderOpen) {
      setClosing(true);
      setEntered(false);
    }
  }

  const layerOpen = renderOpen && !closing;
  const hasFooter = footer != null;
  /**
   * The article stays mounted under a covered Home feed. It must not lock
   * the page in front, or take Escape, until that feed is on screen again.
   */
  const parked = Boolean(
    nextPortalHost?.closest('[data-feed-session="covered"]')
  );
  const overlay = useOverlayStackZ(
    mounted && renderOpen && !parked && !yielded,
    zIndex,
    keepDock
  );
  const overlayActive = mounted && renderOpen && !parked && !yielded;
  useLayoutEffect(() => {
    if (!overlayActive) return;
    onPaintedZ?.(overlay.z);
  }, [onPaintedZ, overlay.z, overlayActive]);
  useScrollLock(renderOpen && !parked && !yielded);

  // Dock lift reads the painted face, not the floor. A keep-dock face above
  // the usual media band (80) would otherwise cover the pill at 90.
  useLayoutEffect(() => {
    if (!keepDock || !overlayActive || !overlay.top) return;
    const value = String(overlay.z);
    publishDockLayer('--os-keep-dock-face-z', value);
    return () => {
      if (readDockLayer('--os-keep-dock-face-z') === value) {
        publishDockLayer('--os-keep-dock-face-z', null);
      }
    };
  }, [keepDock, overlay.top, overlay.z, overlayActive]);

  useLayoutEffect(() => {
    const root = slideRootRef.current;
    if (!root || !mounted || !renderOpen || parked) return;
    if (yielded || !overlay.top) {
      root.inert = true;
      return;
    }
    if (root.style.visibility === 'hidden') return;
    root.inert = false;
  }, [mounted, overlay.top, parked, renderOpen, yielded]);

  // aria-modal does not remove the covered page from the tree. Hide the
  // underlay while this layer is the screen, and leave the dock when this
  // face keeps it. Overlays above this one stay reachable.
  useLayoutEffect(() => {
    const root = slideRootRef.current;
    const host = root?.parentElement;
    if (!root || !host || !overlayActive || !overlay.top || !layerOpen) return;
    const marked: HTMLElement[] = [];
    const hideCovered = () => {
      const faceZ = Number(getComputedStyle(root).zIndex);
      const covered = Array.from(host.children);
      for (const child of covered) {
        if (!(child instanceof HTMLElement) || child === root) continue;
        if (keepDock && child.classList.contains('portfolio-summon-dock')) {
          continue;
        }
        const overlayChild = child.matches(
          '[data-os-slide-over="true"], .glass-sheet-root, .os-launcher-root'
        );
        if (overlayChild) {
          const childZ = Number(getComputedStyle(child).zIndex);
          if (
            Number.isFinite(childZ) &&
            Number.isFinite(faceZ) &&
            childZ > faceZ
          ) {
            continue;
          }
        }
        if (child.inert) continue;
        child.inert = true;
        marked.push(child);
      }
    };
    hideCovered();
    const observer = new MutationObserver(hideCovered);
    observer.observe(host, { childList: true });
    return () => {
      observer.disconnect();
      for (const node of marked) node.inert = false;
    };
  }, [keepDock, layerOpen, overlay.top, overlay.z, overlayActive]);

  useSheetFocusTrap(
    overlayActive && overlay.top && layerOpen && entered,
    slideRootRef,
    overlayActive && !overlay.top && layerOpen && entered
  );

  const onCloseRef = useRef(onClose);
  const onClosedRef = useRef(onClosed);
  useEffect(() => {
    onCloseRef.current = onClose;
    onClosedRef.current = onClosed;
  }, [onClose, onClosed]);
  // Identity must stay stable. A parent that passes a fresh `onClose` /
  // `onClosed` every render was clearing the exit timer before the layer
  // could leave, so the screen stayed `is-closing` and kept the scroll lock.
  const finishExit = useCallback(() => {
    setClosing(false);
    setRenderOpen(false);
    onCloseRef.current();
    onClosedRef.current?.();
  }, []);

  const requestClose = useCallback(() => {
    if (closeDisabled || closing) return;
    if (onBeforeClose && onBeforeClose() === false) return;
    setClosing(true);
    setEntered(false);
  }, [closeDisabled, closing, onBeforeClose]);
  useGlassSheetHistory(open && history, requestClose);

  useEffect(() => {
    const root = slideRootRef.current;
    if (!root) return;
    return onCloseThisMediaFace(root, requestClose);
  }, [mounted, requestClose, renderOpen]);

  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(finishExit, readMotionAppearMs());
    return () => window.clearTimeout(timer);
  }, [closing, finishExit]);

  useEffect(() => {
    if (!layerOpen) return;
    const frame = window.requestAnimationFrame(() => setEntered(true));
    return () => window.cancelAnimationFrame(frame);
  }, [layerOpen]);

  useEffect(() => {
    // Only the top painted slide-over takes Escape. Media faces (photo chrome)
    // register first and preventDefault when they consume Escape; honor that.
    if (!layerOpen || parked || yielded || !overlay.top) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (event.defaultPrevented) return;
      event.preventDefault();
      requestClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [layerOpen, overlay.top, parked, requestClose, yielded]);

  useOsScreenChromeHeightSync({ enabled: renderOpen, headerRef });

  useLayoutEffect(() => {
    if (!renderOpen || !useGlassChrome) return;
    const body = bodyRef.current;
    if (!body) return;
    const syncElevated = () => {
      setGlassElevated(body.scrollTop > 8);
    };
    syncElevated();
    body.addEventListener('scroll', syncElevated, { passive: true });
    return () => {
      body.removeEventListener('scroll', syncElevated);
    };
  }, [renderOpen, useGlassChrome]);

  const setBodyRef = useCallback(
    (node: HTMLElement | null) => {
      bodyRef.current = node;
      if (scrollRootRef) {
        scrollRootRef.current = node;
      }
      setDockScrollEl((current) => (current === node ? current : node));
    },
    [scrollRootRef]
  );
  const slideScrollActive =
    renderOpen && !closing && !yielded && !parked && overlay.top;
  useRegisterDockScrollRoot(slideScrollActive ? dockScrollEl : null, true);

  if (!mounted || !renderOpen) return null;

  const portalTarget =
    typeof document !== 'undefined'
      ? resolveOsOverlayPortal({
          viewport,
          registered: nextPortalHost,
          probed: null,
          body: document.body,
        })
      : null;
  if (!portalTarget) return null;

  const rootStyle: CSSProperties = {
    ...resolvedMoodStyle,
    ...style,
    zIndex: yielded ? 0 : overlay.z,
    visibility: yielded ? 'hidden' : style?.visibility,
    pointerEvents: yielded ? 'none' : style?.pointerEvents,
  };

  return createPortal(
    <OsSlideOverCloseContext.Provider value={requestClose}>
      <div
        className={`os-app-screen app-surface os-slide-over${
          entered && !closing ? ' is-open' : ''
        }${closing ? ' is-closing' : ''}${yielded ? ' is-yielded' : ''}${
          !yielded && !overlay.top ? ' is-covered' : ''
        }${hasMood ? ' os-app-screen--mood os-slide-over--mood' : ''}${
          className ? ` ${className}` : ''
        }`}
        data-tone="os"
        data-immersive-header={immersiveHeader ? 'true' : undefined}
        data-glass-chrome={useGlassChrome ? 'true' : undefined}
        data-compact-chrome={compactChrome ? 'true' : undefined}
        data-screen-footer={hasFooter ? 'true' : undefined}
        ref={slideRootRef}
        data-os-slide-over="true"
        data-os-media-post={mediaPostKey || undefined}
        data-os-face-owner={faceOwnerId || undefined}
        data-keep-dock={keepDock ? 'true' : undefined}
        data-hide-nav={hideNav ? 'true' : undefined}
        data-viewport={viewport ? 'true' : undefined}
        data-mood={hasMood ? resolvedMoodId! : undefined}
        role="dialog"
        aria-modal={yielded ? undefined : true}
        aria-hidden={yielded ? true : undefined}
        aria-labelledby={titleId}
        style={rootStyle}
      >
        <div className="os-app-screen-column">
          <header
            ref={headerRef}
            className={`os-app-screen-header${
              headerElevated || (useGlassChrome && glassElevated)
                ? ' is-elevated'
                : ''
            }`}
          >
            {hideNav ? (
              <h1 id={titleId} className="sr-only">
                {title}
              </h1>
            ) : (
              <div className="os-app-screen-nav-row" suppressHydrationWarning>
                <OsIconAction
                  ariaLabel={closeAriaLabel}
                  disabled={closeDisabled}
                  onClick={() => {
                    if (closeTopDrawer()) return;
                    requestClose();
                  }}
                >
                  {closeIcon === 'chevron-right' ? (
                    <ChevronRightIcon
                      className="glass-sheet-close-icon"
                      aria-hidden
                    />
                  ) : closeIcon === 'multiply' ? (
                    <MultiplyIcon
                      className="glass-sheet-close-icon"
                      aria-hidden
                    />
                  ) : (
                    closeIcon
                  )}
                </OsIconAction>
                <div className="os-app-screen-heading" suppressHydrationWarning>
                  {heading ? (
                    <>
                      <h1 id={titleId} className="sr-only">
                        {title}
                      </h1>
                      {subtitle ? <p className="sr-only">{subtitle}</p> : null}
                      {heading}
                    </>
                  ) : (
                    <>
                      <h1 id={titleId} className="os-app-screen-title">
                        {title}
                      </h1>
                      {subtitle ? (
                        <p className="os-app-screen-subtitle">{subtitle}</p>
                      ) : null}
                    </>
                  )}
                </div>
                {actions ? (
                  <div className="os-app-screen-actions">{actions}</div>
                ) : null}
              </div>
            )}
            {toolbar ? (
              <div className="os-app-screen-toolbar" suppressHydrationWarning>
                {toolbar}
              </div>
            ) : null}
          </header>
          <main
            ref={setBodyRef}
            className="os-app-screen-body os-stable-scroll"
            // Lenis may add `lenis` before nested hydration finishes.
            suppressHydrationWarning
          >
            <div
              className={`os-slide-over-content${
                contentClassName ? ` ${contentClassName}` : ''
              }`}
            >
              {children}
            </div>
          </main>
          {hasFooter ? (
            <div className="os-app-screen-footer">
              <div className="os-slide-over-footer-inner">{footer}</div>
            </div>
          ) : null}
          {pane}
        </div>
      </div>
    </OsSlideOverCloseContext.Provider>,
    portalTarget
  );
}
