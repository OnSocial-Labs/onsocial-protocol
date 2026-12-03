import type { MediaRef } from '@onsocial/sdk';
import {
  POST_QUOTE_PREVIEW_CHARS,
  truncatePostPreview,
} from '@/lib/post-display';
import { resolveProfileMediaUrl } from '@/lib/profile-display';

export const POST_VIDEO_MAX_SECONDS = 120;
/** Inbound size before gateway encode (encoded pin ≤ 50 MB). */
export const POST_VIDEO_MAX_BYTES = 200 * 1024 * 1024;
export const POST_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const POST_MEDIA_MAX_FILES = 4;

const POST_IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** QuickTime/HEVC from phones is accepted; gateway re-encodes to H.264 MP4. */
const POST_VIDEO_MIMES = new Set([
  'video/mp4',
  'video/webm',
  'video/quicktime',
]);

export interface PostMediaItem {
  url: string;
  mime: string;
  cid?: string;
  alt?: string;
  /** Intrinsic pixel size when the uploader persisted renderer hints. */
  width?: number;
  height?: number;
  /** Still URL for video — feed stand-in before the first decoded frame. */
  posterUrl?: string;
}

/** Intrinsic width/height ratio from persisted hints, when present + sane. */
export function postMediaItemRatio(
  item: Pick<PostMediaItem, 'width' | 'height'>
): number | null {
  const { width, height } = item;
  if (
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    return null;
  }
  return width / height;
}

export function isPostImageMime(mime: string | null | undefined): boolean {
  if (!mime) return false;
  return POST_IMAGE_MIMES.has(mime.toLowerCase());
}

export function isPostVideoMime(mime: string | null | undefined): boolean {
  if (!mime) return false;
  return POST_VIDEO_MIMES.has(mime.toLowerCase());
}

/** Render-time video check — accept any video/* from stored media refs. */
export function isRenderablePostVideoMime(
  mime: string | null | undefined
): boolean {
  if (!mime) return false;
  return mime.toLowerCase().startsWith('video/');
}

