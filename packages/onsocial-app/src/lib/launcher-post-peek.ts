import type { PostRow } from '@onsocial/sdk';
import { accountIdsEqual } from '@/lib/account-match';
import {
  repliedToThreadFocusHref,
  talkedAboutOverlayRoot,
} from '@/lib/discover-moving';
import {
  formatPostPeekExcerpt,
  parsePostText,
} from '@/lib/post-display';
import type { PostRelationContext } from '@/lib/post-relation';
import {
  formatPostRelationTarget,
  isRepostRefType,
  postRelationContext,
  relationTargetAccountIdFromPost,
} from '@/lib/post-relation';
import { postThreadPath } from '@/lib/post-routes';

export type LauncherPostPeekSource = {
  author: string;
  postId: string;
  value: string;
  blockTimestamp: number;
  href: string;
  refType?: string;
  refPath?: string;
  refAuthor?: string;
  parentPath?: string;
  parentAuthor?: string;
  kind?: string | null;
  groupId?: string | null;
};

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

/** Account id for reply / quote relation targets on launcher peeks. */
export function relationTargetAccountId(
  peek: Pick<
    LauncherPostPeekSource,
    'author' | 'parentPath' | 'parentAuthor'
  >
): string | null {
  return relationTargetAccountIdFromPost({
    accountId: peek.author,
    parentPath: peek.parentPath,
    parentAuthor: peek.parentAuthor,
  });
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
  return `${input.relation.verb} ${target.label}`;
}

function excerptForPost(
  post: Pick<LauncherPostPeekSource, 'value' | 'kind' | 'postId'>,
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
  peek: LauncherPostPeekSource;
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
        reposterAccountId: peek.author,
        reposterDisplayName: authorDisplayName,
        viewerAccountId,
        contentAccountId: original.accountId,
      }),
    };
  }

  if (bareRepostShell) {
    return {
      accountId: peek.author,
      excerpt: excerptForPost(peek, safeMode),
      href: peek.href,
      relation: null,
      repostAttribution: launcherRepostAttributionLabel({
        reposterAccountId: peek.author,
        reposterDisplayName: authorDisplayName,
        viewerAccountId,
        contentAccountId: peek.author,
      }),
    };
  }

  const relation = postRelationContext(
    { ...peek, accountId: peek.author },
    {
      viewerAccountId,
      authorName: authorDisplayName,
    }
  );

  if (relation?.kind === 'repost') {
    return {
      accountId: peek.author,
      excerpt: excerptForPost(peek, safeMode),
      href: peek.href,
      relation: null,
      repostAttribution: launcherRepostAttributionLabel({
        reposterAccountId: peek.author,
        reposterDisplayName: authorDisplayName,
        viewerAccountId,
        contentAccountId: peek.author,
      }),
    };
  }

  return {
    accountId: peek.author,
    excerpt: excerptForPost(peek, safeMode),
    href: peek.href,
    relation,
    repostAttribution: null,
  };
}

/** Peek row → PostRow for place-layer seed / reply land. */
export function launcherPeekAsPostRow(peek: LauncherPostPeekSource): PostRow {
  return {
    accountId: peek.author,
    postId: peek.postId,
    value: peek.value,
    blockHeight: 0,
    blockTimestamp: peek.blockTimestamp,
    groupId: peek.groupId ?? undefined,
    isGroupContent: Boolean(peek.groupId?.trim()),
    kind: peek.kind ?? undefined,
    refType: peek.refType,
    refPath: peek.refPath,
    refAuthor: peek.refAuthor,
    parentPath: peek.parentPath,
    parentAuthor: peek.parentAuthor,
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
  peek: LauncherPostPeekSource;
  displayHref: string;
  resolvedOriginal?: PostRow | null;
}): LauncherPostPeekOpen {
  const { peek, displayHref, resolvedOriginal = null } = input;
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

  const row = launcherPeekAsPostRow(peek);
  const replyLand = Boolean(
    peek.parentPath?.trim() && peek.parentAuthor?.trim()
  );
  if (replyLand) {
    return {
      href: repliedToThreadFocusHref(row),
      overlayRoot: talkedAboutOverlayRoot(row),
      seedReplies: [row],
    };
  }

  return {
    href: displayHref || postThreadPath(row),
    overlayRoot: row,
    seedReplies: null,
  };
}
