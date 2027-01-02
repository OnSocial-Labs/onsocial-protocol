import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { parseInAppDropLayerHref } from '@/lib/app-routes';
import { placeHistoryOpForTrail } from '@/lib/place-history';
import {
  parseInAppPostLayerHref,
  parseInAppPostQuotesHref,
  type PostQuotesTab,
} from '@/lib/post-routes';
import { isPortfolioFaceHref } from './post-thread-layer';
import {
  appendTrailEntry,
  replyOpenedOverMediaFace,
  isReaderLayerKind,
  isSameReaderTarget,
  revealTrailReader,
  PLACE_LAYER_KINDS,
  dropTapRevealsOpenDrop,
  replaceStackWith,
  replaceTrailKeepingReadHost,
  retabTopQuotes,
  walkBackOneStep,
  type ArticlesStackEntry,
  type DropStackEntry,
  type PostStackEntry,
  type QuotesStackEntry,
  type ReadStackEntry,
} from './post-thread-stack';

const layerSrc = dirname(fileURLToPath(import.meta.url));

let seq = 0;

function postEntry(accountId: string, postId: string): PostStackEntry {
  seq += 1;
  return {
    id: `post-${seq}`,
    kind: 'post',
    accountId,
    postId,
    groupId: null,
    zIndex: 100,
  };
}

function quotesEntry(
  accountId: string,
  postId: string,
  tab: PostQuotesTab = 'quotes'
): QuotesStackEntry {
  seq += 1;
  return {
    id: `quotes-${seq}`,
    kind: 'quotes',
    accountId,
    postId,
    groupId: null,
    tab,
    zIndex: 100,
  };
}

function dropEntry(collectionId: string): DropStackEntry {
  seq += 1;
  return { id: `drop-${seq}`, kind: 'drop', collectionId, zIndex: 100 };
}

function readEntry(collectionId: string): ReadStackEntry {
  seq += 1;
  return { id: `read-${seq}`, kind: 'read', collectionId, zIndex: 120 };
}

function articlesEntry(query: string): ArticlesStackEntry {
  seq += 1;
  return {
    id: `articles-${seq}`,
    kind: 'articles',
    query,
    historyHref: `/discover?q=${encodeURIComponent(query)}`,
    zIndex: 72,
  };
}

