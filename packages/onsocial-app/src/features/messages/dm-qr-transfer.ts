import {
  openHistoryGrantText,
  type DmDeviceKeys,
  type DmHistoryGrant,
  type DmMailboxMessage,
} from '@onsocial/sdk';
import type { RestoredHistoryItem } from '@/features/messages/dm-history-store';

export async function eachMailboxPage(
  list: (cursor?: string) => Promise<{
    messages: DmMailboxMessage[];
    nextCursor: string | null;
  }>
): Promise<DmMailboxMessage[]> {
  const all: DmMailboxMessage[] = [];
  let cursor: string | undefined;
  do {
    const page = await list(cursor);
    all.push(...page.messages);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);
  return all;
}

export async function ingestQrGrants(input: {
  grants: readonly DmHistoryGrant[];
  reader: DmDeviceKeys;
  token: string;
  nowMs: number;
  senderKey: (senderDeviceId: string) => Promise<Uint8Array | null>;
}): Promise<{
  items: RestoredHistoryItem[];
  ackIds: string[];
  skipped: number;
}> {
  const items: RestoredHistoryItem[] = [];
  const ackIds: string[] = [];
  let skipped = 0;
  for (const grant of input.grants) {
    if (grant.token !== input.token || grant.exp <= input.nowMs) {
      skipped += 1;
      continue;
    }
    const sender = await input.senderKey(grant.senderDeviceId);
    if (!sender) {
      skipped += 1;
      continue;
    }
    try {
      const text = openHistoryGrantText({
        grant,
        reader: input.reader,
        senderPublicKey: sender,
        nowMs: input.nowMs,
        token: input.token,
      });
      items.push({
        id: grant.messageId,
        conversationId: grant.conversationId ?? '',
        senderAccountId: grant.accountId,
        recipientAccountId: grant.recipientAccountId ?? grant.accountId,
        createdAt:
          grant.messageCreatedAt ?? new Date(input.nowMs).toISOString(),
        text,
      });
      ackIds.push(grant.id);
    } catch {
      skipped += 1;
    }
  }
  return { items, ackIds, skipped };
}
