import type { Metadata } from 'next';
import { MessagesPanel } from '@/features/messages/messages-panel';

export const metadata: Metadata = {
  title: 'Messages • OnSocial',
  description: 'Private encrypted messages.',
};

export default async function MessagesPage({
  searchParams,
}: {
  searchParams: Promise<{ thread?: string; peer?: string }>;
}) {
  const params = await searchParams;
  const thread = params.thread?.trim() || null;
  const peer = params.peer?.trim().toLowerCase() || null;
  return (
    <MessagesPanel
      initialThreadId={thread}
      initialPeerId={thread ? null : peer}
    />
  );
}
