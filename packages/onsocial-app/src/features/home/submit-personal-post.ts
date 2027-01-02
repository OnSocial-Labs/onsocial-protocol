import { postContentPath, type OnSocial, type PostRow } from '@onsocial/sdk';
import { collectRelayTxHashes } from '@/features/guilds/guilds-data';
import {
  inheritedGuildReplyFeedMeta,
  resolveGuildThreadTarget,
} from '@/features/guilds/guild-post-feed-meta';
import type {
  ComposerDropDraft,
  ComposerMode,
  ComposerSubmit,
} from '@/features/guilds/guild-composer-sheet';
import { assertCanReplyToGuildPost } from '@/features/home/assert-can-reply-to-guild-post';
import {
  isGroupDeletablePost,
  isPersonalDeletablePost,
} from '@/features/home/personal-post-delete';
import { isArticlePost } from '@/lib/article-post-payload';
import { verifyPersonalPostScarceClear } from '@/features/home/personal-post-delete-verify';
import { accountIdsEqual } from '@/lib/account-match';
import { postMetaFromText } from '@/features/home/post-mentions';
import { rememberPostTxHash } from '@/lib/post-tx-hash';
import { placesMetaFromComposer } from '@/lib/post-place';
import {
  commerceEmbedFromDraft,
  dropPostKind,
  resolvedDropPostText,
} from '@/features/scarces/drop-post-payload';
import {
  resolveComposerArticle,
  type ArticleComposeInput,
} from '@/lib/article-post-payload';
import { postOnsocialX } from '@/features/home/post-link-preview-flag';
import {
  applyMediaKindOverride,
  buildOptimisticMediaEntries,
  mediaKindFromFile,
} from '@/lib/post-media';
import {
  normalizeComposerContentLabels,
  type PostContentLabels,
} from '@/lib/post-content-labels';
import {
  txToastConfirming,
  txToastError,
  txToastSuccess,
} from '@/lib/transaction-toast-copy';
import { splitComposerThread } from '@/lib/composer-thread';
import { isWalletUserCancellation } from '@/lib/wallet-errors';
import {
  composeFailureCopy,
  watchThreadFailures,
  withComposeFailures,
  type DescribeTxFailure,
} from '@/lib/compose-failure';
import {
  allocateThreadPostIds,
  buildPersonalThreadSetEntries,
  planComposerThreadChunks,
  threadSetEntriesFitEventBudget,
} from '@/lib/composer-thread-batch';

export interface PersonalPostSubmitResult {
  confirmed: boolean;
  optimisticPost: PostRow | null;
  /** Root plus landed self-replies, oldest first. Partial flushes include what posted. */
  optimisticPosts?: PostRow[];
  postedCount?: number;
  totalCount?: number;
  txHashes?: string[];
}

export function optimisticPostsFromResult(
  result: Pick<PersonalPostSubmitResult, 'optimisticPost' | 'optimisticPosts'>
): PostRow[] {
  if (result.optimisticPosts?.length) return result.optimisticPosts;
  return result.optimisticPost ? [result.optimisticPost] : [];
}

type TrackTransaction = (input: {
  txHashes: string[];
  submittedMessage: string;
  successMessage: string;
  failureMessage: string;
  actionHref?: string | null;
  actionLabel?: string | null;
  silent?: boolean;
  silentSuccess?: boolean;
  explorer?: boolean;
  toastKind?: 'success' | 'error';
  explorerHash?: string | null;
  describeFailure?: DescribeTxFailure;
}) => Promise<boolean>;

function toastCopy(mode: ComposerMode) {
  if (mode === 'quote') {
    return {
      submittedMessage: txToastConfirming.quoting,
      successMessage: txToastSuccess.quotePublished,
      failureMessage: txToastError.quoteFailed,
    };
  }
  if (mode === 'reply') {
    return {
      submittedMessage: txToastConfirming.replying,
      successMessage: txToastSuccess.replyPublished,
      failureMessage: txToastError.replyFailed,
    };
  }
  return {
    submittedMessage: txToastConfirming.posting,
    successMessage: txToastSuccess.postPublished,
    failureMessage: txToastError.postFailed,
  };
}