/** Video item — mime first, then common file extensions when mime is missing. */
export function isRenderablePostVideo(item: {
  mime?: string | null;
  url?: string | null;
}): boolean {
  if (isRenderablePostVideoMime(item.mime)) return true;
  const url = item.url?.trim().toLowerCase() ?? '';
  if (!url) return false;
  return /\.(mp4|webm|mov|m4v)(\?|#|$)/.test(url);
}

/** Render-time audio check — accept any audio/* from stored media refs. */
export function isRenderablePostAudioMime(
  mime: string | null | undefined
): boolean {
  if (!mime) return false;
  return mime.toLowerCase().startsWith('audio/');
}

/** Video or audio — never the NEP-177 still cover. */
export function isRenderablePostPlayableMime(
  mime: string | null | undefined
): boolean {
  return isRenderablePostVideoMime(mime) || isRenderablePostAudioMime(mime);
}

/** Still frames only — never video or audio. */
export function postStillImages(
  items: readonly PostMediaItem[]
): PostMediaItem[] {
  return items.filter((item) => !isRenderablePostPlayableMime(item.mime));
}

/** Images + video for the shared media-face enlarge (not audio). */
export function postVisualMedia(
  items: readonly PostMediaItem[]
): PostMediaItem[] {
  return items.filter((item) => !isRenderablePostAudioMime(item.mime));
}

/** Index into `postVisualMedia(items)` for a media-strip index, or `-1`. */
export function postVisualMediaIndex(
  items: readonly PostMediaItem[],
  mediaIndex: number
): number {
  const item = items[mediaIndex];
  if (!item || isRenderablePostAudioMime(item.mime)) return -1;
  let visualIndex = -1;
  for (let i = 0; i <= mediaIndex; i += 1) {
    const entry = items[i];
    if (entry && !isRenderablePostAudioMime(entry.mime)) visualIndex += 1;
  }
  return visualIndex;
}

/** Index into `postStillImages(items)` for a media-strip index, or `-1`. */
export function postStillImageIndex(
  items: readonly PostMediaItem[],
  mediaIndex: number
): number {
  const item = items[mediaIndex];
  if (!item || isRenderablePostPlayableMime(item.mime)) return -1;
  let stillIndex = -1;
  for (let i = 0; i <= mediaIndex; i += 1) {
    const entry = items[i];
    if (entry && !isRenderablePostPlayableMime(entry.mime)) stillIndex += 1;
  }
  return stillIndex;
}

export type FeedMediaActivate =
  | { kind: 'enlarge'; mediaIndex: number }
  | { kind: 'none' };

/**
 * Feed or open-post tile tap: image / video open the shared media-face.
 */
export function resolveFeedMediaActivate(
  items: readonly PostMediaItem[],
  mediaIndex: number,
  options: { mediaFocused?: boolean } = {}
): FeedMediaActivate {
  void options;
  const mediaIndexInVisual = postVisualMediaIndex(items, mediaIndex);
  if (mediaIndexInVisual < 0) return { kind: 'none' };
  return { kind: 'enlarge', mediaIndex: mediaIndexInVisual };
}

/** Step one still. Stops at the ends — never wraps. */
export function stepFeedPhotoIndex(
  current: number,
  last: number,
  delta: -1 | 1
): number {
  if (last < 0) return 0;
  return Math.min(last, Math.max(0, current + delta));
}

/** Snap-page index from a horizontal photo track. */
export function feedPhotoIndexFromScroll(
  scrollLeft: number,
  pageWidth: number,
  last: number
): number {
  if (last < 0 || pageWidth <= 0) return 0;
  return Math.min(last, Math.max(0, Math.round(scrollLeft / pageWidth)));
}

export function feedPhotoScrollLeft(index: number, pageWidth: number): number {
  if (pageWidth <= 0 || !Number.isFinite(index)) return 0;
  return Math.max(0, Math.floor(index)) * pageWidth;
}

/** Format seconds as `0:12` / `1:05` for quote thumbs. */
export function formatMediaDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '';
  const total = Math.round(seconds);
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/** Quote inset body copy — hard cap with ellipsis. */
export function truncateQuoteText(
  text: string,
  maxChars = POST_QUOTE_PREVIEW_CHARS
): string {
  return truncatePostPreview(text, maxChars);
}

export function isPostMediaMime(mime: string): boolean {
  return isPostImageMime(mime) || isPostVideoMime(mime);
}

/** Optimistic / write-path kind when attaching files. */
export function mediaKindFromFile(file: File): 'image' | 'video' | undefined {
  const mime = file.type.toLowerCase();
  if (isPostVideoMime(mime) || mime.startsWith('video/')) return 'video';
  if (isPostImageMime(mime) || mime.startsWith('image/')) return 'image';
  return undefined;
}

/**
 * When writing media, override inherited parent/room `kind` so SDK
 * `inferKind` does not keep `text` (etc.) over image/video.
 */
export function applyMediaKindOverride<T extends { kind?: string }>(
  meta: T,
  files: File[]
): T {
  if (files.length === 0) return meta;
  const kind = mediaKindFromFile(files[0]!);
  if (kind) return { ...meta, kind };
  const rest = { ...meta };
  delete rest.kind;
  return rest as T;
}

function asMediaRef(
  entry: unknown
): (MediaRef & { previewUrl?: string; poster?: string }) | null {
  if (typeof entry === 'string') {
    const trimmed = entry.trim();
    if (!trimmed) return null;
    if (trimmed.startsWith('ipfs://')) {
      return { cid: trimmed.slice('ipfs://'.length), mime: 'image/*' };
    }
    if (/^https?:\/\//i.test(trimmed)) {
      return { cid: trimmed, mime: 'image/*', previewUrl: trimmed };
    }
    return null;
  }
  if (!entry || typeof entry !== 'object') return null;
  const record = entry as Record<string, unknown>;
  const cid = typeof record.cid === 'string' ? record.cid.trim() : '';
  const mime =
    typeof record.mime === 'string' && record.mime.trim()
      ? record.mime.trim()
      : 'image/*';
  if (!cid && typeof record.previewUrl !== 'string') return null;
  const poster =
    typeof record.poster === 'string' && record.poster.trim()
      ? record.poster.trim()
      : undefined;
  return {
    cid: cid || 'preview',
    mime,
    ...(typeof record.size === 'number' ? { size: record.size } : {}),
    ...(typeof record.width === 'number' ? { width: record.width } : {}),
    ...(typeof record.height === 'number' ? { height: record.height } : {}),
    ...(typeof record.alt === 'string' ? { alt: record.alt } : {}),
    ...(typeof record.previewUrl === 'string'
      ? { previewUrl: record.previewUrl }
      : {}),
    ...(poster ? { poster } : {}),
  };
}

function resolveMediaUrl(
  ref: MediaRef & { previewUrl?: string }
): string | null {
  if (ref.previewUrl?.trim()) return ref.previewUrl.trim();
  if (ref.cid.startsWith('http://') || ref.cid.startsWith('https://')) {
    return ref.cid;
  }
  return resolveProfileMediaUrl(`ipfs://${ref.cid}`);
}

function resolvePosterUrl(poster: string | undefined): string | undefined {
  const trimmed = poster?.trim();
  if (!trimmed) return undefined;
  // Only bare cid / ipfs:// — never trust http(s) or blob stand-ins.
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('blob:')) {
    return undefined;
  }
  if (trimmed.startsWith('ipfs://')) {
    return resolveProfileMediaUrl(trimmed) ?? undefined;
  }
  return resolveProfileMediaUrl(`ipfs://${trimmed}`) ?? undefined;
}

