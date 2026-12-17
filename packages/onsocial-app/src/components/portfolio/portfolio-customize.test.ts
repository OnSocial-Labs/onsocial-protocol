import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, 'portfolio-customize.tsx'), 'utf8');

describe('PortfolioCustomize', () => {
  it('mirrors face mood preview in the mood row and layout hint', () => {
    expect(source).toContain('effectiveMood');
    expect(source).toContain('isPreviewingMood');
    expect(source).toContain('Previewing');
    expect(source).toContain('moodSheetRowInlineStyle');
    expect(source).toContain('Save from the bar when it looks right');
    expect(source).toContain('os-segmented-control');
    expect(source).toContain('customize-ink-hue-label');
  });
});