describe('thread trail stack', () => {
  it('parks only the previous top when a reply opens over the thread', () => {
    const root = postEntry('alice.testnet', '1');
    const reply = postEntry('bob.testnet', '9');

    const trail = appendTrailEntry([root], reply);

    expect(trail).toHaveLength(2);
    // Stable identities — React keys keep the parked parent + new top.
    expect(trail[0]).toBe(root);
    expect(trail[1]).toBe(reply);
    const quotes = quotesEntry('alice.testnet', '1');
    const deeper = appendTrailEntry(trail, quotes);
    // Deeper sheets unmount — only the previous top stays parked.
    expect(deeper).toHaveLength(2);
    expect(deeper[0]).toBe(reply);
    expect(deeper[1]).toBe(quotes);
  });

  it('lifts a reply opened from a media face above that face', () => {
    expect(
      replyOpenedOverMediaFace({ trailZ: 90, mediaFaceZ: null, lift: 80 })
    ).toEqual({ zIndex: 90, openedAboveMediaFace: false });
    // Face painted at 170. Pre-lift floor 91 renders at 171, in front of it.
    expect(
      replyOpenedOverMediaFace({ trailZ: 90, mediaFaceZ: 170, lift: 80 })
    ).toEqual({ zIndex: 91, openedAboveMediaFace: true });
    // A cover opened above that reply paints higher. The next reply still clears it.
    expect(
      replyOpenedOverMediaFace({ trailZ: 90, mediaFaceZ: 173, lift: 80 })
    ).toEqual({ zIndex: 94, openedAboveMediaFace: true });
  });

  it('steps the header back one layer at a time: reply, quotes, post', () => {
    const post = postEntry('alice.testnet', '1');
    const reply = postEntry('bob.testnet', '9');
    const quotes = quotesEntry('alice.testnet', '1');

    expect(walkBackOneStep([post, reply, quotes])).toEqual([post, reply]);
    expect(walkBackOneStep([post, reply])).toEqual([post]);
    // Last step: the sheet itself closes.
    expect(walkBackOneStep([post])).toBeNull();
    expect(
      walkBackOneStep([postEntry('a.testnet', '1'), dropEntry('c1')])
    ).toBeNull();
    const drop = dropEntry('chapter-one');
    const read = readEntry('chapter-one');
    expect(walkBackOneStep([drop, read])).toEqual([drop]);
    expect(walkBackOneStep([read])).toBeNull();
  });

  it('steps back from a drop onto the Read it covered', () => {
    const read = readEntry('chapter-one');
    const other = dropEntry('other-drop');
    expect(walkBackOneStep([read, other])).toEqual([read]);
    expect(
      walkBackOneStep([postEntry('a.testnet', '1'), dropEntry('c1')])
    ).toBeNull();
    expect(
      walkBackOneStep([quotesEntry('a.testnet', '1'), dropEntry('c1')])
    ).toBeNull();

    const drop = dropEntry('chapter-one');
    const parked = appendTrailEntry([drop, read], other);
    // Only the previous top stays. [drop, read] + another drop is [read, drop].
    expect(parked).toEqual([read, other]);
    expect(walkBackOneStep(parked)).toEqual([read]);
  });

  it('keeps a Read under post trail so Back returns to the reply drawer', () => {
    const read = readEntry('chapter-one');
    const first = postEntry('alice.testnet', '1');
    const second = postEntry('bob.testnet', '9');
    const overRead = appendTrailEntry([read], first);
    expect(overRead).toEqual([read, first]);
    const deeper = appendTrailEntry(overRead, second);
    // Read stays; only the previous post parks (media-face parity).
    expect(deeper).toEqual([read, first, second]);
    expect(walkBackOneStep(deeper)).toEqual([read, first]);
    expect(walkBackOneStep([read, first])).toEqual([read]);
    expect(walkBackOneStep([read])).toBeNull();
    expect(replaceTrailKeepingReadHost([read, first], second)).toEqual([
      read,
      second,
    ]);
    expect(replaceTrailKeepingReadHost([first], second)).toEqual([second]);
    // [read] grows by one history entry. Replacing the drop under a Read slides.
    expect(
      placeHistoryOpForTrail({
        prevLength: 1,
        nextLength: 2,
        parentChanged: false,
      })
    ).toBe('push');
    expect(
      placeHistoryOpForTrail({
        prevLength: 2,
        nextLength: 2,
        parentChanged: true,
      })
    ).toBe('slide');
  });

  it('a drop takes over the host instead of stacking over readers', () => {
    expect(isReaderLayerKind('post')).toBe(true);
    expect(isReaderLayerKind('quotes')).toBe(true);
    expect(isReaderLayerKind('read')).toBe(true);
    expect(isReaderLayerKind('drop')).toBe(false);
    expect(isReaderLayerKind('articles')).toBe(false);

    const drop = dropEntry('writers-chest');
    expect(replaceStackWith(drop)).toEqual([drop]);
  });

  it('returns to a post already on the trail instead of stacking another copy', () => {
    const audio = postEntry('alice.testnet', 'audio');
    const reply = postEntry('bob.testnet', 'reply');
    const nested = postEntry('cara.testnet', 'nested');
    const trail = [audio, reply, nested];

    expect(
      revealTrailReader(trail, {
        kind: 'post',
        accountId: 'alice.testnet',
        postId: 'audio',
        groupId: null,
      })
    ).toEqual({ stack: [audio], at: 'back' });
    expect(
      revealTrailReader(trail, {
        kind: 'post',
        accountId: 'bob.testnet',
        postId: 'reply',
        groupId: null,
      })
    ).toEqual({ stack: [audio, reply], at: 'back' });
    expect(
      revealTrailReader(trail, {
        kind: 'post',
        accountId: 'cara.testnet',
        postId: 'nested',
        groupId: null,
      })?.at
    ).toBe('top');
    expect(
      revealTrailReader(trail, {
        kind: 'post',
        accountId: 'dana.testnet',
        postId: 'new',
        groupId: null,
      })
    ).toBeNull();
    // Quotes is a different surface over the same post — not a return.
    expect(
      revealTrailReader([audio, quotesEntry('alice.testnet', 'audio')], {
        kind: 'post',
        accountId: 'alice.testnet',
        postId: 'audio',
        groupId: null,
      })
    ).toEqual({ stack: [audio], at: 'back' });
  });

  it('treats re-opening the reader already on top as a no-op', () => {
    const post = postEntry('alice.testnet', '1');

    expect(
      isSameReaderTarget(post, {
        kind: 'post',
        accountId: 'ALICE.testnet',
        postId: '1',
        groupId: null,
      })
    ).toBe(true);
    expect(
      isSameReaderTarget(post, {
        kind: 'post',
        accountId: 'alice.testnet',
        postId: '2',
        groupId: null,
      })
    ).toBe(false);
    // Same post, different surface — quotes over post must stack.
    expect(
      isSameReaderTarget(post, {
        kind: 'quotes',
        accountId: 'alice.testnet',
        postId: '1',
        groupId: null,
      })
    ).toBe(false);
    expect(
      isSameReaderTarget(dropEntry('c1'), {
        kind: 'post',
        accountId: 'alice.testnet',
        postId: '1',
        groupId: null,
      })
    ).toBe(false);
  });

  it('retabs the open quotes screen in place without growing the stack', () => {
    const post = postEntry('alice.testnet', '1');
    const quotes = quotesEntry('alice.testnet', '1', 'quotes');

    const retabbed = retabTopQuotes([post, quotes], 'reposts');

    expect(retabbed).toHaveLength(2);
    expect(retabbed[0]).toBe(post);
    expect(retabbed[1]).toMatchObject({ kind: 'quotes', tab: 'reposts' });
    expect(retabbed[1]).not.toBe(quotes);
  });
});

