'use client';

import {
  createContext,
  useCallback,
  useContext,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

export type DockBackRegistration = {
  fallbackHref: string;
  ariaLabel?: string;
  /** Prefer programmatic back (e.g. close a thread pane) over history. */
  onBack?: () => void;
  /**
   * Claim the dock leave slot without painting Back. keepDock overlays use
   * this when the header owns leave so the face Back underneath cannot leak.
   */
  hidden?: boolean;
};

/** Trailing dock slot — same place as the compose pen, for a page action. */
export type DockActionRegistration = {
  ariaLabel: string;
  pressed?: boolean;
  disabled?: boolean;
  onClick: () => void;
  icon: ReactNode;
};

export type DockBackStackItem = {
  id: string;
  entry: DockBackRegistration;
};

/**
 * Top registration wins. A drop sheet over Market keeps Market's Back
 * underneath and restores it when the sheet unmounts — a single slot's
 * cleanup used to clear the page Back and leave none.
 */
export function upsertDockBackStack(
  stack: readonly DockBackStackItem[],
  item: DockBackStackItem
): DockBackStackItem[] {
  const index = stack.findIndex((row) => row.id === item.id);
  if (index === -1) return [...stack, item];
  const next = stack.slice();
  next[index] = item;
  return next;
}

export function popDockBackStack(
  stack: readonly DockBackStackItem[],
  id: string
): DockBackStackItem[] {
  return stack.filter((row) => row.id !== id);
}

/** Move this id to the top so a later page registration cannot cover it. */
export function claimDockBackTop(
  stack: readonly DockBackStackItem[],
  item: DockBackStackItem
): DockBackStackItem[] {
  return [...stack.filter((row) => row.id !== item.id), item];
}

export function topDockBack(
  stack: readonly DockBackStackItem[]
): DockBackRegistration | null {
  return stack.length > 0 ? (stack[stack.length - 1]?.entry ?? null) : null;
}

/** The scroller the summon dock folds with. Top of the stack is the screen on top. */
export type DockScrollRootItem = {
  id: string;
  element: Element;
  /** Sheet or slide-over. A page remount stays underneath these. */
  overlay: boolean;
};

/**
 * An overlay claims the top. A page inserts under any overlay so a remount
 * (desktop Market under a drop) cannot steal the scroller.
 */
export function claimDockScrollRootStack(
  stack: readonly DockScrollRootItem[],
  item: DockScrollRootItem
): DockScrollRootItem[] {
  const without = stack.filter((row) => row.id !== item.id);
  if (item.overlay) return [...without, item];
  const firstOverlay = without.findIndex((row) => row.overlay);
  if (firstOverlay === -1) return [...without, item];
  return [
    ...without.slice(0, firstOverlay),
    item,
    ...without.slice(firstOverlay),
  ];
}

/** Update the element without moving this screen above a later overlay. */
export function replaceDockScrollRootStack(
  stack: readonly DockScrollRootItem[],
  item: DockScrollRootItem
): DockScrollRootItem[] {
  const index = stack.findIndex((row) => row.id === item.id);
  if (index === -1) return claimDockScrollRootStack(stack, item);
  const current = stack[index];
  if (current?.element === item.element && current.overlay === item.overlay) {
    return stack as DockScrollRootItem[];
  }
  const next = stack.slice();
  next[index] = item;
  return next;
}

export function popDockScrollRootStack(
  stack: readonly DockScrollRootItem[],
  id: string
): DockScrollRootItem[] {
  return stack.filter((row) => row.id !== id);
}

export function topDockScrollRoot(
  stack: readonly DockScrollRootItem[]
): Element | null {
  return stack.length > 0 ? (stack[stack.length - 1]?.element ?? null) : null;
}

interface DockChromeContextValue {
  dockBack: DockBackRegistration | null;
  upsertDockBack: (item: DockBackStackItem) => void;
  claimDockBack: (item: DockBackStackItem) => void;
  popDockBack: (id: string) => void;
  /** Bumped when a sheet needs the scroll-hidden pill visible once. */
  dockRevealEpoch: number;
  requestDockReveal: () => void;
  dockAction: DockActionRegistration | null;
  setDockAction: (entry: DockActionRegistration | null) => void;
  headerOwnsConnect: boolean;
  setHeaderOwnsConnect: (owns: boolean) => void;
  /** Immersive reader / listen tucked chrome — dock follows. */
  immersiveChromeQuiet: boolean;
  setImmersiveChromeQuiet: (quiet: boolean) => void;
  /** Top screen scroller. Null until a screen registers its body. */
  dockScrollRoot: Element | null;
  claimDockScrollRoot: (item: DockScrollRootItem) => void;
  replaceDockScrollRoot: (item: DockScrollRootItem) => void;
  popDockScrollRoot: (id: string) => void;
}

const DockChromeContext = createContext<DockChromeContextValue | null>(null);

/** Dock leave stays visible unless the launcher is open. */
export function resolveDockBackVisible({
  dockBack,
  launcherOpen,
}: {
  dockBack: DockBackRegistration | null | undefined;
  launcherOpen: boolean;
}): boolean {
  return Boolean(dockBack) && !dockBack?.hidden && !launcherOpen;
}

/** Dock Connect hint waits when the header already owns Connect. */
export function resolveDockConnectHintVisible({
  headerOwnsConnect,
  isConnected,
}: {
  headerOwnsConnect: boolean;
  isConnected: boolean;
}): boolean {
  return !isConnected && !headerOwnsConnect;
}

export function DockChromeProvider({ children }: { children: ReactNode }) {
  const [dockBackStack, setDockBackStack] = useState<DockBackStackItem[]>([]);
  const [dockAction, setDockAction] = useState<DockActionRegistration | null>(
    null
  );
  const [headerOwnsConnect, setHeaderOwnsConnect] = useState(false);
  const [immersiveChromeQuiet, setImmersiveChromeQuiet] = useState(false);
  const [dockRevealEpoch, setDockRevealEpoch] = useState(0);
  const [dockScrollStack, setDockScrollStack] = useState<DockScrollRootItem[]>(
    []
  );
  const dockBack = topDockBack(dockBackStack);
  const dockScrollRoot = topDockScrollRoot(dockScrollStack);
  const upsertDockBack = useCallback((item: DockBackStackItem) => {
    setDockBackStack((current) => upsertDockBackStack(current, item));
  }, []);
  const popDockBack = useCallback((id: string) => {
    setDockBackStack((current) => {
      if (!current.some((row) => row.id === id)) return current;
      return popDockBackStack(current, id);
    });
  }, []);
  const claimDockBack = useCallback((item: DockBackStackItem) => {
    setDockBackStack((current) => {
      if (current[current.length - 1]?.id === item.id) return current;
      return claimDockBackTop(current, item);
    });
  }, []);
  const requestDockReveal = useCallback(() => {
    setDockRevealEpoch((n) => n + 1);
  }, []);
  const claimDockScrollRoot = useCallback((item: DockScrollRootItem) => {
    setDockScrollStack((current) => claimDockScrollRootStack(current, item));
  }, []);
  const replaceDockScrollRoot = useCallback((item: DockScrollRootItem) => {
    setDockScrollStack((current) => replaceDockScrollRootStack(current, item));
  }, []);
  const popDockScrollRoot = useCallback((id: string) => {
    setDockScrollStack((current) => {
      if (!current.some((row) => row.id === id)) return current;
      return popDockScrollRootStack(current, id);
    });
  }, []);
  const value = useMemo(
    () => ({
      dockBack,
      upsertDockBack,
      claimDockBack,
      popDockBack,
      dockRevealEpoch,
      requestDockReveal,
      dockAction,
      setDockAction,
      headerOwnsConnect,
      setHeaderOwnsConnect,
      immersiveChromeQuiet,
      setImmersiveChromeQuiet,
      dockScrollRoot,
      claimDockScrollRoot,
      replaceDockScrollRoot,
      popDockScrollRoot,
    }),
    [
      dockAction,
      dockBack,
      dockRevealEpoch,
      dockScrollRoot,
      headerOwnsConnect,
      immersiveChromeQuiet,
      claimDockBack,
      claimDockScrollRoot,
      popDockBack,
      popDockScrollRoot,
      replaceDockScrollRoot,
      requestDockReveal,
      upsertDockBack,
    ]
  );
  return (
    <DockChromeContext.Provider value={value}>
      {children}
    </DockChromeContext.Provider>
  );
}

export function useDockBack(): DockBackRegistration | null {
  return useContext(DockChromeContext)?.dockBack ?? null;
}

/** Summon auto-hide listens — soft drop re-reveals even when Back was already set. */
export function useDockRevealEpoch(): number {
  return useContext(DockChromeContext)?.dockRevealEpoch ?? 0;
}

export function useDockAction(): DockActionRegistration | null {
  return useContext(DockChromeContext)?.dockAction ?? null;
}

export function useHeaderOwnsConnect(): boolean {
  return useContext(DockChromeContext)?.headerOwnsConnect ?? false;
}

export function useImmersiveChromeQuiet(): boolean {
  return useContext(DockChromeContext)?.immersiveChromeQuiet ?? false;
}

/** Top screen's scroller. Null until a screen registers its body. */
export function useDockScrollRoot(): Element | null {
  return useContext(DockChromeContext)?.dockScrollRoot ?? null;
}

const DockScrollHoldContext = createContext(false);

/**
 * A parked place sheet stays mounted. Hold its screens so the page
 * underneath owns dock auto-hide until the sheet is on screen again.
 */
export function DockScrollHoldProvider({
  held,
  children,
}: {
  held: boolean;
  children: ReactNode;
}) {
  return (
    <DockScrollHoldContext.Provider value={held}>
      {children}
    </DockScrollHoldContext.Provider>
  );
}

/**
 * Register this screen's scroller. The first active pass claims the top
 * (overlays) or a slot under overlays (pages). Later passes only update
 * the element, so a re-render cannot outrank a screen that opened after.
 */
export function useRegisterDockScrollRoot(
  element: Element | null,
  overlay: boolean
) {
  const held = useContext(DockScrollHoldContext);
  const context = useContext(DockChromeContext);
  const claim = context?.claimDockScrollRoot;
  const replace = context?.replaceDockScrollRoot;
  const pop = context?.popDockScrollRoot;
  const id = useId();
  const wasActiveRef = useRef(false);
  const live = held ? null : element;

  useLayoutEffect(() => {
    if (!claim || !replace || !pop) return;
    if (!live) {
      wasActiveRef.current = false;
      pop(id);
      return;
    }
    const item = { id, element: live, overlay };
    if (!wasActiveRef.current) {
      wasActiveRef.current = true;
      claim(item);
      return;
    }
    replace(item);
  }, [claim, id, live, overlay, pop, replace]);

  useLayoutEffect(() => {
    return () => pop?.(id);
  }, [id, pop]);
}

/**
 * Claim the dock leave slot without painting Back — header ‹ owns leave.
 * keepDock / face underlays otherwise leak a second Back behind overlays.
 */
export function useHiddenDockLeave(
  active: boolean,
  {
    fallbackHref,
    onBack,
  }: {
    fallbackHref: string;
    onBack?: () => void;
  }
) {
  useRegisterDockBack(
    active
      ? {
          fallbackHref,
          ariaLabel: 'Back',
          hidden: true,
          ...(onBack ? { onBack } : {}),
        }
      : null
  );
}

/** Register contextual back on the summon dock (pops this id on unmount). */
export function useRegisterDockBack(entry: DockBackRegistration | null) {
  const context = useContext(DockChromeContext);
  const upsertDockBack = context?.upsertDockBack;
  const popDockBack = context?.popDockBack;
  const requestDockReveal = context?.requestDockReveal;
  const id = useId();
  const entryRef = useRef(entry);
  const hadEntryRef = useRef(false);
  const key = entry
    ? [
        entry.fallbackHref,
        entry.ariaLabel ?? '',
        entry.onBack ? '1' : '0',
        entry.hidden ? '1' : '0',
      ].join('\0')
    : '';

  useLayoutEffect(() => {
    entryRef.current = entry;
  }, [entry]);

  useLayoutEffect(() => {
    if (!upsertDockBack || !popDockBack) return;
    const current = entryRef.current;
    if (!current) {
      hadEntryRef.current = false;
      popDockBack(id);
      return;
    }
    // Update in place. A cleanup-then-push let the page under a drop sheet
    // jump back to the top and steal dock Back.
    upsertDockBack({
      id,
      entry: {
        fallbackHref: current.fallbackHref,
        ariaLabel: current.ariaLabel,
        hidden: current.hidden,
        onBack: current.onBack
          ? () => {
              entryRef.current?.onBack?.();
            }
          : undefined,
      },
    });
    // Reveal a scroll-hidden pill once when Back appears (dock listens to epoch).
    if (!hadEntryRef.current) {
      hadEntryRef.current = true;
      requestDockReveal?.();
    }
  }, [id, key, popDockBack, requestDockReveal, upsertDockBack]);

  useLayoutEffect(() => {
    return () => popDockBack?.(id);
  }, [id, popDockBack]);
}

const DROP_SHEET_DOCK_ID = 'drop-sheet-dock';
const PLACE_LAYER_DOCK_ID = 'place-layer-dock';

/**
 * Keep this Back above any page that re-registers
 * (desktop Market remounts its screen after the sheet and used to steal Back).
 */
function useClaimNamedDockBack(
  id: string,
  active: boolean,
  entry: DockBackRegistration | null,
  claimWhileActive = true
) {
  const context = useContext(DockChromeContext);
  const claimDockBack = context?.claimDockBack;
  const popDockBack = context?.popDockBack;
  const requestDockReveal = context?.requestDockReveal;
  const entryRef = useRef(entry);
  const wasActiveRef = useRef(false);

  useLayoutEffect(() => {
    entryRef.current = entry;
  }, [entry]);

  useLayoutEffect(() => {
    if (!claimDockBack || !popDockBack) return;
    const current = entryRef.current;
    if (!active || !current) {
      wasActiveRef.current = false;
      popDockBack(id);
      return;
    }
    const becomingActive = !wasActiveRef.current;
    // A place screen claims once, when it opens. Re-claiming every render
    // outranks an overlay that registered afterwards. A drop keeps claiming
    // so a page that remounts under the sheet (desktop Market) cannot steal Back.
    if (!claimWhileActive && !becomingActive) return;
    claimDockBack({
      id,
      entry: {
        fallbackHref: current.fallbackHref,
        ariaLabel: current.ariaLabel ?? 'Back',
        onBack: () => {
          entryRef.current?.onBack?.();
        },
      },
    });
    // Reply drawer already had Back — false→true on dockBack never fires.
    // Soft drop from nested replies still needs one reveal of a tucked pill.
    if (becomingActive) {
      wasActiveRef.current = true;
      requestDockReveal?.();
    }
  });

  // Unmount only — claim-effect cleanup must not pop while still active.
  useLayoutEffect(() => {
    if (!popDockBack) return;
    return () => popDockBack(id);
  }, [id, popDockBack]);
}

/** While a drop sheet is open, its Back stays above the page's. */
export function useClaimDropSheetDockBack(
  active: boolean,
  entry: DockBackRegistration | null
) {
  useClaimNamedDockBack(DROP_SHEET_DOCK_ID, active, entry);
}

/** While a post or quotes sheet is open, dock Back closes that screen. */
export function useClaimPlaceLayerDockBack(
  active: boolean,
  entry: DockBackRegistration | null
) {
  useClaimNamedDockBack(PLACE_LAYER_DOCK_ID, active, entry, false);
}

/**
 * Register a trailing dock action (clears on unmount).
 * Wins over the compose pen while set — Admit uses it for the camera.
 */
export function useRegisterDockAction(entry: DockActionRegistration | null) {
  const context = useContext(DockChromeContext);
  const setDockAction = context?.setDockAction;
  const entryRef = useRef(entry);
  const key = entry
    ? [
        entry.ariaLabel,
        entry.pressed ? '1' : '0',
        entry.disabled ? '1' : '0',
      ].join('\0')
    : '';

  useLayoutEffect(() => {
    entryRef.current = entry;
  }, [entry]);

  useLayoutEffect(() => {
    if (!setDockAction) return;
    const current = entryRef.current;
    if (!current) {
      setDockAction(null);
      return;
    }
    setDockAction({
      ariaLabel: current.ariaLabel,
      pressed: current.pressed,
      disabled: current.disabled,
      icon: current.icon,
      onClick: () => entryRef.current?.onClick(),
    });
    return () => setDockAction(null);
  }, [key, setDockAction]);
}

/** Header already has Connect / Publish — hide the dock Connect hint. */
export function useRegisterHeaderOwnsConnect(owns: boolean) {
  const context = useContext(DockChromeContext);
  const setHeaderOwnsConnect = context?.setHeaderOwnsConnect;

  useLayoutEffect(() => {
    if (!setHeaderOwnsConnect) return;
    setHeaderOwnsConnect(owns);
    return () => setHeaderOwnsConnect(false);
  }, [owns, setHeaderOwnsConnect]);
}

/** Immersive Read/Listen chrome quiet — tuck the summon dock with it. */
export function useRegisterImmersiveChromeQuiet(quiet: boolean) {
  const context = useContext(DockChromeContext);
  const setImmersiveChromeQuiet = context?.setImmersiveChromeQuiet;

  useLayoutEffect(() => {
    if (!setImmersiveChromeQuiet) return;
    setImmersiveChromeQuiet(quiet);
    return () => setImmersiveChromeQuiet(false);
  }, [quiet, setImmersiveChromeQuiet]);
}
