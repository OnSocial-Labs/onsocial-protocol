'use client';

import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import {
  seedPublicProfileFace,
  type PublicProfileFaceSeedInput,
} from '@/lib/public-profile-face-seed';

export interface PortfolioProfileSeedData {
  accountId: string;
  displayName: string;
  avatarUrl: string | null;
  counts: {
    incoming?: number;
    outgoing?: number;
    mutual?: number;
  };
  postCount: number;
  activated: boolean;
}

export function completePortfolioStandingCounts(
  counts: PortfolioProfileSeedData['counts'] | null | undefined
): { incoming: number; outgoing: number; mutual: number } | null {
  if (
    typeof counts?.incoming === 'number' &&
    typeof counts?.outgoing === 'number' &&
    typeof counts?.mutual === 'number'
  ) {
    return {
      incoming: counts.incoming,
      outgoing: counts.outgoing,
      mutual: counts.mutual,
    };
  }
  return null;
}

interface PortfolioProfileSeedContextValue {
  seed: PortfolioProfileSeedData | null;
  writeSeed: (seed: PortfolioProfileSeedData) => void;
  commitSeed: (seed: PortfolioProfileSeedData) => void;
  readSeed: (accountId: string) => PortfolioProfileSeedData | null;
  unregisterSeed: (accountId: string) => void;
}

const PortfolioProfileSeedContext =
  createContext<PortfolioProfileSeedContextValue | null>(null);

function seedsEqual(
  current: PortfolioProfileSeedData | null,
  next: PortfolioProfileSeedData
): boolean {
  if (!current) {
    return false;
  }

  return (
    current.accountId === next.accountId &&
    current.displayName === next.displayName &&
    current.avatarUrl === next.avatarUrl &&
    current.counts.incoming === next.counts.incoming &&
    current.counts.outgoing === next.counts.outgoing &&
    current.counts.mutual === next.counts.mutual &&
    current.postCount === next.postCount &&
    current.activated === next.activated
  );
}

export function PortfolioProfileSeedProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [seed, setSeed] = useState<PortfolioProfileSeedData | null>(null);
  const syncSeedRef = useRef<Map<string, PortfolioProfileSeedData>>(new Map());

  const writeSeed = useCallback((next: PortfolioProfileSeedData) => {
    syncSeedRef.current.set(next.accountId, next);
  }, []);

  const commitSeed = useCallback((next: PortfolioProfileSeedData) => {
    setSeed((current) => (seedsEqual(current, next) ? current : next));
  }, []);

  const readSeed = useCallback((accountId: string) => {
    return syncSeedRef.current.get(accountId) ?? null;
  }, []);

  const unregisterSeed = useCallback((accountId: string) => {
    syncSeedRef.current.delete(accountId);
    setSeed((current) => (current?.accountId === accountId ? null : current));
  }, []);

  const value = useMemo(
    () => ({ seed, writeSeed, commitSeed, readSeed, unregisterSeed }),
    [commitSeed, readSeed, seed, unregisterSeed, writeSeed]
  );

  return (
    <PortfolioProfileSeedContext.Provider value={value}>
      {children}
    </PortfolioProfileSeedContext.Provider>
  );
}

export function PortfolioProfileSeed({
  accountId,
  displayName,
  avatarUrl,
  counts,
  postCount,
  activated,
  face,
}: PortfolioProfileSeedData & { face?: PublicProfileFaceSeedInput }) {
  const context = useContext(PortfolioProfileSeedContext);
  const writeSeed = context?.writeSeed;
  const commitSeed = context?.commitSeed;
  const unregisterSeed = context?.unregisterSeed;

  const data = useMemo(
    () => ({
      accountId,
      displayName,
      avatarUrl,
      counts,
      postCount,
      activated,
    }),
    [accountId, activated, avatarUrl, counts, displayName, postCount]
  );

  if (writeSeed) {
    writeSeed(data);
  }
  seedPublicProfileFace({
    accountId,
    displayName,
    avatarUrl,
    ...(typeof counts.incoming === 'number'
      ? { standingCount: counts.incoming }
      : {}),
    ...(typeof counts.outgoing === 'number'
      ? { standingWithCount: counts.outgoing }
      : {}),
    ...(typeof counts.mutual === 'number'
      ? { mutualStandingCount: counts.mutual }
      : {}),
    postCount,
    ...face,
  });

  useLayoutEffect(() => {
    commitSeed?.(data);
  }, [commitSeed, data]);

  useLayoutEffect(() => {
    if (!unregisterSeed) {
      return;
    }

    return () => unregisterSeed(accountId);
  }, [accountId, unregisterSeed]);

  return null;
}

export function usePortfolioProfileSeed(
  accountId: string
): PortfolioProfileSeedData | null {
  const context = useContext(PortfolioProfileSeedContext);
  if (!context) {
    return null;
  }

  const synced = context.readSeed(accountId);
  if (synced) {
    return synced;
  }

  return context.seed?.accountId === accountId ? context.seed : null;
}

export function usePortfolioProfileSeedPatch() {
  const context = useContext(PortfolioProfileSeedContext);

  return useCallback(
    (
      accountId: string,
      patch: Pick<PortfolioProfileSeedData, 'displayName' | 'avatarUrl'>
    ) => {
      if (!context) {
        return;
      }

      const existing =
        context.readSeed(accountId) ??
        (context.seed?.accountId === accountId ? context.seed : null);
      const base = existing ?? {
        accountId,
        displayName: patch.displayName,
        avatarUrl: patch.avatarUrl,
        counts: {},
        postCount: 0,
        activated: false,
      };

      context.commitSeed({ ...base, ...patch });
    },
    [context]
  );
}

export function usePortfolioProfileSeedCountsPatch() {
  const context = useContext(PortfolioProfileSeedContext);

  return useCallback(
    (accountId: string, counts: PortfolioProfileSeedData['counts']) => {
      if (!context) {
        return;
      }

      const existing =
        context.readSeed(accountId) ??
        (context.seed?.accountId === accountId ? context.seed : null);
      if (!existing) {
        return;
      }

      if (
        existing.counts.incoming === counts.incoming &&
        existing.counts.outgoing === counts.outgoing &&
        existing.counts.mutual === counts.mutual
      ) {
        return;
      }

      context.commitSeed({ ...existing, counts });
    },
    [context]
  );
}