describe('article place layer discipline', () => {
  it('stacks post readers, quotes, drops, Read, and the articles list', () => {
    expect([...PLACE_LAYER_KINDS].sort()).toEqual([
      'articles',
      'drop',
      'post',
      'quotes',
      'read',
    ]);
  });

  it('steps back from a Read onto the articles list, then closes the list', () => {
    const list = articlesEntry('night');
    const read = readEntry('chapter-one');
    const trail = appendTrailEntry([list], read);

    expect(trail).toEqual([list, read]);
    expect(walkBackOneStep(trail)).toEqual([list]);
    expect(walkBackOneStep([list])).toBeNull();
    expect(isReaderLayerKind(list.kind)).toBe(false);
  });

  it('a drop over the articles list replaces it, and a drop over its Read unmounts the list', () => {
    const list = articlesEntry('night');
    const read = readEntry('chapter-one');
    const drop = dropEntry('other-drop');

    expect(replaceStackWith(drop)).toEqual([drop]);
    expect(appendTrailEntry([list, read], drop)).toEqual([read, drop]);
  });

  it('Drop from a reader that covers that drop closes the reader', () => {
    const drop = dropEntry('chapter-one');
    const read = readEntry('chapter-one');
    expect(dropTapRevealsOpenDrop([drop, read], 'chapter-one')).toBe(true);
    expect(dropTapRevealsOpenDrop([read], 'chapter-one')).toBe(true);
    expect(
      dropTapRevealsOpenDrop([readEntry('chapter-one')], 'chapter-one%20')
    ).toBe(true);
    expect(dropTapRevealsOpenDrop([drop, read], 'other-drop')).toBe(false);
    expect(dropTapRevealsOpenDrop([drop], 'chapter-one')).toBe(false);
    expect(
      dropTapRevealsOpenDrop(
        [dropEntry('other-drop'), readEntry('chapter-one')],
        'chapter-one'
      )
    ).toBe(false);
  });

  it('opens a guest Writing permalink as a plain post layer', () => {
    expect(parseInAppPostLayerHref('/@alice.testnet/writing/essay-1')).toEqual({
      accountId: 'alice.testnet',
      postId: 'essay-1',
    });
    expect(PLACE_LAYER_KINDS).not.toContain('writing');
  });

  it('never stacks a portfolio face — every opener refuses the href', () => {
    const face = '/@alice.testnet';
    expect(isPortfolioFaceHref(face)).toBe(true);
    // A null parse is the refusal: each opener returns false on it, so the
    // face parks the sheet and navigates instead of layering.
    expect(parseInAppPostLayerHref(face)).toBeNull();
    expect(parseInAppPostQuotesHref(face)).toBeNull();
    expect(parseInAppDropLayerHref(face)).toBeNull();
  });

  it('refuses guest shelf and standing hrefs in every opener', () => {
    const hrefs = [
      '/@alice.testnet/standing/incoming',
      '/@alice.testnet/posts',
      '/home',
    ];
    for (const href of hrefs) {
      expect(parseInAppPostLayerHref(href)).toBeNull();
      expect(parseInAppPostQuotesHref(href)).toBeNull();
      expect(parseInAppDropLayerHref(href)).toBeNull();
    }
  });

  it('treats only a portfolio face as leaving the post drawer', () => {
    expect(isPortfolioFaceHref('/@alice.testnet')).toBe(true);
    expect(isPortfolioFaceHref('/@alice.testnet?from=home')).toBe(true);
    expect(isPortfolioFaceHref('/@alice.testnet/posts/1')).toBe(false);
    expect(isPortfolioFaceHref('/@alice.testnet/standing/incoming')).toBe(
      false
    );
    expect(isPortfolioFaceHref('/home')).toBe(false);
  });
});

