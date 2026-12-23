/**
 * Audio limits for Audio drops (Single / Album / Podcast / Audiobook).
 * Discovery keeps the medium chip as "Audio"; format is chosen at create.
 *
 * Long-form (podcast / audiobook) is split into parts — episodes or chapters —
 * because each file is capped at {@link DROP_AUDIO_MAX_BYTES} (~20–25 min at
 * typical podcast bitrates). Do not ship multi-hour shows as one file.
 */

export const DROP_AUDIO_MAX_BYTES = 20 * 1024 * 1024;
export const DROP_AUDIO_MAX_TRACKS = 30;
/** Soft cap for optional per-track lyrics (plain text). */
export const DROP_LYRICS_MAX_CHARS = 8_000;

const DROP_AUDIO_MIMES = new Set([
  'audio/mpeg',
  'audio/mp3',
  'audio/mp4',
  'audio/aac',
  'audio/wav',
  'audio/x-wav',
  'audio/ogg',
  'audio/webm',
  'audio/x-m4a',
  'audio/m4a',
]);

export function isDropAudioMime(mime: string): boolean {
  const normalized = mime.toLowerCase();
  return DROP_AUDIO_MIMES.has(normalized) || normalized.startsWith('audio/');
}

/** "my-song_v2.mp3" → "my song v2" */
export function trackTitleFromFile(file: File): string {
  const base = file.name
    .replace(/\.[a-z0-9]+$/i, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  return base || 'Track';
}

/** Create-drop release formats under the Audio medium (`extra.audioFormat`). */
export const MUSIC_RELEASE_FORMATS = [
  'single',
  'album',
  'podcast',
  'audiobook',
] as const;

export type MusicReleaseFormat = (typeof MUSIC_RELEASE_FORMATS)[number];

export function isMusicReleaseFormat(
  value: unknown
): value is MusicReleaseFormat {
  return MUSIC_RELEASE_FORMATS.includes(value as MusicReleaseFormat);
}

export type AudioPartKind = 'track' | 'episode' | 'chapter';

export function audioReleaseFormatLabel(format: MusicReleaseFormat): string {
  if (format === 'album') return 'Album';
  if (format === 'podcast') return 'Podcast';
  if (format === 'audiobook') return 'Audiobook';
  return 'Single';
}

/** Podcast → episodes; audiobook → chapters; music → tracks. */
export function audioPartKind(format: MusicReleaseFormat): AudioPartKind {
  if (format === 'podcast') return 'episode';
  if (format === 'audiobook') return 'chapter';
  return 'track';
}

export function audioPartNoun(
  format: MusicReleaseFormat,
  count: number
): string {
  const kind = audioPartKind(format);
  if (kind === 'episode') return count === 1 ? 'episode' : 'episodes';
  if (kind === 'chapter') return count === 1 ? 'chapter' : 'chapters';
  return count === 1 ? 'track' : 'tracks';
}

/** "Track" / "Episode" / "Chapter" — leads a label ("Track actions"). */
export function audioPartTitle(format: MusicReleaseFormat): string {
  return capitalize(audioPartNoun(format, 1));
}

/** "Tracks" / "Episodes" / "Chapters" — names the whole song list. */
export function audioPartsTitle(format: MusicReleaseFormat): string {
  return capitalize(audioPartNoun(format, 2));
}

function capitalize(noun: string): string {
  return noun.charAt(0).toUpperCase() + noun.slice(1);
}

/** Field label above the file list (Track / Episodes / Chapters). */
export function audioPartsFieldLabel(
  format: MusicReleaseFormat,
  count: number
): string {
  const kind = audioPartKind(format);
  if (kind === 'episode') {
    return count > 0 ? `Episodes · ${count}` : 'Episodes';
  }
  if (kind === 'chapter') {
    return count > 0 ? `Chapters · ${count}` : 'Chapters';
  }
  if (format === 'single') return 'Track';
  return count > 0 ? `Tracks · ${count}` : 'Tracks';
}

/** Album / podcast / audiobook accept multiple files; single is one track. */
export function isMultiTrackAudioFormat(format: MusicReleaseFormat): boolean {
  return format === 'album' || format === 'podcast' || format === 'audiobook';
}

/** Base64 SHA-256 for NEP-177 `media_hash` (SDK client-build path). */
export async function sha256BlobBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  const hash = new Uint8Array(digest);
  let binary = '';
  for (let i = 0; i < hash.length; i++) {
    binary += String.fromCharCode(hash[i]!);
  }
  return btoa(binary);
}

export function musicTracksValid(
  format: MusicReleaseFormat,
  count: number
): boolean {
  if (format === 'single') return count === 1;
  if (format === 'podcast' || format === 'audiobook') {
    return count >= 1 && count <= DROP_AUDIO_MAX_TRACKS;
  }
  return count >= 2 && count <= DROP_AUDIO_MAX_TRACKS;
}

export function musicTracksInvalidMessage(format: MusicReleaseFormat): string {
  if (format === 'single') return 'Add one track for this single.';
  if (format === 'podcast') {
    return `Add 1–${DROP_AUDIO_MAX_TRACKS} episodes for this podcast (split long shows — each file ≤20 MB).`;
  }
  if (format === 'audiobook') {
    return `Add 1–${DROP_AUDIO_MAX_TRACKS} chapters for this audiobook (split by chapter — each file ≤20 MB).`;
  }
  return `Add 2–${DROP_AUDIO_MAX_TRACKS} tracks for an album.`;
}

/** Trim and clamp a track's lyrics before they are pinned; empty → undefined. */
export function normalizeTrackLyrics(
  raw: string | null | undefined,
  maxChars = DROP_LYRICS_MAX_CHARS
): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const trimmed = raw.replace(/\r\n/g, '\n').trimEnd();
  if (!trimmed.trim()) return undefined;
  if (trimmed.length <= maxChars) return trimmed;
  return trimmed.slice(0, maxChars);
}

export interface ScarcePlayableRef {
  cid: string;
  mime: string;
  title?: string;
  /** Pinned lyrics text file — see `track-lyrics.ts`. */
  lyricsCid?: string;
}

/**
 * Pair `uploadMany` results with the same-index track files / lyrics files.
 * Create UI order is `trackFiles` top→bottom; that order is what pins
 * into `extra.playable`.
 */
export function playableFromPinnedFiles(
  files: File[],
  uploaded: ReadonlyArray<{ cid: string }>,
  lyrics: ReadonlyArray<{ cid: string } | null | undefined> = []
): ScarcePlayableRef[] {
  const count = Math.min(files.length, uploaded.length);
  const playable: ScarcePlayableRef[] = [];
  for (let index = 0; index < count; index++) {
    const file = files[index]!;
    const cid = uploaded[index]!.cid.trim();
    if (!cid) continue;
    const title = trackTitleFromFile(file);
    const lyricsCid = lyrics[index]?.cid.trim();
    playable.push({
      cid,
      mime: file.type || 'audio/mpeg',
      ...(title ? { title } : {}),
      ...(lyricsCid ? { lyricsCid } : {}),
    });
  }
  return playable;
}
