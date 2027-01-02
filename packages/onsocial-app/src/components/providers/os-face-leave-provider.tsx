'use client';

import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  type ReactNode,
} from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { connectBackStackHistory } from '@onsocial/ui';
import {
  ensureBrowserHistoryPatch,
  getBrowserHistoryAction,
} from '@/lib/browser-path';
import { historyOwner } from '@/lib/history-owner';
import { closePlaceLayerIfOpen } from '@/lib/place-history';
import {
  loadOsInAppTrail,
  persistOsInAppTrail,
  previousOsInAppHref,
  reduceOsInAppTrail,
  restoreOsInAppTrail,
  type OsInAppTrailMode,
} from '@/lib/os-in-app-trail';
import {
  cancelProfilePlaceOpen,
  closeProfilePlace,
  isProfilePlaceCoverSeatLive,
  navigateAppHref,
  profileFaceAccountId,
  readProfilePlace,
} from '@/lib/profile-place-open';

connectBackStackHistory({
  pop: () => {
    historyOwner.pop();
  },
  push: (state, url, write) => {
    historyOwner.push(state, url, write);
  },
  replace: (state, url, write) => {
    historyOwner.replace(state, url, write);
  },
  listenPop: (listener, options) => historyOwner.listenPop(listener, options),
});

type OsInAppTrailContextValue = {
  noteArrival: (href: string) => void;
  /** True once when a previous in-tab screen exists, arming the next arrival as a pop. */
  beginPop: () => boolean;
  /** Screen under the current one in this tab. Null on a cold open. */
  previousInAppHref: () => string | null;
  /** Screens opened in this tab, oldest first. */
  inAppHrefs: () => readonly string[];
};

const OsInAppTrailContext = createContext<OsInAppTrailContextValue | null>(
  null
);

function currentOsHref(pathname: string, search: string): string {
  return search ? `${pathname}?${search}` : pathname;
}

/**
 * Single canonical in-tab navigation trail (`onsocial.os.in-app-trail`).
 * Every screen with dock Back pops one step via `router.back()` when a
 * previous in-tab screen exists, and falls back to its canonical parent
 * only on a cold deep-link. Plain `/home` resets the trail as the daily root.
 */
export function OsFaceLeaveProvider({ children }: { children: ReactNode }) {
  const depthRef = useRef(0);
  const armedRef = useRef(false);
  const popPendingRef = useRef(false);
  const lastNotedRef = useRef<string | null>(null);
  const trailRef = useRef<string[]>([]);

  useLayoutEffect(() => {
    ensureBrowserHistoryPatch();
  }, []);

  const noteArrival = useCallback((href: string) => {
    ensureBrowserHistoryPatch();
    const popping = popPendingRef.current;
    if (lastNotedRef.current === href && !popping) return;
    if (!armedRef.current) {
      armedRef.current = true;
      lastNotedRef.current = href;
      // A full load remounts this provider. The tab still opened the screen
      // under this one, so Back must pop that screen instead of the parent.
      trailRef.current = restoreOsInAppTrail(loadOsInAppTrail(), href);
      depthRef.current = Math.max(1, trailRef.current.length);
      persistOsInAppTrail(trailRef.current);
      return;
    }
    const historyAction = getBrowserHistoryAction(href);
    const mode: OsInAppTrailMode =
      popping || historyAction === 'pop'
        ? 'pop'
        : historyAction === 'replace'
          ? 'replace'
          : 'push';
    if (popping) {
      popPendingRef.current = false;
    }
    lastNotedRef.current = href;
    trailRef.current = reduceOsInAppTrail(trailRef.current, href, mode);
    depthRef.current = Math.max(1, trailRef.current.length);
    persistOsInAppTrail(trailRef.current);
  }, []);

  const previousInAppHref = useCallback(
    () => previousOsInAppHref(trailRef.current),
    []
  );
  const inAppHrefs = useCallback(() => trailRef.current, []);

  const beginPop = useCallback(() => {
    if (depthRef.current <= 1) {
      const href =
        typeof window === 'undefined'
          ? ''
          : `${window.location.pathname}${window.location.search}`;
      const saved = restoreOsInAppTrail(loadOsInAppTrail(), href);
      if (saved.length > 1) {
        trailRef.current = saved;
        depthRef.current = saved.length;
        persistOsInAppTrail(saved);
      }
    }
    if (depthRef.current <= 1) return false;
    popPendingRef.current = true;
    return true;
  }, []);

  const value = useMemo<OsInAppTrailContextValue>(
    () => ({
      noteArrival,
      beginPop,
      previousInAppHref,
      inAppHrefs,
    }),
    [beginPop, inAppHrefs, noteArrival, previousInAppHref]
  );

  return (
    <OsInAppTrailContext.Provider value={value}>
      <Suspense fallback={null}>
        <OsInAppPathTracker />
      </Suspense>
      {children}
    </OsInAppTrailContext.Provider>
  );
}

function OsInAppPathTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const href = currentOsHref(pathname, searchParams.toString());
  const noteArrival = useContext(OsInAppTrailContext)?.noteArrival;

  useLayoutEffect(() => {
    noteArrival?.(href);
  }, [href, noteArrival]);

  return null;
}

/** Screens opened in this tab, oldest first. */
export function useOsInAppHrefs(): () => readonly string[] {
  const read = useContext(OsInAppTrailContext)?.inAppHrefs;
  return useCallback(() => read?.() ?? [], [read]);
}

/** Screen under the current one. Null when this tab opened here. */
export function useOsPreviousInAppHref(): () => string | null {
  const read = useContext(OsInAppTrailContext)?.previousInAppHref;
  return useCallback(() => read?.() ?? null, [read]);
}

/**
 * Record a screen the tap already painted, before Next's pathname catches up.
 * Dock Back can pop it while the destination RSC is still in flight.
 * A later note of the same href does not push a second trail entry.
 */
export function useArmOsInAppScreen(): (href: string) => void {
  const noteArrival = useContext(OsInAppTrailContext)?.noteArrival;
  return useCallback(
    (href: string) => {
      noteArrival?.(href);
    },
    [noteArrival]
  );
}

/** Pop one in-tab screen. False on a cold open, so the caller uses the parent. */
export function useOsInAppPop(): () => boolean {
  const router = useRouter();
  const beginPop = useContext(OsInAppTrailContext)?.beginPop;
  const noteArrival = useContext(OsInAppTrailContext)?.noteArrival;

  return useCallback(() => {
    if (closePlaceLayerIfOpen()) return true;
    // Guard against tapping dock Back on the instant ProfilePlaceHost cover
    // before Next commits the new profile pathname: pop the cover history seat
    // (or preempt Next's action queue with replace) so the in-flight RSC push
    // is discarded and cannot commit later onto the screen underneath.
    const activeCover = readProfilePlace();
    if (activeCover && typeof window !== 'undefined') {
      if (isProfilePlaceCoverSeatLive(activeCover.accountId)) {
        cancelProfilePlaceOpen();
        historyOwner.pop(router);
        return true;
      }
      const liveAccount = profileFaceAccountId(window.location.pathname);
      if (liveAccount !== activeCover.accountId) {
        const cancelled = cancelProfilePlaceOpen();
        const originHref =
          cancelled?.originHref ??
          `${window.location.pathname}${window.location.search}`;
        if (originHref) {
          router.replace(originHref, { scroll: false });
        }
        return true;
      }
      closeProfilePlace();
    }
    // The address bar can land before the path tracker notes the hop.
    // Record this screen so Back pops the screen that opened it.
    if (typeof window !== 'undefined') {
      noteArrival?.(`${window.location.pathname}${window.location.search}`);
    }
    if (!beginPop?.()) return false;
    historyOwner.pop(router);
    return true;
  }, [beginPop, noteArrival, router]);
}

/**
 * Arm the in-app trail for a typed leave (`router.push` to a known href).
 * Use when history.back() is unreliable (e.g. vault after clearPlaceLayer).
 * No-ops on a cold open (depth ≤ 1); the caller still pushes the parent.
 */
export function useOsInAppBeginPop(): () => boolean {
  const beginPop = useContext(OsInAppTrailContext)?.beginPop;
  return useCallback(() => beginPop?.() ?? false, [beginPop]);
}

/**
 * Unified dock Back handler: pop one screen from the in-tab trail via
 * `router.back()` when this tab has a previous screen; otherwise navigate
 * to the canonical parent fallback (cold deep-link).
 */
export function useOsDockBack(fallbackHref: string): () => void {
  const router = useRouter();
  const popInApp = useOsInAppPop();
  const fallbackRef = useRef(fallbackHref);

  useLayoutEffect(() => {
    fallbackRef.current = fallbackHref;
  }, [fallbackHref]);

  return useCallback(() => {
    if (popInApp()) return;
    // After a provider remount the session trail can still name the opener
    // before in-memory depth catches up. Pop that screen instead of pushing.
    if (typeof window !== 'undefined') {
      const live = `${window.location.pathname}${window.location.search}`;
      const trail = restoreOsInAppTrail(loadOsInAppTrail(), live);
      if (previousOsInAppHref(trail)) {
        historyOwner.pop(router);
        return;
      }
    }
    const href = fallbackRef.current.trim();
    if (href) navigateAppHref(router, href);
  }, [popInApp, router]);
}
