import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));

const read = (file: string) => readFileSync(join(here, file), 'utf8');
const panel = read('post-thread-panel.tsx');
const data = read('use-thread-data.ts');
const focus = read('../../hooks/use-thread-focus-reply.ts');

describe('post thread harden contracts', () => {
  it('personal and guild posts share one thread screen', () => {
    for (const file of [
      'live-personal-post-panel.tsx',
      '../guilds/live-guild-post-panel.tsx',
    ]) {
      const source = read(file);
      expect(source).toContain('<PostThreadPanel');
      expect(source).not.toContain('useFeedWindow');
      expect(source).not.toContain('ResolvedFeedPostCard');
    }
    expect(panel).toContain('useThreadData(');
  });

  it('folds carry scroll anchors and window height caches', () => {
    expect(panel).toContain('data-thread-focus-key={rowKey}');
    expect(panel).toContain('threadWindowSizeCache');
    expect(panel).toContain('revealRow: revealReplyRow');
    expect(panel).toContain('replyListRows: ReactNode[]');
    expect(panel).not.toContain(
      'replyListRows.slice(replyWindowStart, replyWindowEnd)'
    );
  });

  it('thread + quotes load-more use an in-flight ref', () => {
    expect(data).toContain('moreInFlightRef');
    expect(read('post-quotes-panel.tsx')).toContain('loadMoreInFlightRef');
  });

  it('thread + quotes share useFeedWindow + anchor queries', () => {
    for (const source of [panel, read('post-quotes-panel.tsx')]) {
      expect(source).toContain('useFeedWindow');
      expect(source).toMatch(
        /anchorQuery:\s*(THREAD_ANCHOR_QUERY|SECONDARY_ANCHOR_QUERY)/
      );
    }
    expect(panel).toContain('useThreadReplyMemoryTrim');
    const guildFeed = read('../guilds/live-guild-panel.tsx');
    expect(guildFeed).toContain('useFeedWindow');
    expect(guildFeed).toContain('data-feed-key={key}');
    expect(guildFeed).toContain('feedBlockEstimatePx');
  });

  it('focus uses window reveal + under-header pin (not center scrollIntoView)', () => {
    expect(focus).toContain('current?.revealRow?.(rowKey)');
    expect(focus).toContain('pinFocusReplySeat');
    expect(focus).toContain('useLayoutEffect');
    expect(focus).toContain('scrollOpenedPostAboveWriteDock');
    expect(focus).not.toContain("scrollIntoView({ block: 'center'");
    expect(focus).not.toContain("behavior: 'smooth'");
    const land = readFileSync(
      join(here, '../../hooks/use-land-opened-post.ts'),
      'utf8'
    );
    expect(land).toContain('export function pinFocusReplySeat');
    expect(land).toContain('focusReplyScrollTop');
    expect(land).not.toContain('syncLandSpacerLabel');
    const open = readFileSync(join(here, '../../lib/thread-open.ts'), 'utf8');
    expect(open).toContain('export const REPLY_REVEAL_MARGIN_PX');
  });

  it('in-thread cites share the same under-header focus pin as ?reply= peeks', () => {
    expect(panel).toContain('useThreadFocusReply');
    expect(panel).toContain("'underHeader'");
    expect(panel).toContain('{ force: true }');
    // requestFocus → beginFocus → compose docks above write; cite/underHeader pins.
    expect(focus).toContain(
      'beginFocus(post.postId, seat, options?.force === true)'
    );
    expect(focus).toMatch(/pinFocusReplySeat\(\s*node,/);
    expect(focus).toContain("seat === 'compose'");
  });

  it('dock + subscribe double confirm does not re-focus the same postKey', () => {
    expect(data).toContain('threadHasConfirmedReply(current.tree, reply)');
    expect(data).toContain('if (known) return false;');
    expect(panel).toMatch(
      /if \(insertConfirmedReply\(reply\)\) \{\s*requestFocus\(reply, 'compose', \{ force: true \}\);/
    );
    expect(panel).toContain('onConfirmed: clearDockReply');
    expect(focus).toContain('focusedPostIdRef.current === id');
    expect(focus).toContain('pendingSeatRef.current === seat');
  });

  it('reconcile after Send refreshes only the changed branch', () => {
    expect(data).toContain('refreshThreadTreePosts(latest.tree, fresh)');
    expect(data).toContain('armThreadReconcile(');
    expect(data).toContain('if (background && listRef.current.paged)');
  });

  it('compose land skips center reveal and uses one dock pass', () => {
    expect(focus).toContain("if (seat !== 'compose')");
    expect(focus).toContain('scrollOpenedPostAboveWriteDock(node)');
    // Center reveal must not run on the compose branch before dock land.
    const composeIdx = focus.indexOf("if (seat === 'compose')");
    const revealIdx = focus.indexOf('current?.revealRow?.(rowKey)');
    expect(revealIdx).toBeGreaterThan(-1);
    expect(composeIdx).toBeGreaterThan(revealIdx);
    expect(panel).toContain('scheduleOpenedPostAboveWriteDock');
    expect(panel).not.toContain('function scheduleReplyTargetReveal');
  });

  it('overlay focus strip uses place-owned replace (keeps Back peel)', () => {
    expect(focus).toContain("from '@/lib/place-history'");
    expect(focus).toContain('replacePlaceLayer(url)');
    expect(focus).not.toContain('History.prototype.replaceState.call');
    const layer = readFileSync(join(here, 'post-thread-layer.tsx'), 'utf8');
    expect(layer).toContain('shouldRepairUnderlayHrefOnSheetClosed');
  });

  it('every cite re-pulses even when the reply is already on screen', () => {
    expect(focus).toContain('focusEpoch');
    expect(focus).toContain('setFocusEpoch');
    expect(focus).toContain('beginFocus');
  });

  it('folded or unloaded focus targets are found inside this thread', () => {
    expect(focus).toContain('findMissingReply?.(targetId)');
    expect(panel).toContain('scopeRef: threadHostRef');
    expect(panel).toContain('findMissingReply:');
    expect(panel).toContain('catchUpThreadRef');
    expect(panel).toContain('catchUpThreadRefReady');
    expect(panel).toContain('guildMember: access.ready && access.isMember');
  });

  it('deep-link focus waits for land then releases the seat guard before scroll', () => {
    expect(focus).toContain('releaseLandSeatGuard?.()');
    expect(panel).toContain('landSettled');
    expect(panel).toContain('replyFocusLand');
    expect(panel).toContain(
      '!replyFocusLand || (rootReadyForPaint && threadIn)'
    );
    expect(panel).toContain('if (focusHeld && threadFocus.seated)');
    expect(panel).toContain('landSeat: landSeat && !replyFocusLand');
    expect(panel).toContain('releaseLandSeatGuard: releaseSeatGuard');
    // Permalink waits on the first reply page; solid feed seeds land with OP.
    expect(panel).toContain(
      'const tailReady = focusHeld ? false : feedRootReady || repliesResolved;'
    );
    expect(panel).toContain('isFeedRowSeed(initial)');
    expect(panel).toContain('isSolidThreadRootSeed');
    expect(panel).toContain('rootFromFeed: feedRootReady');
    // Missing / error voice stays on shared empty-copy (+ offline).
    expect(panel).toContain('emptyCopyWhenOffline(emptyCopy.postNotFound)');
  });

  it('thin Talked about seeds soft-fill OP and keep seed replies on first page', () => {
    expect(data).toContain('shouldKeepFeedRowRoot');
    expect(data).toContain('isSolidThreadRootSeed(painted)');
    expect(data).toContain('withConfirmedLocalsInThreadPage');
    expect(data).toContain('reopenedThreadRoot');
    expect(data).toContain('fillThreadRootSeed');
    expect(data).toContain('loadAncestorChain');
  });

  it('shows a reply while it sends and opens replies to other posts there', () => {
    expect(panel).toContain('onSending: showSendingReply');
    expect(panel).toContain('post-thread-item--sending');
    expect(panel).toContain('sentHereRef');
    expect(panel).toContain('returnComposerDraft');
    expect(panel).toContain('peekGuildPostWriteAccess');
  });

  it('under-header land keeps a seat guard for ancestor soft-fill', () => {
    const timing = readFileSync(join(here, '../../lib/thread-open.ts'), 'utf8');
    expect(timing).toContain('THREAD_LAND_SEAT_GUARD_MS = [160, 1200]');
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

  it('a failed reply read settles into a retry', () => {
    expect(data).toContain('settleReplies(true)');
    expect(panel).toContain('emptyCopy.couldntLoadReplies');
    expect(panel).toContain('onRetry={data.retryReplies}');
  });

  it('painted threads whisper offline without blanking', () => {
    expect(panel).toContain('OsChromeListAlert');
    expect(panel).toContain('emptyCopy.youreOffline');
    expect(panel).toContain('paintedSoftAlert');
  });

  it('a logged-out reply tap opens the dock; Send is what asks to connect', () => {
    // Eager connect on tap put the wallet popup over the thread and
    // blocked the next tap (thread-reply-dock e2e).
    expect(panel).not.toContain('void connect()');
    expect(panel).toContain('if (!isConnected || !accountId) {');
    expect(panel).toContain('await connect();');
  });

  it('empty-thread More from keeps a tail seat through share settle', () => {
    // One reply reserves one skeleton row. Two or more reserve two.
    // A missing count mounts the More from seat on the first paint.
    expect(panel).toContain('threadTailReplySkeletonRows(');
    expect(panel).toContain('PostRowSkeleton rows={replySkeletonRows}');
    expect(panel).toContain('armed={repliesResolved && emptyTailReady}');
    expect(panel).toContain('ThreadDiscoverPeek');
    expect(panel).toContain('allowEmptyCollapse={landSettled}');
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

  it('keeps thread write handlers stable across redraws', () => {
    expect(panel).toContain('const replyHandler = useCallback');
    expect(panel).toContain('const quoteHandler = useMemo');
    expect(panel).toContain('const expandReply = useCallback');
    expect(panel).toContain('const repostHandler = useMemo');
    expect(panel).toContain('const undoRepostHandler = useMemo');
    expect(panel).toMatch(/const handlePollVote = useCallback/);
    expect(panel).toContain('onPollVote: handlePollVote');
    expect(panel).not.toContain('onPollVote={(post, optionIndex) => {');
    expect(panel).not.toContain('const replyHandler = (post: PostRow)');
  });

  it('thread uses the load-more footer and focus seats', () => {
    expect(panel).toContain('ThreadReplyLoadMoreFooter');
    expect(panel).toContain('loadMoreError');
    expect(panel).toContain('data-thread-focus-reply={ancestor.postId}');
    expect(panel).toContain('data-thread-focus-key={postKey(ancestor)}');
    expect(panel).toContain('data-thread-focus-reply={root?.postId ?? postId}');
    expect(panel).toContain('menuZIndex={nestMenuZ}');
    expect(panel).toContain('menuZIndex: nestMenuZ');
  });
});
