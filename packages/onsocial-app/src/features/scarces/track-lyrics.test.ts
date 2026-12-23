import { describe, expect, it } from 'vitest';
import {
  activeSyncedLineIndex,
  parseSyncedLyrics,
  plainLyricsText,
  trackHasLyrics,
  trackLyricsCid,
  trackLyricsFiles,
} from './track-lyrics';

const CID = 'bafkreilyricsaaaaaaaaaaaaaaaaaaaa';

describe('parseSyncedLyrics', () => {
  it('reads plain text as unsynced', () => {
    expect(parseSyncedLyrics('verse one\n[Chorus]\nverse two')).toBeNull();
  });

  it('reads LRC lines in time order and skips header tags', () => {
    const lines = parseSyncedLyrics(
      [
        '[ar:Someone]',
        '[00:12.50] second',
        '[00:01.2]first',
        '[01:02]third',
      ].join('\n')
    );
    expect(lines).toEqual([
      { timeMs: 1_200, text: 'first' },
      { timeMs: 12_500, text: 'second' },
      { timeMs: 62_000, text: 'third' },
    ]);
  });

  it('repeats a line for each leading stamp and keeps blank breaks', () => {
    expect(parseSyncedLyrics('[00:10.00][00:30.00]chorus\n[00:20.00]')).toEqual(
      [
        { timeMs: 10_000, text: 'chorus' },
        { timeMs: 20_000, text: '' },
        { timeMs: 30_000, text: 'chorus' },
      ]
    );
  });

  it('keeps mixed text plain so no untimed line is hidden', () => {
    expect(
      parseSyncedLyrics('verse one\nverse two\n[00:05.00]chorus')
    ).toBeNull();
    expect(
      parseSyncedLyrics('[ti:Song]\n\n[00:01.00]one\n\n[00:02.00]two')
    ).toHaveLength(2);
  });

  it('reads mixed text without its stamps or headers', () => {
    expect(
      plainLyricsText('[ti:Song]\nverse one\n[00:05.00]<00:05.00>chorus\n\nend')
    ).toBe('verse one\nchorus\n\nend');
    expect(plainLyricsText('[Chorus: Drake]\nla')).toBe('[Chorus: Drake]\nla');
  });

  it('applies [offset] and drops word stamps', () => {
    expect(
      parseSyncedLyrics('[offset:+500]\n[00:02.00]<00:02.00>hi <00:02.40>there')
    ).toEqual([{ timeMs: 1_500, text: 'hi there' }]);
  });
});

describe('activeSyncedLineIndex', () => {
  const lines = [
    { timeMs: 1_000, text: 'a' },
    { timeMs: 5_000, text: 'b' },
    { timeMs: 9_000, text: 'c' },
  ];

  it('is -1 before the first line', () => {
    expect(activeSyncedLineIndex(lines, 500)).toBe(-1);
  });

  it('holds the last line that started', () => {
    expect(activeSyncedLineIndex(lines, 1_000)).toBe(0);
    expect(activeSyncedLineIndex(lines, 8_999)).toBe(1);
    expect(activeSyncedLineIndex(lines, 60_000)).toBe(2);
  });
});

describe('track lyrics refs', () => {
  it('keeps only real CIDs', () => {
    expect(trackLyricsCid(` ${CID} `)).toBe(CID);
    expect(trackLyricsCid('not a cid')).toBeUndefined();
    expect(trackLyricsCid(undefined)).toBeUndefined();
  });

  it('has lyrics from inline text or a pinned file', () => {
    expect(trackHasLyrics({ lyrics: 'la' })).toBe(true);
    expect(trackHasLyrics({ lyricsCid: CID })).toBe(true);
    expect(trackHasLyrics({ lyrics: '  ', lyricsCid: 'x' })).toBe(false);
    expect(trackHasLyrics(null)).toBe(false);
  });

  it('makes one text file per non-blank lyric', async () => {
    const files = trackLyricsFiles(['  la la\r\n', '', undefined], 3);
    expect(files[1]).toBeNull();
    expect(files[2]).toBeNull();
    expect(files[0]?.type).toBe('text/plain');
    expect(await files[0]?.text()).toBe('  la la');
  });
});
