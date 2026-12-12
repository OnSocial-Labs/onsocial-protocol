/** @vitest-environment jsdom */

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import type { DmDeviceKeys, DmDeviceRecord } from '@onsocial/sdk';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DM_PEER_NEEDS_DEVICE } from './dm-device-gate';
import { MessagesPanel } from './messages-panel';

const ALICE = 'alice.testnet';
const BOB = 'bob.testnet';
const DEVICE_ID = 'ab'.repeat(32);

const dm = vi.hoisted(() => ({
  local: null as DmDeviceKeys | null,
  devices: {} as Record<string, DmDeviceRecord[]>,
  register: vi.fn(async () => undefined),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({
    accountId: ALICE,
    isLoading: false,
    isConnected: true,
    connect: vi.fn(),
  }),
}));

vi.mock('@/components/app/os-app-screen', () => ({
  OsAppScreen: ({
    title,
    children,
    footer,
  }: {
    title: string;
    children: React.ReactNode;
    footer?: React.ReactNode;
  }) => (
    <section>
      <h1>{title}</h1>
      {children}
      {footer}
    </section>
  ),
}));

vi.mock('@/features/messages/dm-device-store', () => ({
  readDmDevice: async () => dm.local,
}));

vi.mock('@/features/messages/dm-history-store', () => ({
  readRestoredHistory: async () => [],
  takeRestoreNotice: () => null,
}));

vi.mock('@/features/messages/use-dm-device', () => ({
  useDmDevice: () => ({
    registerThisDevice: dm.register,
    revokeDevice: vi.fn(),
  }),
}));

vi.mock('@/features/messages/dm-gateway-auth', () => ({
  useDmGatewayClient: () => async () => ({
    accountId: ALICE,
    client: {
      dm: {
        listDevices: async (id: string) => dm.devices[id] ?? [],
        list: async () => ({ messages: [], nextCursor: null }),
      },
      query: {
        profiles: {
          lookup: async () => null,
        },
      },
    },
  }),
}));

function liveRecord(id: string): DmDeviceRecord {
  return {
    device_id: id,
    ed25519: 'aaaa',
    ml_kem1024: 'bbbb',
  } as DmDeviceRecord;
}

afterEach(() => {
  cleanup();
  dm.local = null;
  dm.devices = {};
  dm.register.mockReset();
  dm.register.mockResolvedValue(undefined);
});

describe('MessagesPanel deep links', () => {
  it('shows device setup instead of an empty thread when this device is unregistered', async () => {
    render(<MessagesPanel initialThreadId={`${ALICE}::${BOB}`} />);
    expect(await screen.findByText('Set up this device')).toBeTruthy();
    expect(screen.queryByText('No messages yet.')).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Message' })).toBeNull();
  });

  it('retries device registration from the load error', async () => {
    dm.register.mockRejectedValue(new Error('wallet closed'));
    render(<MessagesPanel />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Register this device' })
    );
    expect(
      await screen.findByText("This device didn't register.")
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(dm.register).toHaveBeenCalledTimes(2);
  });

  it('opens the peer from ?peer= once this device is registered', async () => {
    dm.local = { id: DEVICE_ID } as DmDeviceKeys;
    dm.devices[ALICE] = [liveRecord(DEVICE_ID)];
    dm.devices[BOB] = [liveRecord('cd'.repeat(32))];
    render(<MessagesPanel initialPeerId={BOB} />);
    expect(await screen.findByRole('heading', { name: BOB })).toBeTruthy();
    expect(screen.getByRole('textbox', { name: 'Message' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Messages' })).toBeNull();
  });

  it('ignores ?peer= when it is this account', async () => {
    dm.local = { id: DEVICE_ID } as DmDeviceKeys;
    dm.devices[ALICE] = [liveRecord(DEVICE_ID)];
    render(<MessagesPanel initialPeerId="Alice.Testnet" />);
    expect(await screen.findByText('No messages yet.')).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Messages' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Message' })).toBeNull();
  });

  it('disables Send before typing when the peer has no live device', async () => {
    dm.local = { id: DEVICE_ID } as DmDeviceKeys;
    dm.devices[ALICE] = [liveRecord(DEVICE_ID)];
    dm.devices[BOB] = [
      { device_id: 'backup', role: 'backup' } as DmDeviceRecord,
    ];
    render(<MessagesPanel initialThreadId={`${ALICE}::${BOB}`} />);
    expect(await screen.findByText(DM_PEER_NEEDS_DEVICE)).toBeTruthy();
    const send = screen.getByRole('button', {
      name: 'Send',
    }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByRole('textbox', { name: 'Message' }), {
      target: { value: 'hello' },
    });
    expect(
      (screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
  });
});