/** Parse post body media for feed/detail rendering (images + video). */
export function parsePostMedia(
  value: string | null | undefined
): PostMediaItem[] {
  const trimmed = value?.trim();
  if (!trimmed) return [];

  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    return [];
  }

  const raw = Array.isArray(parsed.media) ? parsed.media : [];
  const items: PostMediaItem[] = [];
  for (const entry of raw) {
    const ref = asMediaRef(entry);
    if (!ref) continue;
    const url = resolveMediaUrl(ref);
    if (!url) continue;
    const posterUrl = resolvePosterUrl(ref.poster);
    items.push({
      url,
      mime: ref.mime,
      cid: ref.cid === 'preview' ? undefined : ref.cid,
      alt: ref.alt,
      ...(typeof ref.width === 'number' &&
      Number.isFinite(ref.width) &&
      ref.width > 0
        ? { width: ref.width }
        : {}),
      ...(typeof ref.height === 'number' &&
      Number.isFinite(ref.height) &&
      ref.height > 0
        ? { height: ref.height }
        : {}),
      ...(posterUrl ? { posterUrl } : {}),
    });
    if (items.length >= POST_MEDIA_MAX_FILES) break;
  }
  return items;
}

function readVideoDurationSeconds(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.onloadedmetadata = () => {
      URL.revokeObjectURL(url);
      resolve(Number.isFinite(video.duration) ? video.duration : 0);
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Could not read video metadata.'));
    };
    video.src = url;
  });
}

const localPreviewUrls = new WeakMap<File, string>();

/** Stable blob preview for compose surfaces (compact dock + full sheet). */
export function postMediaLocalPreviewUrl(file: File): string {
  const cached = localPreviewUrls.get(file);
  if (cached) return cached;
  const url = URL.createObjectURL(file);
  localPreviewUrls.set(file, url);
  return url;
}

export function postMediaRevokeLocalPreviewUrl(file: File): void {
  const url = localPreviewUrls.get(file);
  if (!url) return;
  URL.revokeObjectURL(url);
  localPreviewUrls.delete(file);
}

export function postMediaPreviewEntriesFromFiles(files: readonly File[]) {
  return files.map((file) => ({
    url: postMediaLocalPreviewUrl(file),
    mime: file.type || 'application/octet-stream',
  }));
}

