/**
 * Quiet facts under the price. The price itself is its own line.
 * Primary mint keeps supply (`25 editions`). A resale keeps one clock
 * (`Listed 2d ago`). Minted stays in the facts sheet.
 */

export function formatScarceBuyPrice(
  priceNear: string | null | undefined
): string {
  if (!priceNear?.trim()) return '';
  const n = Number.parseFloat(priceNear);
  if (!Number.isFinite(n)) return priceNear.trim();
  return `${n.toLocaleString('en-US', { maximumFractionDigits: 4 })} NEAR`;
}

/**
 * NEAR ask for the buy price line after a successful lookup finds no dollar
 * sticker. Amounts under 0.0001 keep the full decimal string so a dust ask
 * does not round to `0 NEAR`. A true zero stays blank.
 */
export function formatScarceBuyNearAsk(
  priceNear: string | null | undefined
): string {
  if (!priceNear?.trim()) return '';
  const raw = priceNear.trim();
  const amount = Number.parseFloat(raw);
  if (!Number.isFinite(amount) || amount <= 0) return '';
  const spoken =
    amount >= 0.0001
      ? amount.toLocaleString('en-US', { maximumFractionDigits: 4 })
      : raw;
  return `${spoken} NEAR`;
}

export function scarceBuySupplyPart(opts: {
  copies?: number | null;
  remaining?: number | null;
  unit: string;
}): string | null {
  const copies = opts.copies;
  if (copies == null || !Number.isFinite(copies) || copies <= 1) return null;
  const remaining = opts.remaining;
  if (remaining != null && Number.isFinite(remaining) && remaining < copies) {
    return `${remaining} of ${copies} left`;
  }
  const unit = opts.unit.trim() || 'editions';
  return `${copies} ${unit}`;
}

/**
 * Price-line dollars. The live sticker wins. The indexed listing or embed
 * sticker paints while that lookup is pending, and again if the lookup
 * fails. A successful lookup with no sticker falls through to the NEAR ask.
 */
export function scarceBuyDisplayDollarLabel(opts: {
  liveDollarLabel?: string | null;
  lookupSettled: boolean;
  lookupFailed?: boolean;
  knownDollarLabel?: string | null;
}): string | null {
  const live = opts.liveDollarLabel?.trim() || '';
  if (live) return live;
  if (opts.lookupSettled && !opts.lookupFailed) return null;
  return opts.knownDollarLabel?.trim() || null;
}

/**
 * Spoken ask for the price line. Dollars win when the sticker is set.
 * A zero NEAR ask stays blank so a dollar sticker can arrive without
 * flashing `0 NEAR`.
 */
export function scarceBuyPriceLine(opts: {
  priceLabel?: string | null;
  priceNear?: string | null;
}): string {
  const dollars = opts.priceLabel?.trim() || '';
  if (dollars) return dollars;
  const near = formatScarceBuyPrice(opts.priceNear);
  if (!near || near === '0 NEAR') return '';
  return near;
}

/**
 * Footer commit label — same currency rule as the price line. A dollar ask
 * never appends a rounded-to-zero NEAR proxy (`Mint · 0 NEAR`).
 */
export function scarceBuyCommitActionLabel(opts: {
  verb: string;
  priceLabel?: string | null;
  priceNear?: string | null;
}): string {
  const price = scarceBuyPriceLine({
    priceLabel: opts.priceLabel,
    priceNear: opts.priceNear,
  });
  return price ? `${opts.verb} · ${price}` : opts.verb;
}

export function scarceBuyDealParts(opts: {
  isPrimaryMint: boolean;
  copies?: number | null;
  remaining?: number | null;
  unit?: string;
  listedLabel?: string | null;
}): string[] {
  if (opts.isPrimaryMint) {
    const supply = scarceBuySupplyPart({
      copies: opts.copies,
      remaining: opts.remaining,
      unit: opts.unit ?? 'editions',
    });
    return supply ? [supply] : [];
  }
  const listed = opts.listedLabel?.trim() || '';
  return listed ? [listed] : [];
}
