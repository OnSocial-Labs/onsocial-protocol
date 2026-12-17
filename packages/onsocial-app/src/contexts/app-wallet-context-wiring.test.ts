import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ctxDir = dirname(fileURLToPath(import.meta.url));

describe('app wallet viewer reset wiring', () => {
  it('routes switch and disconnect through resetViewerScopedClientState', () => {
    const source = readFileSync(
      join(ctxDir, 'app-wallet-context.tsx'),
      'utf8'
    );

    expect(source).toContain("from '@/lib/viewer-scoped-client-state'");
    expect(source).toContain('resetViewerScopedClientState');
    expect(source).not.toContain("from '@/lib/home-feed-session'");
    expect(source).not.toContain('bindScarceCollectionSavesViewer');
    expect(source).toMatch(
      /switchWallet[\s\S]*resetViewerScopedClientState\(\{[\s\S]*previousAccountId[\s\S]*nextAccountId/
    );
    expect(source).toMatch(
      /disconnect[\s\S]*resetViewerScopedClientState\(\{[\s\S]*nextAccountId:\s*null/
    );
  });
});