function buildOptimisticPost(args: {
  accountId: string;
  newPostId: string;
  text: string;
  mode: ComposerMode;
  target: PostRow | null;
  pollEmbed: {
    kind: 'poll';
    question: string;
    options: string[];
    closesAt?: number;
  } | null;
  drop: ComposerDropDraft | null;
  article?: ArticleComposeInput | null;
  files?: File[];
  places?: string[];
  contentLabels?: PostContentLabels;
  hideLinkPreview?: boolean;
}): PostRow {
  const {
    accountId,
    newPostId,
    text,
    mode,
    target,
    pollEmbed,
    drop,
    article,
    files,
    places,
    contentLabels,
    hideLinkPreview,
  } = args;
  const media = files?.length ? buildOptimisticMediaEntries(files) : undefined;
  const commerceEmbed = drop ? commerceEmbedFromDraft(drop) : null;
  const dropKind = dropPostKind(drop);
  const postX = postOnsocialX({ drop, article, hideLinkPreview });
  const mediaKind =
    !pollEmbed && !drop && !article && files?.length
      ? mediaKindFromFile(files[0]!)
      : undefined;
  const base: PostRow = {
    accountId,
    postId: newPostId,
    value: JSON.stringify({
      v: 1,
      text,
      ...postMetaFromText(text),
      ...placesMetaFromComposer(places),
      ...(pollEmbed
        ? { embeds: [pollEmbed] }
        : commerceEmbed
          ? { embeds: [commerceEmbed] }
          : {}),
      ...(postX
        ? { x: postX, ...(article ? { contentType: 'md' } : {}) }
        : {}),
      ...(media ? { media } : {}),
      ...contentLabels,
    }),
    blockHeight: 0,
    blockTimestamp: Date.now(),
  };

  if (mode === 'post' || !target) {
    return {
      ...base,
      isGroupContent: false,
      ...(pollEmbed
        ? { kind: 'poll' }
        : dropKind
          ? { kind: dropKind }
          : article
            ? { kind: 'longform' }
            : mediaKind
              ? { kind: mediaKind }
              : {}),
    };
  }

  const feedMeta = applyMediaKindOverride(
    target.groupId
      ? inheritedGuildReplyFeedMeta(target)
      : {
          ...(target.channel ? { channel: target.channel } : {}),
          ...(target.kind ? { kind: target.kind } : {}),
        },
    files ?? []
  );

  if (mode === 'quote') {
    return {
      ...base,
      ...(target.groupId
        ? { groupId: target.groupId, isGroupContent: true }
        : { isGroupContent: false }),
      refAuthor: target.accountId,
      refPath: postContentPath(target),
      refType: 'post',
      ...feedMeta,
    };
  }

  return {
    ...base,
    ...(target.groupId
      ? { groupId: target.groupId, isGroupContent: true }
      : { isGroupContent: false }),
    parentAuthor: target.accountId,
    parentPath: postContentPath(target),
    parentType: 'post',
    ...feedMeta,
  };
}

