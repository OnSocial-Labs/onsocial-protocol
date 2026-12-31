'use client';

import {
  completePortfolioStandingCounts,
  usePortfolioProfileSeed,
} from '@/contexts/portfolio-profile-seed-context';
import { displayName as resolveDisplayName } from '@/lib/profile-display';
import type { ProfileKind } from '@onsocial/sdk';
import type { StandingInitialList } from '@/lib/load-standing-list-page';
import type { StanceDetailKind } from '@/lib/profile-social-standings';
import { StandingOverlaySheet } from '@/components/panels/standing-panel';

export function StandingOverlayRoute({
  accountId,
  kind,
  initialQuery,
  displayName: serverDisplayName,
  avatarUrl: serverAvatarUrl,
  profileKind: serverProfileKind = null,
  initialCounts: serverCounts,
  initialList = null,
  isDaoSubject = false,
}: {
  accountId: string;
  kind: StanceDetailKind;
  initialQuery: string;
  displayName?: string;
  avatarUrl?: string | null;
  profileKind?: ProfileKind | null;
  initialCounts?: {
    incoming: number;
    outgoing: number;
    mutual: number;
  };
  initialList?: StandingInitialList | null;
  isDaoSubject?: boolean;
}) {
  const seed = usePortfolioProfileSeed(accountId);
  const fallbackName = resolveDisplayName(accountId);

  return (
    <StandingOverlaySheet
      accountId={accountId}
      kind={kind}
      initialQuery={initialQuery}
      displayName={serverDisplayName ?? seed?.displayName ?? fallbackName}
      avatarUrl={serverAvatarUrl ?? seed?.avatarUrl ?? null}
      profileKind={serverProfileKind}
      initialCounts={
        serverCounts ??
        completePortfolioStandingCounts(seed?.counts) ??
        undefined
      }
      initialList={initialList}
      profileMetaFromServer
      isDaoSubject={isDaoSubject}
    />
  );
}
