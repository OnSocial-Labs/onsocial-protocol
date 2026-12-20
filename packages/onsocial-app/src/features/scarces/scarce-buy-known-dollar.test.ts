import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { dollarStickerLabel } from '@/features/scarces/dollar-price';
import {
  scarceBuyDisplayDollarLabel,
  scarceBuyPriceLine,
} from '@/features/scarces/scarce-buy-deal';

const here = dirname(fileURLToPath(import.meta.url));
const appSrc = join(here, '../..');

function src(rel: string): string {
  return readFileSync(join(appSrc, rel), 'utf8');
}

describe('signed-out market buy sheet known dollar price', () => {
  it('speaks the listing dollar sticker when the NEAR ask is blank', () => {
    expect(
      scarceBuyPriceLine({
        priceLabel: dollarStickerLabel('1000000'),
        priceNear: '0',
      })
    ).toBe('$1');
    expect(
      scarceBuyPriceLine({
        priceLabel: dollarStickerLabel('1000000'),
        priceNear: '0.000000000000000000000001',
      })
    ).toBe('$1');
  });

  it('keeps the known dollar price only while the live lookup is pending', () => {
    expect(
      scarceBuyDisplayDollarLabel({
        liveDollarLabel: null,
        lookupSettled: false,
        knownDollarLabel: '$1',
      })
    ).toBe('$1');
    expect(
      scarceBuyDisplayDollarLabel({
        liveDollarLabel: '$1',
        lookupSettled: true,
        knownDollarLabel: '$2',
      })
    ).toBe('$1');
    expect(
      scarceBuyDisplayDollarLabel({
        liveDollarLabel: null,
        lookupSettled: true,
        knownDollarLabel: '$1',
      })
    ).toBeNull();
  });

  it('shows the NEAR checkout ask after a settled lookup finds no sticker', () => {
    expect(
      scarceBuyPriceLine({
        priceLabel: scarceBuyDisplayDollarLabel({
          liveDollarLabel: null,
          lookupSettled: true,
          knownDollarLabel: '$1',
        }),
        priceNear: '0.000000000000000000000001',
      })
    ).toBe('');
    expect(
      scarceBuyPriceLine({
        priceLabel: scarceBuyDisplayDollarLabel({
          liveDollarLabel: null,
          lookupSettled: true,
          knownDollarLabel: '$1',
        }),
        priceNear: '1.5',
      })
    ).toBe('1.5 NEAR');
  });

  it('carries the listing usdE6 onto the buy sheet', () => {
    const listing = src('features/scarces/scarce-buy-sheet.tsx');
    expect(listing).toContain('usdE6?: string');

    const panel = src('features/market/market-page-panel.tsx');
    const nativeBuy = panel.slice(
      panel.indexOf("if (item.kind === 'native' && item.tokenId)"),
      panel.indexOf('if (!item.listingId) return;')
    );
    expect(nativeBuy).toContain('usdE6: item.usdE6');
  });

  it('paints the known dollar price on the existing price line', () => {
    const form = src('features/scarces/scarce-buy-form.tsx');
    expect(form).toContain('dollarStickerLabel(listing?.usdE6)');
    expect(form).toContain('scarceBuyDisplayDollarLabel');
    expect(form).toContain('lookupSettled: dollarLookupSettled');
    expect(form).toContain('priceLabel: knownDollarLabel');
    expect(form).toContain('className="scarce-buy-price">{unitAskLabel}');
    expect(form).toContain(
      "const primaryLabelWithPrice = isConnected ? connectedPrimaryLabel : 'Connect'"
    );
  });

  it('keeps checkout on the live dollar sticker', () => {
    const form = src('features/scarces/scarce-buy-form.tsx');
    expect(form).toContain('if (dollarSticker) {');
    expect(form).toContain('sticker: dollarSticker');
    expect(form).not.toContain('sticker: listing');
    expect(form).toContain(
      'priceLabel: dollarSticker\n          ? formatUsdE6(dollarSticker.usdE6, mintQty)'
    );
  });
});
