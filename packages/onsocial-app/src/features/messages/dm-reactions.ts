import {
  DM_REACTION_EMOJI,
  type DmPlaintext,
} from '@/features/messages/dm-plaintext';

export type DmReactionChip = {
  emoji: string;
  mine: boolean;
  count: number;
};

type ReactionEvent = {
  targetId: string;
  senderAccountId: string;
  emoji: string;
  remove: boolean;
  at: string;
  id: string;
};

/** Latest reaction per person on each message. Reaction rows stay off the thread. */
export function foldDmReactions(
  events: readonly ReactionEvent[],
  viewerAccountId: string
): Map<string, DmReactionChip[]> {
  const viewer = viewerAccountId.trim().toLowerCase();
  const latest = new Map<string, ReactionEvent>();
  const ordered = [...events].sort((a, b) =>
    a.at === b.at ? (a.id < b.id ? -1 : 1) : a.at < b.at ? -1 : 1
  );
  for (const event of ordered) {
    latest.set(`${event.targetId}\n${event.senderAccountId}`, event);
  }
  const chips = new Map<string, DmReactionChip[]>();
  for (const event of latest.values()) {
    if (event.remove) continue;
    const list = chips.get(event.targetId) ?? [];
    const mine = event.senderAccountId.trim().toLowerCase() === viewer;
    const existing = list.find((chip) => chip.emoji === event.emoji);
    if (existing) {
      existing.count += 1;
      existing.mine = existing.mine || mine;
    } else {
      list.push({ emoji: event.emoji, mine, count: 1 });
    }
    chips.set(event.targetId, list);
  }
  const order = (emoji: string) => {
    const index = (DM_REACTION_EMOJI as readonly string[]).indexOf(emoji);
    return index === -1 ? DM_REACTION_EMOJI.length : index;
  };
  for (const list of chips.values()) {
    list.sort((left, right) => order(left.emoji) - order(right.emoji));
  }
  return chips;
}

export function reactionEventFromPlain(
  message: {
    id: string;
    senderAccountId: string;
    createdAt: string;
  },
  plain: DmPlaintext | 'sealed' | null | undefined
): ReactionEvent | null {
  if (!plain || plain === 'sealed' || !plain.reaction) return null;
  return {
    targetId: plain.reaction.messageId,
    senderAccountId: message.senderAccountId,
    emoji: plain.reaction.emoji,
    remove: plain.reaction.remove === true,
    at: message.createdAt,
    id: message.id,
  };
}
