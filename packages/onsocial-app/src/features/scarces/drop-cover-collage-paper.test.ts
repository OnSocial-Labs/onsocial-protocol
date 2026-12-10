import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_COLLAGE_PAPER,
  emptyCollageSelection,
} from '@/features/scarces/drop-cover-collage-picker';

const here = dirname(fileURLToPath(import.meta.url));
const pickerTs = readFileSync(join(here, 'drop-cover-collage-picker.tsx'), 'utf8');

describe('drop cover paper', () => {
  it('defaults to an explicit Finish, not Auto', () => {
    expect(DEFAULT_COLLAGE_PAPER).toBe('light');
    expect(emptyCollageSelection().paper).toBe('light');
    expect(pickerTs).not.toMatch(/['"]auto['"]\s*\|\s*Palette|CollagePaper = 'auto'/);
    expect(pickerTs).not.toContain("label: 'Auto'");
    expect(pickerTs).not.toContain('Default for this style');
  });
});
