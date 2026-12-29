import type { ComposerDropDraft } from '@/features/guilds/guild-composer-sheet';
import {
  articleSnapshotExtra,
  type ArticleComposeInput,
} from '@/lib/article-post-payload';
import { dropSnapshotExtra } from '@/features/scarces/drop-post-payload';
import { primaryPostLink } from '@/features/home/post-primary-link';

/** Author hid the preview card. Stored under `x.onsocial` with article/drop extras. */
export const POST_LINK_PREVIEW_HIDDEN = false;

export function postHidesLinkPreview(
  value: string | null | undefined
): boolean {
  if (!value) return false;
  try {
    const parsed = JSON.parse(value) as {
      x?: { onsocial?: { linkPreview?: unknown } };
    };
    return parsed?.x?.onsocial?.linkPreview === POST_LINK_PREVIEW_HIDDEN;
  } catch {
    return false;
  }
}

/** Keep a dismiss only while the primary URL stays the same. */
export function hideLinkPreviewAfterTextChange(
  previousText: string,
  nextText: string,
  hideLinkPreview: boolean
): boolean {
  if (!hideLinkPreview) return false;
  const previous = primaryPostLink(previousText)?.href ?? null;
  const next = primaryPostLink(nextText)?.href ?? null;
  return previous === next;
}

/**
 * Merge article, drop, and a hidden link preview into one `x.onsocial` object
 * so a dismiss cannot wipe the other extras.
 */
export function postOnsocialX(input: {
  drop?: ComposerDropDraft | null;
  article?: ArticleComposeInput | null;
  hideLinkPreview?: boolean;
}): { onsocial: Record<string, unknown> } | undefined {
  const dropExtra = input.drop ? dropSnapshotExtra(input.drop) : undefined;
  const articleExtra = input.article
    ? articleSnapshotExtra(input.article)
    : undefined;
  const onsocial = {
    ...(dropExtra?.onsocial ?? {}),
    ...(articleExtra?.onsocial ?? {}),
    ...(input.hideLinkPreview ? { linkPreview: POST_LINK_PREVIEW_HIDDEN } : {}),
  };
  if (Object.keys(onsocial).length === 0) return undefined;
  return { onsocial };
}
