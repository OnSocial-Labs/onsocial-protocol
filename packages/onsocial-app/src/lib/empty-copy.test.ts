import { afterEach, describe, expect, it, vi } from 'vitest';
import { emptyCopy, emptyCopyWhenOffline } from './empty-copy';

describe('emptyCopy', () => {
  it('keeps status lines short and icon-free', () => {
    expect(emptyCopy.noMatches).toBe('No matches.');
    expect(emptyCopy.lookingForMatches).toBe('Looking for matches…');
    expect(emptyCopy.nothingHereYet).toBe('Nothing here yet.');
    expect(emptyCopy.nothingMovingYet).toBe('Nothing moving yet.');
    expect(emptyCopy.stripQuiet).toBe('Quiet for now.');
    expect(emptyCopy.youreOffline).toBe("You're offline.");
    expect(emptyCopy.couldntSearch).toBe("Couldn't search.");
    expect(emptyCopy.someResultsDidntLoad).toBe("Some results didn't load.");
    expect(emptyCopy.postNotFound).toBe('Post not found yet.');
    expect(emptyCopy.couldntLoadPosts).toBe("Couldn't load posts.");
    expect(emptyCopy.couldntLoadReplies).toBe("Couldn't load replies.");
    expect(emptyCopy.couldntLoadReposts).toBe("Couldn't load reposts.");
    expect(emptyCopy.couldntLoadMedia).toBe("Couldn't load media.");
    expect(emptyCopy.couldntLoadPost).toBe("Couldn't load this post.");
    expect(emptyCopy.couldntLoadQuotes).toBe("Couldn't load quotes.");
    expect(emptyCopy.noQuotesYet).toBe('No quotes yet.');
    expect(emptyCopy.noRepostsYet).toBe('No reposts yet.');
    expect(emptyCopy.threadLandEnd).toBe('End of thread.');
    expect(emptyCopy.noActiveListingsSalesBelow).toMatch(/recent sales/);
    for (const line of [
      emptyCopy.noMatches,
      emptyCopy.lookingForMatches,
      emptyCopy.nothingHereYet,
      emptyCopy.nothingMovingYet,
      emptyCopy.stripQuiet,
      emptyCopy.youreOffline,
      emptyCopy.couldntSearch,
      emptyCopy.someResultsDidntLoad,
      emptyCopy.postNotFound,
      emptyCopy.couldntLoadPosts,
      emptyCopy.couldntLoadReplies,
      emptyCopy.couldntLoadReposts,
      emptyCopy.couldntLoadMedia,
      emptyCopy.couldntLoadPost,
      emptyCopy.couldntLoadQuotes,
      emptyCopy.noQuotesYet,
      emptyCopy.noRepostsYet,
      emptyCopy.threadLandEnd,
      emptyCopy.noActiveListingsSalesBelow,
    ]) {
      expect(line.includes('\n')).toBe(false);
    }
  });
});

describe('emptyCopyWhenOffline', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns the fallback while online', () => {
    vi.stubGlobal('navigator', { onLine: true });
    expect(emptyCopyWhenOffline(emptyCopy.couldntLoadPost)).toBe(
      emptyCopy.couldntLoadPost
    );
  });

  it('prefers the offline line when the browser is offline', () => {
    vi.stubGlobal('navigator', { onLine: false });
    expect(emptyCopyWhenOffline(emptyCopy.postNotFound)).toBe(
      emptyCopy.youreOffline
    );
  });
});
