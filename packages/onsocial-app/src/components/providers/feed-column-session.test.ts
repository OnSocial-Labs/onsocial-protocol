/** @vitest-environment jsdom */
import { describe, expect, it, vi } from 'vitest';
import {
  feedColumnSession,
  guardCoveredFeedColumn,
} from './feed-column-session';

describe('feed column session', () => {
  it('covers the column only while a place screen is open', () => {
    expect(feedColumnSession(0)).toBeNull();
    expect(feedColumnSession(1)).toBe('covered');
    expect(feedColumnSession(2)).toBe('covered');
  });

  it('keeps taps off a covered column without marking it inert', () => {
    const column = document.createElement('main');
    const row = document.createElement('button');
    column.append(row);
    const onClick = vi.fn();
    row.addEventListener('click', onClick);

    const release = guardCoveredFeedColumn(column);
    row.click();
    expect(onClick).not.toHaveBeenCalled();
    expect(column.hasAttribute('inert')).toBe(false);

    release();
    row.click();
    expect(onClick).toHaveBeenCalledOnce();
  });
});
