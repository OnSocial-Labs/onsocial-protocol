/**
 * Persist heavy-media pin results across refresh so creators don’t re-upload
 * after a successful prepare. Files themselves aren’t stored — CIDs are.
 * Drafts are scoped to account + template so a Writing pin can’t list as Art.
 */

import type { StorageUploadResponse } from '@onsocial/sdk';
import type { DropTemplateId } from '@/features/scarces/drop-templates';

export type DropPinDraftKind =
  | 'music'
  | 'writing'
  | 'large-set'
  | 'generate-job'
  | 'clip';

export type PinnedMusicDraft = {
  playable: Array<{
    cid: string;
    mime: string;
    title?: string;
    lyricsCid?: string;
  }>;
  coverCid: string;
  coverHash: string;
};

export type PinnedWritingDraft = {
  writingManifestCid: string;
  writingFormat: 'issue' | 'book';
  chapterCount: number;
  coverCid: string;
  coverHash: string;
  /** Manifest includes a whole-book PDF companion. */
  hasBookPdf?: boolean;
};

/** One optional clip on Art or Postcard. Kind stays the template — not audio. */
export type PinnedClipDraft = {
  playable: PinnedMusicDraft['playable'];
};

export type PinnedLargeSetDraft = {
  cid: string;
  ext: string;
  /** Piece count at pin time — needed when local files are gone after refresh. */
  pieceCount: number;
};

type DropPinDraftBase = {
  accountId: string;
  fingerprint: string;
  savedAt: number;
  /** Template that owned this pin — restored on hydrate. */
  templateId: string;
};

export type DropPinDraft =
  | (DropPinDraftBase & {
      kind: 'music';
      musicFormat: 'single' | 'album' | 'podcast' | 'audiobook';
      pinned: PinnedMusicDraft;
    })
  | (DropPinDraftBase & {
      kind: 'writing';
      writingFormat: 'issue' | 'book';
      pinned: PinnedWritingDraft;
    })
  | (DropPinDraftBase & {
      kind: 'large-set';
      pinned: PinnedLargeSetDraft;
    })
  | (DropPinDraftBase & {
      kind: 'generate-job';
      jobId: string;
    })
  | (DropPinDraftBase & {
      kind: 'clip';
      pinned: PinnedClipDraft;
    });

const STORAGE_KEY = 'onsocial.drop-pin-draft.v2';
/** Keep drafts long enough to survive “close and come back” the same day. */
export const DROP_PIN_DRAFT_TTL_MS = 24 * 60 * 60 * 1000;

export function fileFingerprint(file: File): string {
  return `${file.name}:${file.size}:${file.lastModified}`;
}

export function musicPinFingerprint(opts: {
  format: string;
  tracks: File[];
  lyrics: string[];
  cover: File;
}): string {
  return [
    'music',
    opts.format,
    opts.tracks.map(fileFingerprint).join('|'),
    opts.lyrics.map((line) => line.trim()).join('|'),
    fileFingerprint(opts.cover),
  ].join('::');
}

export function writingPinFingerprint(opts: {
  format: string;
  chapters: File[];
  cover: File;
  bookPdf?: File | null;
}): string {
  return [
    'writing',
    opts.format,
    opts.chapters.map(fileFingerprint).join('|'),
    fileFingerprint(opts.cover),
    ...(opts.bookPdf ? [fileFingerprint(opts.bookPdf)] : []),
  ].join('::');
}

export function clipPinFingerprint(file: File): string {
  return ['clip', fileFingerprint(file)].join('::');
}

export function largeSetPinFingerprint(files: File[]): string {
  return ['large-set', files.map(fileFingerprint).join('|')].join('::');
}

function readRaw(): DropPinDraft | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<DropPinDraft> & {
      kind?: string;
      pinned?: unknown;
    };
    if (
      !parsed ||
      typeof parsed.accountId !== 'string' ||
      typeof parsed.fingerprint !== 'string' ||
      typeof parsed.savedAt !== 'number' ||
      typeof parsed.templateId !== 'string' ||
      (parsed.kind !== 'music' &&
        parsed.kind !== 'writing' &&
        parsed.kind !== 'large-set' &&
        parsed.kind !== 'generate-job' &&
        parsed.kind !== 'clip')
    ) {
      return null;
    }
    if (parsed.kind === 'generate-job') {
      return typeof (parsed as { jobId?: unknown }).jobId === 'string' &&
        (parsed as { jobId: string }).jobId.trim()
        ? (parsed as DropPinDraft)
        : null;
    }
    if (!parsed.pinned || typeof parsed.pinned !== 'object') {
      return null;
    }
    return parsed as DropPinDraft;
  } catch {
    return null;
  }
}

