import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const homeSrc = dirname(fileURLToPath(import.meta.url));

describe('home feed loading contract', () => {
  it('derives presentation from the shared contract', () => {
    const source = readFileSync(join(homeSrc, 'home-feed.tsx'), 'utf8');

    expect(source).toContain('resolveAppLoadingPresentation');
    expect(source).toContain('showAppendPending');
    expect(source).toContain("loadingPresentation === 'append-pending'");
    expect(source).toContain('PulsingDots');
    expect(source).toContain('errorPresentation');
    expect(source).not.toContain('showAppendSkeleton');
    expect(source).not.toContain('HOME_FEED_APPEND_SKELETON_FRAMES');
  });

  it('guards every async feed commit against stale generations', () => {
    const source = readFileSync(join(homeSrc, 'home-feed.tsx'), 'utf8');

    expect(source).toContain('peekHomeFeedSession');
    expect(source).toContain('writeHomeFeedSession');
    expect(source).toContain('homeFeedSessionProbeDelayMs');
    expect(source).toContain('isCurrentLoadingRequest');
    expect(source).toContain('canStartHomeFeedAppend');
    expect(source).toContain('canRunHomeFeedReconcile');
    expect(source).toContain('mergeHomeFeedHead');
    expect(source).toContain('growFeedWindow');
    expect(source).not.toContain('loadIdRef.current !== loadId');
    expect(source).not.toContain('loadIdRef.current === loadId');
  });

  it('does not head-trim on load-more; projects seeds; skips covered underlay scroll', () => {
    const source = readFileSync(join(homeSrc, 'home-feed.tsx'), 'utf8');

    // Append keeps the accumulated list — head trim orphaned scroll-up order.
    expect(source).not.toContain('trimHomeFeedWorkingSet(');
    expect(source).toContain('trimHomeFeedWorkingSetKeepingHead');
    expect(source).toContain('planHomeFeedMemoryTrim');
    expect(source).toContain('homeFeedMemoryTrimNeedsScrollAnchor');
    expect(source).toContain('holdFeedScrollAnchor');
    expect(source).toContain('feedListMutationNeedsScrollAnchor');
    expect(source).toContain('scrollAnchorKey');
    expect(source).toContain('rememberFeedPostKeys');
    expect(source).toContain('scheduleMemoryTrim');
    // Lenis scroll events are untrusted — trim must still schedule.
    expect(source).not.toContain('if (!event.isTrusted) return');
    expect(source).toContain('warmFeedOpenChunks');
    expect(source).not.toContain('warmFeedOpenChunksIdle');
    expect(source).toContain('quotedForPosts');
    expect(source).toContain('recordForPosts');
    expect(source).toContain('[data-feed-session="covered"]');
  });

  it('windowed lists restore height via feed anchors only (no dual Lenis shift)', () => {
    const windowSrc = readFileSync(join(homeSrc, 'use-feed-window.ts'), 'utf8');
    expect(windowSrc).toContain('restoreFeedAnchor');
    expect(windowSrc).toContain('pendingMeasureAnchorRef');
    expect(windowSrc).toContain('Do not also Lenis-shift here');
    expect(windowSrc).toContain('holdAppScrollCorrection');
    expect(windowSrc).toContain('hostTopRef');
    expect(windowSrc).toContain('measureHostTop');
    expect(windowSrc).not.toContain('shiftAppLenisScroll');

    const listSrc = readFileSync(
      join(homeSrc, 'personal-feed-list.tsx'),
      'utf8'
    );
    expect(listSrc).toContain('useStableFeedBlockKeys');
    expect(listSrc).toContain("'data-feed-window'");
    const mediaSrc = readFileSync(join(homeSrc, 'post-media.tsx'), 'utf8');
    expect(mediaSrc).toContain("querySelector('[data-feed-window]')");
    expect(mediaSrc).not.toContain(
      "querySelector('[data-feed-window-spacer]')"
    );
  });

  it('jumps to the new head when the sort changes', () => {
    const source = readFileSync(join(homeSrc, 'home-feed.tsx'), 'utf8');
    expect(source).toContain('sortJumpPendingRef');
    expect(source).toContain('parseHomeFeedSessionKey');
    expect(source).toContain('jumpFeedToNewest(scrollRootRef.current)');
  });

  it('jumps to the new head when the signed-in account changes', () => {
    const source = readFileSync(join(homeSrc, 'home-feed.tsx'), 'utf8');
    const start = source.indexOf('const prevConnectedViewerRef');
    const end = source.indexOf(
      '}, [accountId, clearFeedPageCursor, walletLoading]);'
    );
    expect(start).toBeGreaterThan(-1);
    expect(end).toBeGreaterThan(start);
    const block = source.slice(start, end);
    // A reload settling on the remembered account keeps the saved list.
    expect(block).toContain('if (walletLoading) return;');
    expect(block).toContain('homeFeedRestoredViewerMismatch(');
    expect(block).toContain('jumpFeedToNewest(scrollRootRef.current)');
    expect(block).toContain('createListScrollMemory(0)');
  });

  it('holds scroll when standing peeks arrive and on every coalesce-capable append', () => {
    const source = readFileSync(join(homeSrc, 'home-feed.tsx'), 'utf8');
    expect(source).toContain('standingArriving');
    expect(source).toContain('assignStableFeedBlockKeys');
    expect(source).toContain('onBlockKeyState');
    expect(source).toContain('reRankAnchorMissRef');
  });

  it('lands the saved Home line before pinning the session row', () => {
    const source = readFileSync(join(homeSrc, 'home-feed.tsx'), 'utf8');
    const pin = source.indexOf('if (!reRankAnchor)');
    const block = source.slice(pin, pin + 900);
    expect(block).toContain('applyListScrollRestore(node, memory.pending)');
    expect(block.indexOf('applyListScrollRestore')).toBeLessThan(
      block.indexOf('restoreFeedAnchor')
    );
    expect(block).toContain('memory.pending = null');
    expect(source).toContain('sessionPinSettleFramesRef');
    expect(source).toContain('sessionPinSettleEpoch');
  });

  it('keeps the live or last visible Home row when leave persist runs', () => {
    const source = readFileSync(join(homeSrc, 'home-feed.tsx'), 'utf8');
    expect(source).toContain('lastFeedAnchorRef');
    expect(source).toContain('const nodeConnected = Boolean(node && node.isConnected)');
    expect(source).toContain(
      'nodeConnected && node ? captureVisibleFeedAnchor(node) : null'
    );
    expect(source).toContain(
      'liveAnchor ?? lastFeedAnchorRef.current ?? reRankAnchorRef.current'
    );
  });

  it('holds Home windowing until the saved line has landed', () => {
    const source = readFileSync(join(homeSrc, 'home-feed.tsx'), 'utf8');
    const list = readFileSync(join(homeSrc, 'personal-feed-list.tsx'), 'utf8');
    expect(source).toContain('windowingEnabled={feedWindowReady}');
    expect(source).toContain('listScrollRestoreLanded');
    expect(list).toContain('enabled: windowingEnabled');
  });

  it('soft-fills scarce embeds once per page (soft refresh + append)', () => {
    const source = readFileSync(join(homeSrc, 'home-feed.tsx'), 'utf8');
    expect(source).toContain('hydrateScarceEmbedsForPosts');
    expect(source).toContain('seedScarceEmbedsFromSsr(appendedScarce');
    expect(source).toContain(
      'seedScarceEmbedsFromSsr(scarce, { notify: true })'
    );
    // Quotes side-paint must not double-hydrate scarce on the same items.
    const fillStart = source.indexOf('const fillSidePaint');
    const fillEnd = source.indexOf('const releaseColdLoad');
    expect(fillStart).toBeGreaterThan(-1);
    expect(fillEnd).toBeGreaterThan(fillStart);
    expect(source.slice(fillStart, fillEnd)).not.toContain(
      'hydrateScarceEmbedsForPosts'
    );
  });

  it('soft-refresh and appear panels share the 280ms ease-out token', () => {
    const css = readFileSync(join(homeSrc, '../../app/globals.css'), 'utf8');
    const softRefresh = css.slice(
      css.indexOf('.home-feed-list.is-refreshing'),
      css.indexOf('.home-feed-list.is-refreshing') + 280
    );
    expect(softRefresh).toContain('var(--os-motion-appear, 280ms)');
    expect(softRefresh).toContain('var(--os-motion-ease-out');
    expect(softRefresh).not.toContain('160ms ease');

    const savedRefresh = css.slice(
      css.indexOf('.home-saved-feed-sheet-list.is-refreshing'),
      css.indexOf('.home-saved-feed-sheet-list.is-refreshing') + 280
    );
    expect(savedRefresh).toContain('var(--os-motion-appear, 280ms)');
    expect(savedRefresh).toContain('var(--os-motion-ease-out');
    expect(savedRefresh).not.toContain('160ms ease');

    const sheet = readFileSync(
      join(homeSrc, '../../../../onsocial-ui/glass-sheet.css'),
      'utf8'
    );
    const appear = sheet.slice(
      sheet.indexOf(".glass-sheet-panel[data-presentation='appear'] {"),
      sheet.indexOf(
        ".glass-sheet-panel[data-presentation='appear'].is-open.glass-sheet-panel--enter"
      ) + 220
    );
    expect(appear).toContain('var(--os-motion-ease-out');
    expect(appear).not.toContain('var(--os-motion-ease-standard');
  });

  it('clears painted feed rows when the connected viewer changes', () => {
    const source = readFileSync(join(homeSrc, 'home-feed.tsx'), 'utf8');
    expect(source).toContain('shouldKeepPaintedHomeFeedDuringLoad');
    expect(source).toContain('prevConnectedViewerRef');
    expect(source).toContain('paintedViewerAccountIdRef');
    expect(source).toContain(
      'viewerAccountId: paintedViewerAccountIdRef.current'
    );
    expect(source).not.toContain('if (prev == null) return;');
    expect(source).toContain('setQuotedSeed({})');
    expect(source).toContain('sidePaintSavedRef.current = false');
    expect(source).toMatch(
      /peekHomeFeedSession\([^)]*viewerAccountId:\s*accountId/
    );
    expect(source).toMatch(/walletLoading\) return;/);
  });

  it('reads the saved tab list before saving the server seed', () => {
    const source = readFileSync(join(homeSrc, 'home-feed.tsx'), 'utf8');
    const persist = source.indexOf('const persistFeedSession = useCallback');
    expect(source.slice(persist, persist + 280)).toContain(
      'if (!sessionRestoreCheckedRef.current) return;'
    );
    expect(source.slice(persist, persist + 280)).toContain(
      'if (scrollMemoryRef.current.pending != null) return;'
    );
    expect(source).toContain('sessionRestoreCheckedRef.current = true;');
  });

  it('walks the SSR hot page until the cards the list will paint are filled', () => {
    const source = readFileSync(
      join(homeSrc, '../../lib/load-home-feed-page.ts'),
      'utf8'
    );
    expect(source).toContain('fillVisibleFeedPage');
    expect(source).toContain('countVisibleHomeFeedCards');
  });
});
