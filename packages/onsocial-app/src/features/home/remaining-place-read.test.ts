import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  E2E_PROFILE_ACCOUNT,
  resolveE2eGraphStub,
} from '@/lib/e2e-graph-stubs';

const here = dirname(fileURLToPath(import.meta.url));

function src(path: string): string {
  return readFileSync(join(here, path), 'utf8');
}

describe('remaining place reads', () => {
  it('opens the portfolio book from the hug drawer on the place stack', () => {
    const mark = src('../../components/portfolio/portfolio-book-mark.tsx');
    expect(mark).toContain('PortfolioBookSheet');
    expect(mark).toContain('openRead({');
    expect(mark).toContain('historyHref:');
    expect(mark).toContain('setSheetOpen(false)');
    expect(mark).not.toContain('WritingReadSheet');
    expect(mark).not.toContain('readerOpen');
    expect(mark).not.toContain('setReaderOpen');
  });

  it('hands scarce writing to openRead and keeps audio and the viewer', () => {
    const sheet = src('../scarces/scarce-feed-medium-sheet.tsx');
    const card = src('post-card.tsx');
    const quote = src('post-card-quote.tsx');
    const strip = src('../../components/panels/endorsement-media-strip.tsx');

    expect(sheet).toContain("mode === 'writing' && open");
    expect(sheet).toContain('openRead({');
    expect(sheet).toContain('historyHref:');
    expect(sheet).toContain('onOpenChange(false)');
    expect(sheet).not.toContain('WritingReadSheet');
    expect(sheet).not.toContain('lockedHint');
    expect(sheet).toContain('FeedFaceThreadPane');
    expect(sheet).toContain('pane={');
    expect(sheet).not.toContain('feed-photo-thread-host');
    expect(sheet).toContain('ScarceClipPlayer');
    expect(sheet).toContain('OsMediaFaceShell');
    const face = src('../../components/os/os-media-face-shell.tsx');
    expect(face).toContain('claimMediaFaceHistory');
    expect(face).toContain('releaseMediaFaceHistory');
    // Post cover key before owner id before title — Listen skip uses faceOwnerId.
    expect(face.indexOf('mediaPostKey?.trim()')).toBeLessThan(
      face.indexOf('faceOwnerId?.trim()')
    );
    expect(face).toContain('historySeat');
    const listen = src('../scarces/scarce-clip-listen-sheet.tsx');
    expect(listen).toContain('faceOwnerId={faceOwnerId}');
    // Listen history key is listen:${faceOwnerId} — never the bare cover key.
    expect(listen).toContain('listen:${faceOwnerId.trim()}');
    const player = src('../scarces/scarce-clip-player.tsx');
    expect(player).toContain('faceOwnerId={faceOwnerId}');
    expect(player).not.toContain('historySeat={!feedEnlarge}');
    expect(quote).toContain('feedEnlarge');
    expect(strip).toContain('feedEnlarge');
    const layer = src('post-thread-layer.tsx');
    expect(layer).toContain('requestCloseTopOsMediaFace');
    expect(layer).toContain('mediaFaceOwnsBack');
    expect(layer).toContain('restorePlaceStackHistory');
    expect(layer).toContain('absorbMediaFaceHistoryClaims');
    expect(layer).toContain('noteMediaFaceHistoryPop');
    // return-to-post with a Read host must paint via setStack, not only the ref.
    const returnToPost = layer.slice(
      layer.indexOf('// Parked Read → Open post must commit the stack'),
      layer.indexOf('// Cold tap waits for the chunk so the sheet never mounts blank.')
    );
    expect(returnToPost).toContain('setStack(nextStack)');
    expect(returnToPost).toContain('stackRef.current = nextStack');
    expect(returnToPost).toContain('replaceTrailKeepingReadHost');
    expect(returnToPost).toContain('commitTrailPlaceLayer(prev, nextStack, canonical)');
    // A parked Read listens to close-faces and would close the post stacked
    // over it, so return-to-post never broadcasts that event past a Read.
    expect(returnToPost).toContain('closeFacesBesideRead');
    expect(returnToPost).not.toContain('        requestCloseMediaFaces();');
    // closeTop peels a media face above a place before the place stack.
    const closeTop = layer.slice(
      layer.indexOf('guard.closeTop = () => {'),
      layer.indexOf('guard.onPop = () => {')
    );
    expect(closeTop.indexOf('mediaFaceOwnsBack')).toBeLessThan(
      closeTop.indexOf('stackRef.current.length > 0')
    );
    expect(layer).toContain('pendingHopRestoreRef');
    expect(layer).toContain('underlayClearHref');
    expect(layer).toContain('restorePlaceStackHistory');

    expect(card).toContain("if (mode === 'writing')");
    expect(card).toContain('openDropWriting(coverSvg)');
    expect(quote).toContain('mode="audio"');
    expect(quote).not.toContain('mode="writing"');
    expect(strip).toContain('mode="audio"');
    expect(strip).not.toContain('mode="writing"');
    expect(layer).toContain('beginHistoryBack');
    expect(layer).toContain('readHistorySeatKind');
    expect(layer).toContain(
      'scheduleBuriedPlaceClose(steps, liveStack.length, finish)'
    );
  });

  it('opens collection Read and ?read=1 only through openRead', () => {
    const panel = src('../scarces/collection-page-panel.tsx');
    const deepLink = panel.slice(
      panel.indexOf('Old Read links used ?read=1'),
      panel.indexOf('Share deep-link ?pass=1')
    );
    expect(deepLink).toContain('openRead({');
    expect(deepLink).not.toContain('setWritingReadOpen');
    expect(panel).toContain('openRead({');
    expect(panel).not.toContain('WritingReadSheet');
    expect(panel).not.toContain('writingReadOpen');
    expect(panel).not.toContain('setWritingReadOpen');
  });

  it('drops the feed card local reader and cleans up when the stack read closes', () => {
    const card = src('post-card.tsx');
    expect(card).toContain('openFeedRead({');
    expect(card).not.toContain('if (!opened) setArticleOpen');
    expect(card).not.toContain('FeedArticleReadScreen');
    expect(card).not.toContain('setArticleOpen');
    expect(card).not.toContain('articleOpen,');
    expect(card).toContain('articleOpen: false');
    expect(card).toContain('feedReadOnStack');
    expect(card).toContain('feedReadWasOnStackRef');
    expect(card).toContain('setFeedReadPending(false)');
    expect(card).toContain('setFeedBookCoverSvg(null)');
    expect(card).toContain('setDropReadPack(null)');
    expect(card).toContain('setPhotoThreadOpen(false)');
    expect(card).toContain('dropReadTicket.current += 1');
  });

  it('opens drop Writing Reply in place over the essay', () => {
    const sheet = src('../scarces/scarce-writing-read-sheet.tsx');
    const layer = src('post-thread-layer.tsx');
    expect(sheet).toContain('FeedFaceThreadPane');
    expect(sheet).toContain('onReply=');
    expect(sheet).toContain('ownsLocalThread');
    expect(sheet).toContain('usePublishReadThread');
    expect(sheet).toContain('useFeedReadReveal');
    expect(sheet).toContain('onBeforeClose={beforeClose}');
    expect(layer).toContain('layerId={entry.id}');
    expect(layer).toContain('onReadThread={reportReadThread}');
    expect(layer).toContain(
      'topOpen && topPlace?.kind === \'read\' ? topPlace.id : null'
    );
  });

  it('puts folio book share in the footer with the held copy, not the header', () => {
    const sheet = src('../scarces/scarce-writing-read-sheet.tsx');
    const panel = src(
      '../../components/portfolio/portfolio-writing-article-panel.tsx'
    );
    const layer = src('post-thread-layer.tsx');
    const row = readFileSync(
      join(here, '../collectibles/collectibles-holding-row.tsx'),
      'utf8'
    );
    expect(sheet).toContain('ArticleReadFooter');
    expect(sheet).toContain('sharePath={sharePath}');
    expect(sheet).toContain('WritingReaderShareButton');
    expect(sheet).toContain('bookReaderSharePath');
    expect(sheet).not.toContain('BookReaderShareAction');
    expect(sheet).not.toContain('Share this book');
    expect(panel).toContain('sharePath?: string | null');
    expect(panel).toContain('WritingReaderShareButton');
    expect(sheet).toContain('useArticleReaderCatchUp');
    expect(sheet).toContain('readerCatchUp.chip');
    expect(sheet).toContain('readerCatchUp.panel');
    expect(layer).toContain('tokenId={layer.tokenId}');
    expect(layer).toContain('editionToken?: string | null');
    expect(row).toContain('editionToken: item.tokenId');
  });

  it('pins Chapter One on the book-face fixture', () => {
    const cookie = 'profile=book';
    const page = resolveE2eGraphStub({
      query:
        'query PageConfig($accountId: String!, $dataId: String!) { pagesCurrent { value } }',
      variables: { accountId: E2E_PROFILE_ACCOUNT },
      cookieValue: cookie,
    });
    const row = (
      page?.data.pagesCurrent as Array<{ value: string }> | undefined
    )?.[0];
    expect(JSON.parse(row?.value ?? '{}')).toMatchObject({
      face: { bookId: 'chapter-one' },
    });
    const collection = resolveE2eGraphStub({
      query:
        'query ScarcesCollectionCurrent($collectionId: String!) { scarcesCollectionsCurrent { collectionId creatorId } }',
      variables: { collectionId: 'chapter-one' },
      cookieValue: cookie,
    });
    const drop = (
      collection?.data.scarcesCollectionsCurrent as Array<{
        creatorId: string;
      }>
    )?.[0];
    expect(drop?.creatorId).toBe(E2E_PROFILE_ACCOUNT);
  });
});
