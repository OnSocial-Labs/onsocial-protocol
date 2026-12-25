import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));

describe('vault place read', () => {
  it('opens vault folio Reads on the place stack and covers Collectibles', () => {
    const row = readFileSync(join(here, 'collectibles-holding-row.tsx'), 'utf8');
    const follow = readFileSync(join(here, 'held-edition-follow.tsx'), 'utf8');
    const panel = readFileSync(join(here, 'collectibles-page-panel.tsx'), 'utf8');
    const series = readFileSync(
      join(here, '../scarces/series-page-panel.tsx'),
      'utf8'
    );
    const layer = readFileSync(
      join(here, '../home/post-thread-layer.tsx'),
      'utf8'
    );

    expect(row).toContain('openRead');
    expect(row).toContain('opensHistory');
    expect(row).toContain("aria-label={`History for ${item.title}`}");
    expect(row).toContain('historyHref:');
    expect(row).not.toContain('WritingReadSheet');
    expect(row).not.toContain('setReadOpen');
    expect(follow).toContain('openRead');
    expect(follow).toContain('historyHref:');
    expect(follow).not.toContain('WritingReadSheet');
    expect(follow).not.toContain('setReader');
    expect(panel).toContain('usePlaceDepth');
    expect(panel).toContain('feedColumnSession(placeDepth)');
    expect(panel).toContain('feedSession={columnSession}');
    // Series is a place page (hub/guild family), not a feed underlay.
    expect(series).not.toContain('feedSession');
    expect(layer).toContain('historyHref?: string | null');
  });
});
