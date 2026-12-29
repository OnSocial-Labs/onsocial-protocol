/** @vitest-environment jsdom */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DmArrivalBanner } from './dm-arrival-banner';

const arrivalCss = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'dm-arrival.css'),
  'utf8'
);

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

  it('paints a visible focus ring on Open and Dismiss', () => {
    expect(arrivalCss).toMatch(
      /\.dm-arrival-open:focus-visible,\s*\.dm-arrival-dismiss:focus-visible \{\s*outline: 2px solid var\(--protocol-blue-ink\);/
    );
    expect(arrivalCss).not.toMatch(
      /\.dm-arrival-open:focus-visible[\s\S]*outline: none;/
    );
  });
});
