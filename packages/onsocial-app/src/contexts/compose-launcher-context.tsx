'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import {
  claimComposeStackTop,
  popComposeStack,
  topComposeStack,
  upsertComposeStack,
} from '@/lib/compose-launcher-stack';
import type {
  WriteDockCraftMode,
  WriteDockTightenPhase,
} from '@/lib/os-write-dock-tighten';

type ComposeAction = () => void;

/** What the dock action button creates — picks the glyph (pen / stars). */
export type ComposeKind =
  | 'post'
  | 'article'
  | 'announce'
  | 'drop'
  | 'mint'
  | 'propose';

export interface ComposeLauncherEntry {
  action: ComposeAction;
  kind: ComposeKind;
}

export interface WriteDockSubmit {
  text: string;
  files: File[];
  hideLinkPreview?: boolean;
}

export interface WriteDockRegistration {
  placeholder: string;
  ariaLabel?: string;
  disabled?: boolean;
  pending?: boolean;
  /**
   * Guild write probe — PulsingDots in the field seat before Add a reply /
   * locked room copy. Not the send spinner.
   */
  accessPending?: boolean;
  error?: string | null;
  above?: ReactNode;
  accept?: string;
  /** Extra key so chips (reply-to) refresh without remounting the stack. */
  revision?: string;
  /** Persist type/media across enlarge open/close and reply-target swaps. */
  draftKey?: string;
  /** DM docks keep text past 4,000 and block send until it is shortened. */
  preserveOverLimitDraft?: boolean;
  /** Open the full composer with the current dock draft. A DM opens that thread. */
  onExpand?: (payload: WriteDockSubmit) => void;
  /**
   * Drop the reply target when an empty composer is dismissed.
   * Omit when this dock is not answering a specific post or message.
   */
  onClearReply?: () => void;
  onSubmit: (
    payload: WriteDockSubmit
  ) => boolean | void | Promise<boolean | void>;
}

type ComposeStackItem =
  | { id: string; type: 'action'; entry: ComposeLauncherEntry }
  | { id: string; type: 'write'; entry: WriteDockRegistration }
  /** Soft drop with no Mint — covers underlay pen / reply write without a glyph. */
  | { id: string; type: 'blank' };

export type ComposeLauncherSurface =
  | { type: 'action'; entry: ComposeLauncherEntry }
  | { type: 'write'; entry: WriteDockRegistration };

export type WriteDockMorph = 'idle' | 'tools' | 'expanded';

/** Under-avatar Stars A seat while composing. Null hides the control. */
export type WriteDockTightenSeat = {
  phase: WriteDockTightenPhase;
  pendingMode: WriteDockCraftMode | null;
  fanOpen: boolean;
  setFanOpen: (open: boolean) => void;
  onToggle: () => void;
  onCraft: (mode: WriteDockCraftMode) => void;
} | null;

interface ComposeLauncherContextValue {
  surface: ComposeLauncherSurface | null;
  writePinned: boolean;
  writeDockMorph: WriteDockMorph;
  /** True once the write dock has draft text or media — drives back-under-avatar morph. */
  writeDockHasDraft: boolean;
  writeDockTighten: WriteDockTightenSeat;
  subscribeCompose: (listener: () => void) => () => void;
  getComposeSurface: () => ComposeLauncherSurface | null;
  upsertCompose: (item: ComposeStackItem, notify?: boolean) => void;
  claimCompose: (item: ComposeStackItem) => void;
  popCompose: (id: string) => void;
  focusWriteDock: () => void;
  registerWriteFocus: (fn: () => void) => () => void;
  setWritePinned: (pinned: boolean) => void;
  setWriteDockMorph: (morph: WriteDockMorph) => void;
  setWriteDockHasDraft: (hasDraft: boolean) => void;
  setWriteDockTighten: (seat: WriteDockTightenSeat) => void;
}

const ComposeLauncherContext =
  createContext<ComposeLauncherContextValue | null>(null);

function composeSurfaceFromStack(
  stack: ComposeStackItem[]
): ComposeLauncherSurface | null {
  const top = topComposeStack(stack);
  if (!top || top.type === 'blank') return null;
  return top.type === 'write'
    ? { type: 'write', entry: top.entry }
    : { type: 'action', entry: top.entry };
}

const EMPTY_COMPOSE_SUBSCRIBE = () => () => undefined;
const EMPTY_COMPOSE_SURFACE = () => null;

