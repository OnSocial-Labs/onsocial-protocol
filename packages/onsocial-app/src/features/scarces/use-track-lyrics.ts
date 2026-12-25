import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { normalizeTrackLyrics } from '@/features/scarces/drop-audio';
import { writingContentUrl } from '@/features/scarces/drop-writing';
import { createAppCache } from '@/lib/app-cache';
import {
  trackLyricsCid,
  type TrackLyricsSource,
} from '@/features/scarces/track-lyrics';

export type TrackLyricsState =
  | { status: 'none' }
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'ready'; text: string };

const NONE: TrackLyricsState = { status: 'none' };
const LOADING: TrackLyricsState = { status: 'loading' };
const ERROR: TrackLyricsState = { status: 'error' };

/** Each file is capped at 64 KB; a listening session rarely spans more tracks. */
const TRACK_LYRICS_CACHE_LIMIT = 50;

const lyricsCache = createAppCache<TrackLyricsState>({
  name: 'track-lyrics',
  max: TRACK_LYRICS_CACHE_LIMIT,
});

/** 8,000 characters at up to 4 UTF-8 bytes each, with room to spare. */
export const LYRICS_FILE_MAX_BYTES = 64 * 1024;

/** Text bodies only; untyped bodies (some gateways) are allowed through. */
function isTextBody(contentType: string | null): boolean {
  const type = contentType?.split(';')[0]?.trim().toLowerCase() ?? '';
  return (
    !type || type === 'application/octet-stream' || type.startsWith('text/')
  );
}

async function readCapped(response: Response): Promise<string> {
  const declared = Number(response.headers.get('content-length'));
  if (declared > LYRICS_FILE_MAX_BYTES) throw new Error('Lyrics too large');
  if (!response.body) return response.text();
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > LYRICS_FILE_MAX_BYTES) {
      await reader.cancel();
      throw new Error('Lyrics too large');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

async function fetchLyricsText(cid: string): Promise<string> {
  const url = writingContentUrl(cid);
  if (!url) throw new Error('Invalid lyrics CID');
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Lyrics ${response.status}`);
  if (!isTextBody(response.headers.get('content-type'))) {
    throw new Error('Lyrics are not text');
  }
  const text = normalizeTrackLyrics(await readCapped(response));
  if (!text) throw new Error('Empty lyrics');
  return text;
}

/** Fetch once per CID per session; a failure may be retried. */
export function loadTrackLyrics(cid: string): Promise<string> {
  const held = lyricsCache.get(cid);
  if (held?.status === 'ready') return Promise.resolve(held.text);
  if (held?.status !== 'loading') lyricsCache.set(cid, LOADING);
  return lyricsCache
    .load(cid, async () => ({
      status: 'ready',
      text: await fetchLyricsText(cid),
    }))
    .then(
      (state) => {
        if (state.status !== 'ready') throw new Error('Lyrics unavailable');
        return state.text;
      },
      (error: unknown) => {
        if (lyricsCache.peek(cid)?.status === 'loading') {
          lyricsCache.set(cid, ERROR);
        }
        throw error;
      }
    );
}

/** Text for a stored track: inline text wins, else the pinned file. */
export async function trackLyricsText(
  track: TrackLyricsSource
): Promise<string | undefined> {
  if (track.lyrics?.trim()) return track.lyrics;
  const cid = trackLyricsCid(track.lyricsCid);
  return cid ? loadTrackLyrics(cid) : undefined;
}

/**
 * Lyrics for the track on screen. The fetch starts as soon as the track is
 * active so opening the panel is usually instant.
 */
export function useTrackLyrics(track: TrackLyricsSource | null | undefined): {
  state: TrackLyricsState;
  retry: () => void;
} {
  const inline = track?.lyrics?.trim() ? track.lyrics : '';
  const cid = inline ? undefined : trackLyricsCid(track?.lyricsCid);
  const stored = useSyncExternalStore(
    lyricsCache.subscribe,
    () => (cid ? (lyricsCache.peek(cid) ?? LOADING) : NONE),
    () => (cid ? LOADING : NONE)
  );

  useEffect(() => {
    if (!cid) return;
    const held = lyricsCache.peek(cid);
    if (held?.status === 'ready' || held?.status === 'error') return;
    loadTrackLyrics(cid).catch(() => {});
  }, [cid]);

  const retry = useCallback(() => {
    if (cid) loadTrackLyrics(cid).catch(() => {});
  }, [cid]);

  if (inline) return { state: { status: 'ready', text: inline }, retry };
  return { state: stored, retry };
}
