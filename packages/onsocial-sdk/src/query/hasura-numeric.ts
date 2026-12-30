/**
 * Hasura `HASURA_GRAPHQL_STRINGIFY_NUMERIC_TYPES` (v2.40) is global.
 * Query results stringify Postgres `bigint`, `numeric`, `decimal`, and
 * `double precision` (`float8`). `integer` / `smallint` / `real` stay JSON
 * numbers. There is no per-column switch in this version.
 *
 * Yocto and other integers above 2^53 stay digit strings. Pass those to
 * `@onsocial/sdk/amount` or `BigInt`. Counts, heights, and ranks that fit
 * in a safe integer become numbers so existing comparisons stay exact.
 * Nanosecond timestamps stay digit strings; use {@link indexerTimestampMs}.
 */

const MAX_SAFE_DIGITS = '9007199254740991';

/** Whole yocto (or other integer) numerics. Never `Number()`. */
const EXACT_INTEGER_KEYS = new Set([
  'totalEarned',
  'totalClaimed',
  'unclaimed',
  'salesVolume',
  'priceNumeric',
  'revenueEarned',
  'amountSpent',
  'totalRewarded',
  'totalAmount',
]);

/** Text columns that store digit strings. Never coerce them to numbers. */
const TEXT_DIGIT_KEYS = new Set([
  'amount',
  'price',
  'oldPrice',
  'newPrice',
  'bidAmount',
  'winningBid',
  'lockedAmount',
  'effectiveBoost',
  'newEffectiveBoost',
  'deposit',
  'infraShare',
  'rewardsShare',
  'totalPool',
  'totalReleased',
  'remainingPool',
  'elapsedNs',
  'marketplaceFee',
  'appPoolAmount',
  'creatorPayment',
  'paymentYocto',
  'totalYocto',
  'salesYocto',
  'royaltiesYocto',
  'refundedAmount',
  'reservePrice',
  'buyNowPrice',
  'highestBid',
  'treasuryAmount',
  'seasonAmount',
  'targetAmount',
  'previousBalance',
  'newBalance',
  'availableBalance',
  'previousPoolBalance',
  'newPoolBalance',
  'bytes',
  'remainingAllowance',
  'maxBytes',
  'usedBytes',
  'quotaBytes',
  'quotaUsed',
  'dailyLimit',
  'poolAvailableBytes',
  'newSharedBytes',
  'newUsedBytes',
  'totalCreditsPurchased',
  'usdE6',
]);

/**
 * Postgres `integer` columns. The flag does not stringify them, so fixtures
 * keep JSON numbers even when the name ends in `Count`.
 */
const INTEGER_KEYS = new Set([
  'bidCount',
  'copies',
  'remaining',
  'mintedCount',
  'quantity',
  'partitionId',
  'level',
  'primarySaleBps',
  'lockedMemberCount',
  'signalSources',
]);

/**
 * Fractional numeric / float8. One `Number` boundary in {@link hasuraFloat}.
 * Includes board scores and token amounts already divided out of yocto
 * (`rewardsEarned`, `scarcesRevenueNear`, paid-support and amplify social).
 */
const FLOAT_KEYS = new Set([
  'amplifyHeat',
  'heat',
  'rawHeat',
  'eventHeat',
  'reputation',
  'socialScore',
  'commitmentScore',
  'qualityScore',
  'consistencyScore',
  'scarcesScore',
  'confidenceScore',
  'discoverScore',
  'avgReactions',
  'evidencePoints',
  'boost',
  'rewardsEarned',
  'scarcesRevenueNear',
  'paidSupportSocial',
  'amplifySocial',
  'amplifyPoints',
  'amountSocial',
  'actionWeight',
  'spenderPoints',
  'spenderSocial',
  'selfMult',
  'weightedStanding',
  'weightedEndorsement',
  'weightedPaidSupport',
  'socialGraphPoints',
  'qualityPostFactor',
]);

const SAFE_INT_EXACT = new Set([
  'rank',
  'standingWith',
  'standingOut',
  'mutualStanding',
  'endorsementsReceived',
  'signalSources',
  'mintedTotal',
  'uniqueHolders',
  'liveListings',
  'dropsTotal',
  'salesCount',
  'itemsCreated',
  'itemsSold',
  'itemsPurchased',
  'collectionsCreated',
  'totalPosts',
  'activeDays',
  'recentActiveDays',
  'uniqueConversations',
  'scarcesCreated',
  'scarcesSold',
  'creditCount',
  'memberCount',
  'fanCount',
  'replyCount',
  'quoteCount',
  'repostCount',
  'reactionCount',
  'amplifyCount',
  'postCount',
  'inboundCount',
  'offerCount',
  'openJobsCount',
  'lockMonths',
  'months',
  'newMonths',
  'sequence',
  'sequenceNumber',
  'memberNonce',
  'permissionNonce',
  'approvalId',
  'lastBlock',
  'quantity',
]);

