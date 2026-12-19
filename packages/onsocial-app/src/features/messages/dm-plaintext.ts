import {
  DM_V1_MEDIA_CONTENT_TYPES,
  isDmMediaContentType,
  type DmMediaContentType,
} from '@onsocial/sdk';

/** Sealed text that also carries media keys. Plain text stays plain text. */
export const DM_PLAINTEXT_DOMAIN = 'onsocial-dm-v1:body';

export interface DmPlaintextMedia {
  id: string;
  contentType: DmMediaContentType;
  /** Base64 secretbox IKM. Only travels inside the sealed message. */
  key: string;
  nonce: string;
}

export interface DmPlaintext {
  text: string;
  media: DmPlaintextMedia[];
  /** Earlier message this one answers. Absent on older payloads. */
  replyToMessageId?: string;
}

export function dmMediaAccept(): string {
  return DM_V1_MEDIA_CONTENT_TYPES.join(',');
}

/**
 * Composer file cap. Vercel rejects function bodies over 4.5 MB (4_718_592).
 */
export const DM_APP_MEDIA_MAX_BYTES = 4 * 1024 * 1024;

/**
 * Proxy body cap. A 4 MiB file becomes ciphertext plus a 16-byte AEAD tag
 * and multipart fields, so the route allows 64 KiB of that overhead
 * (4_259_840) and still stays under the 4.5 MB function limit.
 */
export const DM_APP_MEDIA_PROXY_MAX_BYTES = DM_APP_MEDIA_MAX_BYTES + 64 * 1024;

export function dmMediaSizeError(size: number): string | null {
  if (size > DM_APP_MEDIA_MAX_BYTES) {
    return 'Photos and videos need to be 4 MB or smaller.';
  }
  return null;
}

function replyToMessageIdOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const id = value.trim();
  return id || undefined;
}

export function encodeDmPlaintext(input: DmPlaintext): string {
  const replyToMessageId = replyToMessageIdOf(input.replyToMessageId);
  if (input.media.length === 0 && !replyToMessageId) return input.text;
  return JSON.stringify({
    v: 1,
    domain: DM_PLAINTEXT_DOMAIN,
    text: input.text,
    media: input.media,
    ...(replyToMessageId ? { replyToMessageId } : {}),
  });
}

export function decodeDmPlaintext(raw: string): DmPlaintext {
  if (!raw.startsWith('{')) return { text: raw, media: [] };
  try {
    const value = JSON.parse(raw) as {
      v?: unknown;
      domain?: unknown;
      text?: unknown;
      media?: unknown;
      replyToMessageId?: unknown;
    };
    if (value.v !== 1 || value.domain !== DM_PLAINTEXT_DOMAIN) {
      return { text: raw, media: [] };
    }
    const media = Array.isArray(value.media)
      ? value.media.flatMap((item) => {
          if (!item || typeof item !== 'object') return [];
          const row = item as Record<string, unknown>;
          if (
            typeof row.id !== 'string' ||
            typeof row.contentType !== 'string' ||
            !isDmMediaContentType(row.contentType) ||
            typeof row.key !== 'string' ||
            typeof row.nonce !== 'string'
          ) {
            return [];
          }
          return [
            {
              id: row.id,
              contentType: row.contentType,
              key: row.key,
              nonce: row.nonce,
            },
          ];
        })
      : [];
    const replyToMessageId = replyToMessageIdOf(value.replyToMessageId);
    return {
      text: typeof value.text === 'string' ? value.text : '',
      media,
      ...(replyToMessageId ? { replyToMessageId } : {}),
    };
  } catch {
    return { text: raw, media: [] };
  }
}

export function dmPreviewLabel(body: DmPlaintext): string {
  const text = body.text.trim();
  if (text) return text;
  const first = body.media[0];
  if (!first) return 'Encrypted message';
  return first.contentType.startsWith('video/') ? 'Video' : 'Photo';
}
