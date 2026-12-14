import { describe, expect, it } from 'vitest';
import { emptyCopy } from './empty-copy';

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
      emptyCopy.noActiveListingsSalesBelow,
    ]) {
      expect(line.includes('\n')).toBe(false);
    }
  });
});
