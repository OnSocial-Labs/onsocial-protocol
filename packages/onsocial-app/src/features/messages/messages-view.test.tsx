/** @vitest-environment jsdom */

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DM_V1_MAX_PLAINTEXT_BYTES, type DmDeviceRecord } from '@onsocial/sdk';
import { DmDevicesBody } from './dm-devices-sheet';
import { DmComposer, DmInbox, DmThreadTimeline } from './messages-views';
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

  it('sends text and rejects a file that is not a photo or video', async () => {
    const onSend = vi.fn(async () => undefined);
    const { rerender } = render(
      <DmComposer pending={false} error={null} onSend={onSend} />
    );
    expect(
      screen.getByRole('button', { name: 'Attach photo or video' })
    ).toBeTruthy();
    const input = document.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement;
    expect(input.accept).toContain('image/jpeg');
    expect(input.accept).toContain('video/mp4');
    fireEvent.change(input, {
      target: {
        files: [new File(['hi'], 'notes.txt', { type: 'text/plain' })],
      },
    });
    expect(screen.getByRole('alert').textContent).toMatch(/photo or video/i);
    fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), {
      target: { value: 'hello' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(onSend).toHaveBeenCalledWith({ text: 'hello', file: null });

    rerender(
      <DmComposer
        pending={false}
        error="That message didn't send."
        onSend={onSend}
      />
    );
    expect(screen.getByRole('alert').textContent).toMatch(/photo or video/i);
  });

  it('disables Send up front when the peer has no device', () => {
    render(
      <DmComposer
        pending={false}
        error={null}
        sendBlockedReason="They need to register a device before they can read this."
        onSend={vi.fn(async () => undefined)}
      />
    );
    const send = screen.getByRole('button', {
      name: 'Send',
    }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    expect(screen.getByRole('alert').textContent).toMatch(/register a device/i);
    fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), {
      target: { value: 'hello' },
    });
    expect(
      (screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
  });

  it('blocks a message over the plaintext cap', () => {
    render(
      <DmComposer
        pending={false}
        error={null}
        onSend={vi.fn(async () => undefined)}
      />
    );
    const box = screen.getByRole('textbox', { name: 'Message' });
    const value = 'a'.repeat(DM_V1_MAX_PLAINTEXT_BYTES + 1);
    const setValue = Object.getOwnPropertyDescriptor(
      window.HTMLTextAreaElement.prototype,
      'value'
    )?.set;
    setValue?.call(box, value);
    fireEvent.input(box);
    expect(
      (screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(screen.getByRole('alert').textContent).toMatch(/64 KB/);
  });

  it('uses a circular send control and a one-line thread field', () => {
    render(
      <DmComposer
        pending={false}
        error={null}
        onSend={vi.fn(async () => undefined)}
      />
    );
    const form = document.querySelector('.messages-composer');
    expect(form?.className).toContain('messages-composer--thread');
    const box = screen.getByRole('textbox', { name: 'Message' });
    expect((box as HTMLTextAreaElement).rows).toBe(1);
    const send = screen.getByRole('button', { name: 'Send' });
    expect(send.tagName).toBe('BUTTON');
    expect((send as HTMLButtonElement).type).toBe('submit');
    expect(send.querySelector('svg')).toBeTruthy();
    expect(send.className).toContain('messages-composer-send');
    expect(send.textContent).toBe('');
  });

  it('names the send control Sending while a send is in flight', () => {
    render(
      <DmComposer pending error={null} onSend={vi.fn(async () => undefined)} />
    );
    const send = screen.getByRole('button', {
      name: 'Sending',
    }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    expect(send.getAttribute('aria-busy')).toBe('true');
    expect(send.querySelector('svg')).toBeTruthy();
  });

  it('grows the thread field to four lines, then resets after send', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'scrollHeight'
    );
    Object.defineProperty(HTMLTextAreaElement.prototype, 'scrollHeight', {
      configurable: true,
      get() {
        return (this as HTMLTextAreaElement).value.length > 80 ? 480 : 0;
      },
    });
    try {
      const onSend = vi.fn(async () => undefined);
      render(<DmComposer pending={false} error={null} onSend={onSend} />);
      const box = screen.getByRole('textbox', {
        name: 'Message',
      }) as HTMLTextAreaElement;
      expect(box.style.overflowY).toBe('hidden');
      const resting = Number.parseFloat(box.style.height);
      fireEvent.change(box, { target: { value: 'a'.repeat(120) } });
      expect(box.style.overflowY).toBe('auto');
      const grown = Number.parseFloat(box.style.height);
      expect(grown).toBeGreaterThan(resting);
      expect(grown).toBeLessThan(480);
      fireEvent.click(screen.getByRole('button', { name: 'Send' }));
      expect(onSend).toHaveBeenCalledWith({
        text: 'a'.repeat(120),
        file: null,
      });
      await waitFor(() => {
        expect(box.value).toBe('');
      });
      expect(box.style.overflowY).toBe('hidden');
      expect(Number.parseFloat(box.style.height)).toBe(resting);
    } finally {
      if (descriptor) {
        Object.defineProperty(
          HTMLTextAreaElement.prototype,
          'scrollHeight',
          descriptor
        );
      }
    }
  });

  it('opens a sheet composer at three lines and caps it at six', () => {
    const descriptor = Object.getOwnPropertyDescriptor(
      HTMLTextAreaElement.prototype,
      'scrollHeight'
    );
    Object.defineProperty(HTMLTextAreaElement.prototype, 'scrollHeight', {
      configurable: true,
      get() {
        return (this as HTMLTextAreaElement).value.length > 80 ? 480 : 0;
      },
    });
    try {
      const threadView = render(
        <DmComposer
          variant="thread"
          pending={false}
          error={null}
          onSend={vi.fn(async () => undefined)}
        />
      );
      const thread = screen.getByRole('textbox', {
        name: 'Message',
      }) as HTMLTextAreaElement;
      fireEvent.change(thread, { target: { value: 'a'.repeat(120) } });
      const threadHeight = Number.parseFloat(thread.style.height);
      threadView.unmount();
      render(
        <DmComposer
          variant="sheet"
          pending={false}
          error={null}
          onSend={vi.fn(async () => undefined)}
        />
      );
      const sheet = screen.getByRole('textbox', {
        name: 'Message',
      }) as HTMLTextAreaElement;
      expect(sheet.rows).toBe(3);
      expect(document.querySelector('.messages-composer--sheet')).toBeTruthy();
      expect(sheet.style.overflowY).toBe('hidden');
      expect(Number.parseFloat(sheet.style.height)).toBeGreaterThan(0);
      fireEvent.change(sheet, { target: { value: 'a'.repeat(120) } });
      expect(sheet.style.overflowY).toBe('auto');
      expect(Number.parseFloat(sheet.style.height)).toBeGreaterThan(
        threadHeight
      );
    } finally {
      if (descriptor) {
        Object.defineProperty(
          HTMLTextAreaElement.prototype,
          'scrollHeight',
          descriptor
        );
      }
    }
  });

  it('previews an image attachment and revokes the blob when it is removed', () => {
    const created: string[] = [];
    const revoked: string[] = [];
    const create = vi.fn((blob: Blob) => {
      const url = `blob:${(blob as File).name}:${created.length}`;
      created.push(url);
      return url;
    });
    const revoke = vi.fn((url: string) => {
      revoked.push(url);
    });
    const previousCreate = URL.createObjectURL;
    const previousRevoke = URL.revokeObjectURL;
    URL.createObjectURL = create as typeof URL.createObjectURL;
    URL.revokeObjectURL = revoke as typeof URL.revokeObjectURL;
    try {
      const { unmount } = render(
        <DmComposer
          pending={false}
          error={null}
          onSend={vi.fn(async () => undefined)}
        />
      );
      const input = document.querySelector(
        'input[type="file"]'
      ) as HTMLInputElement;
      const photo = new File(['png'], 'folder/still.png', {
        type: 'image/png',
      });
      fireEvent.change(input, { target: { files: [photo] } });
      const img = screen.getByRole('img', { name: 'still.png' });
      expect(img.getAttribute('src')).toBe(created[0]);
      expect(input.value).toBe('');
      const preview = img.closest('.messages-attach-preview');
      const row = document.querySelector('.messages-composer');
      if (!preview || !row) throw new Error('missing composer preview');
      expect(
        preview.parentElement?.classList.contains('messages-composer-block')
      ).toBe(true);
      expect(row.contains(preview)).toBe(false);
      expect(
        Boolean(
          preview.compareDocumentPosition(row) &
            Node.DOCUMENT_POSITION_FOLLOWING
        )
      ).toBe(true);
      fireEvent.click(
        screen.getByRole('button', { name: 'Remove attachment' })
      );
      expect(screen.queryByRole('img', { name: 'still.png' })).toBeNull();
      expect(revoked).toEqual([created[0]]);
      expect(input.value).toBe('');

      const next = new File(['png'], 'other.png', { type: 'image/png' });
      fireEvent.change(input, { target: { files: [next] } });
      expect(
        screen.getByRole('img', { name: 'other.png' }).getAttribute('src')
      ).toBe(created[1]);
      expect(revoked).toEqual([created[0]]);
      unmount();
      expect(revoked).toEqual([created[0], created[1]]);
    } finally {
      URL.createObjectURL = previousCreate;
      URL.revokeObjectURL = previousRevoke;
    }
  });

  it('shows a filename chip for video instead of a thumbnail', () => {
    const create = vi.fn();
    const previousCreate = URL.createObjectURL;
    URL.createObjectURL = create as typeof URL.createObjectURL;
    try {
      render(
        <DmComposer
          pending={false}
          error={null}
          onSend={vi.fn(async () => undefined)}
        />
      );
      const input = document.querySelector(
        'input[type="file"]'
      ) as HTMLInputElement;
      fireEvent.change(input, {
        target: {
          files: [
            new File(['mp4'], 'Users/green/clip.mp4', { type: 'video/mp4' }),
          ],
        },
      });
      expect(screen.getByText('clip.mp4')).toBeTruthy();
      expect(screen.queryByRole('img')).toBeNull();
      expect(create).not.toHaveBeenCalled();
      expect(
        screen.getByRole('button', { name: 'Remove attachment' })
      ).toBeTruthy();
    } finally {
      URL.createObjectURL = previousCreate;
    }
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
    const pip = row.querySelector('.messages-unread-pip');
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
