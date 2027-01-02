import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const screen = readFileSync(join(here, 'article-read-screen.tsx'), 'utf8');
const list = readFileSync(join(here, 'portfolio-writing-panel.tsx'), 'utf8');
const feed = readFileSync(
  join(here, '../../features/home/feed-article-read-screen.tsx'),
  'utf8'
);
const postCard = readFileSync(
  join(here, '../../features/home/post-card.tsx'),
  'utf8'
);
const medium = readFileSync(
  join(here, '../../features/scarces/scarce-feed-medium-sheet.tsx'),
  'utf8'
);

describe('article reader core', () => {
  it('is one overlay for feed and Writing list, plus a matching permalink', () => {
    expect(screen).toContain('export function ArticleReadOverlay');
    expect(screen).toContain('export function ArticleReadPage');
    expect(screen).toContain('article-read-screen');
    expect(screen).not.toContain('portfolioMoodShellStyle');
    expect(screen).toContain('useArticleReadTrail');
    expect(screen).toContain('useArticleReadPlace');
    expect(screen).toContain('onBeforeClose');
    expect(feed).toContain('ArticleReadOverlay');
    expect(feed).toContain('engagement');
    expect(feed).toContain('scarce-post-medium-chrome');
  });

  it('hop-yields paint and keeps trail cover painted under the next place', () => {
    expect(screen).toContain('yielded={yielded}');
    expect(screen).toContain(
      'keepDock={parked || writePinned || threadOpen || dropSheetOpen}'
    );
    expect(screen).not.toContain('yielded={parked}');
    expect(feed).toContain('yielded={yielded}');
    expect(feed).toContain('parked={parked}');
  });

  it('keeps disc-in-slot back press feedback on the circle, not a square ring', () => {
    const css = readFileSync(join(here, '../../app/globals.css'), 'utf8');
    expect(css).toContain('Disc lives on ::before inside a square 2.35rem hit');
    // Immersive screens (drop / guild / hub / play / article) share one family.
    expect(css).toMatch(
      /\.os-app-screen\[data-immersive-header='true'\][\s\S]*?\.glass-sheet-icon-action::before \{[\s\S]*?background: var\(--app-scrim-media\);/
    );
    expect(css).toMatch(
      /\.os-app-screen\[data-immersive-header='true'\][\s\S]*?\.glass-sheet-icon-action:active \{[\s\S]*?box-shadow: none;/
    );
    expect(css).toMatch(
      /\.profile-edit-slide[\s\S]*?\.glass-sheet-icon-action:active \{[\s\S]*?box-shadow: none;/
    );
    expect(css).toMatch(
      /\.guild-edit-slide[\s\S]*?\.glass-sheet-icon-action:active \{[\s\S]*?box-shadow: none;/
    );
    expect(css).toMatch(
      /\.hub-manage-slide[\s\S]*?\.glass-sheet-icon-action:active \{[\s\S]*?box-shadow: none;/
    );
  });

  it('lets More-by essay links flip in place when place leave is armed', () => {
    expect(screen).toContain('isWritingArticleHref(href)');
    expect(screen).toContain('isWritingShelfIndexHref(href)');
    expect(screen).toContain(
      'if (parentReturnToShelf && isWritingShelfIndexHref(href))'
    );
    expect(screen).not.toContain(
      'if (!href || !isWritingShelfHref(href)) return'
    );
  });

  it('keeps feed post controls on the feed overlay footer', () => {
    expect(feed).toContain('engagement');
    expect(feed).toContain('commerce');
    expect(feed).toContain('!hasSocial && holding');
    expect(feed).toContain('onReply={onReply}');
    expect(feed).toContain(': hasSocial ? (');
    expect(feed).toContain(') : undefined;');
    expect(feed).not.toContain('articles !== undefined ? undefined : null');
  });

  it('keeps Reply on the More-by trail writing footer', () => {
    expect(screen).toContain(
      '<ArticleReadFooter post={current} onReply={onReply} />'
    );
  });

  it('reveals the open Read when reply-drawer Read more asks', () => {
    expect(screen).toContain('useFeedReadReveal');
    expect(screen).toContain('revealUnderReply');
    expect(screen).toContain('revealChrome()');
    expect(screen).toContain('onDismissThread?.()');
    expect(screen).toContain('!parked && !yielded');
    expect(postCard).toContain('requestRevealFeedRead');
    expect(postCard).toContain('seedDetailFeedReadBridgeRef.current()');
  });

  it('stacks Open post above a parked place reader instead of leaveFeedRead', () => {
    expect(screen).toContain('placeStackOpenPost');
    expect(screen).toContain('returnToPost: true');
    expect(screen).toContain('openPostThread({');
    expect(screen).not.toContain('onPlaceLeave ? () => onPlaceLeave(postHref)');
    expect(feed).toContain('Open post stacks');
  });

  it('exports ArticleReadFooter for the drop writing overlay', () => {
    expect(screen).toContain('export function ArticleReadFooter');
  });

  it('opens article and writing Read opaque on frame 1 like media faces', () => {
    const css = readFileSync(join(here, '../../app/globals.css'), 'utf8');
    expect(css).toMatch(
      /\.os-slide-over\.os-media-face:not\(\.is-closing\),\s*\.os-slide-over\.feed-article-slide:not\(\.is-closing\)\s*\{[^}]*opacity:\s*1/
    );
  });

  it('seats the deleted placeholder in the padded article panel', () => {
    expect(screen).toContain('article-read-deleted');
    expect(screen).toContain(
      'portfolio-writing portfolio-writing-article article-read-deleted'
    );
    expect(screen).toContain(
      '<DeletedPostPlaceholder label={THIS_ARTICLE_WAS_DELETED} />'
    );
    expect(screen).not.toContain('<DeletedPostPlaceholder />');
    expect(screen).toContain('deletedSeatRef.current?.focus()');
  });

  it('seats the delete failure alert in the padded article panel', () => {
    expect(screen).toContain('article-read-delete-alert');
    expect(screen).toContain('role="alert"');
    const css = readFileSync(join(here, '../../app/globals.css'), 'utf8');
    expect(css).toContain('.article-read-delete-alert');
    expect(css).toContain('.feed-article-read:has(.article-read-delete-alert)');
  });

  it('clears the immersive header so Catch up title and close stay reachable', () => {
    const css = readFileSync(join(here, '../../app/globals.css'), 'utf8');
    expect(css).toContain('.feed-article-slide .thread-catch-up-panel');
    expect(css).toMatch(
      /\.feed-article-slide \.thread-catch-up-panel[\s\S]*?scroll-margin-top:\s*calc\([\s\S]*?--os-app-screen-nav-row-height/
    );
    expect(css).toContain("[data-os-chrome~='catch-up']");
  });

  it('mounts piece Catch me up on the overlay and permalink readers', () => {
    expect(screen).toContain('useArticleReaderCatchUp');
    expect(screen).toContain('readerCatchUp.chip');
    expect(screen).toContain('readerCatchUp.panel');
    const writing = readFileSync(
      join(here, '../../features/scarces/scarce-writing-read-sheet.tsx'),
      'utf8'
    );
    expect(writing).toContain('useArticleReaderCatchUp');
    expect(writing).toContain('readerCatchUp.chip');
    const panel = readFileSync(
      join(here, '../../features/home/thread-catch-up-panel.tsx'),
      'utf8'
    );
    expect(panel).toContain('thread-catch-up-item--piece');
    expect(panel).toContain('piece ?');
    expect(panel).toContain('const hidden = expanded;');
    expect(panel).toContain('is-reader-open');
  });
});

describe('writing list to article', () => {
  it('opens the place-stack reader over the list instead of a solid page', () => {
    expect(list).toContain('openFeedRead');
    expect(list).toContain('openShelfArticle');
    expect(list).toContain('shelf:');
    expect(list).toContain('feedSession={columnSession}');
    expect(list).toContain('openShelfArticleRef');
    expect(list).toContain('}, [panel.articles]);');
    expect(list).toContain('consumeEssayReopen');
    expect(list).not.toContain('ArticleReadOverlay');
    expect(list).not.toContain('leaveGlass');
  });

  it('expands More on the solid permalink instead of pushing the shelf', () => {
    const pageFn = screen.slice(
      screen.indexOf('export function ArticleReadPage')
    );
    expect(pageFn).toContain('onReturnToShelf={undefined}');
    expect(pageFn).not.toContain('router.push(shelfHref)');
  });

  it('shows delegate attribution only on the writing permalink reader', () => {
    const overlay = screen.slice(
      screen.indexOf('export function ArticleReadOverlay'),
      screen.indexOf('export function ArticleReadPage')
    );
    const pageFn = screen.slice(
      screen.indexOf('export function ArticleReadPage')
    );
    expect(pageFn).toContain('showActorAttribution');
    expect(overlay).toContain('showActorAttribution={false}');
  });

  it('opens Reply in the permalink reader drawer', () => {
    const pageFn = screen.slice(
      screen.indexOf('export function ArticleReadPage')
    );
    expect(pageFn).toContain('FeedFaceThreadPane');
    expect(pageFn).toContain('onReply={() => setThreadOpen(true)}');
    expect(pageFn).toContain('if (threadOpen)');
    expect(pageFn).toContain('setThreadOpen(false)');
  });
});

describe('overlay-idle leave', () => {
  it('holds article and medium trees until onClosed after the close slide', () => {
    expect(screen).toContain('onClosed={onClosed}');
    expect(feed).toContain('onClosed={onClosed}');
    expect(postCard).not.toContain('FeedArticleReadScreen');
    expect(postCard).not.toContain('articleScreen');
    expect(postCard).toContain('onClosed={feedMediumSheet.onClosed}');
    expect(postCard).not.toContain('feedMediumSheet.onClosed()');
    expect(medium).toContain('onClosed={onClosed}');
    expect(medium).toContain('onListenClosed={onClosed}');
    expect(medium).not.toMatch(/if\s*\(\s*!open\s*\)\s*return\s*null/);
  });
});