async function submitPersonalThreadBatch(args: {
  client: OnSocial;
  accountId: string;
  beats: ComposerSubmit[];
  trackTransaction: TrackTransaction;
  parent?: PostRow | null;
  silent?: boolean;
  onCaught?: (cause: unknown) => void;
}): Promise<PersonalPostSubmitResult | null> {
  const { client, accountId, beats, trackTransaction, parent } = args;
  const now = Date.now();
  const ids = allocateThreadPostIds(beats.length, now);
  const { entries, models } = buildPersonalThreadSetEntries({
    accountId,
    beats,
    ids,
    now,
    parentId: parent?.postId,
  });
  if (!threadSetEntriesFitEventBudget(entries)) return null;

  let response: unknown;
  try {
    response = await client.social.set(entries, { wait: true });
  } catch (cause) {
    args.onCaught?.(cause);
    if (!args.silent && !isWalletUserCancellation(cause)) {
      const failure = composeFailureCopy(cause, txToastError.postFailed);
      await trackTransaction({
        txHashes: [],
        submittedMessage: txToastConfirming.posting,
        successMessage: failure,
        failureMessage: failure,
        toastKind: 'error',
      });
    }
    return {
      confirmed: false,
      optimisticPost: null,
      postedCount: 0,
      totalCount: beats.length,
    };
  }

  const txHashes = collectRelayTxHashes(response);
  const landed: PostRow[] = [];
  for (let index = 0; index < models.length; index += 1) {
    const model = models[index]!;
    const target = index === 0 ? (parent ?? null) : landed[index - 1]!;
    landed.push(
      buildOptimisticPost({
        accountId,
        newPostId: ids[index]!,
        text: model.bodyText,
        mode: target ? 'reply' : 'post',
        target,
        pollEmbed: model.pollEmbed,
        drop: model.drop,
        article: model.article,
        places: model.places,
        contentLabels: model.contentLabels,
        hideLinkPreview: model.hideLinkPreview,
      })
    );
  }
  const first = landed[0] ?? null;
  const confirmed = await trackTransaction({
    txHashes,
    submittedMessage: txToastConfirming.posting,
    successMessage: txToastSuccess.threadPublished,
    failureMessage: txToastError.postFailed,
    explorer: false,
    ...(args.silent ? { silent: true } : {}),
  });
  if (!confirmed) {
    return {
      confirmed: false,
      optimisticPost: null,
      postedCount: 0,
      totalCount: beats.length,
      txHashes,
    };
  }
  return {
    confirmed: true,
    optimisticPost: first,
    optimisticPosts: landed,
    postedCount: beats.length,
    totalCount: beats.length,
    txHashes,
  };
}

async function submitPersonalThread(args: {
  client: OnSocial;
  accountId: string;
  beats: ComposerSubmit[];
  trackTransaction: TrackTransaction;
}): Promise<PersonalPostSubmitResult> {
  const { client, accountId, beats, trackTransaction } = args;
  const chunks = planComposerThreadChunks(beats);
  if (
    chunks.length === 1 &&
    chunks[0]!.beats.length === beats.length &&
    beats.length >= 2
  ) {
    const batched = await submitPersonalThreadBatch({
      client,
      accountId,
      beats,
      trackTransaction,
    });
    if (batched) return batched;
  }

  const total = beats.length;
  let posted = 0;
  let parent: PostRow | null = null;
  let first: PostRow | null = null;
  const landed: PostRow[] = [];
  let lastHashes: string[] = [];
  const steps = watchThreadFailures(trackTransaction, txToastError.postFailed);

  const failPartial = async (): Promise<PersonalPostSubmitResult> => {
    const reason = steps.reason();
    const failure =
      posted === 0
        ? reason
        : reason === txToastError.composeUnconfirmed
          ? `${txToastError.threadPartial(posted, total)} ${reason}`
          : txToastError.threadPartial(posted, total);
    if (failure) {
      await trackTransaction({
        txHashes: [],
        explorerHash: lastHashes.at(-1) ?? null,
        submittedMessage: txToastConfirming.posting,
        successMessage: failure,
        failureMessage: failure,
        toastKind: 'error',
      });
    }
    return {
      confirmed: false,
      optimisticPost: first,
      optimisticPosts: landed,
      postedCount: posted,
      totalCount: total,
      txHashes: lastHashes,
    };
  };

  for (const chunk of chunks) {
    if (chunk.beats.length >= 2) {
      const batched = await submitPersonalThreadBatch({
        client,
        accountId,
        beats: chunk.beats,
        trackTransaction: steps.track,
        parent,
        silent: true,
        onCaught: steps.caught,
      });
      if (batched?.confirmed && batched.optimisticPosts?.length) {
        posted += batched.postedCount ?? batched.optimisticPosts.length;
        lastHashes = batched.txHashes?.length ? batched.txHashes : lastHashes;
        if (!first) first = batched.optimisticPost;
        landed.push(...batched.optimisticPosts);
        parent = landed[landed.length - 1] ?? parent;
        continue;
      }
      if (batched && !batched.confirmed) {
        return failPartial();
      }
    }
    for (const beat of chunk.beats) {
      const result = await submitPersonalPost({
        client,
        accountId,
        mode: parent ? 'reply' : 'post',
        target: parent,
        payload: beat,
        trackTransaction: steps.track,
        silent: true,
      }).catch((cause: unknown): PersonalPostSubmitResult => {
        steps.caught(cause);
        return { confirmed: false, optimisticPost: null };
      });
      if (!result.confirmed || !result.optimisticPost) {
        return failPartial();
      }
      posted += 1;
      lastHashes = result.txHashes?.length ? result.txHashes : lastHashes;
      if (!first) first = result.optimisticPost;
      landed.push(result.optimisticPost);
      parent = result.optimisticPost;
    }
  }

  await trackTransaction({
    txHashes: [],
    explorerHash: lastHashes.at(-1) ?? null,
    submittedMessage: txToastConfirming.posting,
    successMessage: txToastSuccess.threadPublished,
    failureMessage: txToastError.postFailed,
    toastKind: 'success',
    explorer: false,
  });

  return {
    confirmed: true,
    optimisticPost: first,
    optimisticPosts: landed,
    postedCount: posted,
    totalCount: total,
    txHashes: lastHashes,
  };
}

