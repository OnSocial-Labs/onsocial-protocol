import type { Metadata } from 'next';
import { AccountNotFoundScreen } from '@/components/account/account-not-found-screen';

export const metadata: Metadata = {
  title: 'Account not found • OnSocial',
  description: 'This account does not exist on the current network.',
};

export default function NotFound() {
  return <AccountNotFoundScreen />;
}
