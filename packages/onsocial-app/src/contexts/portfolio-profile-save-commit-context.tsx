'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { ProfileEditorSaveResult } from '@/hooks/use-app-profile-editor';
import type { ResolvedPageHero } from '@/lib/page-data';
import {
  mergePortfolioProfileWithSaveCommit,
  portfolioProfileSaveCommitActivates,
  portfolioProfileSaveCommitCaughtUp,
  type PortfolioProfileSaveCommitFields,
  type PortfolioProfileSsrShellFields,
} from '@/lib/portfolio-profile-save-commit';

type CommitMap = Record<string, PortfolioProfileSaveCommitFields>;

interface PortfolioProfileSaveCommitContextValue {
  commit: (
    accountId: string,
    result: ProfileEditorSaveResult
  ) => void;
  readCommit: (accountId: string) => PortfolioProfileSaveCommitFields | null;
  clearCommit: (accountId: string) => void;
}

const PortfolioProfileSaveCommitContext =
  createContext<PortfolioProfileSaveCommitContextValue | null>(null);

function commitFieldsFromSaveResult(
  result: ProfileEditorSaveResult
): PortfolioProfileSaveCommitFields {
  return {
    name: result.name,
    location: result.location,
    industry: result.industry,
    kind: result.kind,
    bio: result.bio,
    about: result.about,
    lead: result.lead,
    aboutAlign: result.aboutAlign,
    avatarUrl: result.avatarUrl,
    bannerUrl: result.bannerUrl,
    bannerMedia: result.bannerMedia,
    tags: result.tags,
    photoCount: result.photoCount,
  };
}

export function PortfolioProfileSaveCommitProvider({
  children,
}: {
  children: ReactNode;
}) {
  const [commits, setCommits] = useState<CommitMap>({});

  const commit = useCallback(
    (accountId: string, result: ProfileEditorSaveResult) => {
      const fields = commitFieldsFromSaveResult(result);
      setCommits((current) => ({
        ...current,
        [accountId]: fields,
      }));
    },
    []
  );

  const readCommit = useCallback(
    (accountId: string) => commits[accountId] ?? null,
    [commits]
  );

  const clearCommit = useCallback((accountId: string) => {
    setCommits((current) => {
      if (!current[accountId]) {
        return current;
      }
      const next = { ...current };
      delete next[accountId];
      return next;
    });
  }, []);

  const value = useMemo(
    () => ({ commit, readCommit, clearCommit }),
    [clearCommit, commit, readCommit]
  );

  return (
    <PortfolioProfileSaveCommitContext.Provider value={value}>
      {children}
    </PortfolioProfileSaveCommitContext.Provider>
  );
}

export function usePortfolioProfileSaveCommit() {
  const context = useContext(PortfolioProfileSaveCommitContext);
  if (!context) {
    throw new Error(
      'usePortfolioProfileSaveCommit requires PortfolioProfileSaveCommitProvider'
    );
  }
  return context;
}

export function usePortfolioProfileSaveCommitOptional() {
  return useContext(PortfolioProfileSaveCommitContext);
}

/** Drop optimistic fields once SSR props match the saved draft. */
export function useReconcilePortfolioProfileSaveCommit(
  accountId: string,
  shell: PortfolioProfileSsrShellFields
): void {
  const context = usePortfolioProfileSaveCommitOptional();
  const commit = context?.readCommit(accountId) ?? null;

  useEffect(() => {
    if (!context || !commit) {
      return;
    }
    if (portfolioProfileSaveCommitCaughtUp(commit, shell)) {
      context.clearCommit(accountId);
    }
  }, [accountId, commit, context, shell]);
}

export function usePortfolioProfileSaveCommitForFace<
  T extends PortfolioProfileSsrShellFields,
>(accountId: string, shell: T): T {
  const context = usePortfolioProfileSaveCommitOptional();
  const commit = context?.readCommit(accountId) ?? null;
  useReconcilePortfolioProfileSaveCommit(accountId, shell);
  return useMemo(
    () => mergePortfolioProfileWithSaveCommit(shell, commit),
    [commit, shell]
  );
}

export function usePortfolioProfileActivated(
  accountId: string,
  ssrActivated: boolean
): boolean {
  const context = usePortfolioProfileSaveCommitOptional();
  const commit = context?.readCommit(accountId) ?? null;
  if (ssrActivated) {
    return true;
  }
  return commit ? portfolioProfileSaveCommitActivates(commit) : false;
}

export function usePortfolioProfileSaveCommitBannerMedia(
  accountId: string,
  bannerMedia: ResolvedPageHero | null | undefined
): ResolvedPageHero | null | undefined {
  const context = usePortfolioProfileSaveCommitOptional();
  const commit = context?.readCommit(accountId) ?? null;
  if (!commit) {
    return bannerMedia;
  }
  if (commit.bannerMedia) {
    return commit.bannerMedia;
  }
  if (commit.bannerUrl) {
    return { kind: 'image', url: commit.bannerUrl };
  }
  if (commit.bannerUrl === null && commit.bannerMedia === null) {
    return null;
  }
  return bannerMedia;
}