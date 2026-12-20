import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { dollarStickerLabel } from '@/features/scarces/dollar-price';
import {
  formatScarceBuyNearAsk,
  scarceBuyDisplayDollarLabel,
  scarceBuyPriceLine,
} from '@/features/scarces/scarce-buy-deal';

const here = dirname(fileURLToPath(import.meta.url));
const appSrc = join(here, '../..');
const DUST_NEAR = '0.000000000000000000000001';

function src(rel: string): string {
  return readFileSync(join(appSrc, rel), 'utf8');
}

function priceLine(opts: {
  liveDollarLabel?: string | null;
  lookupSettled: boolean;
  lookupFailed?: boolean;
  knownDollarLabel?: string | null;
  priceNear?: string | null;
}): string {
  const dollars = scarceBuyDisplayDollarLabel({
    liveDollarLabel: opts.liveDollarLabel,
    lookupSettled: opts.lookupSettled,
    lookupFailed: opts.lookupFailed,
    knownDollarLabel: opts.knownDollarLabel,
  });
  if (dollars) return dollars;
  if (opts.lookupSettled && !opts.lookupFailed && !opts.knownDollarLabel) {
    return formatScarceBuyNearAsk(opts.priceNear);
  }
  return scarceBuyPriceLine({ priceNear: opts.priceNear });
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
        priceNear: DUST_NEAR,
      })
    ).toBe('$1');
  });

  it('keeps the known $1 while the lookup is pending', () => {
    expect(
      priceLine({
        lookupSettled: false,
        knownDollarLabel: '$1',
        priceNear: DUST_NEAR,
      })
    ).toBe('$1');
  });

  it('keeps the live sticker first when it loads', () => {
    expect(
      priceLine({
        liveDollarLabel: '$1',
        lookupSettled: true,
        knownDollarLabel: '$2',
        priceNear: DUST_NEAR,
      })
    ).toBe('$1');
  });

  it('keeps the known $1 when the live lookup fails', () => {
    expect(
      priceLine({
        lookupSettled: true,
        lookupFailed: true,
        knownDollarLabel: '$1',
        priceNear: DUST_NEAR,
      })
    ).toBe('$1');
  });

  it('keeps the known $1 after a successful lookup finds no sticker', () => {
    expect(
      priceLine({
        lookupSettled: true,
        lookupFailed: false,
        knownDollarLabel: '$1',
        priceNear: DUST_NEAR,
      })
    ).toBe('$1');
    expect(
      priceLine({
        lookupSettled: true,
        lookupFailed: false,
        knownDollarLabel: '$1',
        priceNear: '1.5',
      })
    ).toBe('$1');
    expect(
      scarceBuyDisplayDollarLabel({
        lookupSettled: true,
        lookupFailed: false,
        knownDollarLabel: '$1',
      })
    ).toBe('$1');
  });

  it('still speaks a never-dollar NEAR ask after a successful lookup finds no sticker', () => {
    expect(
      priceLine({
        lookupSettled: true,
        lookupFailed: false,
        knownDollarLabel: null,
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
    expect(form).toContain('lookupFailed: dollarLookupFailed');
    expect(form).toContain('dollarNearEstimateLabel');
    expect(form).toContain('className="profile-support-hint"');
    expect(form).toContain('className="profile-support-form scarce-buy-form"');
    expect(form).toContain('className="scarce-buy-price">{unitAskLabel}');
    const dealCss = src('features/scarces/scarce-buy-deal.css');
    expect(dealCss).toContain('.scarce-buy-form .scarce-buy-deal-row');
    expect(dealCss).toContain('white-space: nowrap');
    const bid = src('features/scarces/scarce-bid-form.tsx');
    expect(bid).not.toContain('scarce-buy-form');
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
