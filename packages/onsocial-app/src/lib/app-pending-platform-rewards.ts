import type { PlatformRewardAction } from '@onsocial/sdk';

export const APP_PENDING_PLATFORM_REWARDS_KEY =
  'onsocial.app.pending-platform-rewards';

export interface PendingAppPlatformReward {
  accountId: string;
  action: PlatformRewardAction;
  targetAccountId?: string | null;
  targetDisplayName?: string | null;
  topic?: string | null;
  proof?: Record<string, unknown>;
}

export function pendingAppPlatformRewardKey(
  item: PendingAppPlatformReward
): string {
  return [
    item.accountId,
    item.action,
    item.targetAccountId ?? '',
    item.topic ?? '',
  ].join('|');
}

function isPendingAppPlatformReward(
  value: unknown
): value is PendingAppPlatformReward {
  if (!value || typeof value !== 'object') return false;
  const item = value as PendingAppPlatformReward;
  return (
    typeof item.accountId === 'string' &&
    item.accountId.trim().length > 0 &&
    typeof item.action === 'string'
  );
}

export function readPendingAppPlatformRewards(): PendingAppPlatformReward[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(APP_PENDING_PLATFORM_REWARDS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(isPendingAppPlatformReward);
  } catch {
    return [];
  }
}

export function writePendingAppPlatformRewards(
  items: readonly PendingAppPlatformReward[]
): void {
  if (typeof window === 'undefined') return;
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(APP_PENDING_PLATFORM_REWARDS_KEY);
      return;
    }
    window.localStorage.setItem(
      APP_PENDING_PLATFORM_REWARDS_KEY,
      JSON.stringify(items)
    );
  } catch {
    // Private mode / quota — delayed credit is best-effort.
  }
}

export function enqueuePendingAppPlatformReward(
  item: PendingAppPlatformReward
): void {
  const accountId = item.accountId.trim().toLowerCase();
  if (!accountId) return;
  const nextItem = { ...item, accountId };
  const current = readPendingAppPlatformRewards();
  const key = pendingAppPlatformRewardKey(nextItem);
  const without = current.filter(
    (entry) => pendingAppPlatformRewardKey(entry) !== key
  );
  writePendingAppPlatformRewards([...without, nextItem]);
}
