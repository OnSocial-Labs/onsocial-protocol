import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, 'thread-fold-button.tsx'), 'utf8');
const feedBlock = readFileSync(
  join(here, '../guilds/feed-thread-block.tsx'),
  'utf8'
);
const panel = readFileSync(join(here, 'post-thread-panel.tsx'), 'utf8');

describe('ThreadFoldLink', () => {
  it('opens the thread sheet on primary taps, seeded like a card-body tap', () => {
    expect(source).toContain('usePostThreadLayer');
    expect(source).toContain('isUnmodifiedPrimaryClick(event)');
    expect(source).toContain('isAppPostSheetHref(href)');
    expect(source).toContain('rootEngagement: engagement');
    expect(source).toContain('seedReplies:');
    expect(source).toContain('event.preventDefault();');
    expect(source).toContain('onNavigate={');
    expect(source.match(/openPostThread\(/g)).toHaveLength(1);
  });

  it('opens the reply that ends a branch on the post page', () => {
    expect(panel).toMatch(/<ThreadFoldLink[\s\S]*?root=\{row\.parent\}/);
    expect(panel).not.toContain('revealFold');
  });

  it('opens the chain root and the answered post in the feed', () => {
    expect(feedBlock).toMatch(
      /<ThreadFoldLink[\s\S]*?root=\{root\}[\s\S]*?noun="post"[\s\S]*?context=\{sheetContext\}/
    );
    expect(feedBlock).toMatch(
      /<ThreadFoldLink[\s\S]*?root=\{tailPost\}[\s\S]*?context=\{sheetContext\}[\s\S]*standingPeekRow/
    );
  });
});
