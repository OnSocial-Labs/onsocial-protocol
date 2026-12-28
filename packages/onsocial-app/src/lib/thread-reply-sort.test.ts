import { describe, expect, it } from 'vitest';
import {
  THREAD_REPLY_SORT_OPTIONS,
  threadReplySortLabel,
} from './thread-reply-sort';

describe('thread reply sort', () => {
  it('names each server sort', () => {
    expect(THREAD_REPLY_SORT_OPTIONS).toEqual([
      { id: 'conversation', label: 'Conversation' },
      { id: 'top', label: 'Most liked' },
      { id: 'newest', label: 'Newest' },
    ]);
    expect(threadReplySortLabel('top')).toBe('Most liked');
  });
});
