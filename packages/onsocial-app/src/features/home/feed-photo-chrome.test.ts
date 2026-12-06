import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { mediaFaceChromeQuiet } from '@/features/home/feed-photo-chrome';

const loud = {
  open: true,
  chromeVisible: true,
  scrubbing: false,
  captionExpanded: false,
  threadOpen: false,
};

const enlargeSource = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'feed-photo-enlarge-screen.tsx'),
  'utf8'
);

describe('mediaFaceChromeQuiet', () => {
  it('tucks chrome on a still the same way a video does', () => {
    expect(mediaFaceChromeQuiet({ ...loud, chromeVisible: false })).toBe(true);
  });

  it('stays loud while the face is closed, scrubbing, captioned, or in a thread', () => {
    expect(
      mediaFaceChromeQuiet({ ...loud, open: false, chromeVisible: false })
    ).toBe(false);
    expect(mediaFaceChromeQuiet(loud)).toBe(false);
    expect(
      mediaFaceChromeQuiet({ ...loud, chromeVisible: false, scrubbing: true })
    ).toBe(false);
    expect(
      mediaFaceChromeQuiet({
        ...loud,
        chromeVisible: false,
        captionExpanded: true,
      })
    ).toBe(false);
    expect(
      mediaFaceChromeQuiet({ ...loud, chromeVisible: false, threadOpen: true })
    ).toBe(false);
  });

  it('keeps quiet chrome across carousel index change (swipe does not reveal)', () => {
    const indexReset = enlargeSource.match(
      /if \(index !== trackedIndex\) \{[\s\S]*?\n  \}/
    )?.[0];
    expect(indexReset).toBeTruthy();
    expect(indexReset).toContain('setTrackedIndex(index)');
    expect(indexReset).toContain('setVideoDuration(0)');
    expect(indexReset).not.toContain('setChromeVisible');
  });
});
