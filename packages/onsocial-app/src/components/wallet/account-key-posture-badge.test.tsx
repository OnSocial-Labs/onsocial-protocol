/** @vitest-environment jsdom */

import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { AccountKeyPostureBadge } from '@/components/wallet/account-key-posture-badge';

afterEach(() => {
  cleanup();
});

describe('AccountKeyPostureBadge', () => {
  it('renders a status pill for mixed and pq accounts', () => {
    const mixed = render(<AccountKeyPostureBadge posture="mixed" />);
    expect(screen.getByRole('status', { name: 'PQ ready' })).toBeTruthy();
    mixed.unmount();

    render(<AccountKeyPostureBadge posture="pq" />);
    expect(
      screen.getByRole('status', { name: 'Post-quantum key' })
    ).toBeTruthy();
  });

  it('renders nothing for an ed25519-only account', () => {
    const { container } = render(<AccountKeyPostureBadge posture="ed25519" />);
    expect(container.innerHTML).toBe('');
    expect(screen.queryByRole('status')).toBeNull();
    cleanup();
    const absent = render(<AccountKeyPostureBadge posture={null} />);
    expect(absent.container.innerHTML).toBe('');
  });
});
