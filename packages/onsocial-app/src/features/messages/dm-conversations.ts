import { dmConversationId, type DmMailboxMessage } from '@onsocial/sdk';

export function dmPeerAccountId(
  conversationId: string,
  viewerAccountId: string
): string | null {
  const [left, right] = conversationId.split('::');
  if (!left || !right) return null;
  const viewer = viewerAccountId.trim().toLowerCase();
  if (left === viewer) return right;
  if (right === viewer) return left;
  return null;
}

export function dmThreadIdFor(
  viewerAccountId: string,
  peerAccountId: string
): string {
  return dmConversationId(
    viewerAccountId.trim().toLowerCase(),
    peerAccountId.trim().toLowerCase()
  );
}

/** Newest message in each conversation, in inbox order. */
export function groupDmInbox(
  messages: readonly DmMailboxMessage[]
): DmMailboxMessage[] {
  const latest = new Map<string, DmMailboxMessage>();
  for (const message of messages) {
    const current = latest.get(message.conversationId);
    if (!current || message.createdAt > current.createdAt) {
      latest.set(message.conversationId, message);
    }
  }
  return [...latest.values()].sort((a, b) =>
    a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0
  );
}

export function messagesInThread(
  messages: readonly DmMailboxMessage[],
  conversationId: string
): DmMailboxMessage[] {
  return messages
    .filter((message) => message.conversationId === conversationId)
    .sort((a, b) =>
      a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0
    );
}
