import { indexerTimestampMs } from '@onsocial/sdk';
import { formatSocialStandingTimeMeta } from '@onsocial/ui';
import type { ProfileListAccount } from '@/lib/profile-list-account';

export function standingTimeMeta(
  account: Pick<ProfileListAccount, 'standingSince' | 'standingBlockTimestamp'>
): { label: string; description: string } | null {
  const standingBlockTimestamp =
    account.standingBlockTimestamp == null
      ? null
      : indexerTimestampMs(account.standingBlockTimestamp) || null;
  return formatSocialStandingTimeMeta({
    standingSince: account.standingSince,
    standingBlockTimestamp,
  });
}
