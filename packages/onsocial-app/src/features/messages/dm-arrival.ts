import type { DmMailboxMessage } from '@onsocial/sdk';
import {
  dmPreviewLabel,
  type DmPlaintext,
} from '@/features/messages/dm-plaintext';
import { APP_MESSAGES_PATH } from '@/lib/app-routes';

/** Same cadence as the open Messages mailbox. */
export const DM_ARRIVAL_POLL_MS = 4_000;
/** Long enough to read one line, short enough to leave the feed alone. */
export const DM_ARRIVAL_DISMISS_MS = 4_000;
export const DM_ARRIVAL_FALLBACK = 'New message';

export function dmArrivalPreview(
  body: DmPlaintext | 'sealed' | null | undefined
): string {
  if (!body || body === 'sealed') return DM_ARRIVAL_FALLBACK;
  const label = dmPreviewLabel(body).replace(/\s+/g, ' ').trim();
  if (!label || label === 'Encrypted message') return DM_ARRIVAL_FALLBACK;
  return label.length > 80 ? `${label.slice(0, 79)}…` : label;
}

/** Newest peer message this session has not already announced. */
export function newestUnseenPeerMessage(
  messages: readonly DmMailboxMessage[],
  viewerAccountId: string,
  seen: ReadonlySet<string>
): DmMailboxMessage | null {
  const viewer = viewerAccountId.trim().toLowerCase();
  let newest: DmMailboxMessage | null = null;
  for (const message of messages) {
    if (message.senderAccountId.trim().toLowerCase() === viewer) continue;
    if (seen.has(message.id)) continue;
    if (!newest || message.createdAt > newest.createdAt) newest = message;
  }
  return newest;
}

export function rememberDmArrivalIds(
  seen: Set<string>,
  messages: readonly DmMailboxMessage[]
): void {
  for (const message of messages) seen.add(message.id);
}

/** True while that conversation is the screen on show. */
export function dmArrivalThreadIsOpen(input: {
  pathname: string;
  search: string;
  conversationId: string;
  peerAccountId: string;
}): boolean {
  const path = input.pathname.replace(/\/+$/, '') || '/';
  if (path !== APP_MESSAGES_PATH) return false;
  const params = new URLSearchParams(
    input.search.startsWith('?') ? input.search.slice(1) : input.search
  );
  const thread = params.get('thread')?.trim() ?? '';
  if (thread && thread === input.conversationId) return true;
  const peer = params.get('peer')?.trim().toLowerCase() ?? '';
  return Boolean(peer && peer === input.peerAccountId.trim().toLowerCase());
}
