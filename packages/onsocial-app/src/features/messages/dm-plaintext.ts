import {
  DM_V1_MAX_PLAINTEXT_BYTES,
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
  /** Reaction on an earlier message. Absent on ordinary messages. */
  reaction?: DmPlaintextReaction;
}

/** First row on the message drawer. Same six as the original tapbacks. */
export const DM_REACTION_QUICK = ['👍', '❤️', '😂', '😮', '😢', '🙏'] as const;

/** Extra picks behind More. Other colour hearts, 💯, cat, sprout, and a few more. */
export const DM_REACTION_MORE = [
  '💚',
  '💙',
  '💜',
  '🖤',
  '💯',
  '🔥',
  '🎉',
  '👏',
  '👀',
  '🐱',
  '🌱',
] as const;

export const DM_REACTION_EMOJI = [
  ...DM_REACTION_QUICK,
  ...DM_REACTION_MORE,
] as const;

export type DmReactionEmoji = (typeof DM_REACTION_EMOJI)[number];

export interface DmPlaintextReaction {
  messageId: string;
  emoji: string;
  remove?: boolean;
}

export function isDmReactionEmoji(value: string): boolean {
  return (DM_REACTION_EMOJI as readonly string[]).includes(value);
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

/** One photo or video on a message. */
export const DM_APP_MEDIA_MAX_FILES = 1;

/**
 * Attach check for the message dock. Post drafts keep the post checker.
 */
export function appendDmMediaFiles(
  current: readonly File[],
  incoming: FileList | readonly File[] | null
): { files: File[]; error: string | null } {
  const list = incoming ? Array.from(incoming) : [];
  if (list.length === 0) return { files: [...current], error: null };
  if (current.length >= DM_APP_MEDIA_MAX_FILES) {
    return { files: [...current], error: 'Attach one photo or video.' };
  }
  const next = [...current];
  let error: string | null = null;
  for (const file of list) {
    if (next.length >= DM_APP_MEDIA_MAX_FILES) {
      error = 'Attach one photo or video.';
      break;
    }
    if (!isDmMediaContentType(file.type)) {
      error = 'Attach a photo or video.';
      continue;
    }
    const tooLarge = dmMediaSizeError(file.size);
    if (tooLarge) {
      error = tooLarge;
      continue;
    }
    next.push(file);
  }
  return { files: next, error };
}

/**
 * Dock send checks. Empty string means there is nothing to send.
 * Null means the payload can go out.
 */
export function dmComposePayloadError(
  text: string,
  files: readonly File[]
): string | null {
  const trimmed = text.trim();
  const file = files[0] ?? null;
  if (!trimmed && !file) return '';
  if (files.length > 1) return 'Attach a photo or video.';
  if (new TextEncoder().encode(trimmed).length > DM_V1_MAX_PLAINTEXT_BYTES) {
    return 'Messages need to be 64 KB or smaller.';
  }
  if (file) {
    const tooLarge = dmMediaSizeError(file.size);
    if (tooLarge) return tooLarge;
  }
  return null;
}

function replyToMessageIdOf(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const id = value.trim();
  return id || undefined;
}

function reactionOf(value: unknown): DmPlaintextReaction | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const row = value as Record<string, unknown>;
  const messageId = replyToMessageIdOf(row.messageId);
  if (
    !messageId ||
    typeof row.emoji !== 'string' ||
    !isDmReactionEmoji(row.emoji)
  ) {
    return undefined;
  }
  return {
    messageId,
    emoji: row.emoji,
    ...(row.remove === true ? { remove: true } : {}),
  };
}

export function encodeDmPlaintext(input: DmPlaintext): string {
  const replyToMessageId = replyToMessageIdOf(input.replyToMessageId);
  const reaction = input.reaction ? reactionOf(input.reaction) : undefined;
  if (input.media.length === 0 && !replyToMessageId && !reaction) {
    return input.text;
  }
  return JSON.stringify({
    v: 1,
    domain: DM_PLAINTEXT_DOMAIN,
    text: input.text,
    media: input.media,
    ...(replyToMessageId ? { replyToMessageId } : {}),
    ...(reaction ? { reaction } : {}),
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
      reaction?: unknown;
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
    const reaction = reactionOf(value.reaction);
    return {
      text: typeof value.text === 'string' ? value.text : '',
      media,
      ...(replyToMessageId ? { replyToMessageId } : {}),
      ...(reaction ? { reaction } : {}),
    };
  } catch {
    return { text: raw, media: [] };
  }
}

export function dmPreviewLabel(body: DmPlaintext): string {
  if (body.reaction) {
    return body.reaction.remove
      ? 'Removed a reaction'
      : `Reacted ${body.reaction.emoji}`;
  }
  const text = body.text.trim();
  if (text) return text;
  const first = body.media[0];
  if (!first) return 'Encrypted message';
  return first.contentType.startsWith('video/') ? 'Video' : 'Photo';
}
