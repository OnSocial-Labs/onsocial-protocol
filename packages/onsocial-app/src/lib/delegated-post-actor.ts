import { accountIdsEqual } from '@/lib/account-match';

/**
 * Actor to credit on a permalink when someone else signed the post.
 * Missing, blank, or self-written rows return null so the line stays omitted.
 */
export function delegatedPostActorId(
  actorId: string | null | undefined,
  accountId: string | null | undefined
): string | null {
  const actor = typeof actorId === 'string' ? actorId.trim() : '';
  const account = typeof accountId === 'string' ? accountId.trim() : '';
  if (!actor || !account) return null;
  if (accountIdsEqual(actor, account)) return null;
  return actor;
}
