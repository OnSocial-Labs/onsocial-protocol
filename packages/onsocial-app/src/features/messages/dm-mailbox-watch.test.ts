import { describe, expect, it } from 'vitest';
import { newestDmMailboxId } from './dm-mailbox-watch';

describe('dm mailbox watch', () => {
  it('names the newest mailbox id', () => {
    expect(
      newestDmMailboxId([
        { id: 'a', createdAt: '2026-06-01T10:00:00.000Z' },
        { id: 'c', createdAt: '2026-06-02T10:00:00.000Z' },
        { id: 'b', createdAt: '2026-06-02T10:00:00.000Z' },
      ])
    ).toBe('c');
    expect(newestDmMailboxId([])).toBeNull();
  });
});
