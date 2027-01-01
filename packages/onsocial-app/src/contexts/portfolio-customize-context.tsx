'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

interface PortfolioCustomizeContextValue {
  /** Registers an opener and returns a disposer that removes only that opener. */
  registerOpen: (open: () => void) => () => void;
  /** Removes a specific opener (or the most recent opener if omitted). */
  unregisterOpen: (open?: () => void) => void;
  /** Calls the topmost active opener. Returns true when an opener was invoked. */
  openCustomize: () => boolean;
  /** True while at least one live PortfolioCustomize instance is registered. */
  canOpen: boolean;
}

const PortfolioCustomizeContext =
  createContext<PortfolioCustomizeContextValue | null>(null);

export function PortfolioCustomizeProvider({
  children,
}: {
  children: ReactNode;
}) {
  const openersRef = useRef<Array<() => void>>([]);
  const [canOpen, setCanOpen] = useState(false);

  const syncCanOpen = useCallback(() => {
    const next = openersRef.current.length > 0;
    setCanOpen((prev) => (prev === next ? prev : next));
  }, []);

  const unregisterOpen = useCallback(
    (open?: () => void) => {
      const list = openersRef.current;
      if (list.length === 0) return;
      if (!open) {
        list.pop();
      } else {
        const index = list.lastIndexOf(open);
        if (index !== -1) list.splice(index, 1);
      }
      syncCanOpen();
    },
    [syncCanOpen]
  );

  const registerOpen = useCallback(
    (open: () => void) => {
      const list = openersRef.current;
      const existing = list.indexOf(open);
      if (existing !== -1) list.splice(existing, 1);
      list.push(open);
      syncCanOpen();
      return () => unregisterOpen(open);
    },
    [syncCanOpen, unregisterOpen]
  );

  const openCustomize = useCallback(() => {
    const list = openersRef.current;
    const top = list[list.length - 1];
    if (!top) return false;
    top();
    return true;
  }, []);

  const value = useMemo(
    () => ({ registerOpen, unregisterOpen, openCustomize, canOpen }),
    [canOpen, openCustomize, registerOpen, unregisterOpen]
  );

  return (
    <PortfolioCustomizeContext.Provider value={value}>
      {children}
    </PortfolioCustomizeContext.Provider>
  );
}

export function usePortfolioCustomize() {
  return useContext(PortfolioCustomizeContext);
}
