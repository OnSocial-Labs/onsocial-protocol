import {
  creditPlatformReward,
  creditPlatformRewardSafe,
  creditPlatformSocialReward,
  type CreditPlatformRewardInput,
  type SocialPlatformRewardAction,
} from '@onsocial/sdk';
import type { Session } from '@onsocial/sdk/advanced';
import { emitAppRewardCredited } from '@/lib/app-reward-events';
import {
  enqueuePendingAppPlatformReward,
  pendingAppPlatformRewardKey,
  readPendingAppPlatformRewards,
  writePendingAppPlatformRewards,
  type PendingAppPlatformReward,
} from '@/lib/app-pending-platform-rewards';
import { restoreAppSocialSession } from '@/lib/app-social-session';
import {
  getCachedAppSocialSession,
  setCachedAppSocialSession,
} from '@/lib/app-social-session-cache';

type CreditAppPlatformRewardInput = Omit<
  CreditPlatformRewardInput,
  'onCredited' | 'actionPath' | 'session'
> & {
  session: Session | null;
};

function withCreditHandler(
  input: CreditAppPlatformRewardInput & { session: Session }
): CreditPlatformRewardInput {
  return {
    ...input,
    onCredited: emitAppRewardCredited,
  };
}

function queueCredit(input: CreditAppPlatformRewardInput): void {
  const accountId = input.accountId?.trim().toLowerCase();
  if (!accountId) return;
  enqueuePendingAppPlatformReward({
    accountId,
    action: input.action,
    targetAccountId: input.targetAccountId,
    targetDisplayName: input.targetDisplayName,
    topic: input.topic,
    proof: input.proof,
  });
}

function creditOrQueue(input: CreditAppPlatformRewardInput): void {
  if (input.session) {
    creditPlatformRewardSafe(
      withCreditHandler({ ...input, session: input.session })
    );
    return;
  }
  queueCredit(input);
}

export function creditAppPlatformReward(
  input: CreditAppPlatformRewardInput
): void {
  creditOrQueue(input);
}

export function creditAppPlatformSocialReward(
  input: Omit<CreditAppPlatformRewardInput, 'action'> & {
    action: SocialPlatformRewardAction;
  }
): void {
  if (input.session) {
    creditPlatformSocialReward({
      ...input,
      session: input.session,
      onCredited: emitAppRewardCredited,
    });
    return;
  }
  queueCredit(input);
  queueCredit({
    accountId: input.accountId,
    action: 'daily_active',
    proof: input.proof,
    session: null,
  });
}

async function sessionForAccount(accountId: string): Promise<Session | null> {
  const cached = getCachedAppSocialSession(accountId);
  if (cached) return cached;
  const restored = await restoreAppSocialSession(accountId);
  if (restored) {
    setCachedAppSocialSession(accountId, restored);
  }
  return restored;
}

/** Credit actions saved before App access, using the stored chain proof. */
export async function flushPendingAppPlatformRewards(
  accountId: string
): Promise<boolean> {
  const normalized = accountId.trim().toLowerCase();
  if (!normalized) return false;

  const pending = readPendingAppPlatformRewards();
  const mine = pending.filter((item) => item.accountId === normalized);
  if (mine.length === 0) return false;

  const session = await sessionForAccount(normalized);
  if (!session) return false;

  const leftover: PendingAppPlatformReward[] = [];

  for (let index = 0; index < mine.length; index += 1) {
    const item = mine[index];
    try {
      await creditPlatformReward({
        accountId: item.accountId,
        action: item.action,
        targetAccountId: item.targetAccountId,
        targetDisplayName: item.targetDisplayName,
        topic: item.topic,
        proof: item.proof,
        session,
        onCredited: emitAppRewardCredited,
      });
    } catch {
      leftover.push(...mine.slice(index));
      break;
    }
  }

  const leftoverKeys = new Set(leftover.map(pendingAppPlatformRewardKey));
  const flushedKeys = new Set(
    mine
      .filter((item) => !leftoverKeys.has(pendingAppPlatformRewardKey(item)))
      .map(pendingAppPlatformRewardKey)
  );
  writePendingAppPlatformRewards(
    readPendingAppPlatformRewards().filter(
      (item) => !flushedKeys.has(pendingAppPlatformRewardKey(item))
    )
  );
  return leftover.length === 0;
}
