/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DmDeviceRecord } from '@onsocial/sdk';
import { DmDevicesBody } from './dm-devices-sheet';
import { DmComposer, DmInbox, DmThreadTimeline } from './messages-views';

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

  it('shows decrypted text and an encrypted photo in the thread', () => {
    render(
      <DmThreadTimeline
        rows={[
          {
            id: 'text',
            mine: false,
            text: 'See you at the studio.',
            sealed: false,
            at: '2026-01-02T15:04:00.000Z',
            media: [],
          },
          {
            id: 'photo',
            mine: true,
            text: 'Studio still',
            sealed: false,
            at: '2026-01-02T15:05:00.000Z',
            media: [
              {
                id: 'media-1',
                contentType: 'image/png',
                url: 'blob:photo',
                failed: false,
              },
            ],
          },
        ]}
      />
    );
    expect(screen.getByText('See you at the studio.')).toBeTruthy();
    expect(screen.getByText('Studio still')).toBeTruthy();
    expect(
      screen.getByRole('link', { name: 'Download photo' }).getAttribute('href')
    ).toBe('blob:photo');
  });

  it('sends text and rejects a file that is not a photo or video', async () => {
    const onSend = vi.fn(async () => undefined);
    render(<DmComposer pending={false} error={null} onSend={onSend} />);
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
    expect(screen.getByText('This device')).toBeTruthy();
    expect(
      screen.queryByRole('button', { name: 'Register this device' })
    ).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Registered device/ }));
    expect(onAskRevoke).toHaveBeenCalledWith(other);

    const onConfirm = vi.fn();
    rerender(
      <DmDevicesBody
        devices={[DEVICE, other]}
        currentDeviceId={null}
        loading={false}
        error={null}
        registering={false}
        revokePending={false}
        revoking={other}
        onRetry={vi.fn()}
        onRegister={onRegister}
        onAskRevoke={onAskRevoke}
        onCancelRevoke={vi.fn()}
        onConfirmRevoke={onConfirm}
      />
    );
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
    fireEvent.click(
      screen.getByRole('button', { name: 'Register this device' })
    );
    expect(onRegister).toHaveBeenCalledOnce();
  });
});
