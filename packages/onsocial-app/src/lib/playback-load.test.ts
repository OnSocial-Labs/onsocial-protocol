import { describe, expect, it } from 'vitest';
import {
  beginPlaybackLoad,
  gesturePlayableSrc,
  isBenignPlayRejection,
  playbackFailureAction,
  playbackLoadIsCurrent,
  shouldApplyPlaybackSrc,
} from './playback-load';

describe('playback load generation', () => {
  it('lets the later load win', () => {
    const first = beginPlaybackLoad(0);
    const second = beginPlaybackLoad(first.next);
    expect(playbackLoadIsCurrent(first.issued, second.next)).toBe(false);
    expect(playbackLoadIsCurrent(second.issued, second.next)).toBe(true);
  });
});

describe('shouldApplyPlaybackSrc', () => {
  it('replaces the source when switching to a pinned release', () => {
    expect(
      shouldApplyPlaybackSrc({
        mode: 'replace',
        indexChanged: false,
        hasSrc: true,
      })
    ).toBe(true);
  });

  it('keeps the current source when the same track is already loaded', () => {
    expect(
      shouldApplyPlaybackSrc({
        mode: 'if-needed',
        indexChanged: false,
        hasSrc: true,
      })
    ).toBe(false);
  });
});

describe('gesturePlayableSrc', () => {
  it('starts from a blob already in memory', () => {
    expect(
      gesturePlayableSrc({
        networkUrl: 'https://cdn.example/a.mp3',
        cachedBlobUrl: 'blob:https://app/track',
      })
    ).toBe('blob:https://app/track');
  });

  it('uses the network URL when the blob is not ready yet', () => {
    expect(
      gesturePlayableSrc({
        networkUrl: 'https://cdn.example/a.mp3',
        cachedBlobUrl: null,
      })
    ).toBe('https://cdn.example/a.mp3');
  });
});

describe('playbackFailureAction', () => {
  it('ignores a gesture block and an aborted load', () => {
    expect(isBenignPlayRejection({ name: 'NotAllowedError' })).toBe(true);
    expect(isBenignPlayRejection({ name: 'AbortError' })).toBe(true);
    expect(isBenignPlayRejection({ name: 'NotSupportedError' })).toBe(false);
    expect(
      playbackFailureAction({
        failedSrc: 'blob:https://app/track',
        networkUrl: 'https://cdn.example/a.mp3',
        fellBack: false,
        mediaErrorCode: 1,
      }).type
    ).toBe('ignore');
  });

  it('retries the network URL when a cached blob fails to decode', () => {
    expect(
      playbackFailureAction({
        failedSrc: 'blob:https://app/track',
        networkUrl: 'https://cdn.example/a.mp3',
        fellBack: false,
        mediaErrorCode: 3,
      })
    ).toEqual({ type: 'fallback', src: 'https://cdn.example/a.mp3' });
  });

  it('stops after the network URL itself fails', () => {
    expect(
      playbackFailureAction({
        failedSrc: 'https://cdn.example/a.mp3',
        networkUrl: 'https://cdn.example/a.mp3',
        fellBack: true,
        mediaErrorCode: 2,
      }).type
    ).toBe('unreachable');
  });
});
