/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DmArrivalBanner } from './dm-arrival-banner';

afterEach(() => {
  cleanup();
});

describe('DmArrivalBanner', () => {
  it('names the person and opens that thread', () => {
    const onOpen = vi.fn();
    const onDismiss = vi.fn();
    render(
      <DmArrivalBanner
        notice={{
          messageId: 'm1',
          conversationId: 'alice.testnet::bob.testnet',
          peerAccountId: 'bob.testnet',
          name: 'Ada',
          preview: 'On my way.',
          avatarUrl: null,
        }}
        onOpen={onOpen}
        onDismiss={onDismiss}
      />
    );
    fireEvent.click(screen.getByRole('button', { name: 'Ada: On my way.' }));
    expect(onOpen).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });
});
