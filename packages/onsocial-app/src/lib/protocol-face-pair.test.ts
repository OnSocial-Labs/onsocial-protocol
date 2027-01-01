import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { GOVERNANCE_DAO_ACCOUNT, TREASURY_DAO_ACCOUNT } from '@/lib/app-config';
import {
  protocolFacePairIndex,
  protocolFacePairKindFromPager,
  protocolFacePairProgress,
  protocolFacePairSibling,
  protocolFacePairThumbBox,
} from '@/lib/protocol-face-pair';

describe('protocol face pair', () => {
  it('pairs governance and treasury only', () => {
    expect(protocolFacePairSibling(GOVERNANCE_DAO_ACCOUNT)).toBe(
      TREASURY_DAO_ACCOUNT
    );
    expect(protocolFacePairSibling(TREASURY_DAO_ACCOUNT)).toBe(
      GOVERNANCE_DAO_ACCOUNT
    );
    expect(protocolFacePairSibling('alice.testnet')).toBeNull();
  });

  it('tracks pager progress and settles halfway onto the next face', () => {
    expect(protocolFacePairIndex('governance')).toBe(0);
    expect(protocolFacePairIndex('treasury')).toBe(1);
    expect(protocolFacePairProgress(0, 390)).toBe(0);
    expect(protocolFacePairProgress(195, 390)).toBe(0.5);
    expect(protocolFacePairProgress(390, 390)).toBe(1);
    expect(protocolFacePairKindFromPager(194, 390)).toBe('governance');
    expect(protocolFacePairKindFromPager(195, 390)).toBe('treasury');
  });

  it('slides the fill between the two words', () => {
    const boxes = [
      { left: 2, width: 80 },
      { left: 86, width: 70 },
    ];
    expect(protocolFacePairThumbBox(0, boxes)).toEqual({ left: 2, width: 80 });
    expect(protocolFacePairThumbBox(0.5, boxes)).toEqual({
      left: 44,
      width: 75,
    });
    expect(protocolFacePairThumbBox(1, boxes)).toEqual({
      left: 86,
      width: 70,
    });
    expect(protocolFacePairThumbBox(0, [])).toBeNull();
  });
});

describe('protocol face pair chrome', () => {
  const here = dirname(fileURLToPath(import.meta.url));
  const read = (rel: string) =>
    readFileSync(join(here, rel), 'utf8');

  it('kills focus on the off-screen face and moves it with the kind tab', () => {
    const pair = read('../components/portfolio/protocol-face-pair.tsx');
    const kind = read('../components/portfolio/portfolio-dao-kind-switch.tsx');
    expect(pair).toContain('page.inert = !on');
    expect(pair).toContain('inert={settled === \'governance\' ? undefined : true}');
    expect(pair).toContain(
      '`.protocol-face-page[data-face="${next}"] [role="tab"][data-kind="${next}"]`'
    );
    expect(pair).toContain('focus({ preventScroll: true })');
    expect(kind).toContain('tabIndex={settledGovernance ? 0 : -1}');
    expect(kind).toContain('tabIndex={!settledGovernance ? 0 : -1}');
  });

  it('uses one Link markup so pair RSC children hydrate without a branch', () => {
    const kind = read('../components/portfolio/portfolio-dao-kind-switch.tsx');
    expect(kind).not.toMatch(/if\s*\(\s*selectKind\s*\)/);
    expect(kind).toContain('softSelect');
    expect(kind).toContain('event.preventDefault()');
    expect(kind).toContain('pairActiveAccountId');
    expect(kind).toContain(
      'activePairAccount ?? pairActiveAccountId ?? accountId'
    );
    // Buttons were the hydrate fork vs SSR Links.
    expect(kind).not.toContain('<button');
    expect(kind).toContain('href={daoPath(GOVERNANCE_DAO_ACCOUNT)}');
    expect(kind).toContain('href={daoPath(TREASURY_DAO_ACCOUNT)}');
  });

  it('dismisses leaving-face DAO drawers when the pair settles elsewhere', () => {
    const chrome = read(
      '../components/portfolio/portfolio-dao-org-chrome.tsx'
    );
    expect(chrome).toContain('useProtocolFacePairActiveAccount');
    expect(chrome).toContain(
      'if (accountIdsEqual(activePairAccount, daoAccountId)) return'
    );
    expect(chrome).toContain('setOverlay(null)');
    expect(chrome).toContain('setClaimConfirmOpen(false)');
    expect(chrome).toContain("leavingProposals = overlay === 'proposals'");
    expect(chrome).toContain('invalidateDaoPortfolioFaceCaches(daoAccountId)');
  });

  it('keeps pair hero height inside components so short-screen caps can shrink', () => {
    const css = read('../app/globals.css');
    // Fixed rem outside @layer would beat min(30svh, 15rem) and clip identity.
    expect(css).not.toMatch(
      /\.protocol-face-pair[^{]*\{[\s\S]*?--portfolio-hero-height:\s*17rem/
    );
    const unlayeredPairHero = css.split('@layer components')[0];
    expect(unlayeredPairHero).not.toContain(
      '.protocol-face-pair .portfolio-frame[data-mood-only'
    );
    expect(unlayeredPairHero).not.toContain(
      '.protocol-face-pair .portfolio-hero-band'
    );
    expect(css).toContain('.protocol-face-pair .portfolio-hero-band');
    expect(css).toContain('--portfolio-hero-height: min(30svh, 15rem)');
  });

  it('only positions kind-switch thumbs after the child switch hydrates', () => {
    const pair = read('../components/portfolio/protocol-face-pair.tsx');
    const kind = read('../components/portfolio/portfolio-dao-kind-switch.tsx');
    expect(pair).toContain('useProtocolFacePairRegisterTrack');
    expect(pair).not.toContain(
      "pair.querySelectorAll<HTMLElement>('.portfolio-entity-kind-switch')"
    );
    expect(kind).toContain('useProtocolFacePairRegisterTrack');
    expect(kind).toContain('registerTrack(track)');
    expect(kind).not.toContain('suppressHydrationWarning');
  });

  it('does not resurrect the off-screen face kind switch', () => {
    const css = read('../app/globals.css');
    expect(css).toContain(
      '.protocol-face-page:not(.is-active) .portfolio-os-layer'
    );
    // visibility:visible on the switch undoes the parent hide (both tabs stack).
    expect(css).not.toMatch(
      /\.protocol-face-pair\s+\.protocol-face-page\s+\.portfolio-entity-kind-switch\s*\{[^}]*visibility:\s*visible/
    );
  });
});