/**
 * Create / reply / quote outside the guild composer panels.
 * Replies and quotes to group posts stay on the group write path.
 */
export async function submitPersonalPost(args: {
  client: OnSocial;
  accountId: string;
  mode: ComposerMode;
  target: PostRow | null;
  payload: ComposerSubmit;
  trackTransaction: TrackTransaction;
  silent?: boolean;
  /** The post as it will paint, before the chain answers. */
  onSending?: (post: PostRow) => void;
}): Promise<PersonalPostSubmitResult> {
  const { client, accountId, mode, payload } = args;
  const trackTransaction = withComposeFailures(args.trackTransaction);
  const target =
    args.target?.groupId && mode !== 'post'
      ? await resolveGuildThreadTarget(client, args.target)
      : args.target;
  const threadBeats =
    mode === 'post' && !args.silent ? splitComposerThread(payload) : null;
  if (threadBeats && threadBeats.length > 1) {
    return submitPersonalThread({
      client,
      accountId,
      beats: threadBeats,
      trackTransaction,
    });
  }
  const text = payload.text.trim();
  const files = payload.files ?? [];
  const drop = payload.drop?.collectionId?.trim() ? payload.drop : null;
  const article = resolveComposerArticle(
    payload.article,
    Boolean(drop) || Boolean(payload.poll)
  );
  if (!text && !files.length && !drop && !article) {
    return { confirmed: false, optimisticPost: null };
  }
  if (mode !== 'post' && !target) {
    return { confirmed: false, optimisticPost: null };
  }

  const pollEmbed =
    payload.poll && !drop
      ? {
          kind: 'poll' as const,
          question: text,
          options: payload.poll.options,
          ...(payload.poll.durationMs != null
            ? { closesAt: Date.now() + payload.poll.durationMs }
            : {}),
        }
      : null;

  const commerceEmbed = drop ? commerceEmbedFromDraft(drop) : null;
  const dropKind = dropPostKind(drop);
  const postX = postOnsocialX({
    drop,
    article,
    hideLinkPreview: payload.hideLinkPreview,
  });
  const bodyText = resolvedDropPostText(text, drop);
  const contentLabels = normalizeComposerContentLabels(payload);

  const newPostId = Date.now().toString();
  const filePayload = files.length ? { files } : {};
  const tags = {
    ...postMetaFromText(bodyText),
    ...placesMetaFromComposer(payload.places),
  };
  const embedFields = {
    ...(pollEmbed
      ? { embeds: [pollEmbed] }
      : commerceEmbed
        ? { embeds: [commerceEmbed] }
        : {}),
    ...(postX
      ? { x: postX, ...(article ? { contentType: 'md' as const } : {}) }
      : {}),
    ...(dropKind
      ? { kind: dropKind }
      : article
        ? { kind: 'longform' as const }
        : pollEmbed
          ? { kind: 'poll' as const }
          : {}),
  };
  let response: unknown;
  const optimistic = () =>
    buildOptimisticPost({
      accountId,
      newPostId,
      text: bodyText,
      mode,
      target,
      pollEmbed,
      drop,
      article,
      files: files.length ? files : undefined,
      places: payload.places,
      contentLabels,
      hideLinkPreview: payload.hideLinkPreview,
    });
  const sending = args.onSending ? optimistic() : null;
  if (sending) args.onSending?.(sending);

  if (mode === 'post') {
    response = await client.posts.create(
      {
        text: bodyText,
        timestamp: Date.now(),
        ...tags,
        ...embedFields,
        ...contentLabels,
        ...filePayload,
      },
      newPostId,
      { wait: true }
    );
  } else if (target!.groupId) {
    await assertCanReplyToGuildPost(client, accountId, target!);
    const groupId = target!.groupId;
    const ref = {
      author: target!.accountId,
      groupId,
      postId: target!.postId,
    };
    const feedMeta = applyMediaKindOverride(
      inheritedGuildReplyFeedMeta(target!),
      files
    );
    const postData = {
      text: bodyText,
      access: 'group' as const,
      groupId,
      timestamp: Date.now(),
      ...tags,
      ...feedMeta,
      ...embedFields,
      ...contentLabels,
      ...filePayload,
    };
    response =
      mode === 'quote'
        ? await client.groups.quotePost(groupId, ref, postData, newPostId)
        : await client.groups.replyToPost(groupId, ref, postData, newPostId);
  } else {
    const ref = {
      author: target!.accountId,
      postId: target!.postId,
    };
    const feedMeta = applyMediaKindOverride(
      {
        ...(target!.channel ? { channel: target!.channel } : {}),
        ...(target!.kind ? { kind: target!.kind } : {}),
      },
      files
    );
    const postData = {
      text: bodyText,
      timestamp: Date.now(),
      ...tags,
      ...feedMeta,
      ...embedFields,
      ...contentLabels,
      ...filePayload,
    };
    response =
      mode === 'quote'
        ? await client.posts.quote(ref, postData, newPostId, { wait: true })
        : await client.posts.reply(ref, postData, newPostId, { wait: true });
  }

  const txHashes = collectRelayTxHashes(response);
  const confirmed = await trackTransaction({
    txHashes,
    ...toastCopy(mode),
    ...(args.silent ? { silent: true } : {}),
    ...(mode === 'reply' ? { silentSuccess: true } : {}),
    explorer: false,
  });

  if (!confirmed) {
    return { confirmed: false, optimisticPost: null, txHashes };
  }

  const optimisticPost = sending ?? optimistic();
  rememberPostTxHash(optimisticPost, txHashes);
  return {
    confirmed: true,
    optimisticPost,
    txHashes,
  };
}

