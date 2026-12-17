import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const walletDir = dirname(fileURLToPath(import.meta.url));

describe('mute block sliding tabs', () => {
  it('uses the chrome sliding tab track', () => {
    const sheet = readFileSync(join(walletDir, 'mute-block-lists-sheet.tsx'), 'utf8');
    expect(sheet).toContain('useSlidingTabThumb');
    expect(sheet).toContain('os-sliding-tab-track--chrome');
    expect(sheet).toContain('os-sliding-tab-thumb');
  });
});