/**
 * Push copy for amounts. Same compact rules as the app
 * (`formatNearCompact` / `formatSocialCompact`). Scarce prices are
 * yoctoNEAR (24). SOCIAL spends are 18-decimal yocto.
 */

const NEAR_DECIMALS = 24;
const SOCIAL_DECIMALS = 18;

function digits(raw: string | null | undefined): string | null {
  const trimmed = raw?.trim() ?? '';
  return /^\d+$/.test(trimmed) ? trimmed : null;
}

function fromSmallest(raw: string, decimals: number): string {
  if (raw === '0') return '0';
  const padded = raw.padStart(decimals + 1, '0');
  const whole = padded.slice(0, padded.length - decimals) || '0';
  const frac = padded.slice(padded.length - decimals).replace(/0+$/, '');
  return frac ? `${whole}.${frac}` : whole;
}

/** yoctoNEAR → compact NEAR, or null when the share rounds away. */
export function nearAmountLabel(raw: string | null | undefined): string | null {
  const yocto = digits(raw);
  if (!yocto) return null;
  const near = Number.parseFloat(fromSmallest(yocto, NEAR_DECIMALS));
  if (!Number.isFinite(near) || near === 0) return null;
  let label: string;
  if (near >= 1_000_000) label = `${(near / 1_000_000).toFixed(2)}M`;
  else if (near >= 10_000) label = `${(near / 1_000).toFixed(2)}K`;
  else if (near >= 1_000) {
    label = near.toLocaleString('en-US', { maximumFractionDigits: 2 });
  } else if (near >= 1) {
    label = near.toLocaleString('en-US', { maximumFractionDigits: 4 });
  } else {
    label = near.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    });
  }
  if (label === '0') return null;
  return `${label} NEAR`;
}

/** SOCIAL yocto → compact SOCIAL, or null when it rounds to zero. */
export function socialAmountLabel(
  raw: string | null | undefined
): string | null {
  const yocto = digits(raw);
  if (!yocto) return null;
  const social = Number.parseFloat(fromSmallest(yocto, SOCIAL_DECIMALS));
  if (!Number.isFinite(social) || social === 0) return null;
  let label: string;
  if (social >= 1_000_000) label = `${(social / 1_000_000).toFixed(1)}M`;
  else if (social >= 10_000) label = `${(social / 1_000).toFixed(1)}K`;
  else if (social >= 1_000) {
    label = social.toLocaleString('en-US', { maximumFractionDigits: 0 });
  } else {
    label = social.toLocaleString('en-US', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }
  if (label === '0') return null;
  return `${label} SOCIAL`;
}

function textField(
  context: Record<string, unknown> | null | undefined,
  key: string
): string | null {
  const value = context?.[key];
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return trimmed || null;
}

function firstField(
  context: Record<string, unknown> | null | undefined,
  keys: readonly string[]
): string | null {
  for (const key of keys) {
    const value = textField(context, key);
    if (value) return value;
  }
  return null;
}

/**
 * What the recipient was credited. `targetAmount` is the indexed split.
 * Rows written before that column fall back to the full `amount`.
 * An explicit zero credit stays zero (no snippet) instead of the full spend.
 */
export function landedSocialLabel(
  context: Record<string, unknown> | null | undefined
): string | null {
  if (context && Object.hasOwn(context, 'targetAmount')) {
    return socialAmountLabel(textField(context, 'targetAmount'));
  }
  return socialAmountLabel(
    firstField(context, ['amount', 'price', 'bidAmount'])
  );
}

/** Scarce sale, offer, and royalty shares are yoctoNEAR. */
export function scarceNearLabel(
  type: string,
  context: Record<string, unknown> | null | undefined
): string | null {
  if (type === 'royalty_paid') {
    return nearAmountLabel(textField(context, 'amount'));
  }
  if (type === 'scarces_sold' || type === 'scarces_offer') {
    return nearAmountLabel(
      firstField(context, ['price', 'bidAmount', 'amount'])
    );
  }
  return null;
}