function writeRaw(draft: DropPinDraft | null): void {
  if (typeof window === 'undefined') return;
  try {
    // Drop legacy v1 keys so old cross-kind drafts can’t resurface.
    window.localStorage.removeItem('onsocial.drop-pin-draft.v1');
    if (!draft) {
      window.localStorage.removeItem(STORAGE_KEY);
      return;
    }
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
  } catch {
    // Quota / private mode — pin still works in-session without resume.
  }
}

export function loadDropPinDraft(accountId: string): DropPinDraft | null {
  const draft = readRaw();
  if (!draft) return null;
  if (draft.accountId !== accountId) return null;
  if (Date.now() - draft.savedAt > DROP_PIN_DRAFT_TTL_MS) {
    writeRaw(null);
    return null;
  }
  return draft;
}

/**
 * Keep the one stored pin in step with the files on screen for `kind`.
 * `save` writes a live pin back only into an empty slot; `revive` resumes a
 * stored pin the files match; `clear` drops a stored pin they no longer match.
 */
/** The kind a stored pin brings back when it resumes. */
export function dropPinDraftTemplateId(
  draft: Pick<DropPinDraft, 'kind' | 'templateId'>
): DropTemplateId {
  switch (draft.kind) {
    case 'music':
      return 'audio';
    case 'writing':
      return 'writing';
    case 'clip':
      return draft.templateId === 'postcard' ? 'postcard' : 'art';
    default:
      return draft.templateId === 'custom' ? 'custom' : 'art';
  }
}

export function dropPinSyncStep(
  kind: DropPinDraftKind,
  heldFingerprint: string | null,
  print: string | null,
  stored: Pick<DropPinDraft, 'kind' | 'fingerprint'> | null
): 'save' | 'revive' | 'clear' | null {
  if (print == null) return null;
  if (heldFingerprint === print) return stored ? null : 'save';
  if (stored?.kind !== kind) return null;
  return stored.fingerprint === print ? 'revive' : 'clear';
}

export function saveDropPinDraft(draft: DropPinDraft): void {
  writeRaw({ ...draft, savedAt: Date.now() });
}

export function clearDropPinDraft(): void {
  writeRaw(null);
}

export function clearDropPinDraftIfKind(
  accountId: string | null | undefined,
  kind: DropPinDraftKind
): void {
  if (!accountId) {
    clearDropPinDraft();
    return;
  }
  const draft = loadDropPinDraft(accountId);
  if (draft?.kind === kind) clearDropPinDraft();
}

type PinnedFile = StorageUploadResponse;

type PinStorage = {
  upload(file: Blob, opts?: { signal?: AbortSignal }): Promise<PinnedFile>;
  uploadMany(
    files: Blob[],
    opts?: {
      signal?: AbortSignal;
      onUploaded?: (result: PinnedFile, index: number) => void;
    }
  ): Promise<PinnedFile[]>;
};

/** Files already pinned this session — a cancelled or failed run resumes. */
export type DropFilePinCache = WeakMap<Blob, PinnedFile>;

export async function pinFileOnce(
  storage: PinStorage,
  cache: DropFilePinCache,
  file: Blob,
  signal?: AbortSignal
): Promise<PinnedFile> {
  const held = cache.get(file);
  if (held) return held;
  const pinned = await storage.upload(file, { signal });
  cache.set(file, pinned);
  return pinned;
}

export async function pinFilesOnce(
  storage: PinStorage,
  cache: DropFilePinCache,
  files: readonly Blob[],
  signal?: AbortSignal
): Promise<PinnedFile[]> {
  const missing = files.filter((file) => !cache.has(file));
  if (missing.length > 0) {
    const uploaded = await storage.uploadMany(missing, {
      signal,
      onUploaded: (result, index) => cache.set(missing[index]!, result),
    });
    missing.forEach((file, index) => cache.set(file, uploaded[index]!));
  }
  return files.map((file) => cache.get(file)!);
}

/** Pin the files that exist; a `null` slot stays `null` in the result. */
export async function pinOptionalFilesOnce(
  storage: PinStorage,
  cache: DropFilePinCache,
  files: ReadonlyArray<Blob | null>,
  signal?: AbortSignal
): Promise<Array<PinnedFile | null>> {
  const present = files.filter((file): file is Blob => file != null);
  if (present.length === 0) return files.map(() => null);
  await pinFilesOnce(storage, cache, present, signal);
  return files.map((file) => (file ? cache.get(file)! : null));
}
