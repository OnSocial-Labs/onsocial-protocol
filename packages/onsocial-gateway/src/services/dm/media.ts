import { createHash } from 'node:crypto';
import {
  DM_V1_MAX_MEDIA_BYTES,
  DM_V1_MEDIA_DOMAIN,
  SECRETBOX_NONCE_BYTES,
  base64ToBytes,
  isDmMediaContentType,
} from '@onsocial/sdk';
import { DmMailboxError } from './errors.js';
import { readDmMediaS3Config, S3MediaStore } from './s3.js';
import { dmStore, type StoredMedia } from './store.js';
import type { DmDeviceContext } from './service.js';

export interface DmMediaObjectStore {
  put(key: string, body: Uint8Array): Promise<void>;
  get(key: string): Promise<Uint8Array>;
}

const MEDIA_ID_RE = /^[A-Za-z0-9_-]{8,80}$/;

let maxBytesOverride: number | null = null;
let storeOverride: DmMediaObjectStore | null = null;
let forceUnconfigured = false;

export function dmMediaMaxBytes(): number {
  return maxBytesOverride ?? DM_V1_MAX_MEDIA_BYTES;
}

export function dmMediaConfigured(): boolean {
  if (forceUnconfigured) return false;
  if (storeOverride) return true;
  return readDmMediaS3Config() !== null;
}

export function dmMediaObjects(): DmMediaObjectStore {
  if (storeOverride) return storeOverride;
  const config = readDmMediaS3Config();
  if (!config) {
    throw new DmMailboxError(
      503,
      'MEDIA_UNAVAILABLE',
      'Encrypted media storage is not configured'
    );
  }
  return new S3MediaStore(config);
}

/** Test-only. Production reads the five DM_MEDIA_S3_* env vars. */
export function __setDmMediaBackendForTests(input: {
  store?: DmMediaObjectStore | null;
  maxBytes?: number | null;
  unconfigured?: boolean;
}): void {
  storeOverride = input.store ?? null;
  maxBytesOverride = input.maxBytes ?? null;
  forceUnconfigured = input.unconfigured ?? false;
}

export interface UploadedMediaFile {
  bytes: Buffer;
}

export async function uploadDmMedia(input: {
  device: DmDeviceContext;
  id: string;
  contentType: string;
  nonce: string;
  file: UploadedMediaFile | undefined;
}): Promise<StoredMedia> {
  if (!dmMediaConfigured()) {
    throw new DmMailboxError(
      503,
      'MEDIA_UNAVAILABLE',
      'Encrypted media storage is not configured'
    );
  }
  if (!MEDIA_ID_RE.test(input.id)) {
    throw new DmMailboxError(400, 'MALFORMED', 'Media id is invalid');
  }
  const contentType = normalizeContentType(input.contentType);
  if (!isDmMediaContentType(contentType)) {
    throw new DmMailboxError(
      400,
      'MEDIA_TYPE',
      'Media content type must be an image or video'
    );
  }
  const nonce = base64ToBytes(input.nonce);
  if (!nonce || nonce.length !== SECRETBOX_NONCE_BYTES) {
    throw new DmMailboxError(400, 'MALFORMED', 'Media nonce must be 24 bytes');
  }
  const bytes = input.file?.bytes;
  if (!bytes || bytes.length === 0) {
    throw new DmMailboxError(400, 'MALFORMED', 'Media file is required');
  }
  if (bytes.length > dmMediaMaxBytes()) {
    throw new DmMailboxError(413, 'MEDIA_TOO_LARGE', 'Media is too large');
  }
  const existing = await dmStore().getMedia(input.id);
  if (existing) {
    throw new DmMailboxError(409, 'DUPLICATE', 'Media id already exists');
  }
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  const objectKey = `dm-v1/${input.device.accountId}/${input.id}`;
  const row: StoredMedia = {
    id: input.id,
    ownerAccountId: input.device.accountId,
    ownerDeviceId: input.device.deviceId,
    contentType,
    byteLength: bytes.length,
    ciphertextSha256: sha256,
    nonce: input.nonce,
    objectKey,
    createdAt: new Date().toISOString(),
  };
  await dmMediaObjects().put(objectKey, bytes);
  await dmStore().insertMedia(row);
  return row;
}

export function dmMediaAuthBody(input: {
  id: string;
  contentType: string;
  nonce: string;
  file: Buffer;
}): Record<string, unknown> {
  return {
    v: 1,
    domain: DM_V1_MEDIA_DOMAIN,
    id: input.id,
    contentType: normalizeContentType(input.contentType),
    nonce: input.nonce,
    sha256: createHash('sha256').update(input.file).digest('hex'),
    byteLength: input.file.length,
  };
}

export async function downloadDmMedia(id: string): Promise<{
  media: StoredMedia;
  bytes: Uint8Array;
}> {
  if (!dmMediaConfigured()) {
    throw new DmMailboxError(
      503,
      'MEDIA_UNAVAILABLE',
      'Encrypted media storage is not configured'
    );
  }
  if (!MEDIA_ID_RE.test(id)) {
    throw new DmMailboxError(400, 'MALFORMED', 'Media id is invalid');
  }
  const media = await dmStore().getMedia(id);
  if (!media) {
    throw new DmMailboxError(404, 'NOT_FOUND', 'Media not found');
  }
  let bytes: Uint8Array;
  try {
    bytes = await dmMediaObjects().get(media.objectKey);
  } catch {
    throw new DmMailboxError(
      502,
      'MEDIA_FETCH_FAILED',
      'Media could not be read'
    );
  }
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== media.ciphertextSha256 || bytes.length !== media.byteLength) {
    throw new DmMailboxError(
      502,
      'MEDIA_FETCH_FAILED',
      'Media could not be read'
    );
  }
  return { media, bytes };
}

function normalizeContentType(value: string): string {
  return value.trim().toLowerCase().split(';')[0]?.trim() ?? '';
}

export function publicMedia(row: StoredMedia): {
  id: string;
  contentType: string;
  byteLength: number;
  sha256: string;
  nonce: string;
  createdAt: string;
} {
  return {
    id: row.id,
    contentType: row.contentType,
    byteLength: row.byteLength,
    sha256: row.ciphertextSha256,
    nonce: row.nonce,
    createdAt: row.createdAt,
  };
}
