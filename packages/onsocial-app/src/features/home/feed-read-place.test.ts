import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  feedReadLateResultApplies,
  feedReadPromoteHistorySteps,
  feedReadResumeDue,
  readPlaceHref,
} from './feed-read-face';
import { readerDockBackLive } from './reader-dock-back';

const here = dirname(fileURLToPath(import.meta.url));

describe('feed read place', () => {
  it('keeps a feed Read on the page that opened it', () => {
    expect(
      readPlaceHref({ historyHref: '/home?lens=global', collectionId: '' })
    ).toBe('/home?lens=global');
    expect(
      readPlaceHref({ historyHref: null, collectionId: 'night-essay' })
    ).toBe('/collection/night-essay');
  });

  it('claims dock Back for a Read only while the pill is on screen', () => {
    const bare = {
      kind: 'read' as const,
      topOpen: true,
      onProfileHop: false,
      readDockVisible: false,
    };
    expect(readerDockBackLive(bare)).toBe(false);
    expect(readerDockBackLive({ ...bare, readDockVisible: true })).toBe(true);
    expect(
      readerDockBackLive({ ...bare, readDockVisible: true, topOpen: false })
    ).toBe(false);
    expect(
      readerDockBackLive({
        ...bare,
        readDockVisible: true,
        onProfileHop: true,
      })
    ).toBe(false);
    expect(readerDockBackLive({ ...bare, kind: 'post' })).toBe(true);
    expect(readerDockBackLive({ ...bare, kind: 'quotes' })).toBe(true);
    expect(readerDockBackLive({ ...bare, kind: 'drop' })).toBe(false);
    expect(readerDockBackLive({ ...bare, kind: null })).toBe(false);
  });

  it('covers the home column from place depth and paints the feed reader on the stack', () => {
    const home = readFileSync(join(here, 'home-feed.tsx'), 'utf8');
    const layer = readFileSync(join(here, 'post-thread-layer.tsx'), 'utf8');
    const card = readFileSync(join(here, 'post-card.tsx'), 'utf8');
    const face = readFileSync(join(here, 'feed-read-face.ts'), 'utf8');
    const feedLayer = readFileSync(join(here, 'feed-read-layer.tsx'), 'utf8');

    expect(home).toContain('usePlaceDepth');
    expect(home).toContain('feedColumnSession(placeDepth)');
    expect(home).toContain('feedSession={columnSession}');
    expect(home).toContain('HomeFeedStableBody');
    expect(home).toContain(
      'export const HomePagePanel = memo(function HomePagePanel'
    );
    expect(home).toContain('function HomeFeedComposerHost');
    expect(home).toContain('registerPen={Boolean(knownWalletAccount)}');
    expect(home).toContain('replyDockEnabled: pathname === APP_HOME_PATH');
    const homePanel = home.slice(
      home.indexOf('export const HomePagePanel = memo(function HomePagePanel'),
      home.indexOf('type HomeFeedComposerApi')
    );
    expect(homePanel.length).toBeGreaterThan(0);
    expect(homePanel).not.toContain('usePathname');
    expect(homePanel).not.toContain('usePersonalComposer');
    const screen = readFileSync(
      join(here, '../../components/app/os-app-screen.tsx'),
      'utf8'
    );
    expect(screen).toContain('data-feed-session={feedSession ?? undefined}');
    expect(layer).toContain('withoutClosingLayer(stack, closingId).length');
    expect(layer).toContain('FeedReadLayerScreen');
    expect(layer).toContain('yielded={onProfileHop || !isTop}');
    expect(layer).toContain('entry.feed');
    expect(layer).toContain('WritingReadSheet');
    expect(layer).toContain('openFeedRead');
    expect(layer).not.toContain('function underlayPathnameLive');
    expect(layer).toContain('pathname !== underlayRoutePath(underlayPath)');
    expect(layer).not.toContain('pathname !== underlayPath');
    expect(layer).toContain('reclaimTopPlaceEntry');
    expect(layer).not.toContain(
      'pushPlaceLayerAt(placeLayerHref(entry), depth)'
    );
    expect(card).toContain('openFeedRead');
    expect(card).toContain('publishFeedReadBridge');
    expect(card).toContain('useFeedReadOpen');
    expect(card).toContain('detailLayout || !feedReadLive');
    expect(card).toContain('seedDetailFeedReadBridgeRef');
    expect(card).toContain("'detail'");
    expect(card).toContain('feedReadResumeDue');
    expect(card).toContain('articleOpen: false');
    expect(card).toContain('feedReadOnStack');
    expect(card).not.toContain('FeedArticleReadScreen');
    expect(card).not.toContain('setArticleOpen');
    expect(card).toContain('feedReadLateResultApplies');
    expect(face).toContain('list?: FeedReadList | null');
    expect(feedLayer).toContain('const list = shelf ?? face.list');
    expect(feedLayer).toContain(
      'onReturnToShelf={shelf ? onClose : undefined}'
    );
    expect(feedLayer).toContain('holding={face.holding}');
    expect(feedLayer).toContain('onReply={() => setThreadOpen(true)}');
    expect(layer).toContain('feedReadOpen');
    expect(layer).toContain('closeFeedRead');
    expect(layer).toContain(
      'scheduleBuriedPlaceClose(steps, liveStack.length, finish)'
    );
    expect(layer).toContain(
      'const matchIndex = liveStack.findIndex((entry) =>\n        sameFeedRead(entry, face)\n      );'
    );
    expect(layer).toContain('feedReadPromoteHistorySteps');
    expect(layer).toContain('requestRevealFeedRead');
    expect(layer).toContain('updated.slice(0, matchIndex + 1)');
    expect(layer).toContain(
      'collectionIdsEqual(entry.collectionId, collectionId)'
    );
    expect(layer).toContain('liveStack.slice(0, matchIndex + 1)');
  });

  it('pops seats above a matched Read so that essay is top again', () => {
    expect(feedReadPromoteHistorySteps(1, 0)).toBe(0);
    expect(feedReadPromoteHistorySteps(2, 0)).toBe(1);
    expect(feedReadPromoteHistorySteps(3, 0)).toBe(2);
    expect(feedReadPromoteHistorySteps(3, 1)).toBe(1);
    expect(feedReadPromoteHistorySteps(3, 2)).toBe(0);
    expect(feedReadPromoteHistorySteps(2, -1)).toBe(0);
    expect(feedReadPromoteHistorySteps(2, 2)).toBe(0);
  });

  it('resumes a drop-backed shell only while that reader is open', () => {
    expect(
      feedReadResumeDue({
        articleOpen: false,
        feedReadLive: true,
        awaitingMeta: true,
      })
    ).toBe(true);
    expect(
      feedReadResumeDue({
        articleOpen: true,
        feedReadLive: false,
        awaitingMeta: true,
      })
    ).toBe(true);
    expect(
      feedReadResumeDue({
        articleOpen: false,
        feedReadLive: false,
        awaitingMeta: true,
      })
    ).toBe(false);
  });

  it('drops a late essay once the stack reader has closed', () => {
    expect(
      feedReadLateResultApplies({
        ticket: 1,
        currentTicket: 1,
        stackOwned: true,
        openKey: 'alice.testnet:1',
        postKey: 'alice.testnet:1',
      })
    ).toBe(true);
    expect(
      feedReadLateResultApplies({
        ticket: 1,
        currentTicket: 1,
        stackOwned: true,
        openKey: null,
        postKey: 'alice.testnet:1',
      })
    ).toBe(false);
    expect(
      feedReadLateResultApplies({
        ticket: 1,
        currentTicket: 2,
        stackOwned: false,
        openKey: null,
        postKey: 'alice.testnet:1',
      })
    ).toBe(false);
    expect(
      feedReadLateResultApplies({
        ticket: 1,
        currentTicket: 1,
        stackOwned: false,
        openKey: null,
        postKey: 'alice.testnet:1',
      })
    ).toBe(true);
  });
});
