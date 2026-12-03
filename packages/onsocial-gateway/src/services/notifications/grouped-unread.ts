/**
 * Bell unread is one count per Activity gesture, matching
 * `activityGestureGroupKey` in onsocial-app (type + target + local day).
 * Mentions, replies, and anything without a target stay one row each.
 *
 * `tzOffsetMinutes` is `Date.getTimezoneOffset()` from the viewer so the
 * server day matches the list. Omitted offset groups on UTC.
 */

const GROUP_TYPES = new Set([
  'reaction',
  'repost',
  'standing_new',
  'scarces_received',
]);

const REACTION_AUTHORS = new Set([
  'like',
  'love',
  'laugh',
  'wow',
  'sad',
  'fire',
  'celebrate',
  'thinking',
  'bookmark',
]);

const GROUP_POST_CONTENT_PATH =
  /^([^/]+)\/groups\/([^/]+)\/content\/post\/(.+)$/;
const PERSONAL_POST_CONTENT_PATH = /^([^/]+)\/post\/(.+)$/;
const REACTION_V1_PATH =
  /^[^/]+\/reaction\/([^/]+)\/[^/]+\/((?:groups\/[^/]+\/content\/)?post\/.+)$/;
const REACTION_LEGACY_PATH =
  /^[^/]+\/reaction\/([^/]+)\/((?:groups\/[^/]+\/content\/)?post\/.+)$/;

export interface UnreadGestureRow {
  type: string;
  createdAt: string;
  actor?: string | null;
  context?: Record<string, unknown> | null;
}

export function normalizeTzOffsetMinutes(value: number | undefined): number {
  if (value == null || !Number.isFinite(value)) return 0;
  const truncated = Math.trunc(value);
  if (truncated < -16 * 60 || truncated > 16 * 60) return 0;
  return truncated;
}

/** Local calendar day for `iso`, using the viewer's `getTimezoneOffset()`. */
export function notificationLocalDayKey(
  iso: string,
  tzOffsetMinutes: number
): string {
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return '';
  const shifted = new Date(time - tzOffsetMinutes * 60_000);
  const year = shifted.getUTCFullYear();
  const month = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const day = String(shifted.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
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

function parsePostPath(
  path: string | null
): { author: string; postId: string; groupId?: string } | null {
  if (!path) return null;
  const trimmed = path.trim();
  const group = trimmed.match(GROUP_POST_CONTENT_PATH);
  if (group?.[1] && group[2] && group[3]) {
    return { author: group[1], postId: group[3], groupId: group[2] };
  }
  const personal = trimmed.match(PERSONAL_POST_CONTENT_PATH);
  if (!personal?.[1] || !personal[2]) return null;
  if (REACTION_AUTHORS.has(personal[1])) return null;
  if (personal[1].includes('/')) return null;
  return { author: personal[1], postId: personal[2] };
}

function parseReactionPath(
  path: string | null
): { author: string; postId: string; groupId?: string } | null {
  if (!path) return null;
  const trimmed = path.trim();
  const v1 = trimmed.match(REACTION_V1_PATH);
  if (v1?.[1] && v1[2]) return parsePostPath(`${v1[1]}/${v1[2]}`);
  const legacy = trimmed.match(REACTION_LEGACY_PATH);
  if (legacy?.[1] && legacy[2])
    return parsePostPath(`${legacy[1]}/${legacy[2]}`);
  return null;
}

function gestureTargetKey(row: UnreadGestureRow): string | null {
  if (row.type === 'standing_new') return 'standing';
  if (row.type === 'scarces_received') {
    const actor = row.actor?.trim().toLowerCase();
    return actor || null;
  }
  const context = row.context;
  const ref =
    row.type === 'reaction'
      ? (parsePostPath(textField(context, 'reactionTargetPath')) ??
        parseReactionPath(textField(context, 'path')))
      : (parsePostPath(textField(context, 'path')) ??
        parsePostPath(textField(context, 'parentPath')) ??
        parsePostPath(textField(context, 'refPath')));
  if (!ref) return null;
  return `${ref.author}/${ref.groupId ?? ''}/${ref.postId}`;
}

/**
 * Same gesture, same target, same local day collapses to one.
 * A row the list would not group counts by itself.
 */
export function countGroupedNotificationGestures(
  rows: readonly UnreadGestureRow[],
  tzOffsetMinutes = 0
): number {
  const offset = normalizeTzOffsetMinutes(tzOffsetMinutes);
  const seen = new Set<string>();
  let count = 0;
  for (const row of rows) {
    if (!GROUP_TYPES.has(row.type)) {
      count += 1;
      continue;
    }
    const target = gestureTargetKey(row);
    if (!target) {
      count += 1;
      continue;
    }
    const day = notificationLocalDayKey(row.createdAt, offset);
    const key = `${row.type}:${day}:${target}`;
    if (seen.has(key)) continue;
    seen.add(key);
    count += 1;
  }
  return count;
}
