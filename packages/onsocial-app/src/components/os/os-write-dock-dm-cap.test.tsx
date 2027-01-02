/** @vitest-environment jsdom */

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OsWriteDock } from '@/components/os/os-write-dock';
import {
  bindWriteDockDraftViewer,
  writeDockDraftKey,
  writeDockTextRemaining,
} from '@/lib/os-write-dock';
import { postTextStoredBytes } from '@/lib/post-display';
import {
  clearWriteDockDraft,
  returnComposerDraft,
  writeWriteDockDraft,
} from '@/lib/os-write-dock-draft';

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({
    accountId: 'alice.testnet',
    isConnected: true,
    connect: vi.fn(),
  }),
}));

const DM_KEY = writeDockDraftKey('dm', 'bob.testnet');
const POST_KEY = writeDockDraftKey('post', 'alice.near/post/root');
const LIMIT = 'Messages can be at most 4,000 characters.';

function renderDock(
  props: Partial<React.ComponentProps<typeof OsWriteDock>> = {}
) {
  const onSubmit = vi.fn(async () => true);
  const view = render(
    <OsWriteDock
      placeholder="Message"
      ariaLabel="Message"
      draftKey={DM_KEY}
      preserveOverLimitDraft
      onSubmit={onSubmit}
      {...props}
    />
  );
  return { ...view, onSubmit };
}

beforeEach(() => {
  window.matchMedia = ((query: string) => ({
    matches: false,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
    onchange: null,
  })) as typeof window.matchMedia;
});

afterEach(() => {
  cleanup();
  clearWriteDockDraft(DM_KEY);
  clearWriteDockDraft(POST_KEY);
  bindWriteDockDraftViewer(null);
});

