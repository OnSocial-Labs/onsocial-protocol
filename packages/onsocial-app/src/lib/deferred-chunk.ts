'use client';

import {
  createElement,
  useEffect,
  useSyncExternalStore,
  type ComponentType,
} from 'react';

export type DeferredChunk<P extends object> = {
  /** Load once; a failed load is retried by the next call. */
  load: () => Promise<ComponentType<P>>;
  loaded: () => ComponentType<P> | null;
  subscribe: (listener: () => void) => () => void;
  /** Renders the loaded component. */
  Component: ComponentType<P>;
};

/** A component kept out of the first bundle and warmed after first paint. */
export function createDeferredChunk<P extends object>(
  importer: () => Promise<ComponentType<P>>
): DeferredChunk<P> {
  let component: ComponentType<P> | null = null;
  let flight: Promise<ComponentType<P>> | null = null;
  const listeners = new Set<() => void>();
  return {
    load: () => {
      flight ??= importer().then(
        (next) => {
          component = next;
          for (const listener of listeners) listener();
          return next;
        },
        (error: unknown) => {
          flight = null;
          throw error;
        }
      );
      return flight;
    },
    loaded: () => component,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    Component: (props: P) =>
      component ? createElement(component, props) : null,
  };
}

const serverChunk = () => null;

/** Whether the chunk is ready, loading it once `wanted`. */
export function useDeferredChunk<P extends object>(
  chunk: DeferredChunk<P>,
  wanted: boolean,
  onError?: () => void
): boolean {
  const ready =
    useSyncExternalStore(chunk.subscribe, chunk.loaded, serverChunk) != null;
  useEffect(() => {
    if (ready || !wanted) return;
    let cancelled = false;
    chunk
      .load()
      .catch(() => chunk.load())
      .catch(() => {
        if (!cancelled) onError?.();
      });
    return () => {
      cancelled = true;
    };
  }, [chunk, onError, ready, wanted]);
  return ready;
}

export const accountSheetChunk = createDeferredChunk(() =>
  import('@/components/wallet/app-account-sheet').then(
    (mod) => mod.AppAccountSheet
  )
);

export const richTextFieldChunk = createDeferredChunk(() =>
  import('@onsocial/ui/os-rich-text-field').then((mod) => mod.OsRichTextField)
);

/** Quietly fetch the Account screens and the rich-text editor. */
export function warmAccountChunks(): void {
  accountSheetChunk
    .load()
    .then(() => richTextFieldChunk.load())
    .catch(() => undefined);
}

export function warmRichTextField(): void {
  richTextFieldChunk.load().catch(() => undefined);
}
