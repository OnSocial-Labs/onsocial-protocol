import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));

describe('discover place read', () => {
  it('opens catalog essays on the place stack and covers Discover', () => {
    const catalog = readFileSync(
      join(here, 'discover-catalog-results.tsx'),
      'utf8'
    );
    const opener = readFileSync(
      join(here, 'use-open-discover-article.ts'),
      'utf8'
    );
    const panel = readFileSync(join(here, 'discover-page-panel.tsx'), 'utf8');
    const face = readFileSync(
      join(here, '../home/feed-read-face.ts'),
      'utf8'
    );
    const layer = readFileSync(
      join(here, '../home/feed-read-layer.tsx'),
      'utf8'
    );

    expect(catalog).toContain('useOpenDiscoverArticle');
    expect(opener).toContain('openFeedRead');
    expect(opener).toContain('feedReadOpen(stubKey)');
    expect(opener).toContain('closeFeedRead(stubKey)');
    expect(opener).toContain('list:');
    expect(catalog).not.toContain('ArticleReadOverlay');
    expect(catalog).not.toContain('setReading');
    expect(catalog).not.toContain('readOpenFeedReadKey');
    expect(panel).toContain('usePlaceDepth');
    expect(panel).toContain('feedColumnSession(placeDepth)');
    expect(panel).toContain('feedSession={columnSession}');
    expect(face).toContain('list?: FeedReadList | null');
    expect(layer).toContain('const list = shelf ?? face.list');
    expect(layer).toContain('onReturnToShelf={shelf ? onClose : undefined}');
    expect(layer).toContain('holding={face.holding}');
  });
});
