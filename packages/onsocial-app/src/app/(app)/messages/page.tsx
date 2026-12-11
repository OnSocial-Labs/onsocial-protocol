import type { Metadata } from 'next';
import { MessagesPanel } from '@/features/messages/messages-panel';

export const metadata: Metadata = {
  title: 'Messages • OnSocial',
  description: 'Private encrypted messages.',
};

export default async function MessagesPage({
  searchParams,
}: {
  searchParams: Promise<{ thread?: string }>;
}) {
  const params = await searchParams;
  const thread = params.thread?.trim() || null;
  return <MessagesPanel initialThreadId={thread} />;
}