/** One-tap repost — empty-text `refType: 'repost'` write. */
export async function submitPersonalRepost(params: {
  client: OnSocial;
  accountId: string;
  target: PostRow;
  trackTransaction: TrackTransaction;
}): Promise<PersonalPostSubmitResult> {
  const { client, accountId } = params;
  const trackTransaction = withComposeFailures(params.trackTransaction);
  const target = await resolveGuildThreadTarget(client, params.target);
  const newPostId = Date.now().toString();
  const timestamp = Date.now();

  let response;
  let postData: {
    text: string;
    timestamp: number;
    access?: 'group';
    groupId?: string;
    channel?: string;
    kind?: string;
    audiences?: string;
  };

  if (target.groupId) {
    await assertCanReplyToGuildPost(client, accountId, target);
    const groupId = target.groupId;
    const feedMeta = inheritedGuildReplyFeedMeta(target);
    postData = {
      text: '',
      access: 'group',
      groupId,
      timestamp,
      ...feedMeta,
    };
    response = await client.groups.repostPost(
      groupId,
      {
        author: target.accountId,
        groupId,
        postId: target.postId,
      },
      postData,
      newPostId
    );
  } else {
    postData = {
      text: '',
      timestamp,
      ...(target.channel ? { channel: target.channel } : {}),
      ...(target.kind ? { kind: target.kind } : {}),
    };
    response = await client.posts.repost(
      {
        author: target.accountId,
        postId: target.postId,
      },
      postData,
      newPostId,
      { wait: true }
    );
  }

  const txHashes = collectRelayTxHashes(response);
  const confirmed = await trackTransaction({
    txHashes,
    submittedMessage: txToastConfirming.reposting,
    successMessage: txToastSuccess.repostPublished,
    failureMessage: txToastError.repostFailed,
    explorer: false,
  });

  if (!confirmed) {
    return { confirmed: false, optimisticPost: null };
  }

  const optimisticPost: PostRow = {
    accountId,
    postId: newPostId,
    value: JSON.stringify({
      v: 1,
      text: '',
      ref: postContentPath(target),
      refType: 'repost',
      timestamp: postData.timestamp,
    }),
    blockHeight: 0,
    blockTimestamp: postData.timestamp,
    refPath: postContentPath(target),
    refAuthor: target.accountId,
    refType: 'repost',
    isGroupContent: Boolean(target.groupId),
    ...(target.groupId ? { groupId: target.groupId } : {}),
    ...(postData.channel ? { channel: postData.channel } : {}),
    ...(postData.kind ? { kind: postData.kind } : {}),
    ...(postData.audiences ? { audiences: postData.audiences } : {}),
  };
  rememberPostTxHash(optimisticPost, txHashes);

  return { confirmed: true, optimisticPost };
}

