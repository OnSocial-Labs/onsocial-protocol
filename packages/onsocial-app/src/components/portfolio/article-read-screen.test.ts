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
    expect(feed).toContain('articles !== undefined ? undefined : null');
  });

  it('exports ArticleReadFooter for the drop writing overlay', () => {
    expect(screen).toContain('export function ArticleReadFooter');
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