/** Merge validated uploads into a post media list (max POST_MEDIA_MAX_FILES). */
export async function appendPostMediaFiles(
  current: readonly File[],
  incoming: FileList | File[] | null
): Promise<{ files: File[]; error: string | null }> {
  const list = incoming
    ? Array.from(incoming instanceof FileList ? incoming : incoming)
    : [];
  if (list.length === 0) {
    return { files: [...current], error: null };
  }

  const candidates: File[] = [];
  let error: string | null = null;

  for (const file of list) {
    if (candidates.length + current.length >= POST_MEDIA_MAX_FILES) break;
    const validationError = await validatePostMediaFile(file);
    if (validationError) {
      error = validationError;
      continue;
    }
    candidates.push(file);
  }

  const room = Math.max(0, POST_MEDIA_MAX_FILES - current.length);
  const take = candidates.slice(0, room);
  if (room === 0) {
    return {
      files: [...current],
      error: error ?? `You can attach up to ${POST_MEDIA_MAX_FILES} files.`,
    };
  }
  if (candidates.length > room) {
    error = error ?? `You can attach up to ${POST_MEDIA_MAX_FILES} files.`;
  }
  return {
    files: [...current, ...take].slice(0, POST_MEDIA_MAX_FILES),
    error,
  };
}

export async function validatePostMediaFile(
  file: File
): Promise<string | null> {
  const mime = file.type.toLowerCase();
  if (!isPostMediaMime(mime)) {
    return 'Use a JPG, PNG, WebP, MP4, WebM, or MOV file.';
  }
  if (isPostImageMime(mime)) {
    if (file.size > POST_IMAGE_MAX_BYTES) {
      return 'Photo must be 5 MB or smaller.';
    }
    return null;
  }
  if (file.size > POST_VIDEO_MAX_BYTES) {
    return `Video must be ${Math.round(POST_VIDEO_MAX_BYTES / (1024 * 1024))} MB or smaller.`;
  }
  try {
    const duration = await readVideoDurationSeconds(file);
    if (duration > POST_VIDEO_MAX_SECONDS + 0.25) {
      return `Video must be ${POST_VIDEO_MAX_SECONDS} seconds or shorter.`;
    }
  } catch {
    return 'Could not read that video file.';
  }
  return null;
}

/** Longest edge of a captured video frame — keeps the cover upload small. */
const POSTER_FRAME_MAX_EDGE = 1080;
const POSTER_FRAME_TIMEOUT_MS = 12_000;

export class PosterFrameError extends Error {
  constructor(message = 'Could not read a frame from that video.') {
    super(message);
    this.name = 'PosterFrameError';
  }
}

export interface CaptureVideoPosterOptions {
  /** Seek target in seconds. Defaults to a short sample into the clip. */
  atSeconds?: number;
  fileName?: string;
}

/**
 * Default seek when the creator has not scrubbed yet — frame zero is often
 * black, so sample slightly into the clip (capped at 1s).
 */
export function defaultPosterSeekSeconds(duration: number): number {
  if (!Number.isFinite(duration) || duration <= 0) return 0;
  return Math.min(duration / 2, 1);
}

/** Probe duration for the frame scrubber. Rejects on load / timeout errors. */
export async function probeVideoDuration(url: string): Promise<number> {
  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';
  video.src = url;
  try {
    return await new Promise<number>((resolve, reject) => {
      const timer = window.setTimeout(
        () => reject(new PosterFrameError()),
        POSTER_FRAME_TIMEOUT_MS
      );
      const settle = (run: () => void) => {
        window.clearTimeout(timer);
        run();
      };
      video.onerror = () => settle(() => reject(new PosterFrameError()));
      video.onloadedmetadata = () => {
        const duration = Number.isFinite(video.duration) ? video.duration : 0;
        settle(() => resolve(Math.max(0, duration)));
      };
    });
  } finally {
    video.onerror = null;
    video.onloadedmetadata = null;
    video.removeAttribute('src');
    video.load();
  }
}

/**
 * Grab a still from an already-loaded `<video>` element. Prefer this when
 * the creator is scrubbing an on-screen preview — no second network load.
 */
