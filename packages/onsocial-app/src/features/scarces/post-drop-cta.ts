import type { PostScarceEmbed } from '@onsocial/sdk';
import { heldEditionNoun } from '@/features/collectibles/held-editions';

export type PostDropCtaKind = 'mint' | 'buy' | 'bid' | 'open' | 'muted';

export interface PostDropCtaResolution {
  kind: PostDropCtaKind;
  /** Author-facing muted copy when kind is muted. */
  mutedLabel?: string;
}

/** Primary sale — Mint (not Buy). Secondary market uses Buy. */
export function isPrimaryMintStatus(
  status: PostScarceEmbed['status'] | null | undefined
): boolean {
  return status === 'drop' || status === 'lazy_listing';
}

/**
 * Creator vs holder CTA rules for durable collection embeds (and Drop
 * fromPost embeds treated the same when `collectionId` is present).
 */
export function resolvePostDropCta(input: {
  embed: PostScarceEmbed;
  isPostAuthor: boolean;
}): PostDropCtaResolution {
  const { embed, isPostAuthor } = input;
  const hasTokenId = Boolean(embed.tokenId?.trim());
  const remaining =
    typeof embed.remaining === 'number' && Number.isFinite(embed.remaining)
      ? embed.remaining
      : null;

  if (isPostAuthor) {
    return {
      kind: 'muted',
      mutedLabel: hasTokenId
        ? `Your ${heldEditionNoun(embed.mediumKind).toLowerCase()}`
        : 'Your Drop',
    };
  }

  // Holder reference: Buy / Bid when their edition is listed; else Drop.
  if (hasTokenId) {
    if (embed.status === 'listed') return { kind: 'buy' };
    if (embed.status === 'auction') return { kind: 'bid' };
    return { kind: 'open' };
  }

  // Creator / primary Drop: Mint while supply left and the ask is known.
  // No price yet — Drop opens the page. A blank Mint is not an ask.
  if (embed.status === 'drop' && (remaining == null || remaining > 0)) {
    const hasAsk = Boolean(embed.usdE6?.trim() || embed.priceNear?.trim());
    if (!hasAsk) return { kind: 'open' };
    return { kind: 'mint' };
  }

  return { kind: 'open' };
}

export function postDropIsPlayable(
  embed: PostScarceEmbed | null,
  opts?: { hasPlayable?: boolean }
): boolean {
  const medium = (embed?.mediumKind ?? '').trim().toLowerCase();
  if (
    medium === 'writing' ||
    medium === 'issue' ||
    medium === 'article' ||
    medium === 'book' ||
    medium === 'text'
  ) {
    return false;
  }
  if (opts?.hasPlayable) return true;
  return medium === 'audio' || medium === 'music';
}

export function postDropIsReadable(embed: PostScarceEmbed | null): boolean {
  if (!embed) return false;
  const medium = (embed.mediumKind ?? '').trim().toLowerCase();
  return (
    medium === 'writing' ||
    medium === 'issue' ||
    medium === 'article' ||
    medium === 'book' ||
    medium === 'text'
  );
}
