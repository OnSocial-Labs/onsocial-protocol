/** @vitest-environment jsdom */

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const push = vi.hoisted(() => ({
  state: {
    configured: true,
    supported: true,
    permission: 'default' as NotificationPermission,
    enabled: false,
    busy: false,
    failed: false,
    enable: vi.fn(async () => true),
  },
}));

vi.mock('@/components/providers/web-push-provider', () => ({
  useWebPush: () => push.state,
}));

import { ActivityPushFootnote } from '@/features/notifications/activity-push-footnote';

describe('ActivityPushFootnote', () => {
  beforeEach(() => {
    Object.assign(push.state, {
      configured: true,
      supported: true,
      permission: 'default',
      enabled: false,
      busy: false,
      failed: false,
    });
  });

  afterEach(() => {
    cleanup();
  });

  it('asks until the browser prompt is answered', () => {
    render(<ActivityPushFootnote />);
    expect(screen.getByRole('button', { name: 'Turn on alerts' })).toBeTruthy();
  });

  it('keeps a failed turn on visible after the prompt was allowed', () => {
    Object.assign(push.state, { permission: 'granted', failed: true });
    render(<ActivityPushFootnote />);
    expect(screen.getByText(/Alerts didn't turn on/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again' })).toBeTruthy();
  });

  it('stays quiet once on, when blocked, or after a choice to stay off', () => {
    const { rerender } = render(<ActivityPushFootnote />);
    for (const next of [
      { enabled: true },
      { permission: 'denied', failed: true },
      { permission: 'granted', failed: false },
    ]) {
      Object.assign(push.state, { enabled: false, failed: false }, next);
      rerender(<ActivityPushFootnote />);
      expect(screen.queryByRole('button')).toBeNull();
    }
  });
});
