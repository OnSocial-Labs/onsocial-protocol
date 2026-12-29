import type { ThreadPageSort } from '@onsocial/sdk';

/** The server ranks and pages each choice. */
export type ThreadReplySort = ThreadPageSort;

/** Last reply sort this browser chose. Shared by every post. */
export const THREAD_REPLY_SORT_STORAGE_KEY = 'onsocial.thread.reply-sort';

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

export function resolveThreadReplySort(
  value: string | null | undefined
): ThreadReplySort {
  return THREAD_REPLY_SORT_OPTIONS.some((option) => option.id === value)
    ? (value as ThreadReplySort)
    : 'conversation';
}

export function readThreadReplySort(): ThreadReplySort {
  if (typeof window === 'undefined') return 'conversation';
  try {
    return resolveThreadReplySort(
      window.localStorage.getItem(THREAD_REPLY_SORT_STORAGE_KEY)
    );
  } catch {
    return 'conversation';
  }
}

export function writeThreadReplySort(sort: ThreadReplySort): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(THREAD_REPLY_SORT_STORAGE_KEY, sort);
  } catch {
    // ignore quota / private mode
  }
}
