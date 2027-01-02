import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ctxDir = dirname(fileURLToPath(import.meta.url));

describe('app wallet viewer reset wiring', () => {
  it('routes switch and disconnect through resetViewerScopedClientState', () => {
    const source = readFileSync(join(ctxDir, 'app-wallet-context.tsx'), 'utf8');

    expect(source).toContain("from '@/lib/viewer-scoped-client-state'");
    expect(source).toContain('resetViewerScopedClientState');
    expect(source).not.toContain("from '@/lib/home-feed-session'");
    expect(source).not.toContain('bindScarceCollectionSavesViewer');
    expect(source).toMatch(
      /switchWallet[\s\S]*resetViewerScopedClientState\(\{[\s\S]*previousAccountId[\s\S]*nextAccountId/
    );
    expect(source).toMatch(
      /disconnect[\s\S]*finally[\s\S]*await resetViewerScopedClientState\(\{[\s\S]*nextAccountId:\s*null/
    );
    expect(source).toContain('previousViewerRef');
    // Hydration's empty snapshot must not read as an account switch.
    expect(source).toMatch(
      /previousViewerRef[\s\S]*liveAccountId === undefined[\s\S]*readStoredWalletAccountId\(\)/
    );
    expect(source).toContain('clearE2eWalletAccountId');
    expect(source).toContain('ensureWalletConnector');
    expect(source).toContain('WALLET_RESTORE_TIMEOUT_MS');
    expect(source).toMatch(
      /disconnect[\s\S]*clearStoredPendingSessionKey\(previousAccountId\)/
    );
    expect(source).toMatch(/disconnect[\s\S]*clearSessionFeedback\(\)/);
    expect(source).toMatch(
      /previousViewerRef[\s\S]*resetViewerScopedClientState\(\{[\s\S]*previousAccountId:\s*prev[\s\S]*nextAccountId:\s*next/
    );
  });

  it('drops the previous signing session before the next account fetches', () => {
    const source = readFileSync(join(ctxDir, 'app-wallet-context.tsx'), 'utf8');

    expect(source).toContain('socialSessionAccountId');
    expect(source).toContain('dropSocialSessionOnAccountChange');
    expect(source).toMatch(
      /hasSocialSession &&\s*sameWalletAccount\(socialSessionAccountId, resolvedAccountId\)/
    );
    expect(source).toMatch(
      /switchWallet[\s\S]*beginWalletSwitch\(connector, previousWallet\)[\s\S]*openPicker\(null[\s\S]*attempt\.rollback\(\)[\s\S]*attempt\.commit\(connectedWallet\)/
    );
    expect(source).toMatch(
      /switchWallet[\s\S]*dropSocialSessionOnAccountChange\(\s*previousAccountId,\s*nextAccountId\s*\)[\s\S]*ensureSocialSession\(nextAccountId\)/
    );
    expect(source).toMatch(
      /previousViewerRef[\s\S]*dropSocialSessionOnAccountChange\(prev, next\)/
    );
    expect(source).toContain(
      'commitSocialSession(Boolean(session), nextAccountId)'
    );
  });
});
