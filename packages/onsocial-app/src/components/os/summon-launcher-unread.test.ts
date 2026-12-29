import { describe, expect, it } from 'vitest';
import { launcherUnreadForApp } from '@/lib/launcher-unread';

describe('launcher unread', () => {
  it('shows Activity and Messages counts on their own tiles', () => {
    expect(launcherUnreadForApp('activity', 2, 5)).toBe(2);
    expect(launcherUnreadForApp('messages', 2, 5)).toBe(5);
    expect(launcherUnreadForApp('home', 2, 5)).toBe(0);
  });
});