/** SocialDB path for a viewer's own share post (personal or guild). */
export function viewerRepostWritePath(opts: {
  postId: string;
  groupId?: string | null;
}): string {
  const groupId = opts.groupId?.trim();
  if (groupId) return `groups/${groupId}/content/post/${opts.postId}`;
  return `post/${opts.postId}`;
}

/** Undo a one-tap repost by deleting the viewer's share post. */
export async function submitPersonalUnrepost(params: {
  client: OnSocial;
  accountId: string;
  target: PostRow;
  viewerRepost: { postId: string; groupId?: string | null };
  trackTransaction: TrackTransaction;
}): Promise<PersonalPostSubmitResult> {
  const { client, accountId, target, viewerRepost } = params;
  const trackTransaction = withComposeFailures(params.trackTransaction);
  if (target.groupId) {
    await assertCanReplyToGuildPost(client, accountId, target);
  }

  const path = viewerRepostWritePath(viewerRepost);
  const response = await client.social.set(path, null, { wait: true });
  const confirmed = await trackTransaction({
    txHashes: collectRelayTxHashes(response),
    submittedMessage: txToastConfirming.unreposting,
    successMessage: txToastSuccess.unrepostPublished,
    failureMessage: txToastError.unrepostFailed,
    explorer: false,
  });

  return { confirmed, optimisticPost: null };
}

