'use client';

import { StandingRelationshipSignal } from '@/components/ui/standing-relationship-signal';
import type { PersonPeekRelationship } from '@/components/profile/person-peek-gestures';

/** Quiet standing / endorse context above peek acts — same chips as ledger rows. */
export function PersonPeekRelationshipWhisper({
  relationship,
}: {
  relationship: PersonPeekRelationship;
}) {
  const { viewerStanding, theyStandWithViewer, viewerEndorsed, isLoading } =
    relationship;
  if (isLoading) return null;

  const sharedSolidarity = viewerStanding && theyStandWithViewer;

  if (!sharedSolidarity && !theyStandWithViewer && !viewerEndorsed) {
    return null;
  }

  return (
    <div className="person-peek-whisper" aria-label="Your relationship">
      {sharedSolidarity ? (
        <StandingRelationshipSignal
          label="Solidarity"
          tone="solidarity"
          title="You both stand with each other"
        />
      ) : theyStandWithViewer ? (
        <StandingRelationshipSignal
          label="Stands with you"
          tone="standing"
          title="This account stands with you"
        />
      ) : null}
      {viewerEndorsed ? (
        <StandingRelationshipSignal
          label="Endorsed"
          tone="endorse"
          title="You endorsed this account"
        />
      ) : null}
    </div>
  );
}