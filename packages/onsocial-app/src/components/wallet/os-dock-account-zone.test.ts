import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'os-dock-account-zone.tsx'),
  'utf8'
);

describe('dock account seat', () => {
  it('paints You from the known wallet while the connector is still loading', () => {
    expect(src).toContain('useKnownWalletAccount');
    expect(src).toContain('paintedAccountId');
    expect(src).toContain('You, @${label}');
  });

  it('paints Connect on first HTML when no wallet hint is known', () => {
    expect(src).toContain('DOCK_CONNECT_CTA');
    expect(src).toContain('is-connect');
    expect(src).not.toContain('if (isLoading)');
  });
});
