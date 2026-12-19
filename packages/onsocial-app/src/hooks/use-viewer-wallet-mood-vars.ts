'use client';

import { useEffect, useState, type CSSProperties } from 'react';
import { useViewerWalletMoodContext } from '@/contexts/viewer-wallet-mood-context';
import { fetchPageConfigFromBrowserProxy } from '@/lib/read-page-config';
import {
  pageContentDrawerPanelStyle,
  portfolioMoodShellStyle,
  resolvePortfolioMood,
} from '@/lib/moods/resolve';
import type { ResolvedMood } from '@/lib/moods/types';
import type { PortfolioMoodVarsSnapshot } from '@/hooks/use-portfolio-mood-vars';

const DISABLED_SNAPSHOT: PortfolioMoodVarsSnapshot = {
  moodId: null,
  style: undefined,
};

const committedMoodCache = new Map<string, ResolvedMood>();
const committedMoodInflight = new Map<string, Promise<ResolvedMood>>();

export function invalidateViewerCommittedMoodCache(accountId?: string) {
  if (accountId) {
    committedMoodCache.delete(accountId);
    committedMoodInflight.delete(accountId);
    return;
  }

  committedMoodCache.clear();
  committedMoodInflight.clear();
}

/** One chain read shared by every dock caller for this account. */
function loadViewerCommittedMood(accountId: string): Promise<ResolvedMood> {
  const cached = committedMoodCache.get(accountId);
  if (cached) return Promise.resolve(cached);
  const pending = committedMoodInflight.get(accountId);
  if (pending) return pending;
  const request = fetchPageConfigFromBrowserProxy(accountId)
    .then((config) => resolvePortfolioMood(config))
    .catch(() => resolvePortfolioMood({}))
    .then((mood) => {
      if (committedMoodInflight.get(accountId) === request) {
        committedMoodCache.set(accountId, mood);
        committedMoodInflight.delete(accountId);
      }
      return mood;
    });
  committedMoodInflight.set(accountId, request);
  return request;
}

/** Re-seed after a successful mood save so compose / wallet chrome update live. */
export function seedViewerCommittedMood(
  accountId: string,
  mood: ResolvedMood
) {
  if (!accountId) return;
  committedMoodCache.set(accountId, mood);
  committedMoodInflight.delete(accountId);
}

function resolvedMoodToPanelStyle(mood: ResolvedMood): CSSProperties {
  return {
    ...portfolioMoodShellStyle(mood.cssVars),
    ...pageContentDrawerPanelStyle(mood.cssVars),
  } as CSSProperties;
}

function snapshotFromMood(mood: ResolvedMood): PortfolioMoodVarsSnapshot {
  return {
    moodId: mood.id,
    style: resolvedMoodToPanelStyle(mood),
  };
}

function useViewerCommittedMood(
  walletAccountId: string,
  enabled: boolean
): PortfolioMoodVarsSnapshot {
  const { setMood } = useViewerWalletMoodContext();
  const [fetched, setFetched] = useState<{
    accountId: string;
    snapshot: PortfolioMoodVarsSnapshot;
  } | null>(null);

  useEffect(() => {
    if (!enabled || !walletAccountId) {
      return;
    }

    const cached = committedMoodCache.get(walletAccountId);
    if (cached) {
      setMood(cached);
      return;
    }

    let cancelled = false;

    void loadViewerCommittedMood(walletAccountId).then((mood) => {
      if (cancelled) return;
      setMood(mood);
      setFetched({
        accountId: walletAccountId,
        snapshot: snapshotFromMood(mood),
      });
    });

    return () => {
      cancelled = true;
    };
  }, [enabled, setMood, walletAccountId]);

  if (!enabled || !walletAccountId) {
    return DISABLED_SNAPSHOT;
  }

  const cached = committedMoodCache.get(walletAccountId);
  if (cached) {
    return snapshotFromMood(cached);
  }

  if (fetched?.accountId === walletAccountId) {
    return fetched.snapshot;
  }

  return DISABLED_SNAPSHOT;
}

/**
 * Viewer wallet mood — context (owner sync / seed) or committed fetch.
 * Same resolved chrome on every page; do not paste computed face shell
 * (light-remapped) onto the dock.
 * `pageAccountId` kept for callers; owner face sync is ViewerWalletMoodSync.
 */
export function useViewerWalletMoodVars(
  walletAccountId: string,
  _pageAccountId: string | undefined,
  enabled: boolean
): PortfolioMoodVarsSnapshot {
  const { mood: contextMood } = useViewerWalletMoodContext();

  const fetched = useViewerCommittedMood(
    walletAccountId,
    enabled && Boolean(walletAccountId) && !contextMood
  );

  return contextMood ? snapshotFromMood(contextMood) : fetched;
}
