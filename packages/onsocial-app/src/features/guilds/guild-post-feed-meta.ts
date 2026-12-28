import type { OnSocial, PostRow } from '@onsocial/sdk';
import { normalizeAudiences } from '@onsocial/sdk';

type GuildPostFeedMetaTarget = Pick<PostRow, 'channel' | 'kind' | 'audiences'>;

function asTrimmedString(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return trimmed || undefined;
}

/** Parse audiences from indexer rows or in-memory post rows. */
export function parseGuildPostAudiences(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return normalizeAudiences(raw) ?? [];
  }

  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    if (trimmed.includes('|')) {
      return trimmed
        .split('|')
        .map((part) => part.trim())
        .filter(Boolean);
    }
    return normalizeAudiences(trimmed) ?? [];
  }

  return normalizeAudiences(raw) ?? [];
}

/**
 * Feed metadata copied onto guild replies/quotes/reposts so room-filtered
 * feeds include the full thread, not just the root post.
 */
export function inheritedGuildReplyFeedMeta(
  target: GuildPostFeedMetaTarget,
  options: {
    fallbackChannel?: string | null;
    fallbackKind?: string | null;
    fallbackAudiences?: string[];
  } = {}
): Partial<Pick<PostRow, 'channel' | 'kind' | 'audiences'>> {
  const channel =
    asTrimmedString(target.channel) ||
    asTrimmedString(options.fallbackChannel) ||
    undefined;
  if (!channel) return {};

  const meta: Partial<Pick<PostRow, 'channel' | 'kind' | 'audiences'>> = {
    channel,
  };

  const kind =
    asTrimmedString(target.kind) || asTrimmedString(options.fallbackKind);
  if (kind) meta.kind = kind;

  const audiences = parseGuildPostAudiences(target.audiences);
  if (audiences.length > 0) {
    meta.audiences = audiences.join('|');
  } else if (options.fallbackAudiences?.length) {
    meta.audiences = options.fallbackAudiences.join('|');
  }

  return meta;
}

const GROUP_POST_PATH = /^([^/]+)\/groups\/([^/]+)\/content\/post\/(.+)$/;

/** Copy the thread's room and audience onto a guild post that lacks them. */
export function withGuildThreadMeta(
  target: PostRow,
  source: GuildPostFeedMetaTarget | null | undefined
): PostRow {
  if (!source) return target;
  const meta = inheritedGuildReplyFeedMeta(target, {
    fallbackChannel: source.channel,
    fallbackKind: source.kind,
    fallbackAudiences: parseGuildPostAudiences(source.audiences),
  });
  return meta.channel ? { ...target, ...meta } : target;
}

/** Fill a guild reply target's missing room or audience from its parents. */
export async function resolveGuildThreadTarget(
  client: OnSocial,
  target: PostRow
): Promise<PostRow> {
  if (!target.groupId || !target.parentPath?.trim()) return target;
  if (asTrimmedString(target.channel)) return target;
  let path = target.parentPath.trim();
  try {
    for (let hop = 0; hop < 8 && path; hop += 1) {
      const match = GROUP_POST_PATH.exec(path);
      if (!match) break;
      const parent = await client.query.groups.post({
        author: match[1]!,
        groupId: match[2]!,
        postId: match[3]!,
      });
      if (!parent) break;
      if (asTrimmedString(parent.channel)) {
        return withGuildThreadMeta(target, parent);
      }
      path = parent.parentPath?.trim() ?? '';
    }
  } catch {
    // Write with what is known.
  }
  return target;
}