export async function captureVideoElementFrame(
  video: HTMLVideoElement,
  fileName = 'cover.jpg'
): Promise<File> {
  const width = video.videoWidth;
  const height = video.videoHeight;
  if (!width || !height) throw new PosterFrameError();
  const scale = Math.min(1, POSTER_FRAME_MAX_EDGE / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(width * scale);
  canvas.height = Math.round(height * scale);
  const context = canvas.getContext('2d');
  if (!context) throw new PosterFrameError();
  try {
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
  } catch {
    throw new PosterFrameError();
  }

  const blob = await new Promise<Blob | null>((resolve) => {
    try {
      canvas.toBlob(resolve, 'image/jpeg', 0.9);
    } catch {
      resolve(null);
    }
  });
  if (!blob) throw new PosterFrameError();
  return new File([blob], fileName, { type: 'image/jpeg' });
}

/**
 * Grab a still frame from a video URL as a JPEG file. Used as the NEP-177
 * cover for video posts — wallets only render still images, so a scarce
 * minted from a clip needs a frame (or a chosen photo) to show.
 *
 * Requires the media host to allow cross-origin reads; a tainted canvas
 * throws `PosterFrameError` so callers can fall back to a photo picker.
 */
export async function captureVideoPosterFrame(
  url: string,
  options: CaptureVideoPosterOptions | string = {}
): Promise<File> {
  // Legacy callers passed the file name as the second argument.
  const opts: CaptureVideoPosterOptions =
    typeof options === 'string' ? { fileName: options } : options;
  const fileName = opts.fileName ?? 'cover.jpg';

  const video = document.createElement('video');
  video.crossOrigin = 'anonymous';
  video.muted = true;
  video.playsInline = true;
  video.preload = 'auto';
  video.src = url;

  try {
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(
        () => reject(new PosterFrameError()),
        POSTER_FRAME_TIMEOUT_MS
      );
      const settle = (run: () => void) => {
        window.clearTimeout(timer);
        run();
      };
      video.onerror = () => settle(() => reject(new PosterFrameError()));
      video.onseeked = () => settle(resolve);
      video.onloadeddata = () => {
        const duration = Number.isFinite(video.duration) ? video.duration : 0;
        const requested =
          typeof opts.atSeconds === 'number' && Number.isFinite(opts.atSeconds)
            ? opts.atSeconds
            : defaultPosterSeekSeconds(duration);
        const target =
          duration > 0
            ? Math.min(Math.max(0, requested), Math.max(0, duration - 0.05))
            : 0;
        if (target <= 0 && video.currentTime === 0) settle(resolve);
        else video.currentTime = target;
      };
    });

    return await captureVideoElementFrame(video, fileName);
  } finally {
    video.onerror = null;
    video.onseeked = null;
    video.onloadeddata = null;
    video.removeAttribute('src');
    video.load();
  }
}

/** Optimistic media entries with local blob preview URLs. */
export function buildOptimisticMediaEntries(
  files: File[]
): Array<MediaRef & { previewUrl: string }> {
  return files.slice(0, POST_MEDIA_MAX_FILES).map((file) => ({
    cid: 'preview',
    mime: file.type || 'application/octet-stream',
    size: file.size,
    previewUrl: URL.createObjectURL(file),
  }));
}

/** Revoke blob: preview URLs embedded in an optimistic post body. */
export function revokeOptimisticMediaPreviewUrls(
  value: string | null | undefined
): void {
  const trimmed = value?.trim();
  if (!trimmed) return;
  let parsed: Record<string, unknown>;
  try {
    parsed = JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    return;
  }
  const raw = Array.isArray(parsed.media) ? parsed.media : [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const previewUrl = (entry as { previewUrl?: unknown }).previewUrl;
    if (typeof previewUrl !== 'string' || !previewUrl.startsWith('blob:')) {
      continue;
    }
    URL.revokeObjectURL(previewUrl);
  }
}

/**
 * Revoke preview blobs for rows present in `previous` but not in `next`
 * (optimistic rows dropped after indexer catch-up or feed refresh).
 */
export function revokeDroppedOptimisticMedia(
  previous: Array<{ accountId: string; postId: string; value: string }>,
  next: Array<{ accountId: string; postId: string }>
): void {
  const nextKeys = new Set(next.map((row) => `${row.accountId}:${row.postId}`));
  for (const row of previous) {
    if (nextKeys.has(`${row.accountId}:${row.postId}`)) continue;
    revokeOptimisticMediaPreviewUrls(row.value);
  }
}