const SAFE_INT_SUFFIX =
  /(?:Count|Height|Rank|Months|Nonce|Sequence|Days|Posts|Holders|Listings|Fans|Received|Sold|Created|Purchased|Events|Spenders|Peers|Block)$/;

function isTimestampKey(key: string): boolean {
  return (
    /(?:Timestamp|At|AtNs|TimeNs|Ns)$/.test(key) ||
    key === 'since' ||
    key === 'ends' ||
    key === 'startTime' ||
    key === 'endTime' ||
    key === 'unlockAt' ||
    key === 'expiresAt' ||
    key === 'votingPeriod' ||
    key === 'ts'
  );
}

function isSafeIntKey(key: string): boolean {
  return SAFE_INT_EXACT.has(key) || SAFE_INT_SUFFIX.test(key);
}

function fitsSafeInteger(digits: string): boolean {
  const body = digits.startsWith('-') ? digits.slice(1) : digits;
  if (body.length < MAX_SAFE_DIGITS.length) return true;
  if (body.length > MAX_SAFE_DIGITS.length) return false;
  return body <= MAX_SAFE_DIGITS;
}

function canonicalIntegerDigits(trimmed: string): string | null {
  if (!/^-?\d+$/.test(trimmed)) return null;
  const negative = trimmed.startsWith('-');
  const digits = trimmed.replace(/^-/, '').replace(/^0+(?=\d)/, '');
  if (digits === '0') return '0';
  return negative ? `-${digits}` : digits;
}

/**
 * Exact integer digits when the wire value is a digit string or a safe
 * integer. A finite JSON number above 2^53 becomes `BigInt(Math.trunc)`,
 * the same digits `formatSocialBoard` already prints. Null and junk are `0`.
 */
export function hasuraIntegerString(value: unknown): string {
  if (typeof value === 'bigint') return value.toString();
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return '0';
    if (Number.isSafeInteger(value)) return String(value);
    return BigInt(Math.trunc(value)).toString();
  }
  if (typeof value !== 'string') return '0';
  const trimmed = value.trim().replace(/^\+/, '');
  const digits = canonicalIntegerDigits(trimmed);
  if (digits != null) return digits;
  if (/^-?\d+(\.\d+)?e[+-]?\d+$/i.test(trimmed)) {
    const n = Number(trimmed);
    if (!Number.isFinite(n)) return '0';
    return BigInt(Math.trunc(n)).toString();
  }
  return '0';
}

/** Count, height, or rank. Null when the integer does not fit in a JS number. */
export function hasuraSafeInt(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) ? value : null;
  }
  if (typeof value === 'bigint') {
    const digits = value.toString();
    return fitsSafeInteger(digits) ? Number(digits) : null;
  }
  if (typeof value !== 'string') return null;
  const digits = canonicalIntegerDigits(value.trim().replace(/^\+/, ''));
  if (digits == null || !fitsSafeInteger(digits)) return null;
  return Number(digits);
}

/**
 * Fractional numeric / float8. Flag off sends a JSON number; flag on sends
 * a decimal string. Both become one finite number, or `0` for junk.
 */
export function hasuraFloat(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string' && value.trim() !== '') {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

/**
 * Indexer clock without `Number()` on a nanosecond digit string.
 * Unsafe JSON numbers become that float's integer digits first.
 */
export function hasuraTimestamp(value: unknown): string | number {
  if (typeof value === 'bigint') return value > 0n ? value.toString() : 0;
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || value <= 0) return 0;
    if (Number.isSafeInteger(value)) return value;
    return BigInt(Math.trunc(value)).toString();
  }
  if (typeof value === 'string') {
    const digits = canonicalIntegerDigits(value.trim());
    if (digits == null || digits === '0' || digits.startsWith('-')) return 0;
    return digits;
  }
  return 0;
}

/**
 * Digits when the value is a bigint, an integer number, a digit string,
 * or an exponent string that lands on an integer. Fractions are null.
 */
function integerDigitsForCompare(value: unknown): string | null {
  if (typeof value === 'bigint')
    return canonicalIntegerDigits(value.toString());
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || !Number.isInteger(value)) return null;
    if (Number.isSafeInteger(value)) return String(value);
    return BigInt(Math.trunc(value)).toString();
  }
  if (typeof value !== 'string') return null;
  const trimmed = value.trim().replace(/^\+/, '');
  const digits = canonicalIntegerDigits(trimmed);
  if (digits != null) return digits;
  if (!/^-?\d+(\.\d+)?e[+-]?\d+$/i.test(trimmed)) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || !Number.isInteger(n)) return null;
  if (Number.isSafeInteger(n)) return String(n);
  return BigInt(Math.trunc(n)).toString();
}

