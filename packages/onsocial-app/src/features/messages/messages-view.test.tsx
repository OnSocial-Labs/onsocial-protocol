/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type DmDeviceRecord } from '@onsocial/sdk';
import { DmDevicesBody } from './dm-devices-sheet';
import {
  DmInbox,
  DmInboxSkeleton,
  DmThreadSkeleton,
  DmThreadTimeline,
} from './messages-views';
import {
  DM_PRIVATE_INFO_DETAIL,
  DM_PRIVATE_INFO_SUMMARY,
  DM_PRIVATE_INFO_TITLE,
  MessagesPrivateInfoTrigger,
} from './messages-private-info-drawer';
import {
  DmBackupSection,
  DmPhraseEntry,
  DmQrPanel,
  DmRestoreChoices,
  formatQrCountdown,
} from './dm-backup-views';
import { dmPasskeyRpId } from './dm-passkey';

vi.mock('next/link', () => ({
  default: ({
    children,
    href,
    scroll: _scroll,
    ...rest
  }: {
    children?: React.ReactNode;
    href: string;
    scroll?: boolean;
  }) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

const DEVICE = {
  v: 1,
  domain: 'onsocial-dm-v1',
  device_id: 'ab'.repeat(32),
  ed25519: 'aa',
  ml_kem1024: 'bb',
  mldsa: null,
  acct_sig: {
    domain: 'onsocial-dm-v1:acct',
    recipient: 'onsocial-dm-v1:testnet:core.onsocial.testnet',
    nonce: 'n',
    public_key: 'ed25519:1',
    signature: 's',
    account_id: 'alice.testnet',
  },
} as DmDeviceRecord;

beforeEach(() => {
  class ResizeObserverStub {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
  vi.stubGlobal('ResizeObserver', ResizeObserverStub);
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
});

describe('DM inbox, thread, and devices', () => {
  it('paints thread bones on a cold thread load', () => {
    render(<DmThreadSkeleton />);
    expect(screen.getByLabelText('Loading messages')).toBeTruthy();
    expect(document.querySelector('.messages-bubble-skel')).toBeTruthy();
    expect(document.querySelector('.standing-row-avatar')).toBeNull();
  });

  it('keeps the inbox bones on a cold inbox load', () => {
    render(<DmInboxSkeleton />);
    expect(
      document.querySelector('.standing-list-skeleton .standing-row-avatar')
    ).toBeTruthy();
    expect(document.querySelector('.messages-bubble-skel')).toBeNull();
    expect(document.querySelector('.os-surface-row')).toBeNull();
  });

  it('shimmers an inbox face until the public photo is known', () => {
    render(
      <DmInbox
        rows={[
          {
            id: 'alice.testnet::bob.testnet',
            peerAccountId: 'bob.testnet',
            title: 'bob.testnet',
            preview: 'Encrypted message',
            at: '2026-01-02T15:04:00.000Z',
            avatarUrl: null,
            facePending: true,
          },
        ]}
        onOpen={() => undefined}
      />
    );
    expect(
      document.querySelector('.profile-avatar.is-shell-loading')
    ).toBeTruthy();
  });

  it('opens a conversation from the inbox', () => {
    const onOpen = vi.fn();
    render(
      <DmInbox
        rows={[
          {
            id: 'alice.testnet::bob.testnet',
            peerAccountId: 'bob.testnet',
            title: 'Bob',
            preview: 'See you at the studio.',
            at: '2026-01-02T15:04:00.000Z',
            avatarUrl: null,
          },
        ]}
        onOpen={onOpen}
      />
    );
    expect(screen.getByText('Bob')).toBeTruthy();
    expect(screen.getByText('See you at the studio.')).toBeTruthy();
    expect(
      document.querySelector('.standing-row.messages-inbox-row')
    ).toBeTruthy();
    expect(document.querySelector('.os-surface-row')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Bob/ }));
    expect(onOpen).toHaveBeenCalledWith('alice.testnet::bob.testnet');
  });

  it('shows a text badge when a peer is not on messages', () => {
    render(
      <DmInbox
        rows={[
          {
            id: 'alice.testnet::carol.testnet',
            peerAccountId: 'carol.testnet',
            title: 'Carol',
            preview: 'Encrypted message',
            at: '2026-01-02T15:04:00.000Z',
            avatarUrl: null,
            notOnMessages: true,
          },
          {
            id: 'alice.testnet::bob.testnet',
            peerAccountId: 'bob.testnet',
            title: 'Bob',
            preview: 'See you at the studio.',
            at: '2026-01-02T15:05:00.000Z',
            avatarUrl: null,
          },
        ]}
        onOpen={vi.fn()}
      />
    );
    expect(screen.getByText('Not on messages yet')).toBeTruthy();
    expect(screen.getAllByText('Not on messages yet')).toHaveLength(1);
    expect(screen.getByText('Bob')).toBeTruthy();
  });

  it('shows decrypted text and an encrypted photo in the thread', () => {
    render(
      <DmThreadTimeline
        peerLabel="Bob"
        rows={[
          {
            id: 'text',
            mine: false,
            text: 'See you at the studio.',
            sealed: false,
            at: '2026-01-02T15:04:00.000Z',
            media: [
              {
                id: 'media-1',
                contentType: 'image/png',
                url: 'blob:photo',
                failed: false,
              },
            ],
          },
          {
            id: 'photo',
            mine: true,
            text: 'Studio still',
            sealed: false,
            at: '2026-01-02T15:05:00.000Z',
            media: [],
          },
        ]}
      />
    );
    expect(screen.getByText('See you at the studio.')).toBeTruthy();
    expect(screen.getByText('Studio still')).toBeTruthy();
    expect(screen.queryByRole('link', { name: 'Download photo' })).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Open Photo from Bob' })
    );
    expect(
      screen.getByRole('img', { name: 'Photo from Bob' }).getAttribute('src')
    ).toBe('blob:photo');
    const download = screen.getByRole('link', { name: 'Download photo' });
    expect(download.getAttribute('href')).toBe('blob:photo');
    expect(download.getAttribute('download')).toBe('media-1.png');
    expect(screen.queryByText('Unverified sender')).toBeNull();
  });

  it('notes an unverified sender only on that message', () => {
    render(
      <DmThreadTimeline
        peerLabel="Bob"
        rows={[
          {
            id: 'verified',
            mine: false,
            text: 'Still signed.',
            sealed: false,
            at: '2026-01-02T15:04:00.000Z',
            media: [],
          },
          {
            id: 'revoked',
            mine: false,
            text: 'Old device.',
            sealed: false,
            at: '2026-01-02T15:05:00.000Z',
            media: [],
            senderUnverified: true,
          },
        ]}
      />
    );
    expect(screen.getAllByText('Unverified sender')).toHaveLength(1);
    expect(screen.getByText('Still signed.')).toBeTruthy();
    expect(screen.getByText('Old device.')).toBeTruthy();
  });

  it('replies from the named control and shows the quoted parent', () => {
    const onReply = vi.fn();
    const onJumpQuote = vi.fn();
    render(
      <DmThreadTimeline
        peerLabel="Bob"
        onReply={onReply}
        onJumpQuote={onJumpQuote}
        rows={[
          {
            id: 'm1',
            mine: false,
            text: 'See you at the studio.',
            sealed: false,
            at: '2026-01-02T15:04:00.000Z',
            media: [],
          },
          {
            id: 'm2',
            mine: true,
            text: 'On my way.',
            sealed: false,
            at: '2026-01-02T15:05:00.000Z',
            media: [],
            replyToMessageId: 'm1',
          },
        ]}
      />
    );
    const reply = screen.getByRole('button', {
      name: 'Reply to “See you at the studio.”',
    });
    expect(reply.textContent).toBe('');
    expect(reply.querySelector('svg')).toBeTruthy();
    fireEvent.click(reply);
    expect(onReply).toHaveBeenCalledWith('m1', 'See you at the studio.');
    const quote = screen.getByRole('button', {
      name: 'Show Bob’s message, See you at the studio.',
    });
    expect(
      quote.querySelector('.messages-bubble-quote-name')?.textContent
    ).toBe('Bob');
    expect(
      quote.querySelector('.messages-bubble-quote-preview')?.textContent
    ).toBe('See you at the studio.');
    fireEvent.click(quote);
    expect(onJumpQuote).toHaveBeenCalledWith('m1');
    expect(screen.getByText('On my way.')).toBeTruthy();
  });

  it('opens message actions from the bubble', () => {
    const onHold = vi.fn();
    render(
      <DmThreadTimeline
        peerLabel="Bob"
        onHold={onHold}
        rows={[
          {
            id: 'm1',
            mine: false,
            text: 'See you at the studio.',
            sealed: false,
            at: '2026-01-02T15:04:00.000Z',
            media: [],
          },
        ]}
      />
    );
    const bubble = screen
      .getByText('See you at the studio.')
      .closest('.messages-bubble');
    expect(bubble).toBeTruthy();
    fireEvent.contextMenu(bubble!.closest('li')!);
    expect(onHold).toHaveBeenCalledWith('m1');
    fireEvent.keyDown(bubble!, { key: 'Enter' });
    expect(onHold).toHaveBeenCalledTimes(2);
  });

  it('hangs grouped reactions on the bubble and opens actions from a chip', () => {
    const onHold = vi.fn();
    render(
      <DmThreadTimeline
        peerLabel="Bob"
        onHold={onHold}
        rows={[
          {
            id: 'm1',
            mine: false,
            text: 'See you at the studio.',
            sealed: false,
            at: '2026-01-02T15:04:00.000Z',
            media: [],
            reactions: [
              { emoji: '👍', mine: true, count: 2 },
              { emoji: '❤️', mine: false, count: 1 },
            ],
          },
        ]}
      />
    );
    const group = screen.getByRole('group', { name: 'Reactions' });
    expect(group.className).toContain('messages-bubble-reactions');
    expect(group.closest('.messages-bubble')).toBeTruthy();
    expect(screen.getByText('2')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'React' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '👍, 2 reactions' }));
    expect(onHold).toHaveBeenCalledWith('m1');
    fireEvent.click(screen.getByRole('button', { name: '❤️ reactions' }));
    expect(onHold).toHaveBeenCalledTimes(2);
  });

  it('does not open actions on a sealed message from the other person', () => {
    const onHold = vi.fn();
    render(
      <DmThreadTimeline
        peerLabel="Bob"
        onHold={onHold}
        rows={[
          {
            id: 'm1',
            mine: false,
            text: '',
            sealed: true,
            at: '2026-01-02T15:04:00.000Z',
            media: [],
          },
        ]}
      />
    );
    const bubble = screen
      .getByText("Couldn't open this message.")
      .closest('.messages-bubble');
    expect(bubble).toBeTruthy();
    fireEvent.contextMenu(bubble!.closest('li')!);
    fireEvent.keyDown(bubble!, { key: 'Enter' });
    expect(onHold).not.toHaveBeenCalled();
  });

  it('lists devices, confirms revoke, and offers register', () => {
    const onAskRevoke = vi.fn();
    const onRegister = vi.fn();
    const other = {
      ...DEVICE,
      device_id: 'cd'.repeat(32),
    };
    const { rerender } = render(
      <DmDevicesBody
        devices={[DEVICE, other]}
        currentDeviceId={DEVICE.device_id}
        loading={false}
        error={null}
        registering={false}
        revokePending={false}
        revoking={null}
        onRetry={vi.fn()}
        onRegister={onRegister}
        onAskRevoke={onAskRevoke}
        onCancelRevoke={vi.fn()}
        onConfirmRevoke={vi.fn()}
      />
    );
    expect(screen.getByText(/This device/)).toBeTruthy();
    expect(screen.getAllByRole('button', { name: /Revoke/ })).toHaveLength(2);
    expect(
      screen.queryByRole('button', { name: 'Register this device' })
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Registered device/ }));
    expect(onAskRevoke).toHaveBeenCalledWith(other);

    const onConfirm = vi.fn();
    rerender(
      <DmDevicesBody
        devices={[DEVICE, other]}
        currentDeviceId={DEVICE.device_id}
        loading={false}
        error={null}
        registering={false}
        revokePending={false}
        revoking={DEVICE}
        onRetry={vi.fn()}
        onRegister={onRegister}
        onAskRevoke={onAskRevoke}
        onCancelRevoke={vi.fn()}
        onConfirmRevoke={onConfirm}
      />
    );
    expect(screen.getByText(/1-yoctoNEAR/)).toBeTruthy();
    expect(screen.getByText(/keys will be deleted/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Revoke device' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Revoke device' }));
    expect(onConfirm).toHaveBeenCalledOnce();

    rerender(
      <DmDevicesBody
        devices={[]}
        currentDeviceId={null}
        loading={false}
        error={null}
        registering={false}
        revokePending={false}
        revoking={null}
        onRetry={vi.fn()}
        onRegister={onRegister}
        onAskRevoke={onAskRevoke}
        onCancelRevoke={vi.fn()}
        onConfirmRevoke={onConfirm}
      />
    );
    expect(screen.getByText('No devices yet.')).toBeTruthy();
    expect(
      screen.getByText(
        /The wallet asks you to sign to set up Messages on this device/
      )
    ).toBeTruthy();
    expect(screen.queryByText(/NEP-413/)).toBeNull();
    expect(screen.queryByText(/storage allowance/i)).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Register this device' })
    );
    expect(onRegister).toHaveBeenCalledOnce();
  });
});

