/**
 * On-chain collection IDs are globally unique.
 * The readable stem comes from the title, then a short random suffix
 * lets two creators both drop "genesis-prints" without colliding.
 */

const SUFFIX_ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz';

/** Readable stem stays within the 64-character collection ID limit. */
const DROP_ID_STEM_MAX = 32;
const DROP_ID_STEM_MIN = 3;
const DROP_ID_FALLBACK_STEM = 'drop';

/** Cryptographic short suffix — stable for the life of the create form. */
export function randomDropIdSuffix(length = 6): string {
  const bytes = new Uint8Array(length);
  globalThis.crypto.getRandomValues(bytes);
  let out = '';
  for (const byte of bytes) {
    out += SUFFIX_ALPHABET[byte % SUFFIX_ALPHABET.length];
  }
  return out;
}

export function buildCollectionId(slug: string, suffix: string): string {
  return `${slug}-${suffix}`;
}

/** Scarces refuses a create whose ID another drop took first. */
export function isDropIdTakenError(message: string): boolean {
  return /collection id already exists/i.test(message);
}

/** Fold accents and a few letters that do not decompose, then slug. */
export function slugifyDropStem(
  value: string,
  maxLength = DROP_ID_STEM_MAX
): string {
  return value
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .replace(/ß/g, 'ss')
    .replace(/æ/gi, 'ae')
    .replace(/œ/gi, 'oe')
    .replace(/ø/gi, 'o')
    .replace(/ł/gi, 'l')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, maxLength)
    .replace(/-+$/g, '');
}

/**
 * Stem locked to the title.
 * A title that cannot make 3 letters or digits uses `drop`.
 * An empty title stays empty so no ID is built yet.
 */
export function dropIdStemFromTitle(title: string): string {
  if (!title.trim()) return '';
  const stem = slugifyDropStem(title);
  return stem.length >= DROP_ID_STEM_MIN ? stem : DROP_ID_FALLBACK_STEM;
}
