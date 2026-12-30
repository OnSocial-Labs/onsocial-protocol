import { createAppCache } from '@/lib/app-cache';
import type { LinkPreview } from '@/lib/link-preview-types';

export const postLinkPreviewCache = createAppCache<LinkPreview>({
  name: 'post-link-preview',
  max: 80,
  ttlMs: 60 * 60 * 1000,
});

export function linkPreviewImageSrc(imageUrl: string): string {
  return `/api/link-preview/image?url=${encodeURIComponent(imageUrl)}`;
}

export async function fetchPostLinkPreview(
  href: string,
  signal: AbortSignal
): Promise<LinkPreview> {
  const response = await fetch(
    `/api/link-preview?url=${encodeURIComponent(href)}`,
    { signal }
  );
  if (!response.ok) {
    throw new Error('preview-miss');
  }
  return (await response.json()) as LinkPreview;
}
