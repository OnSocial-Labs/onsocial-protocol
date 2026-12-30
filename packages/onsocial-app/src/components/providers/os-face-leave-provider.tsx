'use client';

import {
  createContext,
  Suspense,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { APP_HOME_PATH } from '@/lib/app-routes';
import { closePlaceLayerIfOpen } from '@/lib/place-history';
import {
  EMPTY_OS_FACE_LEAVE_STATE,
  peekOsFaceLeaveHref,
  reduceOsFaceLeaveConsume,
  reduceOsFaceLeaveHop,
  reduceOsFaceLeaveRememberOrigin,
  type OsFaceLeaveState,
} from '@/lib/os-face-leave';
import {
  loadOsFaceLeaveState,
  persistOsFaceLeaveState,
} from '@/lib/os-face-leave-store';
import {
  loadOsInAppTrail,
  persistOsInAppTrail,
  previousOsInAppHref,
  reduceOsInAppTrail,
  restoreOsInAppTrail,
} from '@/lib/os-in-app-trail';

export type OsFaceLeaveContextValue = {
  leaveHref: string;
  consumeLeave: () => string;
};

type OsFaceLeaveInternalValue = OsFaceLeaveContextValue & {
  trackHref: (href: string) => void;
  rememberOrigin: (href: string) => void;
  noteArrival: (href: string) => void;
  /** True once, and arms the face stack so the return is not a new origin. */
  beginPop: () => boolean;
  /** Screen under the current one in this tab. Null on a cold open. */
  previousInAppHref: () => string | null;
  /** Screens opened in this tab, oldest first. */
  inAppHrefs: () => readonly string[];
};

const FALLBACK_LEAVE: OsFaceLeaveContextValue = {
  leaveHref: APP_HOME_PATH,
  consumeLeave: () => APP_HOME_PATH,
};

const OsFaceLeaveContext = createContext<OsFaceLeaveInternalValue | null>(null);

function currentOsHref(pathname: string, search: string): string {
  return search ? `${pathname}?${search}` : pathname;
}

/** Path hops live in layout so the dock is not one frame behind; consume is sync for router.push. */
export function OsFaceLeaveProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<OsFaceLeaveState>(
    EMPTY_OS_FACE_LEAVE_STATE
  );
  const stateRef = useRef(state);
  const sessionLoadedRef = useRef(false);
  const depthRef = useRef(0);
  const armedRef = useRef(false);
  const popPendingRef = useRef(false);
  const lastNotedRef = useRef<string | null>(null);
  const trailRef = useRef<string[]>([]);

  const trackHref = useCallback((href: string) => {
    const base = sessionLoadedRef.current
      ? stateRef.current
      : loadOsFaceLeaveState();
    sessionLoadedRef.current = true;
    const next = reduceOsFaceLeaveHop(base, href);
    stateRef.current = next;
    persistOsFaceLeaveState(next);
    setState(next);
  }, []);

  const rememberOrigin = useCallback((href: string) => {
    const base = sessionLoadedRef.current
      ? stateRef.current
      : loadOsFaceLeaveState();
    sessionLoadedRef.current = true;
    const next = reduceOsFaceLeaveRememberOrigin(base, href);
    stateRef.current = next;
    persistOsFaceLeaveState(next);
    setState(next);
  }, []);

  const noteArrival = useCallback((href: string) => {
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
    if (popping) {
      popPendingRef.current = false;
      lastNotedRef.current = href;
      trailRef.current = reduceOsInAppTrail(trailRef.current, href, true);
      depthRef.current = Math.max(1, trailRef.current.length);
      persistOsInAppTrail(trailRef.current);
      return;
    }
    lastNotedRef.current = href;
    trailRef.current = reduceOsInAppTrail(trailRef.current, href, false);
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
    const next = { ...stateRef.current, popping: true };
    stateRef.current = next;
    persistOsFaceLeaveState(next);
    setState(next);
    return true;
  }, []);

  const consumeLeave = useCallback(() => {
    const next = reduceOsFaceLeaveConsume(stateRef.current);
    stateRef.current = next.state;
    persistOsFaceLeaveState(next.state);
    setState(next.state);
    return next.href;
  }, []);

  const value = useMemo<OsFaceLeaveInternalValue>(
    () => ({
      leaveHref: peekOsFaceLeaveHref(state),
      consumeLeave,
      trackHref,
      rememberOrigin,
      noteArrival,
      beginPop,
      previousInAppHref,
      inAppHrefs,
    }),
    [
      beginPop,
      consumeLeave,
      inAppHrefs,
      noteArrival,
      previousInAppHref,
      rememberOrigin,
      state,
      trackHref,
    ]
  );

  return (
    <OsFaceLeaveContext.Provider value={value}>
      <Suspense fallback={null}>
        <OsFaceLeavePathTracker />
      </Suspense>
      {children}
    </OsFaceLeaveContext.Provider>
  );
}

