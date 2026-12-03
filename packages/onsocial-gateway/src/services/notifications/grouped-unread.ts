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
  'boost_post',
  'signal_profile',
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
  const context = row.context;
  if (row.type === 'standing_new') return 'standing';
  if (row.type === 'signal_profile') return 'profile';
  if (row.type === 'boost_post') {
    const ref =
      parsePostPath(textField(context, 'path')) ??
      parsePostPath(textField(context, 'targetId'));
    if (!ref) return null;
    return `${ref.author}/${ref.groupId ?? ''}/${ref.postId}`;
  }
  if (row.type === 'scarces_received') {
    const actor = row.actor?.trim().toLowerCase();
    return actor || null;
  }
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

const GROUP_TYPE_LIST = [...GROUP_TYPES];

const POST_GROUP_SRC = String.raw`^([^/]+)/groups/([^/]+)/content/post/(.+)$`;
const POST_PERSONAL_SRC = String.raw`^([^/]+)/post/(.+)$`;
const REACTION_V1_SRC = String.raw`^[^/]+/reaction/([^/]+)/[^/]+/((?:groups/[^/]+/content/)?post/.+)$`;
const REACTION_LEGACY_SRC = String.raw`^[^/]+/reaction/([^/]+)/((?:groups/[^/]+/content/)?post/.+)$`;

function sqlQuote(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

/** Scalar subquery: personal or guild post path → `author/group/post`. */
function sqlPostTarget(expr: string): string {
  const authors = [...REACTION_AUTHORS].map(sqlQuote).join(', ');
  return `(
    SELECT CASE
      WHEN paths.m_group IS NOT NULL THEN
        paths.m_group[1] || '/' || paths.m_group[2] || '/' || paths.m_group[3]
      WHEN paths.m_personal IS NOT NULL
        AND paths.m_personal[1] <> ALL (ARRAY[${authors}]::text[])
      THEN paths.m_personal[1] || '//' || paths.m_personal[2]
      ELSE NULL
    END
    FROM (
      SELECT
        regexp_match(btrim(${expr}), ${sqlQuote(POST_GROUP_SRC)}) AS m_group,
        regexp_match(btrim(${expr}), ${sqlQuote(POST_PERSONAL_SRC)}) AS m_personal
    ) paths
  )`;
}

function sqlReactionTarget(expr: string): string {
  return `(
    SELECT CASE
      WHEN rx.v1 IS NOT NULL THEN ${sqlPostTarget(`rx.v1[1] || '/' || rx.v1[2]`)}
      WHEN rx.legacy IS NOT NULL THEN ${sqlPostTarget(`rx.legacy[1] || '/' || rx.legacy[2]`)}
      ELSE NULL
    END
    FROM (
      SELECT
        regexp_match(btrim(${expr}), ${sqlQuote(REACTION_V1_SRC)}) AS v1,
        regexp_match(btrim(${expr}), ${sqlQuote(REACTION_LEGACY_SRC)}) AS legacy
    ) rx
  )`;
}

export interface GroupedUnreadQuery {
  text: string;
  values: unknown[];
}

/**
 * One aggregate. Grouped kinds collapse on type + target + local day.
 * `scarces_received` is keyed by the sender. Other rows count once each.
 * `$7` is `Date.getTimezoneOffset()` minutes.
 */
export function groupedUnreadCountQuery(params: {
  owner: string;
  app: string;
  recipient: string;
  tzOffsetMinutes: number;
  eventType?: string;
  includeTypes: readonly string[];
  excludeTypes: readonly string[];
}): GroupedUnreadQuery {
  const types = GROUP_TYPE_LIST.map(sqlQuote).join(', ');
  const text = `
    SELECT COUNT(*)::int AS unread
    FROM (
      SELECT DISTINCT
        CASE
          WHEN src.notification_type = ANY (ARRAY[${types}]::text[])
            AND src.target IS NOT NULL
          THEN src.notification_type || ':' || src.day_key || ':' || src.target
          ELSE src.id::text
        END AS gesture
      FROM (
        SELECT
          id,
          notification_type,
          to_char(
            (created_at AT TIME ZONE 'UTC')
              - make_interval(mins => $7::int),
            'YYYY-MM-DD'
          ) AS day_key,
          CASE
            WHEN notification_type = 'standing_new' THEN 'standing'
            WHEN notification_type = 'signal_profile' THEN 'profile'
            WHEN notification_type = 'boost_post' THEN COALESCE(
              ${sqlPostTarget(`context->>'path'`)},
              ${sqlPostTarget(`context->>'targetId'`)}
            )
            WHEN notification_type = 'scarces_received'
              THEN NULLIF(lower(btrim(actor)), '')
            WHEN notification_type = 'reaction' THEN COALESCE(
              ${sqlPostTarget(`context->>'reactionTargetPath'`)},
              ${sqlReactionTarget(`context->>'path'`)}
            )
            WHEN notification_type = 'repost' THEN COALESCE(
              ${sqlPostTarget(`context->>'path'`)},
              ${sqlPostTarget(`context->>'parentPath'`)},
              ${sqlPostTarget(`context->>'refPath'`)}
            )
            ELSE NULL
          END AS target
        FROM notifications
        WHERE owner_account_id = $1
          AND app_id = $2
          AND recipient = $3
          AND read = false
          AND ($4::text IS NULL OR context->>'eventType' = $4)
          AND (
            cardinality($5::text[]) = 0
            OR notification_type = ANY($5::text[])
          )
          AND (
            cardinality($6::text[]) = 0
            OR NOT (notification_type = ANY($6::text[]))
          )
      ) src
    ) gestures
  `;
  return {
    text,
    values: [
      params.owner,
      params.app,
      params.recipient,
      params.eventType ?? null,
      params.includeTypes,
      params.excludeTypes,
      normalizeTzOffsetMinutes(params.tzOffsetMinutes),
    ],
  };
}
