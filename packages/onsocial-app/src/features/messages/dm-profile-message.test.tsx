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
  ComposeLauncherProvider,
  useComposeLauncher,
} from '@/contexts/compose-launcher-context';
import {
  DmProfileMessageProvider,
  useStartDmProfileMessage,
} from '@/features/messages/dm-profile-message';
import { DM_PEER_NEEDS_DEVICE } from '@/features/messages/dm-device-gate';
import { messagesPath } from '@/lib/app-routes';

const BOB = 'bob.testnet';

const wallet = vi.hoisted(() => ({
  accountId: 'alice.testnet' as string | null,
  isConnected: true,
  hasSocialSession: true,
}));

const device = vi.hoisted(() => ({
  local: { id: 'alice-device' } as { id: string } | null,
  registered: ['alice-device'] as string[],
}));

const peer = vi.hoisted(() => ({
  live: true,
}));

const push = vi.hoisted(() => vi.fn());
const pathname = vi.hoisted(() => ({ value: '/@bob.testnet' }));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push,
    replace: vi.fn(),
    back: vi.fn(),
    prefetch: vi.fn(),
  }),
  usePathname: () => pathname.value,
}));

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({
    accountId: wallet.accountId,
    isConnected: wallet.isConnected,
    hasSocialSession: wallet.hasSocialSession,
  }),
}));

vi.mock('@/features/messages/dm-device-store', () => ({
  readDmDevice: async () => device.local,
}));

vi.mock('@/features/messages/dm-gateway-auth', () => ({
  useDmGatewayClient: () => async () => ({
    client: {
      query: {
        raw: {
          byType: async () =>
            device.registered.map((id) => ({
              path: `alice.testnet/dm_device/${id}`,
              dataId: id,
              operation: 'set',
              value: JSON.stringify({ device_id: id, role: null }),
            })),
        },
      },
      dm: {
        listDevices: async () =>
          device.registered.map((id) => ({ device_id: id })),
      },
    },
  }),
}));

vi.mock('@/lib/create-app-onsocial-client', () => ({
  createAppOnSocialClient: () => ({
    query: {
      raw: {
        byType: async () =>
          peer.live
            ? [
                {
                  path: `${BOB}/dm_device/bob`,
                  dataId: 'bob',
                  operation: 'set',
                  value: JSON.stringify({ device_id: 'bob', role: null }),
                },
              ]
            : [],
      },
    },
    dm: {
      listDevices: async () => [],
    },
  }),
}));

function WriteDockHost() {
  const surface = useComposeLauncher();
  if (surface?.type !== 'write') return null;
  return (
    <OsWriteDock
      placeholder={surface.entry.placeholder}
      ariaLabel={surface.entry.ariaLabel}
      disabled={surface.entry.disabled}
      pending={surface.entry.pending}
      accessPending={surface.entry.accessPending}
      error={surface.entry.error}
      above={surface.entry.above}
      accept={surface.entry.accept}
      draftKey={surface.entry.draftKey}
      onExpand={surface.entry.onExpand}
      onClearReply={surface.entry.onClearReply}
      onSubmit={surface.entry.onSubmit}
      preserveOverLimitDraft={surface.entry.preserveOverLimitDraft}
    />
  );
}

function StartMessage() {
  const start = useStartDmProfileMessage();
  return (
    <button type="button" onClick={() => start({ peer: BOB, name: 'Bob' })}>
      Message Bob
    </button>
  );
}

function renderMessage() {
  return render(
    <ComposeLauncherProvider>
      <DmProfileMessageProvider>
        <StartMessage />
        <WriteDockHost />
      </DmProfileMessageProvider>
    </ComposeLauncherProvider>
  );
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
  push.mockReset();
  pathname.value = '/@bob.testnet';
  wallet.accountId = 'alice.testnet';
  wallet.isConnected = true;
  wallet.hasSocialSession = true;
  device.local = { id: 'alice-device' };
  device.registered = ['alice-device'];
  peer.live = true;
});

describe('Profile Message dock', () => {
  it('opens Messages setup when this browser has no device', async () => {
    device.local = null;
    renderMessage();
    fireEvent.click(screen.getByRole('button', { name: 'Message Bob' }));
    await waitFor(() => {
      expect(push).toHaveBeenCalledWith(messagesPath({ peer: BOB }));
    });
  });

  it('unlocks the dock when this browser and the peer can message', async () => {
    renderMessage();
    fireEvent.click(screen.getByRole('button', { name: 'Message Bob' }));
    const field = await screen.findByRole('textbox', { name: 'Message' });
    expect((field as HTMLTextAreaElement).disabled).toBe(false);
    expect(screen.getByText('Bob')).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });

  it('keeps the dock blocked when the peer has no live device', async () => {
    peer.live = false;
    renderMessage();
    fireEvent.click(screen.getByRole('button', { name: 'Message Bob' }));
    const field = await screen.findByRole('textbox', {
      name: DM_PEER_NEEDS_DEVICE,
    });
    expect((field as HTMLTextAreaElement).disabled).toBe(true);
    expect(push).not.toHaveBeenCalled();
  });

  it('opens the thread and keeps the draft when Expand is used', async () => {
    renderMessage();
    fireEvent.click(screen.getByRole('button', { name: 'Message Bob' }));
    const field = await screen.findByRole('textbox', { name: 'Message' });
    fireEvent.change(field, { target: { value: 'hello from the face' } });
    fireEvent.click(screen.getByRole('button', { name: 'Open full composer' }));
    expect(push).toHaveBeenCalledWith(messagesPath({ peer: BOB }));
  });

  it('keeps a 4,100-character profile draft and blocks send', async () => {
    renderMessage();
    fireEvent.click(screen.getByRole('button', { name: 'Message Bob' }));
    const field = await screen.findByRole('textbox', { name: 'Message' });
    const over = `${'p'.repeat(4091)}PROFILEU1`;
    fireEvent.change(field, { target: { value: over } });
    expect((field as HTMLTextAreaElement).value).toBe(over);
    expect(screen.getByText('-100')).toBeTruthy();
    expect(screen.getByRole('alert').textContent).toBe(
      'Messages can be at most 4,000 characters.'
    );
    expect(
      (screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    fireEvent.keyDown(field, { key: 'Enter' });
    expect(push).not.toHaveBeenCalled();
    expect((field as HTMLTextAreaElement).value).toBe(over);
  });
});
