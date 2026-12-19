/** One in-flight resolve may assign `audio.src`. A later play cancels the earlier one. */

export function beginPlaybackLoad(current: number): {
  issued: number;
  next: number;
} {
  const next = current + 1;
  return { issued: next, next };
}

export function playbackLoadIsCurrent(
  issued: number,
  current: number
): boolean {
  return issued === current;
}

/**
 * `replace` always loads the new source (hero switch).
 * `if-needed` keeps the current source when the track index did not change.
 */
export function shouldApplyPlaybackSrc(opts: {
  mode: 'replace' | 'if-needed';
  indexChanged: boolean;
  hasSrc: boolean;
}): boolean {
  if (opts.mode === 'replace') return true;
  return opts.indexChanged || !opts.hasSrc;
}

/** Shown only when the file itself cannot be loaded. A blocked gesture stays quiet. */
export const PLAYBACK_UNREACHABLE_COPY = 'Couldn’t play — tap to retry';

/** `play()` rejected because the gesture was lost or a newer load aborted it. */
export function isBenignPlayRejection(error: unknown): boolean {
  const name =
    error && typeof error === 'object' && 'name' in error
      ? String((error as { name?: unknown }).name)
      : '';
  return name === 'AbortError' || name === 'NotAllowedError';
}

/**
 * Source to assign before any await. A blob already in memory can start
 * offline; otherwise the network URL is synchronous and keeps the tap.
 */
export function gesturePlayableSrc(opts: {
  networkUrl: string;
  cachedBlobUrl?: string | null;
}): string {
  const blob = opts.cachedBlobUrl?.trim() ?? '';
  if (blob.startsWith('blob:')) return blob;
  return opts.networkUrl;
}

export type PlaybackFailureAction =
  | { type: 'ignore' }
  | { type: 'fallback'; src: string }
  | { type: 'unreachable' };

/**
 * A cached blob that fails to decode retries the network URL once.
 * Aborting a load (code 1) is not a failure. Anything else on the
 * network URL is the file itself.
 */
export function playbackFailureAction(opts: {
  failedSrc: string;
  networkUrl: string;
  fellBack: boolean;
  /** HTMLMediaError.code. 1 is MEDIA_ERR_ABORTED. */
  mediaErrorCode?: number | null;
}): PlaybackFailureAction {
  if (opts.mediaErrorCode === 1) return { type: 'ignore' };
  const network = opts.networkUrl.trim();
  if (
    !opts.fellBack &&
    opts.failedSrc.startsWith('blob:') &&
    network.length > 0 &&
    !network.startsWith('blob:')
  ) {
    return { type: 'fallback', src: network };
  }
  return { type: 'unreachable' };
}