/**
 * Wide enough to take the full-width row in a 3-up collage.
 * Shared by the small quote thumb and the opened post collage.
 */
export const COLLAGE_WIDE_RATIO = 1.2;

export type CollageHero = { mode: 'wide' | 'tall'; index: number };

/**
 * 3-up placement. A photo at least {@link COLLAGE_WIDE_RATIO} wide spans the
 * top row. Otherwise the tallest sits on the left. Unknown sizes default to
 * the first photo on top so the collage does not flash to the left.
 */
export function collageHero(
  count: number,
  ratios: Array<number | null | undefined>
): CollageHero | null {
  if (count !== 3) return null;
  let wideIndex = 0;
  let tallIndex = 0;
  let widest = -Infinity;
  let tallest = Infinity;
  let known = false;
  ratios.forEach((ratio, index) => {
    if (ratio == null || !Number.isFinite(ratio) || ratio <= 0) return;
    known = true;
    if (ratio > widest) {
      widest = ratio;
      wideIndex = index;
    }
    if (ratio < tallest) {
      tallest = ratio;
      tallIndex = index;
    }
  });
  if (!known || widest >= COLLAGE_WIDE_RATIO) {
    return { mode: 'wide', index: known ? wideIndex : 0 };
  }
  return { mode: 'tall', index: tallIndex };
}

/** Grid placement for one cell of a 3-up collage. */
export function collageCellStyle(
  index: number,
  count: number,
  hero: CollageHero | null
): { gridColumn: string; gridRow: string } | undefined {
  if (count !== 3 || !hero) return undefined;
  const rest = [0, 1, 2].filter((slot) => slot !== hero.index);
  if (hero.mode === 'wide') {
    if (index === hero.index) return { gridColumn: '1 / -1', gridRow: '1' };
    if (index === rest[0]) return { gridColumn: '1', gridRow: '2' };
    return { gridColumn: '2', gridRow: '2' };
  }
  if (index === hero.index) return { gridColumn: '1', gridRow: '1 / -1' };
  if (index === rest[0]) return { gridColumn: '2', gridRow: '1' };
  return { gridColumn: '2', gridRow: '2' };
}

/** Class names for the photo collage. Several photos stay a collage on the opened post too. */
export function postMediaStripClassName(options: {
  count: number;
  focused?: boolean;
  page?: boolean;
  quote?: boolean;
  /** 3-up size discovery: wide photo on top, or the tallest on the left. */
  layout?: 'wide' | 'tall' | null;
}): string {
  const count = Math.min(Math.max(options.count, 1), POST_MEDIA_MAX_FILES);
  const multi = count > 1;
  return [
    'post-media-strip',
    `post-media-strip--${count}`,
    multi ? 'is-collage' : '',
    options.layout ? `is-${options.layout}` : '',
    options.quote ? 'is-quote' : '',
    options.focused ? 'is-focused' : '',
    options.page ? 'is-page' : '',
  ]
    .filter(Boolean)
    .join(' ');
}

/** Open thread focused on a media tile (`?mi=`). */
export function appendPostMediaIndex(href: string, mediaIndex = 0): string {
  if (!Number.isFinite(mediaIndex) || mediaIndex <= 0) return href;
  const separator = href.includes('?') ? '&' : '?';
  return `${href}${separator}mi=${Math.floor(mediaIndex)}`;
}

/** Append `?media=unmute` (+ optional tile index) for list → thread video. */
export function appendPostMediaUnmute(href: string, mediaIndex = 0): string {
  const separator = href.includes('?') ? '&' : '?';
  let next = `${href}${separator}media=unmute`;
  if (Number.isFinite(mediaIndex) && mediaIndex > 0) {
    next += `&mi=${Math.floor(mediaIndex)}`;
  }
  return next;
}

export function readPostMediaUnmuteIndex(searchParams: {
  get(name: string): string | null;
}): number {
  const raw = searchParams.get('mi');
  if (!raw) return 0;
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isFinite(parsed) || parsed < 0) return 0;
  return Math.min(parsed, POST_MEDIA_MAX_FILES - 1);
}
