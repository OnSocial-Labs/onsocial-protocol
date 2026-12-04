import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const globalsCss = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../../app/globals.css'),
  'utf8'
);

describe('community discover thumb', () => {
  it('locks the leading cover box so wrapped meta cannot stretch it', () => {
    const media = globalsCss.match(
      /\.community-summary-media,\s*\n\s*\.guild-summary-card-media \{([\s\S]*?)\n\s*\}/
    )?.[1];
    expect(media).toBeTruthy();
    expect(media).toMatch(/width:\s*4\.85rem/);
    expect(media).toMatch(/height:\s*3\.85rem/);
    expect(media).toMatch(/align-self:\s*start/);
    expect(media).not.toMatch(/align-self:\s*stretch/);
  });

  it('keeps the drawer rail thumb on its own fixed square', () => {
    const rail = globalsCss.match(
      /\.guild-summary-card--rail \.guild-summary-card-media \{([\s\S]*?)\n\s*\}/
    )?.[1];
    expect(rail).toBeTruthy();
    expect(rail).toMatch(/width:\s*3\.25rem/);
    expect(rail).toMatch(/min-height:\s*3\.25rem/);
  });
});
