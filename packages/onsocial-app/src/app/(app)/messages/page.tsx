import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { MessagesPanel } from '@/features/messages/messages-panel';
import {
  APP_WALLET_ACCOUNT_HINT_COOKIE,
  walletAccountHintFromCookie,
} from '@/lib/wallet-account-hint';

export const metadata: Metadata = {
  title: 'Messages • OnSocial',
  description: 'Private encrypted messages.',
};

export default async function MessagesPage({
  searchParams,
}: {
  searchParams: Promise<{ thread?: string; peer?: string }>;
}) {
  const [params, jar] = await Promise.all([searchParams, cookies()]);
  const thread = params.thread?.trim() || null;
  const peer = params.peer?.trim().toLowerCase() || null;
  const walletHintAccountId = walletAccountHintFromCookie(
    jar.get(APP_WALLET_ACCOUNT_HINT_COOKIE)?.value
  );
  return (
    <MessagesPanel
      initialThreadId={thread}
      initialPeerId={thread ? null : peer}
      walletHintAccountId={walletHintAccountId}
    />
  );
}
