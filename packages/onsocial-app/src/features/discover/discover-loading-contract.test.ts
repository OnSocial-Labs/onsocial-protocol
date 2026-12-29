import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const discoverSrc = dirname(fileURLToPath(import.meta.url));

describe('discover loading contract', () => {
  it('derives cold, refresh, append, and error presentation from the shared contract', () => {
    const source = readFileSync(
      join(discoverSrc, 'discover-panel-content.tsx'),
      'utf8'
    );

    expect(source).toContain('resolveAppLoadingPresentation');
    expect(source).toContain('showProfilesSkeleton');
    expect(source).toContain('showListRefreshing');
    expect(source).toContain('showAppendPending');
    expect(source).toContain("loadingPresentation === 'append-pending'");
    expect(source).toContain('errorPresentation');
    expect(source).not.toContain('showAppendSkeleton');
  });

  it('does not replace painted Discover rows with a cold skeleton', () => {
    const source = readFileSync(
      join(discoverSrc, '../../hooks/use-discover-profiles.ts'),
      'utf8'
    );

    expect(source).toContain('!hasListRows');
    expect(source).toContain("setLoadError('Could not load profiles.')");
  });

  it('hides the prior face list until the new lens paints (Offers / Hiring)', () => {
    const source = readFileSync(
      join(discoverSrc, '../../hooks/use-discover-profiles.ts'),
      'utf8'
    );
    expect(source).toContain('profilesLensKey');
    expect(source).toContain('profilesForLens');
    expect(source).toContain('lensPending');
    expect(source).toContain('profilesLensKey === listKey');
  });

  it('opens See offers / See hiring without row dots (sheet owns cold body)', () => {
    const actions = readFileSync(
      join(discoverSrc, 'discover-directory-actions.tsx'),
      'utf8'
    );
    const drawers = readFileSync(
      join(discoverSrc, 'discover-directory-drawers.tsx'),
      'utf8'
    );
    expect(actions).not.toMatch(/pendingLabel\s*=\s*['"]Opening/);
    expect(actions).not.toContain('offersPending');
    expect(actions).not.toContain('hiringPending');
    expect(actions).toContain('offersBodyLoading');
    expect(drawers).toContain('offersBodyLoading');
    expect(drawers).toContain('jobsBodyLoading');
  });

  it('offer/hiring sheets use OsHugSheet (OS tone → Public Sans chrome)', () => {
    const offerSheet = readFileSync(
      join(discoverSrc, '../../components/portfolio/portfolio-offer-sheet.tsx'),
      'utf8'
    );
    const hiringSheet = readFileSync(
      join(
        discoverSrc,
        '../../components/portfolio/portfolio-hiring-sheet.tsx'
      ),
      'utf8'
    );
    expect(offerSheet).toContain('OsHugSheet');
    expect(hiringSheet).toContain('OsHugSheet');
    expect(offerSheet).toContain('PortfolioHiringListSkeleton');
    expect(hiringSheet).toContain('PortfolioHiringListSkeleton');
  });

  it('holds Recommended on directory faces until face titles settle', () => {
    const source = readFileSync(
      join(discoverSrc, 'discover-recommended-peek.tsx'),
      'utf8'
    );
    expect(source).toContain('directoryTitlesReady');
    expect(source).not.toContain('fetchOfferCounts');
  });

  it('does not stack a route settle cover on Discover page (loading.tsx owns it)', () => {
    const source = readFileSync(
      join(discoverSrc, 'discover-page-panel.tsx'),
      'utf8'
    );
    expect(source).not.toContain('os-route-settle');
    expect(source).not.toContain('settleMoving');
    expect(source).not.toContain('DiscoverMovingLandingSkeleton');
    expect(source).toContain('DiscoverPanelContent');
  });

  it('route Suspense never blanks — same chrome skeleton as loading.tsx', () => {
    const loading = readFileSync(
      join(discoverSrc, '../../app/(app)/discover/loading.tsx'),
      'utf8'
    );
    const page = readFileSync(
      join(discoverSrc, '../../app/(app)/discover/page.tsx'),
      'utf8'
    );
    expect(loading).toContain('DiscoverLoadingScreen');
    expect(loading).not.toContain('fallback={null}');
    expect(page).toContain('DiscoverLoadingScreen');
    expect(page).not.toContain('fallback={null}');
  });

  it('Moving: painted seed is not replaced on mount; cold fail is retryable', () => {
    const source = readFileSync(
      join(discoverSrc, 'discover-trending-panel.tsx'),
      'utf8'
    );
    const peeks = readFileSync(
      join(discoverSrc, 'discover-moving-peeks.tsx'),
      'utf8'
    );
    const panel = readFileSync(
      join(discoverSrc, 'discover-panel-content.tsx'),
      'utf8'
    );
    expect(source).toContain('Painted SSR seed is the first board');
    expect(source).toContain('ListLoadError');
    expect(source).toContain("Couldn't load what's moving.");
    expect(source).toContain('standingReady');
    expect(source).toContain('active?: boolean');
    expect(source).toContain('MOVING_SECTION_LIMIT');
    expect(source).toContain('mergeMovingBoardSoft');
    expect(source).toContain('emptyMovingStripStreaks');
    expect(source).toContain('OsPageBodyAppear');
    expect(source).toMatch(/anyLoading \|\|\s+paintedSeed/);
    expect(source).toContain('!board.talkedAboutFailed');
    expect(source).toContain('retryTalkedAbout');
    expect(source).toContain('is-refreshing');
    expect(source).toContain('locks on first paint');
    expect(source).toContain('emptyCopyWhenOffline');
    expect(source).toContain('online: onlineRef.current');
    expect(source).toContain('boardNow');
    expect(source).toContain('formatSocialPeekStamp');
    expect(source).toContain('now={boardNow}');
    expect(source).not.toContain('filterMovingActive');
    expect(source).not.toContain('discoverTrendingFilterQuery');
    expect(source).not.toContain('emptyMovingBoard()');
    expect(source).not.toContain('MovingProposalPeekSection');
    expect(source).not.toContain('New proposals');
    expect(panel).toContain('showMovingCatalog');
    expect(panel).toContain('movingVisible');
    expect(panel).toContain('active={movingVisible}');
    expect(panel).toContain('hidden={!movingVisible}');
    expect(peeks).toContain('variant="face"');
    expect(peeks).toContain('resolveLauncherPostPeekOpen');
    expect(peeks).toContain('talkedAboutKey');
    expect(peeks).toContain('useWithoutHiddenAuthors');
    expect(peeks).toContain('emptyCopy.couldntLoadPosts');
    expect(peeks).toContain('postRelationContext');
    expect(peeks).toContain('MOVING_SECTION_LIMIT');
    expect(peeks).toContain('emptyCopy.stripQuiet');
    expect(peeks).toContain('reserveMeta');
    expect(peeks).toContain('formatSocialPeekStamp');
    expect(peeks).toContain('reserveTime');
    expect(peeks).toContain('timeDateTime');
    expect(peeks).not.toContain('MovingProposalPeekSection');
    expect(peeks).not.toMatch(/if \(rows\.length === 0\) return null;/);
    expect(peeks).not.toContain('scarce.appId?.trim() || null');
  });

  it('appends hubs/guilds/DAOs with footer dots, not mid-list skeletons', () => {
    for (const file of [
      'discover-hubs-panel.tsx',
      'discover-guilds-panel.tsx',
      'discover-daos-panel.tsx',
    ] as const) {
      const source = readFileSync(join(discoverSrc, file), 'utf8');
      expect(source).toContain('list-append-pending');
      expect(source).toContain('PulsingDots');
      // Cold load may still use DiscoverCommunityListSkeleton; append must not.
      expect(source).not.toContain('Loading more hubs');
      expect(source).not.toContain('Loading more guilds');
      expect(source).not.toContain('Loading more DAOs');
      expect(source).not.toMatch(
        /DiscoverCommunityListSkeleton\s*\n?\s*label="Loading more/
      );
    }
  });
});
