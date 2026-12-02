import {
  assertCanApplyPageMood,
  isPageMoodUnlocked,
  mergeMoodIntoPageConfig,
  mergePageMoodUnlockIntoPageConfig,
  ONPAGE_SOCIAL_SPEND_APP_ID,
  PAGE_MOOD_CATALOG,
  pageMoodPresetForId,
  premiumMoodPriceYocto,
  type PageConfig,
  type PageMoodId,
  type PremiumPageMoodId,
} from '@onsocial/sdk';
import { buildPageConfigAction } from '@onsocial/sdk/advanced';
import type { ProtocolProposalPayload } from '@/features/protocol/protocol-create';
import {
  DAO_SOCIAL_PROFILE_CALL_GAS,
  DAO_SOCIAL_PROFILE_STORAGE_DEPOSIT_NEAR,
} from '@/features/protocol/dao-social-profile';
import {
  SOCIAL_SPEND_CONTRACT,
  SOCIAL_TOKEN_CONTRACT,
} from '@/lib/app-config';
import { CORE_CONTRACT } from '@/lib/app-near-contract';
import { nearToYocto } from '@/lib/app-near-rpc';

/** Match SDK social-spend `ft_transfer_call` prepaid gas. */
const DAO_MOOD_UNLOCK_SPEND_GAS = '150000000000000';

function encodeJsonArgs(args: unknown): string {
  const json = JSON.stringify(args);
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(json, 'utf8').toString('base64');
  }
  const bytes = new TextEncoder().encode(json);
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

export function isPremiumPageMoodId(
  moodId: PageMoodId
): moodId is PremiumPageMoodId {
  const entry = PAGE_MOOD_CATALOG[moodId];
  return Boolean(entry && entry.tier !== 'free' && entry.priceSocial);
}

export function daoPageMoodNeedsUnlock(
  config: Pick<PageConfig, 'moodUnlocks'> | PageConfig,
  moodId: PageMoodId
): moodId is PremiumPageMoodId {
  return (
    isPremiumPageMoodId(moodId) &&
    !isPageMoodUnlocked(config, moodId, PAGE_MOOD_CATALOG)
  );
}

export function daoPageMoodUnlockPriceYocto(moodId: PremiumPageMoodId): string {
  const priceSocial = PAGE_MOOD_CATALOG[moodId]?.priceSocial;
  if (!priceSocial) {
    throw new Error('This mood is not available for purchase.');
  }
  return premiumMoodPriceYocto(priceSocial);
}

/**
 * Treasury SOCIAL spend — `ft_transfer_call` → social-spend `unlock_page_mood`.
 * Predecessor = DAO after approve/finalize (same pattern as Boost lock).
 */
export function buildDaoPageMoodUnlockSpendProposalPayload(opts: {
  moodId: PremiumPageMoodId;
  daoAccountId: string;
  daoLabel?: string;
}): ProtocolProposalPayload {
  const amountYocto = daoPageMoodUnlockPriceYocto(opts.moodId);
  const priceSocial = PAGE_MOOD_CATALOG[opts.moodId]?.priceSocial ?? '';
  const label = opts.daoLabel?.trim() || 'DAO';
  const moodLabel = pageMoodPresetForId(opts.moodId).label;

  return {
    proposal: {
      description: `Unlock ${moodLabel} (${priceSocial} SOCIAL) from treasury for ${label}.`,
      kind: {
        FunctionCall: {
          receiver_id: SOCIAL_TOKEN_CONTRACT,
          actions: [
            {
              method_name: 'ft_transfer_call',
              args: encodeJsonArgs({
                receiver_id: SOCIAL_SPEND_CONTRACT,
                amount: amountYocto,
                msg: JSON.stringify({
                  v: 1,
                  app_id: ONPAGE_SOCIAL_SPEND_APP_ID,
                  action: 'unlock_page_mood',
                  target_type: 'page_mood',
                  target_id: opts.moodId,
                  metadata: { page_account_id: opts.daoAccountId.trim() },
                }),
              }),
              deposit: '1',
              gas: DAO_MOOD_UNLOCK_SPEND_GAS,
            },
          ],
        },
      },
    },
  };
}

/**
 * Build an `add_proposal` Call that writes `{dao}/page/main` mood config
 * (predecessor = DAO). Approve + finalize still required after submit.
 *
 * When `recordUnlock` is set, merge `moodUnlocks` into the same write so a
 * batched treasury unlock proposal can apply without waiting for a soft refresh.
 */
export function buildDaoPageMoodProposalPayload(opts: {
  moodId: PageMoodId;
  currentConfig: PageConfig;
  daoLabel?: string;
  /** Premium unlock recorded in this same config write (batched after spend). */
  recordUnlock?: PremiumPageMoodId;
}): ProtocolProposalPayload {
  let configForApply = opts.currentConfig;
  if (opts.recordUnlock) {
    configForApply = mergePageMoodUnlockIntoPageConfig(
      opts.currentConfig,
      opts.recordUnlock
    );
  }
  assertCanApplyPageMood(
    configForApply,
    opts.moodId,
    PAGE_MOOD_CATALOG,
    (id: string) => pageMoodPresetForId(id).label
  );
  const nextConfig = mergeMoodIntoPageConfig(configForApply, opts.moodId);
  const action = buildPageConfigAction(nextConfig as Record<string, unknown>);
  const label = opts.daoLabel?.trim() || 'DAO';
  const moodLabel = pageMoodPresetForId(opts.moodId).label;

  return {
    proposal: {
      description: opts.recordUnlock
        ? `Record unlock and set page mood to ${moodLabel} for ${label}.`
        : `Set page mood to ${opts.moodId} for ${label}.`,
      kind: {
        FunctionCall: {
          receiver_id: CORE_CONTRACT,
          actions: [
            {
              method_name: 'execute',
              args: encodeJsonArgs({
                request: { action },
              }),
              deposit: nearToYocto(DAO_SOCIAL_PROFILE_STORAGE_DEPOSIT_NEAR),
              gas: DAO_SOCIAL_PROFILE_CALL_GAS,
            },
          ],
        },
      },
    },
  };
}

/**
 * Treasury unlock spend + page config write (moodUnlocks + mood).
 * Submit as a same-tx batch (two bonds) — order: spend, then set.
 */
export function buildDaoPremiumMoodProposePayloads(opts: {
  moodId: PremiumPageMoodId;
  currentConfig: PageConfig;
  daoAccountId: string;
  daoLabel?: string;
}): ProtocolProposalPayload[] {
  return [
    buildDaoPageMoodUnlockSpendProposalPayload({
      moodId: opts.moodId,
      daoAccountId: opts.daoAccountId,
      daoLabel: opts.daoLabel,
    }),
    buildDaoPageMoodProposalPayload({
      moodId: opts.moodId,
      currentConfig: opts.currentConfig,
      daoLabel: opts.daoLabel,
      recordUnlock: opts.moodId,
    }),
  ];
}
