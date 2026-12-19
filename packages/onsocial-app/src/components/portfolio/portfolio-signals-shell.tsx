'use client';

import { PortfolioSignals } from '@/components/portfolio/portfolio-signals';
import { useOptionalPortfolioPostsSeed } from '@/contexts/portfolio-posts-seed-context';
import { useLiveProfileSignals } from '@/hooks/use-live-profile-signals';
import {
  compactPortfolioFaceLine,
  profileSignalsHaveFaceMetrics,
  shownPortfolioPostCount,
  type ProfileSignals,
} from '@/lib/profile-signals';

interface PortfolioSignalsShellProps {
  accountId: string;
  signals: ProfileSignals;
}

export function PortfolioSignalsShell({
  accountId,
  signals,
}: PortfolioSignalsShellProps) {
  const {
    signals: liveSignals,
    viewerStanding,
    theyStandWithViewer,
    relationshipLoading,
    countRoll,
  } = useLiveProfileSignals(accountId, signals);
  const postsSeed = useOptionalPortfolioPostsSeed();
  const readyPosts =
    postsSeed?.status === 'ready' && postsSeed.accountId === accountId
      ? postsSeed
      : null;
  const postCount = shownPortfolioPostCount({
    indexedCount: liveSignals.postCount,
    loadedCount: readyPosts?.posts.length ?? 0,
    loadedKnown: readyPosts != null,
  });

  if (!profileSignalsHaveFaceMetrics(liveSignals)) {
    const line = compactPortfolioFaceLine({
      standingCount: liveSignals.standingCount,
      postCount,
    });
    if (!line) return null;
    return (
      <div className="portfolio-signals" aria-label="Profile signals">
        <p className="portfolio-signals-caption">{line}</p>
      </div>
    );
  }

  return (
    <PortfolioSignals
      accountId={accountId}
      signals={liveSignals}
      viewerStanding={viewerStanding}
      theyStandWithViewer={theyStandWithViewer}
      relationshipLoading={relationshipLoading}
      countRoll={countRoll}
    />
  );
}
