/**
 * Track lyrics: plain text or LRC, pinned as one text file per track.
 * Metadata keeps only `extra.playable[].lyricsCid`; every minted edition copies
 * metadata into storage, so the text itself stays off chain. Drops minted
 * before that inline `lyrics`, and offline albums keep the text they fetched.
 */

import { normalizeTrackLyrics } from '@/features/scarces/drop-audio';
import { isLikelyIpfsCid } from '@/features/scarces/drop-writing';

export interface TrackLyricsSource {
  lyrics?: string;
  lyricsCid?: string;
}

export interface SyncedLyricLine {
  timeMs: number;
  text: string;
}

const LEADING_TIME_TAG = /^\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]/;
const WORD_TIME_TAG = /<\d{1,3}:\d{1,2}(?:[.:]\d{1,3})?>/g;
const OFFSET_TAG = /^\[offset:\s*([+-]?\d+)\]$/i;
/** LRC header (`[ar:…]`, `[ti:…]`) — not a lyric. `[Chorus: Name]` stays. */
const HEADER_TAG =
  /^\[(?:ar|al|ti|au|by|length|re|ve|tool|lang|la|id|#)\s*:[^\]]*\]$/i;

/** `extra.playable[].lyricsCid` when it is a real CID. */
export function trackLyricsCid(
  value: string | null | undefined
): string | undefined {
  const cid = typeof value === 'string' ? value.trim() : '';
  return cid && isLikelyIpfsCid(cid) ? cid : undefined;
}

export function trackHasLyrics(
  track: TrackLyricsSource | null | undefined
): boolean {
  return Boolean(track?.lyrics?.trim() || trackLyricsCid(track?.lyricsCid));
}

/**
 * LRC lines (`[mm:ss.xx] words`) sorted by time, or null for plain text.
 * Several leading stamps repeat a line; `[offset:±ms]` shifts every stamp;
 * enhanced word stamps (`<mm:ss.xx>`) are dropped. One untimed lyric line
 * makes the whole text plain, so nothing the artist wrote is hidden.
 */
export function parseSyncedLyrics(text: string): SyncedLyricLine[] | null {
  const lines: SyncedLyricLine[] = [];
  let offsetMs = 0;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    const offset = OFFSET_TAG.exec(line);
    if (offset) {
      offsetMs = Number(offset[1]);
      continue;
    }
    if (!line || HEADER_TAG.test(line)) continue;
    const stamps: number[] = [];
    let rest = line;
    let match = LEADING_TIME_TAG.exec(rest);
    while (match) {
      const fraction = (match[3] ?? '0').padEnd(3, '0');
      stamps.push(
        Number(match[1]) * 60_000 + Number(match[2]) * 1_000 + Number(fraction)
      );
      rest = rest.slice(match[0].length);
      match = LEADING_TIME_TAG.exec(rest);
    }
    if (stamps.length === 0) return null;
    const words = rest.replace(WORD_TIME_TAG, '').trim();
    for (const stamp of stamps) {
      lines.push({ timeMs: Math.max(0, stamp - offsetMs), text: words });
    }
  }
  if (lines.length === 0) return null;
  return lines.sort((a, b) => a.timeMs - b.timeMs);
}

/** Untimed reading of any lyrics: time stamps and LRC headers removed. */
export function plainLyricsText(text: string): string {
  return text
    .split('\n')
    .filter((raw) => !HEADER_TAG.test(raw.trim()))
    .map((raw) => {
      let line = raw.trimStart();
      let match = LEADING_TIME_TAG.exec(line);
      while (match) {
        line = line.slice(match[0].length);
        match = LEADING_TIME_TAG.exec(line);
      }
      return line.replace(WORD_TIME_TAG, '').trimStart();
    })
    .join('\n')
    .trim();
}

/** Index of the line being sung at `timeMs`, or -1 before the first line. */
export function activeSyncedLineIndex(
  lines: readonly SyncedLyricLine[],
  timeMs: number
): number {
  let low = 0;
  let high = lines.length - 1;
  let found = -1;
  while (low <= high) {
    const mid = (low + high) >> 1;
    if (lines[mid]!.timeMs <= timeMs) {
      found = mid;
      low = mid + 1;
    } else {
      high = mid - 1;
    }
  }
  return found;
}

/** One text file per non-blank lyric, `null` where a track has none. */
export function trackLyricsFiles(
  lyrics: ReadonlyArray<string | null | undefined>,
  count: number
): Array<Blob | null> {
  return Array.from({ length: count }, (_, index) => {
    const text = normalizeTrackLyrics(lyrics[index]);
    return text ? new Blob([text], { type: 'text/plain' }) : null;
  });
}