describe('DM backup and QR screens', () => {
  it('offers backup setup, recovery words, and QR transfer', () => {
    const onSetup = vi.fn();
    const onTransfer = vi.fn();
    const onReceive = vi.fn();
    render(
      <DmBackupSection
        configured={false}
        onSetup={onSetup}
        onShowWords={vi.fn()}
        onTransfer={onTransfer}
        onReceive={onReceive}
      />
    );
    expect(screen.getByText('Backup & Restore')).toBeTruthy();
    expect(screen.getByText('No encrypted history backup yet.')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Set up backup/ }));
    expect(onSetup).toHaveBeenCalledOnce();
    fireEvent.click(
      screen.getByRole('button', { name: /Transfer history via QR/ })
    );
    expect(onTransfer).toHaveBeenCalledOnce();
    fireEvent.click(
      screen.getByRole('button', { name: /Receive on this device/ })
    );
    expect(onReceive).toHaveBeenCalledOnce();
  });

  it('shows a wrong-words error and a QR countdown', () => {
    const onSubmit = vi.fn();
    render(
      <DmPhraseEntry
        pending={false}
        error="Wrong words."
        onSubmit={onSubmit}
        onBack={vi.fn()}
      />
    );
    expect(screen.getByRole('alert').textContent).toBe('Wrong words.');
    fireEvent.change(screen.getByLabelText('12 words'), {
      target: {
        value: 'one two three four five six seven eight nine ten eleven twelve',
      },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    expect(onSubmit).toHaveBeenCalledOnce();

    const exp = Date.now() + 5 * 60 * 1000;
    expect(formatQrCountdown(exp, exp - 5 * 60 * 1000)).toBe('5:00');
    render(
      <DmQrPanel
        title="Receive on this device"
        code='{"v":1}'
        imageUrl="data:image/png;base64,aaa"
        exp={exp}
        error={null}
        onBack={vi.fn()}
      />
    );
    expect(
      screen.getByRole('img', { name: 'History transfer QR' })
    ).toBeTruthy();
    expect(screen.getByText(/Expires in/)).toBeTruthy();
    render(
      <DmQrPanel
        title="Transfer history via QR"
        code={null}
        imageUrl={null}
        exp={null}
        error={null}
        paste={{
          value: '',
          onChange: vi.fn(),
          onSubmit: vi.fn(),
          pending: false,
        }}
        onBack={vi.fn()}
      />
    );
    expect(screen.getByLabelText('Transfer camera')).toBeTruthy();
    expect(screen.getByLabelText('Paste a transfer code')).toBeTruthy();
    render(
      <DmRestoreChoices
        hasBackup
        passkey={false}
        onPasskey={vi.fn()}
        onWords={vi.fn()}
        onQr={vi.fn()}
        onFresh={vi.fn()}
        pending={false}
        freshPending={false}
      />
    );
    expect(
      screen.getByRole('button', { name: 'Enter recovery words' })
    ).toBeTruthy();
    expect(
      screen.getByText(
        /The deposit is 1 yoctoNEAR when storage is already covered, or about 0.025–0.03 NEAR if it is not/
      )
    ).toBeTruthy();
  });

  it('shows a restore failure with Try again, and omits retry when the passkey is unavailable', () => {
    const onRetry = vi.fn();
    render(
      <DmRestoreChoices
        hasBackup
        passkey={false}
        onPasskey={vi.fn()}
        onWords={vi.fn()}
        onQr={vi.fn()}
        onFresh={vi.fn()}
        pending={false}
        freshPending={false}
        error="This device didn't register."
        onRetry={onRetry}
      />
    );
    expect(screen.getByRole('alert').textContent).toContain(
      "This device didn't register."
    );
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledOnce();
    cleanup();
    render(
      <DmRestoreChoices
        hasBackup
        passkey
        onPasskey={vi.fn()}
        onWords={vi.fn()}
        onQr={vi.fn()}
        onFresh={vi.fn()}
        pending={false}
        freshPending={false}
        error="This passkey isn't available. Enter recovery words or choose Receive on this device."
      />
    );
    expect(screen.getByRole('alert').textContent).toContain(
      "This passkey isn't available."
    );
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('names an unread row without labeling the pip', () => {
    render(
      <DmInbox
        rows={[
          {
            id: 'alice.testnet::bob.testnet',
            peerAccountId: 'bob.testnet',
            title: 'Bob',
            preview: 'See you at the studio.',
            at: '2026-01-02T15:04:00.000Z',
            avatarUrl: null,
            unread: true,
          },
        ]}
        onOpen={vi.fn()}
      />
    );
    const row = screen.getByRole('button', { name: /Bob/ });
    expect(row.textContent).toMatch(/unread/);
    const pip = row
      .closest('.messages-inbox-row')
      ?.querySelector('.messages-unread-pip');
    expect(pip?.getAttribute('aria-hidden')).toBe('true');
    expect(pip?.getAttribute('aria-label')).toBeNull();
  });

  it('renders hashtag, mention, ticker, and url chips in a bubble', () => {
    render(
      <DmThreadTimeline
        peerLabel="Bob"
        rows={[
          {
            id: 'rich',
            mine: false,
            text: 'see #gm @bob.testnet $SOCIAL https://onsocial.id/hello',
            sealed: false,
            at: '2026-01-02T15:04:00.000Z',
            media: [],
          },
        ]}
      />
    );
    expect(screen.getByRole('link', { name: '#gm' }).getAttribute('href')).toBe(
      '/home?tag=gm'
    );
    expect(
      screen.getByRole('link', { name: '@bob.testnet' }).getAttribute('href')
    ).toBe('/@bob.testnet');
    expect(
      screen.getByRole('link', { name: '$SOCIAL' }).getAttribute('href')
    ).toBe('/home?ticker=social');
    const url = screen.getByRole('link', { name: /onsocial\.id/ });
    expect(url.getAttribute('href')).toBe('https://onsocial.id/hello');
    for (const name of ['#gm', '@bob.testnet', '$SOCIAL']) {
      expect(screen.getByRole('link', { name }).className).toMatch(
        /os-hashtag|os-mention|os-ticker/
      );
    }
    expect(url.className).toContain('os-link');
  });

  it('shows a pending bubble and one retry button when send fails', () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <DmThreadTimeline
        peerLabel="Bob"
        onRetry={onRetry}
        rows={[
          {
            id: 'local-1',
            mine: true,
            text: 'On my way.',
            sealed: false,
            at: '2026-01-02T15:04:00.000Z',
            media: [],
            sendState: 'pending',
          },
        ]}
      />
    );
    expect(screen.getByText('Sending')).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    rerender(
      <DmThreadTimeline
        peerLabel="Bob"
        onRetry={onRetry}
        rows={[
          {
            id: 'local-1',
            mine: true,
            text: 'On my way.',
            sealed: false,
            at: '2026-01-02T15:04:00.000Z',
            media: [],
            sendState: 'failed',
          },
        ]}
      />
    );
    const retry = screen.getByRole('button', { name: "Couldn't send · Retry" });
    expect(retry.tagName).toBe('BUTTON');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    fireEvent.click(retry);
    expect(onRetry).toHaveBeenCalledWith('local-1');
  });

  it('retries a failed reaction on the original message', () => {
    const onRetry = vi.fn();
    render(
      <DmThreadTimeline
        peerLabel="Bob"
        onRetry={onRetry}
        rows={[
          {
            id: 'm1',
            mine: false,
            text: 'See you at the studio.',
            sealed: false,
            at: '2026-01-02T15:04:00.000Z',
            media: [],
            reactionRetryId: 'local-react',
          },
        ]}
      />
    );
    fireEvent.click(
      screen.getByRole('button', { name: "Couldn't react · Retry" })
    );
    expect(onRetry).toHaveBeenCalledWith('local-react');
  });

  it('opens DM v1 privacy copy from the question mark', () => {
    const copy = `${DM_PRIVATE_INFO_SUMMARY} ${DM_PRIVATE_INFO_DETAIL}`;
    expect(copy).toMatch(/passkey/i);
    expect(copy).toMatch(/12-word/);
    expect(copy).toMatch(/Register this device/);
    expect(copy.toLowerCase()).not.toMatch(/recovery code/);
    expect(copy.toLowerCase()).not.toMatch(/unlock/);
    render(<MessagesPrivateInfoTrigger />);
    const trigger = screen.getByRole('button', {
      name: 'About private messages',
    });
    expect(trigger.getAttribute('aria-haspopup')).toBe('dialog');
    fireEvent.click(trigger);
    const dialog = screen.getByRole('dialog', { name: DM_PRIVATE_INFO_TITLE });
    expect(dialog.textContent).toMatch(/passkey/i);
    expect(dialog.textContent).toMatch(/12-word/);
    expect(dialog.textContent?.toLowerCase()).not.toMatch(/recovery code/);
    expect(dialog.textContent?.toLowerCase()).not.toMatch(/unlock/);
  });

  it('locks passkey relying party ids', () => {
    expect(dmPasskeyRpId('localhost', 'testnet')).toBe('localhost');
    expect(dmPasskeyRpId('127.0.0.1', 'mainnet')).toBe('127.0.0.1');
    expect(dmPasskeyRpId('testnet.app.onsocial.id', 'testnet')).toBe(
      'testnet.app.onsocial.id'
    );
    expect(dmPasskeyRpId('preview.example', 'testnet')).toBe(
      'testnet.app.onsocial.id'
    );
    expect(dmPasskeyRpId('onsocial.id', 'mainnet')).toBe('onsocial.id');
    expect(dmPasskeyRpId('app.onsocial.id', 'mainnet')).toBe('onsocial.id');
  });
});
