import type { ThreadPageSort } from '@onsocial/sdk';

/** The server ranks and pages each choice. */
export type ThreadReplySort = ThreadPageSort;

export const THREAD_REPLY_SORT_OPTIONS: Array<{
  id: ThreadReplySort;
  label: string;
}> = [
  { id: 'conversation', label: 'Conversation' },
  { id: 'top', label: 'Most liked' },
  { id: 'newest', label: 'Newest' },
];

export function threadReplySortLabel(sort: ThreadReplySort): string {
  return (
    THREAD_REPLY_SORT_OPTIONS.find((option) => option.id === sort)?.label ??
    'Conversation'
  );
}
