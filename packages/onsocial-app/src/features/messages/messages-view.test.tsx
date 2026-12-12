/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DM_V1_MAX_PLAINTEXT_BYTES, type DmDeviceRecord } from '@onsocial/sdk';
import { DmDevicesBody } from './dm-devices-sheet';
import { DmComposer, DmInbox, DmThreadTimeline } from './messages-views';
import {
  DmBackupSection,
  DmPhraseEntry,
  DmQrPanel,
  DmRestoreChoices,
  formatQrCountdown,
} from './dm-backup-views';
import { dmPasskeyRpId } from './dm-passkey';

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
    expect(screen.getByText(/NEP-413/)).toBeTruthy();
    expect(screen.getByText(/0\.025–0\.03 NEAR/)).toBeTruthy();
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
