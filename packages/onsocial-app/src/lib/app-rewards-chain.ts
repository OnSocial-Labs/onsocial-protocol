import 'server-only';

import {
  APP_REWARDS_CONTRACT,
  APP_REWARDS_CONTRACT_APP_ID,
} from '@/lib/app-config';
import { viewNearContract } from '@/lib/app-near-rpc';

export interface AppRewardsOverviewView {
  claimable: string;
  total_earned: string;
  total_claimed: string;
}

interface OnChainRewardsOverview {
  claimable?: string;
  total_earned?: string;
  total_claimed?: string;
}

export async function viewRewardsContract<T>(
  method: string,
  args: Record<string, unknown>
): Promise<T | null> {
  try {
    return await viewNearContract<T>(APP_REWARDS_CONTRACT, method, args);
  } catch {
    return null;
  }
}

export async function loadAppRewardsOverview(
  accountId: string
): Promise<AppRewardsOverviewView | null> {
  const overview = await viewRewardsContract<OnChainRewardsOverview>(
    'get_user_rewards_overview',
    { account_id: accountId, app_id: APP_REWARDS_CONTRACT_APP_ID }
  );

  if (!overview) {
    return null;
  }

  return {
    claimable: overview.claimable ?? '0',
    total_earned: overview.total_earned ?? '0',
    total_claimed: overview.total_claimed ?? '0',
  };
}
