import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { LiveGuildsIndexPanel } from '@/features/guilds/live-guilds-index-panel';
import {
  APP_WALLET_ACCOUNT_HINT_COOKIE,
  walletAccountHintFromCookie,
} from '@/lib/wallet-account-hint';

export const metadata: Metadata = {
  title: 'Guilds • OnSocial',
  description:
    'Collaborative OnSocial spaces with feeds, membership, roles, and optional governance.',
};

export default async function GuildsPage() {
  const jar = await cookies();
  const initialAccountId = walletAccountHintFromCookie(
    jar.get(APP_WALLET_ACCOUNT_HINT_COOKIE)?.value
  );
  return <LiveGuildsIndexPanel initialAccountId={initialAccountId} />;
}
