'use client';

import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { PostRow } from '@onsocial/sdk';

export type PortfolioPostsSeed =
  | { status: 'pending' }
  | {
      status: 'ready';
      accountId: string;
      posts: PostRow[];
      hasMore: boolean;
      nextBeforeBlockHeight?: number;
      nextBeforeEventKey?: string;
      pinnedPost?: string | null;
    }
  | { status: 'error'; accountId: string };

const PENDING_SEED: PortfolioPostsSeed = { status: 'pending' };

interface PortfolioPostsSeedContextValue {
  seed: PortfolioPostsSeed;
  setPostsSeed: (next: PortfolioPostsSeed) => void;
}

const PortfolioPostsSeedContext =
  createContext<PortfolioPostsSeedContextValue | null>(null);

export function PortfolioPostsSeedProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [seed, setSeed] = useState<PortfolioPostsSeed>(PENDING_SEED);
  const setPostsSeed = useCallback((next: PortfolioPostsSeed) => {
    setSeed(next);
  }, []);
  const value = useMemo(() => ({ seed, setPostsSeed }), [seed, setPostsSeed]);

  return (
    <PortfolioPostsSeedContext.Provider value={value}>
      {children}
    </PortfolioPostsSeedContext.Provider>
  );
}

/** Null outside the portfolio shell — the feed then loads itself. */
export function useOptionalPortfolioPostsSeed(): PortfolioPostsSeed | null {
  return useContext(PortfolioPostsSeedContext)?.seed ?? null;
}

export function usePortfolioPostsSeedHydrate(): PortfolioPostsSeedContextValue['setPostsSeed'] {
  const context = useContext(PortfolioPostsSeedContext);
  if (!context) {
    throw new Error(
      'usePortfolioPostsSeedHydrate must be used within PortfolioPostsSeedProvider'
    );
  }
  return context.setPostsSeed;
}
