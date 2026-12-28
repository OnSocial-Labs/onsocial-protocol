import { postContentPath, type PostRow } from '@onsocial/sdk';
import { accountIdsEqual } from '@/lib/account-match';
import {
  repliedToThreadFocusHref,
  talkedAboutOverlayRoot,
} from '@/lib/discover-moving';
import { formatPostPeekExcerpt, parsePostText } from '@/lib/post-display';
import type { PostRelationContext } from '@/lib/post-relation';
import {
  formatPostRelationTarget,
  isRepostRefType,
  postRelationContext,
} from '@/lib/post-relation';
import { postThreadPath } from '@/lib/post-routes';
import { withoutAnswered, type AnsweredPostRow } from '@/lib/thread-page';

export type LauncherPostPeekDisplay = {
  accountId: string;
  excerpt: string;
  href: string;
  relation: PostRelationContext | null;
  repostAttribution: string | null;
};

export function launcherRepostAttributionLabel(input: {
  reposterAccountId: string;
  reposterDisplayName?: string | null;
  viewerAccountId?: string | null;
  contentAccountId: string;
}): string {
  const reposter = input.reposterAccountId.trim();
  const contentAuthor = input.contentAccountId.trim();
  if (
    input.viewerAccountId &&
    accountIdsEqual(input.viewerAccountId, reposter)
  ) {
    return 'You reposted';
  }
  if (accountIdsEqual(reposter, contentAuthor)) {
    return 'Reposted';
  }
  const name = input.reposterDisplayName?.trim() || reposter;
  return `${name} reposted`;
}

export const formatLauncherRelationTarget = formatPostRelationTarget;

export function launcherRelationLead(input: {
  relation?: PostRelationContext | null;
  repostAttribution?: string | null;
  relationTargetProfileName?: string | null;
}): string | null {
  if (input.repostAttribution) return input.repostAttribution;
  if (!input.relation) return null;
  if (input.relation.kind === 'repost') return input.relation.label;
  const target = formatLauncherRelationTarget(
    input.relation.handle,
    input.relationTargetProfileName
  );
  return `${input.relation.verb} ${target.name || `@${target.handle}`}`;
}

function excerptForPost(
  post: Pick<PostRow, 'value' | 'kind' | 'postId'>,
  safeMode = false
): string {
  return formatPostPeekExcerpt(post.value ?? '', {
    kind: post.kind,
    postId: post.postId,
    safeMode,
  });
}

/**
 * Match feed-thread repost shells: bare reposts render the original author +
 * excerpt with a single `{name} reposted` line — never name twice.
 */
export function resolveLauncherPostPeekDisplay(input: {
  peek: PostRow;
  resolvedByPath: Record<string, PostRow>;
  viewerAccountId?: string | null;
  authorDisplayName?: string | null;
  safeMode?: boolean;
}): LauncherPostPeekDisplay {
  const {
    peek,
    resolvedByPath,
    viewerAccountId,
    authorDisplayName,
    safeMode = false,
  } = input;
  const href = postThreadPath(peek);
  const original =
    peek.refPath && isRepostRefType(peek.refType)
      ? resolvedByPath[peek.refPath]
      : undefined;
  const bareRepostShell =
    isRepostRefType(peek.refType) &&
    Boolean(peek.refPath) &&
    !parsePostText(peek.value).trim();

  if (bareRepostShell && original) {
    return {
      accountId: original.accountId,
      excerpt: excerptForPost(original, safeMode),
      href: postThreadPath(original),
      relation: null,
      repostAttribution: launcherRepostAttributionLabel({
        reposterAccountId: peek.accountId,
        reposterDisplayName: authorDisplayName,
        viewerAccountId,
        contentAccountId: original.accountId,
      }),
    };
  }

  if (bareRepostShell) {
    return {
      accountId: peek.accountId,
      excerpt: excerptForPost(peek, safeMode),
      href,
      relation: null,
      repostAttribution: launcherRepostAttributionLabel({
        reposterAccountId: peek.accountId,
        reposterDisplayName: authorDisplayName,
        viewerAccountId,
        contentAccountId: peek.accountId,
      }),
    };
  }

  const relation = postRelationContext(peek, {
    viewerAccountId,
    authorName: authorDisplayName,
  });

  if (relation?.kind === 'repost') {
    return {
      accountId: peek.accountId,
      excerpt: excerptForPost(peek, safeMode),
      href,
      relation: null,
      repostAttribution: launcherRepostAttributionLabel({
        reposterAccountId: peek.accountId,
        reposterDisplayName: authorDisplayName,
        viewerAccountId,
        contentAccountId: peek.accountId,
      }),
    };
  }

  return {
    accountId: peek.accountId,
    excerpt: excerptForPost(peek, safeMode),
    href,
    relation,
    repostAttribution: null,
  };
}

export type LauncherPostPeekOpen = {
  href: string;
  overlayRoot: PostRow | null;
  seedReplies: PostRow[] | null;
};

/**
 * Open target for launcher peeks: replies land on the parent with `?reply=`
 * (Talked about / feed confirm); roots seed themselves; bare reposts keep the
 * display href (original) when resolved.
 */
export function resolveLauncherPostPeekOpen(input: {
  peek: AnsweredPostRow;
  displayHref: string;
  resolvedOriginal?: PostRow | null;
}): LauncherPostPeekOpen {
  const { displayHref, resolvedOriginal = null } = input;
  const answered = input.peek.answered ?? null;
  const peek = withoutAnswered(input.peek);
  const bareRepost =
    isRepostRefType(peek.refType) &&
    Boolean(peek.refPath) &&
    !parsePostText(peek.value).trim();
  if (bareRepost) {
    return {
      href: displayHref,
      overlayRoot: resolvedOriginal,
      seedReplies: null,
    };
  }

  if (peek.parentPath?.trim() && peek.parentAuthor?.trim()) {
    return {
      href: repliedToThreadFocusHref(peek),
      overlayRoot: answered ?? talkedAboutOverlayRoot(peek),
      seedReplies: [peek],
    };
  }

  return {
    href: displayHref || postThreadPath(peek),
    overlayRoot: peek,
    seedReplies: null,
  };
}

/** Newest row of each conversation, in the given order. */
export function onePerConversation<T extends AnsweredPostRow>(
  rows: readonly T[]
): T[] {
  const known = new Map<string, PostRow>();
  for (const row of rows) {
    if (row.answered) known.set(postContentPath(row.answered), row.answered);
    known.set(postContentPath(row), row);
  }
  const conversation = (row: PostRow): string => {
    let post = row;
    for (let hop = 0; hop < 12; hop += 1) {
      const root = post.rootPath?.trim();
      if (root) return root;
      const up =
        post.parentPath?.trim() ||
        (isRepostRefType(post.refType) ? post.refPath?.trim() : '');
      if (!up) break;
      const next = known.get(up);
      if (!next || next === post) return up;
      post = next;
    }
    return postContentPath(post);
  };
  const seen = new Set<string>();
  return rows.filter((row) => {
    const key = conversation(row);
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
