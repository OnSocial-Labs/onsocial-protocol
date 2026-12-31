import type { PostRow, PostScarceEmbed } from '@onsocial/sdk';
import {
  isArticlePost,
  parseArticleSnapshot,
  resolveArticleCover,
  type ResolvedArticleCover,
} from '@/lib/article-post-payload';
import {
  parseDropPaintSnapshot,
  parsePostCollectionEmbed,
  parsePostPollEmbed,
  parsePostText,
  parsePostTokenEmbed,
  type PostPollEmbed,
} from '@/lib/post-display';
import { isRenderablePostAudioMime, parsePostMedia } from '@/lib/post-media';
import { postScarceCoverImage } from '@/features/scarces/scarce-post-preview';
import { postHidesLinkPreview } from '@/features/home/post-link-preview-flag';
import {
  postTextWithoutPrimaryLink,
  primaryPostLink,
} from '@/features/home/post-primary-link';

export type QuotedPostAttachment =
  | { kind: 'media' }
  | { kind: 'article'; title: string; cover: ResolvedArticleCover }
  | { kind: 'drop'; mediaUrl: string | null; audio: boolean }
  | { kind: 'poll'; poll: PostPollEmbed }
  | { kind: 'link'; href: string; dismissed: boolean }
  | { kind: 'none' };

function quotedScarceEmbedPaints(
  embed: PostScarceEmbed | null | undefined
): boolean {
  return Boolean(embed && embed.status !== 'none');
}

/** Drop, collection, token, or catalog jacket — the scarce face a feed card already paints. */
export function quotedPostHasJacket(
  post: Pick<PostRow, 'value'>,
  scarceEmbed?: PostScarceEmbed | null
): boolean {
  return Boolean(
    parseDropPaintSnapshot(post.value) ||
      parsePostCollectionEmbed(post.value) ||
      parsePostTokenEmbed(post.value) ||
      quotedScarceEmbedPaints(scarceEmbed)
  );
}

/**
 * The one attachment a quote keeps, matching the original post:
 * article, then photo/video, then drop jacket, then poll, then link.
 */
export function quotedPostAttachment(
  post: PostRow,
  scarceEmbed?: PostScarceEmbed | null
): QuotedPostAttachment {
  if (isArticlePost(post)) {
    const article = parseArticleSnapshot(post.value);
    if (article) {
      const drop = parseDropPaintSnapshot(post.value);
      return {
        kind: 'article',
        title: article.title,
        cover: resolveArticleCover({
          value: post.value,
          scarceMediaUrl:
            drop?.mediaUrl ?? scarceEmbed?.mediaUrl?.trim() ?? null,
        }),
      };
    }
  }

  const media = parsePostMedia(post.value);
  const jacket = quotedPostHasJacket(post, scarceEmbed);
  const photoCover = postScarceCoverImage(post);
  if (media.length > 0 && (photoCover || !jacket)) {
    return { kind: 'media' };
  }

  if (jacket) {
    const drop = parseDropPaintSnapshot(post.value);
    return {
      kind: 'drop',
      mediaUrl:
        drop?.mediaUrl?.trim() ||
        photoCover?.url?.trim() ||
        scarceEmbed?.mediaUrl?.trim() ||
        null,
      audio:
        drop?.mediumKind === 'audio' ||
        scarceEmbed?.mediumKind === 'audio' ||
        media.some((item) => isRenderablePostAudioMime(item.mime)),
    };
  }

  const poll = parsePostPollEmbed(post.value);
  if (poll) return { kind: 'poll', poll };

  const link = primaryPostLink(parsePostText(post.value));
  if (link) {
    return {
      kind: 'link',
      href: link.href,
      dismissed: postHidesLinkPreview(post.value),
    };
  }

  return { kind: 'none' };
}

/** True when the quoting post already carries its own photo or video. */
export function quotingPostHasOwnMedia(post: Pick<PostRow, 'value'>): boolean {
  return parsePostMedia(post.value).length > 0;
}

/** Quote body copy before the line clamp. */
export function quotedPostBodyText(
  post: PostRow,
  scarceEmbed?: PostScarceEmbed | null
): string {
  const attachment = quotedPostAttachment(post, scarceEmbed);
  if (attachment.kind === 'article') return attachment.title;
  const text = parsePostText(post.value);
  if (attachment.kind === 'link' && !attachment.dismissed) {
    return postTextWithoutPrimaryLink(text);
  }
  return text;
}

export function quotedPostHasCompactThumb(
  attachment: QuotedPostAttachment
): boolean {
  return (
    attachment.kind === 'media' ||
    attachment.kind === 'article' ||
    attachment.kind === 'drop' ||
    (attachment.kind === 'link' && !attachment.dismissed)
  );
}

export function quotedPostHasVisual(attachment: QuotedPostAttachment): boolean {
  return (
    attachment.kind === 'media' ||
    attachment.kind === 'article' ||
    attachment.kind === 'drop' ||
    attachment.kind === 'link'
  );
}
