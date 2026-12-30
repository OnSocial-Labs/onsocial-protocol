/** @vitest-environment jsdom */
import { afterEach, describe, expect, it } from 'vitest';
import {
  THREAD_REPLY_SORT_OPTIONS,
  THREAD_REPLY_SORT_STORAGE_KEY,
  readThreadReplySort,
  resolveThreadReplySort,
  threadReplySortLabel,
  writeThreadReplySort,
} from './thread-reply-sort';

describe('thread reply sort', () => {
  afterEach(() => {
    window.localStorage.removeItem(THREAD_REPLY_SORT_STORAGE_KEY);
  });

  it('names each server sort', () => {
    expect(THREAD_REPLY_SORT_OPTIONS).toEqual([
      { id: 'conversation', label: 'Conversation' },
      { id: 'top', label: 'Most liked' },
      { id: 'newest', label: 'Newest' },
    ]);
    expect(threadReplySortLabel('top')).toBe('Most liked');
  });

  it('remembers the last chosen sort and falls back to Conversation', () => {
    expect(resolveThreadReplySort('nope')).toBe('conversation');
    expect(readThreadReplySort()).toBe('conversation');
    writeThreadReplySort('top');
    expect(readThreadReplySort()).toBe('top');
  });
});
