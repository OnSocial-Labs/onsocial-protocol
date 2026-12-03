// ---------------------------------------------------------------------------
// On-chain app config (single source of truth for reward rates)
// ---------------------------------------------------------------------------

import { config } from '../config/index.js';
import {
  formatSocialAmount,
  getAppRewardYoctoConfig,
  yoctoToSocialNumber,
} from '../services/app-reward-limits.js';

interface AppConfig {
  /** e.g. "0.1" */
  messageReward: string;
  /** e.g. 1 — display only; cap checks use dailyCapYocto. */
  dailyCap: number;
  rewardPerActionYocto: bigint;
  dailyCapYocto: bigint;
}

/** Fetch the on-chain app config with fallback to env config. */
export async function getAppConfig(): Promise<AppConfig> {
  const yocto = await getAppRewardYoctoConfig(config.appId);
  return {
    messageReward: formatSocialAmount(yocto.rewardPerActionYocto),
    dailyCap: yoctoToSocialNumber(yocto.dailyCapYocto),
    rewardPerActionYocto: yocto.rewardPerActionYocto,
    dailyCapYocto: yocto.dailyCapYocto,
  };
}
