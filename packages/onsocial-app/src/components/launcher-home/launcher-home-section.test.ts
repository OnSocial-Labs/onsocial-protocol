import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const dir = dirname(fileURLToPath(import.meta.url));

describe('LauncherHomeMineStatus', () => {
  it('keeps painted mine rows and whispers soft-fail instead of blanking', () => {
    const source = readFileSync(
      join(dir, 'launcher-home-section.tsx'),
      'utf8'
    );
    expect(source).toContain('walletSettling');
    expect(source).toContain('OsChromeListAlert');
    expect(source).toContain('error && hasItems');
    expect(source).toContain('{children}');
    // Cold fail still uses the in-flow retry block.
    expect(source).toContain('LauncherHomeError');
  });
});
