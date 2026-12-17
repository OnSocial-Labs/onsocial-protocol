export type ScarceFeedMediumMode = 'audio' | 'writing' | 'viewer';

/**
 * Feed cover tap.
 * Audio kind opens Listen even before clips hydrate.
 * Any other non-writing drop opens Listen once a playable is already hydrated
 * (Art / Postcard voice note). Without a clip, the picture stays the viewer.
 */
export function resolveScarceFeedMediumMode(
  mediumKind: string | null | undefined,
  opts?: { hasPlayable?: boolean }
): ScarceFeedMediumMode {
  const key = (mediumKind ?? '').trim().toLowerCase();
  if (
    key === 'writing' ||
    key === 'issue' ||
    key === 'article' ||
    key === 'book' ||
    key === 'text'
  ) {
    return 'writing';
  }
  if (key === 'audio' || key === 'music') return 'audio';
  if (opts?.hasPlayable) return 'audio';
  return 'viewer';
}