describe('DM write dock character cap', () => {
  it('keeps 4,001 characters, shows the limit, and blocks send', () => {
    const { onSubmit } = renderDock();
    const field = screen.getByRole('textbox', { name: 'Message' });
    fireEvent.change(field, { target: { value: `${'a'.repeat(4000)}Z` } });
    expect((field as HTMLTextAreaElement).value).toHaveLength(4001);
    expect((field as HTMLTextAreaElement).maxLength).toBe(-1);
    expect(screen.getByText('-1')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe(LIMIT);
    expect(screen.getByLabelText('1 characters over the limit')).toBeTruthy();
    const send = screen.getByRole('button', { name: 'Send' });
    expect((send as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(send);
    fireEvent.keyDown(field, { key: 'Enter' });
    fireEvent.submit(field.closest('form')!);
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it('keeps CJK and a split emoji, and counts 3,799 through 4,001', () => {
    renderDock();
    const field = screen.getByRole('textbox', { name: 'Message' });
    fireEvent.change(field, { target: { value: '你'.repeat(5000) } });
    expect((field as HTMLTextAreaElement).value).toHaveLength(5000);
    const emoji = `${'a'.repeat(3999)}😀`;
    expect(emoji).toHaveLength(4001);
    fireEvent.change(field, { target: { value: emoji } });
    expect((field as HTMLTextAreaElement).value).toBe(emoji);
    fireEvent.change(field, { target: { value: 'a'.repeat(3799) } });
    expect(screen.getByText('201')).toBeTruthy();
    expect(screen.getByLabelText('201 characters remaining')).toBeTruthy();
    fireEvent.change(field, { target: { value: 'a'.repeat(3800) } });
    expect(screen.getByText('200')).toBeTruthy();
    fireEvent.change(field, { target: { value: 'a'.repeat(4000) } });
    expect(screen.getByText('0')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    fireEvent.change(field, { target: { value: 'a'.repeat(4001) } });
    expect(screen.getByText('-1')).toBeTruthy();
    expect(screen.getByLabelText('1 characters over the limit')).toBeTruthy();
  });

  it('restores a 4,100-character draft on mount, seat switch, and external update', async () => {
    const long = `${'c'.repeat(4092)}RESTORE1`;
    writeWriteDockDraft(DM_KEY, { text: long, files: [] });
    const { rerender } = renderDock();
    expect(
      (screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement)
        .value
    ).toBe(long);
    const other = writeDockDraftKey('dm', 'cara.testnet');
    writeWriteDockDraft(other, { text: 'short', files: [] });
    rerender(
      <OsWriteDock
        placeholder="Message"
        ariaLabel="Message"
        draftKey={other}
        preserveOverLimitDraft
        onSubmit={async () => true}
      />
    );
    expect(
      (screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement)
        .value
    ).toBe('short');
    rerender(
      <OsWriteDock
        placeholder="Message"
        ariaLabel="Message"
        draftKey={DM_KEY}
        preserveOverLimitDraft
        onSubmit={async () => true}
      />
    );
    expect(
      (screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement)
        .value
    ).toBe(long);
    const updated = `${'d'.repeat(4092)}RESTORE2`;
    returnComposerDraft(DM_KEY, { text: updated, files: [] });
    return waitFor(() => {
      expect(
        (
          screen.getByRole('textbox', {
            name: 'Message',
          }) as HTMLTextAreaElement
        ).value
      ).toBe(updated);
    });
    clearWriteDockDraft(other);
  });

  it('does not send an over-limit DM that also has an attachment', () => {
    const { onSubmit } = renderDock({
      accept: 'image/jpeg,image/png,image/webp,video/mp4,video/webm',
    });
    const field = screen.getByRole('textbox', { name: 'Message' });
    fireEvent.change(field, { target: { value: 'e'.repeat(4100) } });
    const file = new File([new Uint8Array([1, 2, 3])], 'still.png', {
      type: 'image/png',
    });
    const input = document.querySelector(
      '.os-write-dock input[type="file"]'
    ) as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(onSubmit).not.toHaveBeenCalled();
    expect((field as HTMLTextAreaElement).value).toHaveLength(4100);
  });

  it('still cuts a default dock at 4,000 and keeps DM behaviour after a seat swap', () => {
    const onSubmit = vi.fn(async () => true);
    const { rerender } = render(
      <OsWriteDock
        placeholder="Add a reply…"
        ariaLabel="Add a reply…"
        draftKey={POST_KEY}
        onSubmit={onSubmit}
      />
    );
    const post = screen.getByRole('textbox', { name: 'Add a reply…' });
    fireEvent.change(post, { target: { value: 'f'.repeat(4100) } });
    expect((post as HTMLTextAreaElement).value).toHaveLength(4000);
    expect((post as HTMLTextAreaElement).getAttribute('maxlength')).toBe(
      '4000'
    );
    expect(screen.queryByText(LIMIT)).toBeNull();
    rerender(
      <OsWriteDock
        placeholder="Message"
        ariaLabel="Message"
        draftKey={DM_KEY}
        preserveOverLimitDraft
        onSubmit={onSubmit}
      />
    );
    const dm = screen.getByRole('textbox', { name: 'Message' });
    fireEvent.change(dm, { target: { value: 'g'.repeat(4100) } });
    expect((dm as HTMLTextAreaElement).value).toHaveLength(4100);
    expect(screen.getByRole('alert').textContent).toBe(LIMIT);
    rerender(
      <OsWriteDock
        placeholder="Add a reply…"
        ariaLabel="Add a reply…"
        draftKey={POST_KEY}
        onSubmit={onSubmit}
      />
    );
    const back = screen.getByRole('textbox', { name: 'Add a reply…' });
    fireEvent.change(back, { target: { value: 'h'.repeat(4100) } });
    expect((back as HTMLTextAreaElement).value).toHaveLength(4000);
    expect(screen.queryByText(LIMIT)).toBeNull();
  });

  it('keeps is-warn on a default post reply over the stored-byte cap', () => {
    render(
      <OsWriteDock
        placeholder="Add a reply…"
        ariaLabel="Add a reply…"
        draftKey={POST_KEY}
        onSubmit={async () => true}
      />
    );
    const post = screen.getByRole('textbox', { name: 'Add a reply…' });
    const overBytes = '你'.repeat(1601);
    expect(overBytes).toHaveLength(1601);
    expect(postTextStoredBytes(overBytes)).toBe(4803);
    expect(writeDockTextRemaining(overBytes)).toBe(-3);
    fireEvent.change(post, { target: { value: overBytes } });
    expect((post as HTMLTextAreaElement).value).toBe(overBytes);
    const counter = document.querySelector('.os-write-dock-char-count');
    expect(counter?.textContent).toBe('-3');
    expect(counter?.classList.contains('is-warn')).toBe(true);
    expect(counter?.classList.contains('is-error')).toBe(false);
  });
});
