import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));

describe('post thread harden contracts', () => {
  it('personal + guild folds carry scroll anchors and window height caches', () => {
    for (const file of [
      'live-personal-post-panel.tsx',
      '../guilds/live-guild-post-panel.tsx',
    ]) {
      const source = readFileSync(join(here, file), 'utf8');
      expect(source).toContain('data-thread-focus-key={foldKey}');
      expect(source).toContain('threadWindowSizeCache');
      expect(source).toContain('revealRow: revealReplyRow');
      expect(source).toContain('replyListRows: ReactNode[]');
      expect(source).not.toContain(
        'replyListRows.slice(replyWindowStart, replyWindowEnd)'
      );
    }
  });

  it('personal + quotes load-more use an in-flight ref', () => {
    const personal = readFileSync(
      join(here, 'live-personal-post-panel.tsx'),
      'utf8'
    );
    const quotes = readFileSync(join(here, 'post-quotes-panel.tsx'), 'utf8');
    expect(personal).toContain('loadMoreInFlightRef');
    expect(quotes).toContain('loadMoreInFlightRef');
  });

  it('personal + guild + quotes share useFeedWindow + anchor queries', () => {
    for (const file of [
      'live-personal-post-panel.tsx',
      '../guilds/live-guild-post-panel.tsx',
      'post-quotes-panel.tsx',
    ]) {
      const source = readFileSync(join(here, file), 'utf8');
      expect(source).toContain('useFeedWindow');
      expect(source).toMatch(
        /anchorQuery:\s*(THREAD_ANCHOR_QUERY|SECONDARY_ANCHOR_QUERY)/
      );
      if (file !== 'post-quotes-panel.tsx') {
        expect(source).toContain('useThreadReplyMemoryTrim');
      }
    }
    const guildFeed = readFileSync(
      join(here, '../guilds/live-guild-panel.tsx'),
      'utf8'
    );
    expect(guildFeed).toContain('useFeedWindow');
    expect(guildFeed).toContain('data-feed-key={key}');
    expect(guildFeed).toContain('feedBlockEstimatePx');
  });

  it('focus uses window reveal + under-header pin (not center scrollIntoView)', () => {
    const focus = readFileSync(
      join(here, '../../hooks/use-thread-focus-reply.ts'),
      'utf8'
    );
    expect(focus).toContain('revealRowRef.current?.(rowKey)');
    expect(focus).toContain('pinOpenedPostUnderHeaderSeat');
    expect(focus).toContain('useLayoutEffect');
    expect(focus).toContain('scrollOpenedPostAboveWriteDock');
    expect(focus).toContain('openedPostInUnderHeaderBand');
    expect(focus).not.toContain("scrollIntoView({ block: 'center'");
    expect(focus).not.toContain("behavior: 'smooth'");
    const land = readFileSync(
      join(here, '../../hooks/use-land-opened-post.ts'),
      'utf8'
    );
    expect(land).toContain('export function pinOpenedPostUnderHeaderSeat');
    expect(land).toContain('syncLandSpacerLabel');
    expect(land).toContain('emptyCopy.threadLandEnd');
    expect(land).toContain('THREAD_LAND_SPACER_LABEL_MIN_PX');
    const open = readFileSync(join(here, '../../lib/thread-open.ts'), 'utf8');
    expect(open).toContain('export const REPLY_REVEAL_MARGIN_PX');
  });

  it('in-thread cites share the same under-header focus pin as ?reply= peeks', () => {
    for (const file of [
      'live-personal-post-panel.tsx',
      '../guilds/live-guild-post-panel.tsx',
    ]) {
      const source = readFileSync(join(here, file), 'utf8');
      expect(source).toContain('threadFocus.requestFocus');
      expect(source).toContain('useThreadFocusReply');
      expect(source).toContain("'underHeader'");
      expect(source).toContain('{ force: true }');
      expect(source).toContain("requestFocus(optimisticPost, 'compose')");
      expect(source).toContain('threadHasConfirmedReply');
    }
    const focus = readFileSync(
      join(here, '../../hooks/use-thread-focus-reply.ts'),
      'utf8'
    );
    // requestFocus → beginFocus → compose docks above write; cite/underHeader pins.
    expect(focus).toContain(
      'beginFocus(post.postId, seat, options?.force === true)'
    );
    expect(focus).toContain('pinOpenedPostUnderHeaderSeat(node)');
    expect(focus).toContain("seat === 'compose'");
  });

  it('dock + subscribe double confirm does not re-focus the same postKey', () => {
    for (const file of [
      'live-personal-post-panel.tsx',
      '../guilds/live-guild-post-panel.tsx',
    ]) {
      const source = readFileSync(join(here, file), 'utf8');
      expect(source).toContain('const alreadyLocal = localReplies.some');
      expect(source).toContain('const alreadyTree = threadHasConfirmedReply');
      expect(source).toContain('if (inserted)');
      expect(source).toContain("requestFocus(optimisticPost, 'compose')");
    }
    const focus = readFileSync(
      join(here, '../../hooks/use-thread-focus-reply.ts'),
      'utf8'
    );
    expect(focus).toContain('focusedPostIdRef.current === id');
    expect(focus).toContain('pendingSeatRef.current === seat');
  });

  it('soft reconcile after Send merges first page into painted tree', () => {
    for (const file of [
      'live-personal-post-panel.tsx',
      '../guilds/use-guild-thread-data.ts',
    ]) {
      const source = readFileSync(join(here, file), 'utf8');
      expect(source).toContain('shouldReplacePaintedFirstPage');
      expect(source).toContain('mergePaintedReplyTreeWithFirstPage');
      expect(source).toContain('mergePaintedDirectReplies');
    }
    const first = readFileSync(
      join(here, '../../lib/thread-first-page.ts'),
      'utf8'
    );
    expect(first).toContain('export function shouldReplacePaintedFirstPage');
    expect(first).toContain(
      'export function mergePaintedReplyTreeWithFirstPage'
    );
  });

  it('compose land skips center reveal and uses one dock pass', () => {
    const focus = readFileSync(
      join(here, '../../hooks/use-thread-focus-reply.ts'),
      'utf8'
    );
    expect(focus).toContain("if (seat !== 'compose')");
    expect(focus).toContain('revealRowRef.current?.(rowKey)');
    expect(focus).toContain("seat === 'compose'");
    expect(focus).toContain('scrollOpenedPostAboveWriteDock(node)');
    // Center reveal must not run on the compose branch before dock land.
    const composeIdx = focus.indexOf("if (seat === 'compose')");
    const revealIdx = focus.indexOf('revealRowRef.current?.(rowKey)');
    expect(revealIdx).toBeGreaterThan(-1);
    expect(composeIdx).toBeGreaterThan(revealIdx);
    const graft = readFileSync(
      join(here, '../../lib/thread-confirmed-reply.ts'),
      'utf8'
    );
    expect(graft).toContain('[...nodes, leafThreadNode(reply, replyPath)]');
    expect(graft).not.toContain('[leafThreadNode(reply, replyPath), ...nodes]');
    const personal = readFileSync(
      join(here, 'live-personal-post-panel.tsx'),
      'utf8'
    );
    expect(personal).toContain('scheduleOpenedPostAboveWriteDock');
    expect(personal).not.toContain('function scheduleReplyTargetReveal');
  });

  it('overlay focus strip uses place-owned replace (keeps Back peel)', () => {
    const focus = readFileSync(
      join(here, '../../hooks/use-thread-focus-reply.ts'),
      'utf8'
    );
    expect(focus).toContain("from '@/lib/place-history'");
    expect(focus).toContain('replacePlaceLayer(url)');
    expect(focus).not.toContain('History.prototype.replaceState.call');
    const layer = readFileSync(join(here, 'post-thread-layer.tsx'), 'utf8');
    expect(layer).toContain('shouldRepairUnderlayHrefOnSheetClosed');
  });

  it('every cite re-pulses even when the reply is already on screen', () => {
    const focus = readFileSync(
      join(here, '../../hooks/use-thread-focus-reply.ts'),
      'utf8'
    );
    expect(focus).toContain('focusEpoch');
    expect(focus).toContain('setFocusEpoch');
    expect(focus).toContain('beginFocus');
  });

  it('folded cite targets open the post the reply answered', () => {
    const focus = readFileSync(
      join(here, '../../hooks/use-thread-focus-reply.ts'),
      'utf8'
    );
    expect(focus).toContain('resolveFoldedFocusPost');
    expect(focus).toContain('openFoldedFocus');
    for (const file of [
      'live-personal-post-panel.tsx',
      '../guilds/live-guild-post-panel.tsx',
    ]) {
      const source = readFileSync(join(here, file), 'utf8');
      expect(source).toContain('foldedReplyForFocus');
      expect(source).toContain('foldedCiteFocusHref');
      expect(source).toContain('catchUpThreadRef');
      expect(source).toContain('catchUpThreadRefReady');
    }
    const guild = readFileSync(
      join(here, '../guilds/live-guild-post-panel.tsx'),
      'utf8'
    );
    expect(guild).toContain(
      'guildMember: viewerAccessResolved && viewerAccess.isMember'
    );
  });

  it('deep-link focus waits for land then releases the seat guard before scroll', () => {
    const focus = readFileSync(
      join(here, '../../hooks/use-thread-focus-reply.ts'),
      'utf8'
    );
    expect(focus).toContain('releaseLandSeatGuard');
    expect(focus).toContain('releaseLandSeatGuardRef.current?.()');
    for (const file of [
      'live-personal-post-panel.tsx',
      '../guilds/live-guild-post-panel.tsx',
    ]) {
      const source = readFileSync(join(here, file), 'utf8');
      expect(source).toContain('landSettled');
      expect(source).toContain('replyFocusLand');
      expect(source).toContain('!replyFocusLand || rootReadyForPaint');
      expect(source).toContain('landSeat: landSeat && !replyFocusLand');
      expect(source).toContain('releaseLandSeatGuard: releaseSeatGuard');
      // Permalink waits on the first reply page; solid feed seeds land with OP.
      expect(source).toContain('tailReady: feedRootReady || repliesResolved');
      expect(source).toContain('isFeedRowSeed(initial)');
      expect(source).toContain('isSolidThreadRootSeed');
      expect(source).toContain('rootFromFeed: feedRootReady');
      // Missing / error voice stays on shared empty-copy (+ offline).
      expect(source).toMatch(/emptyCopy|guildThreadMissingCopy|youreOffline/);
    }
  });

  it('thin Talked about seeds soft-fill OP and keep seed replies on first page', () => {
    for (const file of [
      'live-personal-post-panel.tsx',
      '../guilds/use-guild-thread-data.ts',
    ]) {
      const source = readFileSync(join(here, file), 'utf8');
      expect(source).toContain('shouldKeepFeedRowRoot');
      expect(source).toContain('isSolidThreadRootSeed(seeded.root)');
      expect(source).toContain('withConfirmedLocalsInThreadPage');
    }
  });

  it('under-header land keeps a seat guard for ancestor soft-fill', () => {
    const timing = readFileSync(join(here, '../../lib/thread-open.ts'), 'utf8');
    expect(timing).toContain(
      'THREAD_LAND_SEAT_GUARD_MS = [48, 160, 360, 720, 1200]'
    );
    const land = readFileSync(
      join(here, '../../hooks/use-land-opened-post.ts'),
      'utf8'
    );
    expect(land).toContain('THREAD_LAND_SEAT_GUARD_MS');
    expect(land).toContain("from '@/lib/thread-open'");
    expect(land).toContain('MutationObserver');
    expect(land).toContain('holdAgainstAboveResize');
    expect(land).toContain('openedPostPinDeficit');
    // Observers must end with the guard — not linger on parked trail sheets.
    expect(land).toContain('window.setTimeout(release, lastGuard + 32)');
    expect(land).toContain('if (!parked) return');
  });

  it('quotes share thread appear settle (route + place sheet)', () => {
    const quotes = readFileSync(join(here, 'post-quotes-panel.tsx'), 'utf8');
    expect(quotes).toContain('OsRouteSettle');
    expect(quotes).toContain('--os-motion-appear');
    const layer = readFileSync(join(here, 'post-thread-layer.tsx'), 'utf8');
    expect(layer).toContain('presentation="appear"');
    expect(layer).toContain('PostQuotesPageSkeleton');
  });

  it('notifications activity tabs share the sliding thumb hook', () => {
    const notifications = readFileSync(
      join(here, '../notifications/notifications-panel.tsx'),
      'utf8'
    );
    expect(notifications).toContain('useSlidingTabThumb');
    expect(notifications).toContain('os-sliding-tab-track--chrome');
  });

  it('reach permalink paints root context and syncs tab query', () => {
    const quotes = readFileSync(join(here, 'post-quotes-panel.tsx'), 'utf8');
    expect(quotes).toContain('post-quotes-root-context');
    expect(quotes).toContain('!embedded');
    expect(quotes).toContain('syncReachTabToUrl');
    expect(quotes).toContain('withPostQuotesTab');
    expect(quotes).toContain('emptyCopy.noQuotesYet');
    expect(quotes).toContain('FeedStandingEmpty');
    expect(quotes).toContain('reachListShowsEmpty');
    expect(quotes).toContain('quoteTotal');
  });

  it('a background miss settles the reply seat and a new reply replaces catch-up timers', () => {
    const personal = readFileSync(
      join(here, 'live-personal-post-panel.tsx'),
      'utf8'
    );
    const guild = readFileSync(
      join(here, '../guilds/use-guild-thread-data.ts'),
      'utf8'
    );
    for (const source of [personal, guild]) {
      expect(source).toContain('replyPageFailed = true');
      expect(source).toContain('settleBackgroundReplySeat(false)');
      expect(source).toContain('settleBackgroundReplySeat(true)');
      expect(source).toContain('armThreadReconcile(');
    }
  });

  it('painted threads whisper offline without blanking', () => {
    for (const file of [
      'live-personal-post-panel.tsx',
      '../guilds/live-guild-post-panel.tsx',
    ]) {
      const source = readFileSync(join(here, file), 'utf8');
      expect(source).toContain('OsChromeListAlert');
      expect(source).toContain('emptyCopy.youreOffline');
      expect(source).toContain('paintedSoftAlert');
    }
  });

  it('a logged-out reply tap opens the dock; Send is what asks to connect', () => {
    for (const file of [
      'live-personal-post-panel.tsx',
      '../guilds/live-guild-post-panel.tsx',
    ]) {
      const source = readFileSync(join(here, file), 'utf8');
      // Eager connect on tap put the wallet popup over the thread and
      // blocked the next tap (thread-reply-dock e2e).
      expect(source).not.toContain('void connect()');
      expect(source).toContain('if (!isConnected || !accountId) {');
      expect(source).toContain('await connect();');
    }
  });

  it('empty-thread More from keeps a tail seat through share settle', () => {
    for (const file of [
      'live-personal-post-panel.tsx',
      '../guilds/live-guild-post-panel.tsx',
    ]) {
      const source = readFileSync(join(here, file), 'utf8');
      // One reply reserves one skeleton row. Two or more reserve two.
      // A missing count mounts the More from seat on the first paint.
      expect(source).toContain('threadTailReplySkeletonRows(');
      expect(source).toContain('PostRowSkeleton rows={replySkeletonRows}');
      expect(source).toContain('armed={repliesResolved && emptyTailReady}');
      expect(source).toContain('ThreadDiscoverPeek');
      expect(source).toContain('allowEmptyCollapse={landSettled}');
    }
  });

  it('captures underlay scroll with Lenis-aware top', () => {
    const layer = readFileSync(join(here, 'post-thread-layer.tsx'), 'utf8');
    expect(layer).toContain('readAppScrollTop');
    expect(layer).toContain('restoreUnderlayScroll');
  });

  it('feed thread opens seed visible coalesced replies into the sheet', () => {
    const layer = readFileSync(join(here, 'post-thread-layer.tsx'), 'utf8');
    const card = readFileSync(join(here, 'post-card.tsx'), 'utf8');
    const block = readFileSync(
      join(here, '../guilds/feed-thread-block.tsx'),
      'utf8'
    );
    expect(layer).toContain('directRepliesToTree(replies)');
    expect(layer).toContain('seedReplies');
    expect(card).toContain('seedReplies: openThreadSeedReplies');
    expect(block).toContain('feedVisibleThreadSeedReplies');
    expect(block).toContain(
      'openThreadSeedReplies={first ? rootSeedReplies : null}'
    );
  });

  it('media-face thread sheet routes guild roots to LiveGuildPostPanel', () => {
    const sheet = readFileSync(
      join(here, 'feed-media-thread-sheet.tsx'),
      'utf8'
    );
    expect(sheet).toContain('LiveGuildPostPanel');
    expect(sheet).toContain('hideRootMedia');
    expect(sheet).toContain('landSeat={false}');
    expect(sheet).toContain('seedEmbeddedGuildThread');
  });

  it('detail root has no self Open-post hit or openable chrome', () => {
    const card = readFileSync(join(here, 'post-card.tsx'), 'utf8');
    expect(card).toContain('openHref && !detailLayout');
    expect(card).toContain(
      "openHref && !detailLayout ? 'post-card--openable' : ''"
    );
  });

  it('keeps personal post write handlers stable across redraws', () => {
    const source = readFileSync(
      join(here, 'live-personal-post-panel.tsx'),
      'utf8'
    );
    expect(source).toContain('const replyHandler = useCallback');
    expect(source).toContain('const quoteHandler = useMemo');
    expect(source).toContain('const expandReply = useCallback');
    expect(source).toContain('const repostHandler = useMemo');
    expect(source).toContain('const undoRepostHandler = useMemo');
    expect(source).toMatch(/const handlePollVote = useCallback/);
    expect(source).toContain('onPollVote={handlePollVote}');
    expect(source).not.toContain('onPollVote={(post, optionIndex) => {');
    expect(source).not.toContain('const replyHandler = (post: PostRow)');
  });

  it('personal and guild thread share load-more footer + guild focus seats', () => {
    const personal = readFileSync(
      join(here, 'live-personal-post-panel.tsx'),
      'utf8'
    );
    const guild = readFileSync(
      join(here, '../guilds/live-guild-post-panel.tsx'),
      'utf8'
    );
    for (const source of [personal, guild]) {
      expect(source).toContain('ThreadReplyLoadMoreFooter');
      expect(source).toContain('loadMoreError');
    }
    expect(guild).toContain('data-thread-focus-reply={ancestor.postId}');
    expect(guild).toContain('data-thread-focus-key={postKey(ancestor)}');
    expect(guild).toContain(
      'data-thread-focus-reply={conversation.root.postId}'
    );
    expect(guild).toContain('menuZIndex={nestMenuZ}');
  });
});
