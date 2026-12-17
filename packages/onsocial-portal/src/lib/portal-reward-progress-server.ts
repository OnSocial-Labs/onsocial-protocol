import { parsePlatformRewardActionProgress } from '@onsocial/sdk';
import { ACTIVE_BACKEND_URL } from '@/lib/portal-config';
import type { PortalRewardActionProgress } from '@/lib/portal-reward-constants';

function getRewardsApiKey(): string | undefined {
  const key = process.env.ONSOCIAL_PORTAL_REWARDS_API_KEY?.trim();
  return key || undefined;
}

export async function loadPortalRewardActionProgress(
  accountId: string
): Promise<PortalRewardActionProgress | null> {
  const apiKey = getRewardsApiKey();
  if (!apiKey) return null;

  const url = new URL(`${ACTIVE_BACKEND_URL}/v1/portal/reward-progress`);
  url.searchParams.set('account_id', accountId);

  const response = await fetch(url.toString(), {
    headers: { 'X-Api-Key': apiKey },
    cache: 'no-store',
  });

  const data = (await response.json().catch(() => null)) as unknown;
  if (!response.ok) return null;

  return parsePlatformRewardActionProgress(data);
}