describe('place underlay', () => {
  it('stamps underlay from App Router pathname when the route leaves the feed', () => {
    const layer = readFileSync(join(layerSrc, 'post-thread-layer.tsx'), 'utf8');
    expect(layer).not.toContain('function underlayPathnameLive');
    expect(layer).not.toContain('function captureUnderlayPathname');
    expect(layer).toContain('captureUnderlayHref(pathname, routerSearch)');
    expect(layer).toContain('window.location.search');
    expect(layer).not.toContain('underlayPathRef.current = pathname');
    expect(layer).not.toContain('pendingShellLandRef');
    expect(layer).toContain('pathname !== underlayRoute');
    expect(layer).toContain('underlayRoutePath(underlayPath)');
    expect(layer).toContain('!isOverlayPlacePathname(pathname)');
    expect(layer).toContain("node.closest('.held-postcard-face')");
    expect(layer).not.toContain('pathname !== underlayPath');
    expect(layer).not.toContain('livePath !== underlayPath');
    expect(layer).not.toContain('dismissShellOntoHref');
    expect(layer).not.toContain('finishShellLand');
  });

  it('puts the Discover query back when Back from an essay drops it', () => {
    const layer = readFileSync(join(layerSrc, 'post-thread-layer.tsx'), 'utf8');
    expect(layer).toContain('discoverQueryRepairRef.current = target');
    expect(layer).toContain('window.location.pathname');
  });
});

describe('seeded thread open chunks', () => {
  it('does not put a full-page skeleton in dynamic loading', () => {
    const source = readFileSync(
      join(layerSrc, 'post-thread-layer.tsx'),
      'utf8'
    );
    expect(source).not.toContain('loading: () => <PostThreadPageSkeleton');
    expect(source).not.toContain('loading: () => <PostQuotesPageSkeleton');
    expect(source).toContain('<Suspense fallback={null}>');
    expect(source).toContain('warmFeedOpenChunks');
    expect(source).not.toContain('warmFeedOpenChunksIdle');
    expect(source).toContain('ensurePostPanelChunk');
    expect(source).toContain('postPanelChunkReady');
    for (const kind of ['personal', 'guild', 'quotes']) {
      expect(source).toContain(`() => loadedThreadPanel('${kind}')`);
    }
    expect(source).toContain('warmDropPanel');
    expect(source).toContain('value={stableValue}');
    expect(source).toContain('valueRef.current.openPostThread');
  });

  it('parks trail cover painted; readers yield when covered or on profile hop', () => {
    const source = readFileSync(
      join(layerSrc, 'post-thread-layer.tsx'),
      'utf8'
    );
    expect(source).toContain('function placeSheetRootClass(');
    expect(source).toContain(
      'rootClassName={placeSheetRootClass(parked, yielded)}'
    );
    // Drop hop must inert the sheet like posts — else series/profile cannot scroll.
    expect(source).toContain('useParkedPlaceSheet(parked, dropFillRef)');
    expect(source).toContain('useParkedPlaceSheet(parked, bodyRef)');
    // Overlay `top` / focus trap while parked is owned by @onsocial/ui GlassSheet.
    expect(source).toContain("classes.push('post-thread-sheet-parked')");
    // Same-as-underlay leave dismisses (series→drop→same series); no park-hop.
    expect(source).toContain('placeLeaveIsUnderlay');
    expect(source).toContain('leaveIsUnderlay');
    expect(source).not.toContain('vaultIsUnderlay');
    expect(source).toContain('clearLegacyPlaceCoverInject');
    expect(source).toContain(
      "document.getElementById('post-thread-sheet-parked-style')?.remove()"
    );
    expect(source).toContain(
      "document.getElementById('post-thread-sheet-cover-style')?.remove()"
    );
    expect(source).not.toContain('ensurePostThreadParkedStyle');
    expect(source).not.toContain('textContent =');
    expect(source).toContain('post-thread-sheet-yielded');
    expect(source).not.toMatch(
      /\.post-thread-sheet-parked[^}]*visibility:\s*hidden/
    );
    expect(source).toContain('parked={onProfileHop || !isTop}');
    expect(source).toContain('yielded={onProfileHop || !isTop}');
    expect(source).toContain('yielded={onProfileHop}');
    expect(source).not.toContain('const yielded = onProfileHop');
    expect(source).toContain("layer.kind === 'articles'");
    expect(source).toContain('return layer.historyHref');
    expect(source).toContain('zIndex: SHEET_Z.discover');
    expect(source).not.toContain('articlesOpen');
    expect(source).not.toContain('parked={onProfileHop}');
  });

  it('yields a hop articles list and keeps its dock so the node does not tuck', () => {
    const source = readFileSync(
      join(layerSrc, '../discover/discover-articles-list.tsx'),
      'utf8'
    );
    expect(source).toContain('yielded={yielded}');
    expect(source).toContain('keepDock={parked}');
    expect(source).toContain(
      'const deletedEpoch = usePersonalPostDeleteEpoch();'
    );
    expect(source).toContain('[rows, deletedEpoch]');
    expect(source).toContain('if (parkedRef.current) return;');
    expect(source).toContain('zIndex={SHEET_Z.discover}');
    expect(source).not.toContain('SHEET_Z.overlayHost');
    expect(source).not.toContain('yielded={parked}');
  });
});