/** Delete the author's own personal post or reply (`post/{id}` → null). */
export async function submitPersonalPostDelete(params: {
  client: OnSocial;
  post: PostRow;
  viewerAccountId: string;
  trackTransaction: TrackTransaction;
  /** Default off so ordinary post Delete stays unchanged. */
  allowArticles?: boolean;
}): Promise<PersonalPostSubmitResult> {
  const { client, post, viewerAccountId, trackTransaction } = params;
  const article = Boolean(params.allowArticles) && isArticlePost(post);
  const postId = post.postId?.trim() ?? '';
  if (
    !viewerAccountId.trim() ||
    !accountIdsEqual(viewerAccountId, post.accountId)
  ) {
    throw new Error(
      article
        ? 'Only the author can delete this article.'
        : 'Only the author can delete this post.'
    );
  }
  if (!postId || postId.includes('/')) {
    throw new Error(
      article
        ? 'This article cannot be deleted.'
        : 'This post cannot be deleted.'
    );
  }
  const groupPost = isGroupDeletablePost(post);
  if (
    !groupPost &&
    !isPersonalDeletablePost(post, { allowArticles: params.allowArticles })
  ) {
    throw new Error(
      article
        ? 'This article cannot be deleted.'
        : 'Guild posts cannot be deleted here.'
    );
  }
  const scarceClear = await verifyPersonalPostScarceClear(client, post);
  if (!scarceClear) {
    throw new Error(
      article
        ? 'This article cannot be deleted.'
        : 'This post cannot be deleted.'
    );
  }
  const groupId = post.groupId?.trim() ?? '';
  const path = groupPost
    ? `groups/${groupId}/content/post/${postId}`
    : `post/${postId}`;
  const fullPath = groupPost
    ? `${post.accountId}/groups/${groupId}/content/post/${postId}`
    : `${post.accountId}/post/${postId}`;
  const entry = await client.social.getOne(fullPath);
  if (!entry || entry.deleted || entry.value == null) {
    throw new Error(
      article
        ? 'This article cannot be deleted.'
        : 'This post cannot be deleted.'
    );
  }
  const response = await client.social.set(path, null, { wait: true });
  const confirmed = await trackTransaction({
    txHashes: collectRelayTxHashes(response),
    submittedMessage: txToastConfirming.deletingPost,
    successMessage: article
      ? txToastSuccess.articleDeleted
      : txToastSuccess.postDeleted,
    failureMessage: article
      ? txToastError.deleteArticleFailed
      : txToastError.deletePostFailed,
  });

  return { confirmed, optimisticPost: null };
}

/** Moderator remove of another author's guild post. */
export async function submitGroupPostRemove(params: {
  client: OnSocial;
  post: PostRow;
  viewerAccountId: string;
  trackTransaction: TrackTransaction;
}): Promise<PersonalPostSubmitResult> {
  const { client, post, viewerAccountId, trackTransaction } = params;
  const groupId = post.groupId?.trim() ?? '';
  const postId = post.postId?.trim() ?? '';
  const author = post.accountId.trim();
  if (!viewerAccountId.trim() || !groupId || !postId || postId.includes('/')) {
    throw new Error('This post cannot be removed.');
  }
  if (accountIdsEqual(viewerAccountId, author)) {
    throw new Error('This post cannot be removed.');
  }
  const canModerate = await client.groups.canModerate(groupId, viewerAccountId);
  if (!canModerate) {
    throw new Error('This post cannot be removed.');
  }
  const scarceClear = await verifyPersonalPostScarceClear(client, post);
  if (!scarceClear) {
    throw new Error('This post cannot be removed.');
  }
  const fullPath = `${author}/groups/${groupId}/content/post/${postId}`;
  const entry = await client.social.getOne(fullPath);
  if (!entry || entry.deleted || entry.value == null) {
    throw new Error('This post cannot be removed.');
  }
  const response = await client.social.set(fullPath, null, {
    wait: true,
    targetAccount: author,
  });
  const confirmed = await trackTransaction({
    txHashes: collectRelayTxHashes(response),
    submittedMessage: txToastConfirming.deletingPost,
    successMessage: txToastSuccess.postDeleted,
    failureMessage: txToastError.deletePostFailed,
  });
  return { confirmed, optimisticPost: null };
}
