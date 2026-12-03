/**
 * Push copy for amounts. Compact rules live in `@onsocial/sdk/amount`.
 * Scarce prices are yoctoNEAR (24). SOCIAL spends are 18-decimal yocto.
 * A value that rounds to zero at the printed precision is omitted.
 */

import { formatNearCompact, formatSocialCompact } from '@onsocial/sdk/amount';

/** yoctoNEAR → compact NEAR, or null when the share rounds away. */
export function nearAmountLabel(raw: string | null | undefined): string | null {
  const label = formatNearCompact(raw);
  return label ? `${label} NEAR` : null;
}

/** SOCIAL yocto → compact SOCIAL, or null when it rounds to zero. */
export function socialAmountLabel(
  raw: string | null | undefined
): string | null {
  const label = formatSocialCompact(raw);
  return label ? `${label} SOCIAL` : null;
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
