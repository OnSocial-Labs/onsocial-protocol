/**
 * Compact NEAR (24) and SOCIAL (18) labels from an integer amount.
 * Rounding is half-up on the decimal digit string. Float conversion
 * turns 1.004999999999999999 into 1.01.
 */

export type TokenYocto = string | number | bigint | null | undefined;

export const NEAR_DECIMALS = 24;
export const SOCIAL_DECIMALS = 18;

interface SignedDigits {
  negative: boolean;
  digits: string;
}

function signedDigits(yocto: TokenYocto): SignedDigits | null {
  if (typeof yocto === 'bigint') {
    const negative = yocto < 0n;
    return { negative, digits: (negative ? -yocto : yocto).toString() };
  }
  if (typeof yocto === 'number') {
    if (!Number.isFinite(yocto)) return null;
    const whole = BigInt(Math.trunc(yocto));
    const negative = whole < 0n;
    return { negative, digits: (negative ? -whole : whole).toString() };
  }
  if (typeof yocto === 'string') {
    const trimmed = yocto.trim().replace(/^\+/, '');
    if (!/^-?\d+$/.test(trimmed)) return null;
    const negative = trimmed.startsWith('-');
    const digits = trimmed.replace(/^-/, '').replace(/^0+(?=\d)/, '');
    return { negative, digits };
  }
  return null;
}

function exactDecimal(
  digits: string,
  decimals: number,
  negative: boolean
): string {
  if (digits === '0') return '0';
  const padded = digits.padStart(decimals + 1, '0');
  const whole = padded.slice(0, padded.length - decimals) || '0';
  const frac = padded.slice(padded.length - decimals).replace(/0+$/, '');
  const body = frac ? `${whole}.${frac}` : whole;
  return negative ? `-${body}` : body;
}

/** Exact SOCIAL decimal. Empty, junk, and non-finite numbers are `0`. */
export function yoctoToSocial(yocto: TokenYocto): string {
  const signed = signedDigits(yocto);
  if (!signed || signed.digits === '0') return '0';
  return exactDecimal(signed.digits, SOCIAL_DECIMALS, signed.negative);
}

/** Exact NEAR decimal. Empty and junk are `0`. */
export function yoctoToNear(yocto: TokenYocto): string {
  const signed = signedDigits(yocto);
  if (!signed || signed.digits === '0') return '0';
  return exactDecimal(signed.digits, NEAR_DECIMALS, signed.negative);
}

function divHalfUp(amount: bigint, divisor: bigint): bigint {
  const quotient = amount / divisor;
  const remainder = amount % divisor;
  if (remainder * 2n >= divisor) return quotient + 1n;
  return quotient;
}

function groupInt(digits: string): string {
  const trimmed = digits.replace(/^0+(?=\d)/, '') || '0';
  return trimmed.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

/**
 * Round `amount` (smallest units) so the decimal point sits
 * `pointFromRight` digits from the right, keeping at most `maxFrac`
 * fraction digits (half-up) and at least `minFrac`.
 */
function formatScaled(
  amount: bigint,
  pointFromRight: number,
  maxFrac: number,
  minFrac: number,
  group: boolean
): string {
  const shift = pointFromRight - maxFrac;
  let rounded: bigint;
  if (shift <= 0) {
    rounded = amount * 10n ** BigInt(-shift);
  } else {
    rounded = divHalfUp(amount, 10n ** BigInt(shift));
  }
  if (maxFrac === 0) {
    const whole = rounded.toString();
    return group ? groupInt(whole) : whole;
  }
  const raw = rounded.toString().padStart(maxFrac + 1, '0');
  const whole = raw.slice(0, raw.length - maxFrac);
  let frac = raw.slice(raw.length - maxFrac);
  while (frac.length > minFrac && frac.endsWith('0')) {
    frac = frac.slice(0, -1);
  }
  const wholeText = group
    ? groupInt(whole)
    : whole.replace(/^0+(?=\d)/, '') || '0';
  return frac ? `${wholeText}.${frac}` : wholeText;
}

function trimBoardZeros(value: string): string {
  return value.replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
}

/**
 * Board column. `K` starts at 1,000 and trailing zeros drop
 * (`12.4M`, `980K`, `220`, `88.5`, `0.08`). Zero stays `0`.
 */
export function formatSocialBoard(yocto: TokenYocto): string {
  const signed = signedDigits(yocto);
  if (!signed) return '0';
  const amount = BigInt(signed.digits);
  if (amount === 0n) return '0';
  const scale = 10n ** BigInt(SOCIAL_DECIMALS);
  let text: string;
  if (amount >= 1_000_000n * scale) {
    text = `${trimBoardZeros(formatScaled(amount, SOCIAL_DECIMALS + 6, 1, 1, false))}M`;
  } else if (amount >= 1_000n * scale) {
    text = `${trimBoardZeros(formatScaled(amount, SOCIAL_DECIMALS + 3, 1, 1, false))}K`;
  } else {
    text = trimBoardZeros(formatScaled(amount, SOCIAL_DECIMALS, 2, 2, false));
  }
  if (text === '0') return '0';
  return signed.negative ? `-${text}` : text;
}

function isZeroPrinted(label: string): boolean {
  const numeric = label.replace(/[MK,]/g, '');
  return /^0(?:\.0+)?$/.test(numeric);
}

type CompactStyle = 'social' | 'near';

function formatCompact(
  yocto: TokenYocto,
  decimals: number,
  style: CompactStyle
): string | null {
  const signed = signedDigits(yocto);
  if (!signed) return null;
  const amount = BigInt(signed.digits);
  if (amount === 0n) return null;

  const scale = 10n ** BigInt(decimals);
  const million = 1_000_000n * scale;
  const tenThousand = 10_000n * scale;
  const thousand = 1_000n * scale;
  const one = scale;

  let text: string;
  if (style === 'social') {
    if (amount >= million) {
      text = `${formatScaled(amount, decimals + 6, 1, 1, false)}M`;
    } else if (amount >= tenThousand) {
      text = `${formatScaled(amount, decimals + 3, 1, 1, false)}K`;
    } else if (amount >= thousand) {
      text = formatScaled(amount, decimals, 0, 0, true);
    } else {
      text = formatScaled(amount, decimals, 2, 2, true);
    }
  } else if (amount >= million) {
    text = `${formatScaled(amount, decimals + 6, 2, 2, false)}M`;
  } else if (amount >= tenThousand) {
    text = `${formatScaled(amount, decimals + 3, 2, 2, false)}K`;
  } else if (amount >= thousand) {
    text = formatScaled(amount, decimals, 2, 0, true);
  } else if (amount >= one) {
    text = formatScaled(amount, decimals, 4, 0, true);
  } else {
    text = formatScaled(amount, decimals, 4, 2, true);
  }

  if (isZeroPrinted(text)) return null;
  return signed.negative ? `-${text}` : text;
}

/**
 * Compact SOCIAL, or null when the amount is missing or rounds to zero
 * at the printed precision (no `0.00` label).
 */
export function formatSocialCompact(yocto: TokenYocto): string | null {
  return formatCompact(yocto, SOCIAL_DECIMALS, 'social');
}

/**
 * Compact NEAR, or null when the amount is missing or rounds to zero
 * at the printed precision.
 */
export function formatNearCompact(yocto: TokenYocto): string | null {
  return formatCompact(yocto, NEAR_DECIMALS, 'near');
}
