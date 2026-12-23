// @vitest-environment jsdom
import { createElement, type ReactNode } from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { RoyaltySplitShare } from '@/features/scarces/scarce-royalty';

vi.mock('@/hooks/use-post-author-profiles', async () => {
  const actual = await vi.importActual<
    typeof import('@/hooks/use-post-author-profiles')
  >('@/hooks/use-post-author-profiles');
  return {
    ...actual,
    usePostAuthorProfiles: () => ({}),
  };
});

vi.mock('@onsocial/ui', async () => {
  const actual =
    await vi.importActual<typeof import('@onsocial/ui')>('@onsocial/ui');
  return {
    ...actual,
    OsHugSheet: ({
      open,
      label,
      children,
      footer,
      onClose,
    }: {
      open: boolean;
      label: string;
      children?: ReactNode;
      footer?: ReactNode;
      onClose: () => void;
    }) =>
      open
        ? createElement(
            'section',
            { role: 'dialog', 'aria-label': label },
            createElement(
              'button',
              { type: 'button', 'aria-label': 'Close', onClick: onClose },
              '×'
            ),
            children,
            footer ?? null
          )
        : null,
    DiscardConfirmSheet: ({ open }: { open: boolean }) =>
      open
        ? createElement('section', {
            role: 'dialog',
            'aria-label': 'Discard changes?',
          })
        : null,
  };
});

import { ScarceRoyaltySplitSheet } from '@/features/scarces/scarce-royalty-split-sheet';

afterEach(() => {
  cleanup();
});

function renderSplit(
  shares: RoyaltySplitShare[],
  handlers: {
    onClose?: () => void;
    onSharesChange?: (next: RoyaltySplitShare[]) => void;
  } = {}
) {
  render(
    createElement(ScarceRoyaltySplitSheet, {
      open: true,
      onClose: handlers.onClose ?? (() => {}),
      totalBps: 1000,
      primaryAccountId: 'alice.testnet',
      shares,
      onSharesChange: handlers.onSharesChange ?? (() => {}),
    })
  );
}

describe('ScarceRoyaltySplitSheet close', () => {
  it('keeps an edited split when closed, like Done', () => {
    const onClose = vi.fn();
    const onSharesChange = vi.fn();
    renderSplit(
      [
        { accountId: 'alice.testnet', percent: 50 },
        { accountId: 'bob.testnet', percent: 50 },
      ],
      { onClose, onSharesChange }
    );
    fireEvent.click(
      screen.getByRole('button', { name: 'Edit @alice.testnet, 50%' })
    );
    fireEvent.click(screen.getByRole('button', { name: 'Increase share' }));
    const split = screen.getByRole('dialog', { name: 'Royalty split' });
    fireEvent.click(within(split).getByRole('button', { name: 'Close' }));

    expect(onSharesChange).toHaveBeenCalledWith([
      { accountId: 'alice.testnet', percent: 51 },
      { accountId: 'bob.testnet', percent: 49 },
    ]);
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('just closes when nothing changed', () => {
    const onClose = vi.fn();
    const onSharesChange = vi.fn();
    renderSplit([{ accountId: 'alice.testnet', percent: 100 }], {
      onClose,
      onSharesChange,
    });
    const split = screen.getByRole('dialog', { name: 'Royalty split' });
    fireEvent.click(within(split).getByRole('button', { name: 'Close' }));

    expect(onSharesChange).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});

function shareInput(): HTMLInputElement {
  return screen.getByRole('textbox', {
    name: /Share percent of royalty cut, \d+ of 100/,
  }) as HTMLInputElement;
}

describe('ScarceRoyaltySplitSheet share stepper', () => {
  it('shows 50/100% for two equal recipients and still clamps at 99', () => {
    renderSplit([
      { accountId: 'alice.testnet', percent: 50 },
      { accountId: 'bob.testnet', percent: 50 },
    ]);

    fireEvent.click(
      screen.getByRole('button', { name: 'Edit @alice.testnet, 50%' })
    );

    const input = shareInput();
    expect(input.value).toBe('50');
    expect(input.getAttribute('aria-label')).toBe(
      'Share percent of royalty cut, 50 of 100'
    );
    expect(input.maxLength).toBe(3);
    expect(input.style.width).toBe('3ch');
    expect(screen.getByText('/100').className).toContain('collection-qty-max');
    expect(screen.getByText('%').className).toContain('collection-qty-suffix');
    expect(screen.queryByText('/99')).toBeNull();
    expect(
      (
        screen.getByRole('button', {
          name: 'Increase share',
        }) as HTMLButtonElement
      ).disabled
    ).toBe(false);

    fireEvent.change(input, { target: { value: '1' } });
    expect(input.value).toBe('1');
    fireEvent.change(input, { target: { value: '10' } });
    expect(input.value).toBe('10');
    fireEvent.change(input, { target: { value: '100' } });
    expect(input.value).toBe('99');
    fireEvent.blur(input);

    expect(shareInput().getAttribute('aria-label')).toBe(
      'Share percent of royalty cut, 99 of 100'
    );
    expect(shareInput().value).toBe('99');
    expect(screen.getByText('/100')).toBeTruthy();
    expect(screen.queryByText('/99')).toBeNull();
    expect(
      (
        screen.getByRole('button', {
          name: 'Increase share',
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
    expect(
      screen.getByRole('button', { name: 'Edit @bob.testnet, 1%' })
    ).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Increase share' }));
    expect(shareInput().value).toBe('99');
    expect(
      screen.getByRole('button', { name: 'Edit @bob.testnet, 1%' })
    ).toBeTruthy();
  });

  it('shows /100% for one recipient, whose share stays 100', () => {
    renderSplit([{ accountId: 'alice.testnet', percent: 100 }]);

    fireEvent.click(
      screen.getByRole('button', { name: 'Edit @alice.testnet, 100%' })
    );

    const input = shareInput();
    expect(input.value).toBe('100');
    expect(input.getAttribute('aria-label')).toBe(
      'Share percent of royalty cut, 100 of 100'
    );
    expect(input.maxLength).toBe(3);
    expect(input.disabled).toBe(true);
    expect(screen.getByText('/100')).toBeTruthy();
    expect(
      (
        screen.getByRole('button', {
          name: 'Increase share',
        }) as HTMLButtonElement
      ).disabled
    ).toBe(true);
  });
});
