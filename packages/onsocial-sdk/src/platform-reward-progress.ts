import {
  PLATFORM_REWARD_ACTIONS,
  type PlatformRewardAction,
  isPlatformRewardAction,
} from './platform-reward-actions.js';

/** Matches backend ACTION_CONFIG caps for portal / app platform rewards. */
export const PLATFORM_REWARD_ACTION_CAPS: Record<PlatformRewardAction, number> =
  {
    profile_created: 1,
    daily_active: 1,
    stand_given: 3,
    mutual_stand_created: 3,
    endorsement_given: 3,
  };

export interface PlatformRewardActionProgressEntry {
  count: number;
  cap: number;
}

export type PlatformRewardActionProgress = Record<
  PlatformRewardAction,
  PlatformRewardActionProgressEntry
>;

export function emptyPlatformRewardActionProgress(): PlatformRewardActionProgress {
  return PLATFORM_REWARD_ACTIONS.reduce((acc, action) => {
    acc[action] = {
      count: 0,
      cap: PLATFORM_REWARD_ACTION_CAPS[action],
    };
    return acc;
  }, {} as PlatformRewardActionProgress);
}

export function parsePlatformRewardActionProgress(
  data: unknown
): PlatformRewardActionProgress | null {
  if (!data || typeof data !== 'object') return null;
  const actions =
    'actions' in data ? (data as { actions?: unknown }).actions : data;
  if (!actions || typeof actions !== 'object') return null;

  const progress = emptyPlatformRewardActionProgress();
  for (const [action, entry] of Object.entries(actions)) {
    if (!isPlatformRewardAction(action)) continue;
    if (!entry || typeof entry !== 'object') continue;
    const count = Number((entry as { count?: unknown }).count);
    const cap = Number((entry as { cap?: unknown }).cap);
    if (!Number.isFinite(count) || !Number.isFinite(cap)) continue;
    progress[action] = {
      count: Math.max(0, Math.trunc(count)),
      cap: Math.max(0, Math.trunc(cap)),
    };
  }

  return progress;
}

/**
 * When progress is unknown (fetch failed), allow the credit attempt — backend
 * idempotency remains the source of truth.
 */
export function canAttemptPlatformRewardCredit(
  action: PlatformRewardAction,
  progress: PlatformRewardActionProgress | null | undefined
): boolean {
  if (!progress) return true;
  const entry = progress[action];
  if (!entry) return true;
  return entry.count < entry.cap;
}

export async function fetchPlatformRewardActionProgress(
  accountId: string,
  progressPath = '/api/rewards/progress'
): Promise<PlatformRewardActionProgress | null> {
  if (typeof window === 'undefined') return null;
  const trimmed = accountId.trim().toLowerCase();
  if (!trimmed) return null;

  const url = `${progressPath}?accountId=${encodeURIComponent(trimmed)}`;
  const response = await fetch(url);
  if (!response.ok) return null;

  const body = (await response.json().catch(() => null)) as unknown;
  return parsePlatformRewardActionProgress(body);
}