function OsFaceLeavePathTracker() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const href = currentOsHref(pathname, searchParams.toString());
  const trackHref = useContext(OsFaceLeaveContext)?.trackHref;
  const noteArrival = useContext(OsFaceLeaveContext)?.noteArrival;

  useLayoutEffect(() => {
    trackHref?.(href);
    noteArrival?.(href);
  }, [href, noteArrival, trackHref]);

  return null;
}

/** Screens opened in this tab, oldest first. */
export function useOsInAppHrefs(): () => readonly string[] {
  const read = useContext(OsFaceLeaveContext)?.inAppHrefs;
  return useCallback(() => read?.() ?? [], [read]);
}

/** Screen under the current one. Null when this tab opened here. */
export function useOsPreviousInAppHref(): () => string | null {
  const read = useContext(OsFaceLeaveContext)?.previousInAppHref;
  return useCallback(() => read?.() ?? null, [read]);
}

/**
 * Record a screen the tap already painted, before Next's pathname catches up.
 * Dock Back can pop it while the collection RSC is still in flight.
 * A later note of the same href does not push a second trail entry.
 */
export function useArmOsInAppScreen(): (href: string) => void {
  const trackHref = useContext(OsFaceLeaveContext)?.trackHref;
  const noteArrival = useContext(OsFaceLeaveContext)?.noteArrival;
  return useCallback(
    (href: string) => {
      trackHref?.(href);
      noteArrival?.(href);
    },
    [noteArrival, trackHref]
  );
}

/** Pop one in-tab screen. False on a cold open, so the caller uses the parent. */
export function useOsInAppPop(): () => boolean {
  const router = useRouter();
  const beginPop = useContext(OsFaceLeaveContext)?.beginPop;
  const noteArrival = useContext(OsFaceLeaveContext)?.noteArrival;

  return useCallback(() => {
    if (closePlaceLayerIfOpen()) return true;
    // The address bar can land before the path tracker notes the hop.
    // Record this screen so Back pops the catalog that opened it.
    if (typeof window !== 'undefined') {
      noteArrival?.(
        `${window.location.pathname}${window.location.search}`
      );
    }
    if (!beginPop?.()) return false;
    router.back();
    return true;
  }, [beginPop, noteArrival, router]);
}

/**
 * Arm the in-app trail for a typed leave (`router.push` to a known href).
 * Use when history.back() is unreliable (e.g. vault after clearPlaceLayer).
 * No-ops on a cold open (depth ≤ 1); the caller still pushes the parent.
 */
export function useOsInAppBeginPop(): () => boolean {
  const beginPop = useContext(OsFaceLeaveContext)?.beginPop;
  return useCallback(() => beginPop?.() ?? false, [beginPop]);
}

export function useOsFaceLeave(): OsFaceLeaveContextValue {
  const value = useContext(OsFaceLeaveContext);
  if (!value) return FALLBACK_LEAVE;
  return { leaveHref: value.leaveHref, consumeLeave: value.consumeLeave };
}

/** Name the screen Back should reopen after this tap leaves for a person. */
export function useRememberOsFaceLeaveOrigin(): (href: string) => void {
  const rememberOrigin = useContext(OsFaceLeaveContext)?.rememberOrigin;
  return useCallback(
    (href: string) => {
      rememberOrigin?.(href);
    },
    [rememberOrigin]
  );
}