export function ComposeLauncherProvider({ children }: { children: ReactNode }) {
  const storeRef = useRef<{
    stack: ComposeStackItem[];
    surface: ComposeLauncherSurface | null;
    listeners: Set<() => void>;
  } | null>(null);
  if (!storeRef.current) {
    storeRef.current = {
      stack: [],
      surface: null,
      listeners: new Set(),
    };
  }
  const store = storeRef.current;
  const [writePinned, setWritePinned] = useState(false);
  const [writeDockMorph, setWriteDockMorph] = useState<WriteDockMorph>('idle');
  const [writeDockHasDraft, setWriteDockHasDraft] = useState(false);
  const [writeDockTighten, setWriteDockTighten] =
    useState<WriteDockTightenSeat>(null);
  const writeFocusRef = useRef<(() => void) | null>(null);
  /** Focus asked before the dock mounted (lazy reply) — fire on register. */
  const pendingWriteFocusRef = useRef(false);

  const emitCompose = useCallback(() => {
    for (const listener of store.listeners) listener();
  }, [store]);

  const replaceStack = useCallback(
    (next: ComposeStackItem[], notify = true) => {
      if (next === store.stack) return;
      store.stack = next;
      store.surface = composeSurfaceFromStack(next);
      if (notify) emitCompose();
    },
    [emitCompose, store]
  );

  const subscribeCompose = useCallback(
    (listener: () => void) => {
      store.listeners.add(listener);
      return () => {
        store.listeners.delete(listener);
      };
    },
    [store]
  );

  const getComposeSurface = useCallback(() => store.surface, [store]);

  const upsertCompose = useCallback(
    (item: ComposeStackItem, notify = true) => {
      const existing = store.stack.find((row) => row.id === item.id);
      if (
        existing &&
        existing.type === 'action' &&
        item.type === 'action' &&
        existing.entry.kind === item.entry.kind
      ) {
        // Stable wrapper — callers hold the latest action in a ref.
        if (notify) emitCompose();
        return;
      }
      replaceStack(upsertComposeStack(store.stack, item), notify);
    },
    [emitCompose, replaceStack, store]
  );

  const claimCompose = useCallback(
    (item: ComposeStackItem) => {
      const current = store.stack;
      const last = current.length - 1;
      const top = current[last];
      if (top?.id === item.id) {
        if (item.type === 'blank' && top.type === 'blank') return;
        if (
          item.type === 'action' &&
          top.type === 'action' &&
          top.entry.kind === item.entry.kind
        ) {
          // Stable wrapper — callers hold the latest action in a ref.
          return;
        }
        const next = current.slice();
        next[last] = item;
        replaceStack(next);
        return;
      }
      replaceStack(claimComposeStackTop(current, item));
    },
    [replaceStack, store]
  );

  const popCompose = useCallback(
    (id: string) => {
      if (!store.stack.some((row) => row.id === id)) return;
      replaceStack(popComposeStack(store.stack, id));
    },
    [replaceStack, store]
  );

  const registerWriteFocus = useCallback((fn: () => void) => {
    writeFocusRef.current = fn;
    if (pendingWriteFocusRef.current) {
      pendingWriteFocusRef.current = false;
      fn();
    }
    return () => {
      if (writeFocusRef.current === fn) writeFocusRef.current = null;
    };
  }, []);

  const focusWriteDock = useCallback(() => {
    if (writeFocusRef.current) {
      writeFocusRef.current();
      return;
    }
    pendingWriteFocusRef.current = true;
  }, []);

  const surface = useSyncExternalStore(
    subscribeCompose,
    getComposeSurface,
    getComposeSurface
  );

  const writing = surface?.type === 'write';

  const value = useMemo<ComposeLauncherContextValue>(
    () => ({
      surface,
      writePinned: writing && writePinned,
      writeDockMorph: writing ? writeDockMorph : 'idle',
      writeDockHasDraft: writing && writeDockHasDraft,
      writeDockTighten: writing ? writeDockTighten : null,
      subscribeCompose,
      getComposeSurface,
      upsertCompose,
      claimCompose,
      popCompose,
      focusWriteDock,
      registerWriteFocus,
      setWritePinned,
      setWriteDockMorph,
      setWriteDockHasDraft,
      setWriteDockTighten,
    }),
    [
      claimCompose,
      focusWriteDock,
      getComposeSurface,
      popCompose,
      registerWriteFocus,
      subscribeCompose,
      surface,
      upsertCompose,
      writeDockHasDraft,
      writeDockMorph,
      writeDockTighten,
      writePinned,
      writing,
    ]
  );

  return (
    <ComposeLauncherContext.Provider value={value}>
      {children}
    </ComposeLauncherContext.Provider>
  );
}

export function useComposeLauncher(): ComposeLauncherSurface | null {
  const context = useContext(ComposeLauncherContext);
  return useSyncExternalStore(
    context?.subscribeCompose ?? EMPTY_COMPOSE_SUBSCRIBE,
    context?.getComposeSurface ?? EMPTY_COMPOSE_SURFACE,
    context?.getComposeSurface ?? EMPTY_COMPOSE_SURFACE
  );
}

