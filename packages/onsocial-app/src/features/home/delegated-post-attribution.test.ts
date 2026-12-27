import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const app = join(here, '../..');

function read(rel: string): string {
  return readFileSync(join(app, rel), 'utf8');
}

describe('delegated permalink attribution wiring', () => {
  it('opts in only on the opened permalink roots', () => {
    const personal = read('features/home/live-personal-post-panel.tsx');
    const guild = read('features/guilds/live-guild-post-panel.tsx');
    const screen = read('components/portfolio/article-read-screen.tsx');
    const card = read('features/home/post-card.tsx');
    const overlay = screen.slice(
      screen.indexOf('export function ArticleReadOverlay'),
      screen.indexOf('export function ArticleReadPage')
    );
    const page = screen.slice(
      screen.indexOf('export function ArticleReadPage')
    );

    expect(personal).toContain('showActorAttribution={!embedded}');
    expect(guild).toContain('showActorAttribution={!embedded}');
    expect(page).toContain('showActorAttribution');
    expect(overlay).toContain('showActorAttribution={false}');
    expect(card).toContain('showActorAttribution = false');
    expect(card).toContain('detailLayout && showActorAttribution');
    expect(card).toContain('post-card-detail-actor');
  });

  it('keeps feed cards, replies, and quoted insets off the actor line', () => {
    const card = read('features/home/post-card.tsx');
    const quote = read('features/home/post-card-quote.tsx');
    const personal = read('features/home/live-personal-post-panel.tsx');
    expect(card).toContain('showActorAttribution = false');
    expect(quote).not.toContain('showActorAttribution');
    expect(quote).not.toContain('Signed by');
    const replyStart = personal.indexOf(
      'data-thread-focus-reply={row.post.postId}'
    );
    const replyCards = personal.slice(
      replyStart,
      personal.indexOf('guild-thread-root', replyStart)
    );
    expect(replyCards).not.toContain('showActorAttribution');
    const ancestorStart = personal.indexOf('guild-thread-ancestors');
    const ancestors = personal.slice(
      ancestorStart,
      personal.indexOf('guild-thread-root', ancestorStart)
    );
    expect(ancestors).not.toContain('showActorAttribution');
  });
});
