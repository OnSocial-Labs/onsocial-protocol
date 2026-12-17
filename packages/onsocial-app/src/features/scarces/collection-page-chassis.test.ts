import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));

describe('collection page chassis (CLS contract)', () => {
  it('seats author, fans, commerce meter, activity, and guest tally pending', () => {
    const panel = readFileSync(join(here, 'collection-page-panel.tsx'), 'utf8');
    const skeleton = readFileSync(
      join(here, 'collection-page-skeleton.tsx'),
      'utf8'
    );
    const guests = readFileSync(
      join(here, '../events/event-guests-sheet.tsx'),
      'utf8'
    );

    expect(panel).toContain('drops-discovery-by');
    expect(panel).toContain('collectionCreatorNameLine');
    expect(panel).not.toContain('creatorNameUnknown');
    expect(panel).toContain('DropFaceFans');
    expect(panel).toContain('has-fans-seat');
    // Past shows: Door row opens Scans on the drop; live keeps Admit.
    expect(panel).toContain('dropDoorFaceAction');
    expect(panel).toContain('CollectionDoorLogSheet');
    expect(panel).toContain('doorScansOpen');
    expect(panel).toContain('collection-use-actions-trail-chassis');
    expect(panel).toContain('collection-use-actions-trail-ghost');
    expect(panel).toContain('collection-edition-trail');
    // Title trail is edition + gear/info only — Created / ID live in Drop facts.
    expect(panel).not.toContain('collection-meta-time');
    expect(panel).not.toContain('dateOnFace');
    expect(panel).not.toContain('formatMarketRelativeTime');
    // Hold settle keeps a token id — never the boolean `__owned__` wipe of #N.
    expect(panel).toContain('fetchOwnedCollectionTokenId');
    expect(panel).not.toContain("'__owned__'");
    expect(panel).toContain('walletLoading');
    expect(panel).toContain('collection-meta-series-seat');
    expect(panel).toContain('collection-product-row');
    expect(panel).toContain('collection-progress');
    expect(panel).toContain('collection-activity-seat');
    expect(panel).toContain('collection-tracks-seat');
    expect(panel).toContain('collectionMediumBodyPending');
    expect(panel).toContain('CollectionTracksSkeleton');
    expect(panel).toContain('CollectionSeatSettle');
    expect(panel).not.toContain('OsPageBodyAppear');
    expect(panel).toContain('CollectionShowPassTrail');
    expect(panel).toContain('resolvePassDeepLink');
    expect(panel).toContain('if (suspendDock) return');
    expect(panel).toContain('params.delete(COLLECTION_PASS_QUERY)');
    expect(panel).toContain('OsLateFill');
    expect(panel).toContain('collection-mint-hint-seat');
    expect(panel).toContain('collectionPageSkeletonShape');
    expect(panel).toContain('collectionMintStickyFromSeed');
    expect(panel).toContain('showMintSticky');
    expect(panel).toContain('initialShellHint');
    expect(panel).toContain('onLiveActivity');
    expect(panel).toContain('key: activityRequestKey');
    expect(panel).toContain('No activity yet');
    expect(panel).not.toContain('No mint activity yet');
    expect(panel).toContain('collection-about-seat');

    expect(skeleton).toContain('collection-product-row');
    expect(skeleton).toContain('collection-progress');
    expect(skeleton).toContain('collection-activity-seat');
    expect(skeleton).toContain('os-late-fill');
    expect(skeleton).toContain('collection-about-teaser');
    expect(skeleton).toContain('collection-guest-tally');
    expect(skeleton).not.toContain('collection-source-link');
    expect(skeleton).toContain('drops-discovery-party--lead');
    expect(panel).not.toContain('aria-label="Reading"');

    expect(guests).toContain('eventGuestTallyWhileRosterLoads');
    expect(guests).toContain('peekGuestTallyLine');
    expect(guests).not.toContain('collection-guest-tally-present');
    expect(skeleton).toContain('collection-guest-tally-present');
  });
});
