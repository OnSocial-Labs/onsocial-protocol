import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { HubsIndexPanel } from '@/features/scarces/hubs-index-panel';
import {
  APP_WALLET_ACCOUNT_HINT_COOKIE,
  walletAccountHintFromCookie,
} from '@/lib/wallet-account-hint';

export const metadata: Metadata = {
  title: 'Hubs • OnSocial',
  description: 'Creator hubs publishing drops on OnSocial.',
};

export default async function AppsPage() {
  const jar = await cookies();
  const initialAccountId = walletAccountHintFromCookie(
    jar.get(APP_WALLET_ACCOUNT_HINT_COOKIE)?.value
  );
  return <HubsIndexPanel initialAccountId={initialAccountId} />;
}