/**
 * Order two indexer integers. Whole numbers compare with BigInt so a
 * wide timestamp is not rounded. Fractions use Number. A non-finite
 * value compares equal.
 */
export function compareHasuraInt(
  left: string | number | bigint | null | undefined,
  right: string | number | bigint | null | undefined
): number {
  const l = integerDigitsForCompare(left);
  const r = integerDigitsForCompare(right);
  if (l != null && r != null) {
    const a = BigInt(l);
    const b = BigInt(r);
    if (a < b) return -1;
    if (a > b) return 1;
    return 0;
  }
  const ln = typeof left === 'number' ? left : Number(left);
  const rn = typeof right === 'number' ? right : Number(right);
  if (Number.isFinite(ln) && Number.isFinite(rn)) {
    if (ln < rn) return -1;
    if (ln > rn) return 1;
    return 0;
  }
  return 0;
}

/**
 * Indexer clock to epoch milliseconds. Nanosecond strings divide with
 * BigInt so the millisecond is exact.
 */
export function indexerTimestampMs(
  value: string | number | null | undefined
): number {
  if (value == null || value === '') return 0;
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (!/^\d+$/.test(trimmed)) {
      const parsed = Number(trimmed);
      return scaleTimestamp(parsed);
    }
    try {
      const bi = BigInt(trimmed);
      if (bi <= 0n) return 0;
      const ms =
        bi > 100_000_000_000_000_000n
          ? bi / 1_000_000n
          : bi > 100_000_000_000_000n
            ? bi / 1_000n
            : bi > 100_000_000_000n
              ? bi
              : bi * 1000n;
      const n = Number(ms);
      return Number.isSafeInteger(n) ? n : 0;
    } catch {
      return 0;
    }
  }
  if (typeof value === 'number' && !Number.isSafeInteger(value)) {
    if (!Number.isFinite(value)) return 0;
    return indexerTimestampMs(BigInt(Math.trunc(value)).toString());
  }
  return scaleTimestamp(value);
}

function scaleTimestamp(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (value > 1e17) return Math.floor(value / 1e6);
  if (value > 1e14) return Math.floor(value / 1e3);
  if (value > 1e11) return Math.floor(value);
  return Math.floor(value * 1000);
}

function coerceLeaf(key: string, value: unknown): unknown {
  if (FLOAT_KEYS.has(key)) {
    if (value == null || value === '') return value;
    return hasuraFloat(value);
  }

  if (EXACT_INTEGER_KEYS.has(key)) {
    if (value == null || value === '') return value;
    return hasuraIntegerString(value);
  }

  if (TEXT_DIGIT_KEYS.has(key)) {
    if (typeof value === 'number' || typeof value === 'bigint') {
      return hasuraIntegerString(value);
    }
    return value;
  }

  if (isTimestampKey(key)) {
    if (
      typeof value === 'number' &&
      Number.isFinite(value) &&
      !Number.isSafeInteger(value)
    ) {
      return hasuraTimestamp(value);
    }
    return value;
  }

  if (isSafeIntKey(key)) {
    const n = hasuraSafeInt(value);
    return n == null ? value : n;
  }

  return value;
}

/** Normalize one Hasura JSON value. Idempotent. */
export function coerceHasuraResponse<T>(value: T): T {
  return coerceNode(value, '') as T;
}

function coerceNode(value: unknown, key: string): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => coerceNode(item, key));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [childKey, child] of Object.entries(
      value as Record<string, unknown>
    )) {
      out[childKey] = coerceNode(child, childKey);
    }
    return out;
  }
  if (!key) return value;
  return coerceLeaf(key, value);
}

/**
 * Shape a fixture the way Hasura does with stringify on: bigint, numeric,
 * decimal, and float8 leaves become strings. Integer columns stay numbers.
 */
export function stringifyHasuraScalars<T>(value: T): T {
  return stringifyNode(value, '') as T;
}

function stringifyNode(value: unknown, key: string): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stringifyNode(item, key));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [childKey, child] of Object.entries(
      value as Record<string, unknown>
    )) {
      out[childKey] = stringifyNode(child, childKey);
    }
    return out;
  }
  if (
    !key ||
    INTEGER_KEYS.has(key) ||
    typeof value !== 'number' ||
    !Number.isFinite(value)
  ) {
    return value;
  }
  const stringified =
    FLOAT_KEYS.has(key) ||
    EXACT_INTEGER_KEYS.has(key) ||
    isTimestampKey(key) ||
    isSafeIntKey(key);
  if (!stringified) return value;
  if (Number.isSafeInteger(value)) return String(value);
  return String(value);
}
