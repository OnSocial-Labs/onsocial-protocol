import {
  compareHasuraInt,
  hasuraIntegerString,
  hasuraSafeInt,
  indexerTimestampMs,
} from '@onsocial/sdk';
import { normalizeSocialTimestamp } from '@onsocial/ui';

export interface PageDrawerMeta {
  /** Display name for the drawer title line. */
  name: string;
  /** First profile write timestamp (ms or ns — normalized in formatters). */
  joinedAt: string | number | null;
  /** Most recent profile field write (omit when same day as joined). */
  updatedAt: string | number | null;
  /** Human labels for fields in the latest profile write — e.g. Name · Banner. */
  updatedFields: string[];
  postCount: number;
  guildCount: number;
  /** Scarces this account has minted (indexed events). */
  scarceMintCount: number;
  /** Quiet protocol role labels — e.g. Everyone, Guardians, Council. */
  daoRoleLabels: string[];
  tags: string[];
}

export function formatPageDrawerJoinedLabel(
  timestamp?: string | number | null
): string | null {
  const ms = normalizeSocialTimestamp(indexerTimestampMs(timestamp));
  if (!ms) {
    return null;
  }

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    year: 'numeric',
  }).format(new Date(ms));
}

/** Full calendar date for the joined facts sheet. */
export function formatPageDrawerJoinedFullLabel(
  timestamp?: string | number | null
): string | null {
  const ms = normalizeSocialTimestamp(indexerTimestampMs(timestamp));
  if (!ms) {
    return null;
  }

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(ms));
}

/** Calendar date plus clock, for an end that can share a day with another deadline. */
export function formatPageDrawerJoinedDateTimeLabel(
  timestamp?: number | null
): string | null {
  const ms = normalizeSocialTimestamp(timestamp);
  if (!ms) {
    return null;
  }

  return new Intl.DateTimeFormat('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(new Date(ms));
}

export function formatCompactCount(count: number): string {
  const n = Math.floor(count);
  if (!Number.isFinite(n) || n <= 0) {
    return '0';
  }

  return new Intl.NumberFormat('en-US', {
    maximumFractionDigits: Math.abs(n) >= 1000 && Math.abs(n) < 100_000 ? 1 : 0,
    notation: Math.abs(n) >= 1000 ? 'compact' : 'standard',
  }).format(n);
}

/** DAO / protocol roles only — reputation score stays on the face. */
export function formatPageDrawerCredentialsLine(meta: {
  daoRoleLabels: string[];
}): string | null {
  const parts = meta.daoRoleLabels.map((label) => label.trim()).filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : null;
}

export function formatDaoRoleLabel(roleId: string): string {
  const id = roleId.trim().toLowerCase();
  if (id === 'all') return 'Everyone';
  if (id === 'guardians') return 'Guardians';
  if (id === 'council') return 'Council';
  if (id === 'delegated_proposers') return 'Proposers';
  if (!id) return '';
  // Snake / kebab ids → Title Case words (e.g. token_holders → Token Holders).
  if (/[_-]/.test(id)) {
    return id
      .split(/[_-]+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(' ');
  }
  return id.charAt(0).toUpperCase() + id.slice(1);
}

export function sortDaoRoleIds(roleIds: string[]): string[] {
  const order = ['guardians', 'council'];
  return [...new Set(roleIds.map((id) => id.trim()).filter(Boolean))].sort(
    (left, right) => {
      const leftRank = order.indexOf(left.toLowerCase());
      const rightRank = order.indexOf(right.toLowerCase());
      const leftOrder = leftRank === -1 ? Number.MAX_SAFE_INTEGER : leftRank;
      const rightOrder = rightRank === -1 ? Number.MAX_SAFE_INTEGER : rightRank;
      if (leftOrder !== rightOrder) {
        return leftOrder - rightOrder;
      }
      return left.localeCompare(right);
    }
  );
}

const PROFILE_UPDATE_FIELDS = new Set([
  'name',
  'bio',
  'avatar',
  'banner',
  'links',
  'tags',
  'hashtags',
  'tickers',
  'mentions',
]);

const PROFILE_FIELD_LABELS: Record<string, string> = {
  name: 'Name',
  bio: 'Bio',
  avatar: 'Avatar',
  banner: 'Banner',
  links: 'Links',
  tags: 'Tags',
  hashtags: 'Topics',
  tickers: 'Tickers',
  mentions: 'Mentions',
};

export interface ProfileFieldUpdateRow {
  field: string;
  blockHeight: number;
  blockTimestamp: string | number;
  operation?: string;
}

export function profileUpdateFieldLabel(field: string): string {
  const key = field.trim().toLowerCase();
  if (PROFILE_FIELD_LABELS[key]) {
    return PROFILE_FIELD_LABELS[key];
  }
  return key
    .replace(/[_-]+/gu, ' ')
    .replace(/\b\w/gu, (letter) => letter.toUpperCase());
}

/** Fields touched in the latest profile write — Portal-parity, capped. */
export function resolveLatestProfileUpdateFields(
  rows: ProfileFieldUpdateRow[],
  options: { max?: number } = {}
): { updatedAt: string | number | null; fields: string[] } {
  const max = options.max ?? 4;
  const displayRows = rows.filter((row) =>
    PROFILE_UPDATE_FIELDS.has(row.field.trim().toLowerCase())
  );
  if (displayRows.length === 0) {
    return { updatedAt: null, fields: [] };
  }

  const latestBlockHeight = Math.max(
    ...displayRows.map((row) => Number(row.blockHeight) || 0)
  );
  const atHeight = displayRows.filter(
    (row) => Number(row.blockHeight) === latestBlockHeight
  );
  let latestDigits = '0';
  for (const row of atHeight) {
    const digits = hasuraIntegerString(row.blockTimestamp);
    if (compareHasuraInt(digits, latestDigits) > 0) latestDigits = digits;
  }

  const fields = Array.from(
    new Set(
      atHeight
        .filter(
          (row) => hasuraIntegerString(row.blockTimestamp) === latestDigits
        )
        .map((row) => profileUpdateFieldLabel(row.field))
    )
  );

  const shown = fields.slice(0, max);
  const overflow = fields.length - shown.length;
  if (overflow > 0) {
    shown.push(`+${overflow}`);
  }

  const asSafe = hasuraSafeInt(latestDigits);
  return {
    updatedAt:
      latestDigits === '0' ? null : asSafe == null ? latestDigits : asSafe,
    fields: shown,
  };
}

/** Hide Updated when it is the same calendar day as Joined (first write). */
export function shouldShowProfileUpdated(
  joinedAt: string | number | null,
  updatedAt: string | number | null
): boolean {
  const joinedMs = normalizeSocialTimestamp(indexerTimestampMs(joinedAt));
  const updatedMs = normalizeSocialTimestamp(indexerTimestampMs(updatedAt));
  if (!updatedMs) {
    return false;
  }
  if (!joinedMs) {
    return true;
  }
  const joinedDay = new Date(joinedMs).toDateString();
  const updatedDay = new Date(updatedMs).toDateString();
  return joinedDay !== updatedDay;
}

export function formatPageDrawerUpdatedFieldsLine(
  fields: string[]
): string | null {
  const parts = fields.map((field) => field.trim()).filter(Boolean);
  return parts.length > 0 ? parts.join(' · ') : null;
}
