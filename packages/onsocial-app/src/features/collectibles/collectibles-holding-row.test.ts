import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { collectiblesHoldingFactParts } from '@/features/collectibles/collectibles-holding-row';

function holdingFact(
  ...args: Parameters<typeof collectiblesHoldingFactParts>
): string {
  const { lead, trail } = collectiblesHoldingFactParts(...args);
  return [lead, trail].filter(Boolean).join(' · ');
}

const here = dirname(fileURLToPath(import.meta.url));
const globalsCss = readFileSync(join(here, '../../app/globals.css'), 'utf8');
const menuSource = readFileSync(
  join(here, 'collectibles-holding-row-menu.tsx'),
  'utf8'
);

const ticket = {
  kindLabel: 'Ticket',
  tokenId: 'gate:4',
  listedPriceNear: null,
  listingKind: null,
};

describe('collectiblesHoldingFactParts', () => {
  it('puts the seat on the fact line for one copy', () => {
    expect(holdingFact(ticket, 1)).toBe('Ticket · #4');
  });

  it('collapses several editions into a count', () => {
    expect(holdingFact(ticket, 3)).toBe('Ticket · ×3');
  });

  it('keeps the seat beside a list price', () => {
    expect(
      holdingFact(
        { ...ticket, listedPriceNear: '0.1', listingKind: 'fixed' },
        1
      )
    ).toBe('Ticket · #4 · 0.1 NEAR');
  });

  it('keeps the folded count beside a list price', () => {
    expect(
      holdingFact(
        { ...ticket, listedPriceNear: '2', listingKind: 'fixed' },
        2
      )
    ).toBe('Ticket · ×2 · 2 NEAR each');
  });

  it('marks an auction as the reserve', () => {
    expect(
      holdingFact(
        { ...ticket, listedPriceNear: '1', listingKind: 'auction' },
        1
      )
    ).toBe('Ticket · #4 · Reserve · 1 NEAR');
  });

  it('shows the dollar sticker instead of a zero NEAR ask', () => {
    expect(
      holdingFact(
        {
          ...ticket,
          listedPriceNear: '0',
          listedUsdE6: '1000000',
          listingKind: 'fixed',
        },
        1
      )
    ).toBe('Ticket · #4 · $1');
  });

  it('stays quiet when the ask is zero and no sticker arrived', () => {
    expect(
      holdingFact(
        { ...ticket, listedPriceNear: '0', listingKind: 'fixed' },
        1
      )
    ).toBe('Ticket · #4');
  });

  it('omits the seat when the token has no edition seat', () => {
    expect(
      holdingFact(
        { ...ticket, tokenId: 's:post-1', kindLabel: 'Thought' },
        1
      )
    ).toBe('Thought');
  });

  it('says each only when every folded copy is listed at one ask', () => {
    const listedDollar = {
      listingKind: 'fixed' as const,
      listedPriceNear: '0',
      listedUsdE6: '1000000',
    };
    expect(
      holdingFact(ticket, 2, [
        { ...listedDollar },
        { ...listedDollar },
      ])
    ).toBe('Ticket · ×2 · $1 each');
  });

  it('counts the listed copies when only some are on sale', () => {
    expect(
      holdingFact(ticket, 2, [
        {
          listingKind: 'fixed' as const,
          listedPriceNear: '0',
          listedUsdE6: '1000000',
        },
        { listingKind: null },
      ])
    ).toBe('Ticket · ×2 · 1 listed');
  });

  it('counts the listed copies when the asks differ', () => {
    expect(
      holdingFact(ticket, 2, [
        { listingKind: 'fixed' as const, listedPriceNear: '1' },
        { listingKind: 'fixed' as const, listedPriceNear: '2' },
      ])
    ).toBe('Ticket · ×2 · 2 listed');
  });

  it('keeps a quiet folded row when nothing is listed', () => {
    expect(
      holdingFact(ticket, 2, [
        { listingKind: null },
        { listingKind: null },
      ])
    ).toBe('Ticket · ×2');
  });

  it('drops kind from the fact when the party lead already carries it', () => {
    expect(
      holdingFact(
        { ...ticket, listedPriceNear: '0.1', listingKind: 'fixed' },
        1,
        undefined,
        { omitKind: true }
      )
    ).toBe('#4 · 0.1 NEAR');
    expect(
      holdingFact(ticket, 2, undefined, { omitKind: true })
    ).toBe('×2');
  });

  it('keeps collectibles frost on before the header elevates', () => {
    expect(globalsCss).toMatch(
      /\.collectibles-chrome-glass::before \{[\s\S]*?opacity: 1;/
    );
    expect(globalsCss).not.toMatch(
      /\.os-app-screen-header\.is-elevated\s*\)\s*\.collectibles-chrome-glass::before/
    );
    expect(globalsCss).toMatch(
      /\.collectibles-page\[data-jump-clear\]\s+\.collectibles-library-jump \{\s*position: relative;\s*z-index: var\(--os-chrome-rail-z\);/
    );
    expect(globalsCss).not.toContain('data-vault-scrolled');
    expect(globalsCss).toMatch(
      /\.collectibles-chrome-glass::before \{[\s\S]*?height: calc\(\s*var\(--os-screen-chrome-height, var\(--os-app-screen-chrome-height\)\) \+\s*var\(--collectibles-strip-slot, 0px\)/
    );
    expect(globalsCss).not.toContain('data-strip-frost');
  });

  it('keeps the note mark and Listed beside the fact words', () => {
    expect(globalsCss).toMatch(
      /\.collectibles-holding-fact-lead \{\s*flex: 0 1 auto;/
    );
    expect(globalsCss).toMatch(
      /\.held-edition-choose-cluster \.held-edition-choose \{\s*flex: 0 1 auto;/
    );
    expect(menuSource).toContain(
      "copy={lazyListing || listed ? 'Your listing' : 'Your holding'}"
    );
    expect(menuSource).toContain("typeof view?.burnable === 'boolean'");
    expect(menuSource).toContain('fetchCollection(burnableCollectionId)');
  });

  it('centers the trail menu on the date line without moving the date', () => {
    expect(globalsCss).toMatch(
      /\.drops-discovery-top \.drops-discovery-head-trail,\s*\.held-edition-aside \.drops-discovery-head-trail \{\s*align-items: flex-start;/
    );
    expect(globalsCss).toContain(
      'var(--os-identity-name-size, 0.9375rem) * 1.25 -'
    );
    expect(globalsCss).toContain('held-edition-menu');
  });

  it('keeps the row pill a gutter below the date and menu', () => {
    expect(globalsCss).toMatch(
      /\.drops-discovery-body \{[\s\S]*?gap: var\(--os-gutter, 0\.75rem\);/
    );
    expect(globalsCss).toMatch(
      /\.held-edition-aside \{[\s\S]*?gap: var\(--os-gutter, 0\.75rem\);/
    );
  });

  it('sets a party byline under the title like the drop face', () => {
    expect(globalsCss).toMatch(
      /\.drops-discovery-body:has\(\.drops-discovery-lead\),[\s\S]*?gap: 0\.25rem;/
    );
    expect(globalsCss).toContain(
      'padding-top: calc(var(--os-gutter, 0.75rem) - 0.25rem);'
    );
    expect(globalsCss).toMatch(/\.collection-head \{[\s\S]*?gap: 0\.25rem;/);
  });
});