export function useWriteDockPinned(): boolean {
  return useContext(ComposeLauncherContext)?.writePinned ?? false;
}

export function useWriteDockMorph(): WriteDockMorph {
  return useContext(ComposeLauncherContext)?.writeDockMorph ?? 'idle';
}

export function useWriteDockHasDraft(): boolean {
  return useContext(ComposeLauncherContext)?.writeDockHasDraft ?? false;
}

export function useWriteDockTighten(): WriteDockTightenSeat {
  return useContext(ComposeLauncherContext)?.writeDockTighten ?? null;
}

export function useFocusWriteDock(): () => void {
  return (
    useContext(ComposeLauncherContext)?.focusWriteDock ?? (() => undefined)
  );
}

export function useWriteDockChrome() {
  const context = useContext(ComposeLauncherContext);
  return {
    registerWriteFocus: context?.registerWriteFocus,
    setWritePinned: context?.setWritePinned,
    setWriteDockMorph: context?.setWriteDockMorph,
    setWriteDockHasDraft: context?.setWriteDockHasDraft,
    setWriteDockTighten: context?.setWriteDockTighten,
  };
}

/**
 * Register the dock action while the calling surface is mounted.
 * Pass null when the viewer cannot compose here (button stays hidden).
 * `kind` picks the glyph: pen for posts (default), pen for announcing a drop,
 * purple stars for drops, green stars for mint, pen for propose.
 */
export function useRegisterComposeAction(
  action: ComposeAction | null,
  kind: ComposeKind = 'post'
) {
  const context = useContext(ComposeLauncherContext);
  const upsertCompose = context?.upsertCompose;
  const popCompose = context?.popCompose;
  const id = useId();
  const actionRef = useRef(action);
  useLayoutEffect(() => {
    actionRef.current = action;
  }, [action]);
  const enabled = action != null;

  /* Register during render so first HTML already has the pen. Identity of
     `action` changes every render on some surfaces. Popping on that change
     appends the pen back on top of an open reply dock. */
  if (upsertCompose && enabled) {
    upsertCompose(
      {
        id,
        type: 'action',
        entry: {
          action: () => {
            actionRef.current?.();
          },
          kind,
        },
      },
      false
    );
  }

  useLayoutEffect(() => {
    if (!upsertCompose || !enabled) return;
    upsertCompose({
      id,
      type: 'action',
      entry: {
        action: () => {
          actionRef.current?.();
        },
        kind,
      },
    });
  }, [enabled, id, kind, upsertCompose]);

  useEffect(() => {
    if (!popCompose) return;
    if (!enabled) {
      popCompose(id);
      return;
    }
    return () => popCompose(id);
  }, [enabled, id, popCompose]);
}

/** Morph the dock action into the compact write bar. */
export function useRegisterWriteDock(entry: WriteDockRegistration | null) {
  const context = useContext(ComposeLauncherContext);
  const upsertCompose = context?.upsertCompose;
  const popCompose = context?.popCompose;
  const id = useId();
  const entryRef = useRef(entry);
  const hasEntry = Boolean(entry);
  const key = entry
    ? [
        entry.placeholder,
        entry.ariaLabel ?? '',
        entry.disabled ? '1' : '0',
        entry.pending ? '1' : '0',
        entry.accessPending ? '1' : '0',
        entry.error ?? '',
        entry.accept ?? '',
        entry.revision ?? '',
        entry.draftKey ?? '',
        Boolean(entry.above) ? '1' : '0',
        Boolean(entry.onExpand) ? '1' : '0',
        Boolean(entry.onClearReply) ? '1' : '0',
        entry.preserveOverLimitDraft ? '1' : '',
      ].join('\0')
    : '';

  useLayoutEffect(() => {
    entryRef.current = entry;
  }, [entry]);

  /* Upsert in place on chip/draft/target swaps — never pop+push (that drops
   * the write stack for a frame and flashes the rest dock between replies). */
  useLayoutEffect(() => {
    if (!upsertCompose || !popCompose) return;
    if (!hasEntry || !entryRef.current) {
      popCompose(id);
      return;
    }
    const current = entryRef.current;
    upsertCompose({
      id,
      type: 'write',
      entry: {
        ...current,
        onSubmit: (payload) => entryRef.current?.onSubmit(payload),
        onExpand: entryRef.current.onExpand
          ? (payload) => entryRef.current?.onExpand?.(payload)
          : undefined,
        onClearReply: current.onClearReply
          ? () => {
              entryRef.current?.onClearReply?.();
            }
          : undefined,
      },
    });
  }, [hasEntry, id, key, popCompose, upsertCompose]);

  useLayoutEffect(() => {
    if (!popCompose) return;
    return () => popCompose(id);
  }, [id, popCompose]);
}
