/** @vitest-environment jsdom */

import { useState, type ReactNode } from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import type { DmDeviceKeys, DmDeviceRecord } from '@onsocial/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DM_PEER_NEEDS_DEVICE } from './dm-device-gate';
import { DmComposeSheet } from './dm-compose-sheet';

const ALICE = 'alice.testnet';
const BOB = 'bob.testnet';
const DEVICE_ID = 'ab'.repeat(32);

const dm = vi.hoisted(() => ({
  local: null as DmDeviceKeys | null,
  devices: {} as Record<string, DmDeviceRecord[]>,
  register: vi.fn(async () => undefined),
}));

const push = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push,
    replace: vi.fn(),
    back: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({
    accountId: ALICE,
    isConnected: true,
    isLoading: false,
    connect: vi.fn(),
  }),
}));

vi.mock('@/hooks/use-page-owner-mood', () => ({
  usePageOwnerMood: () => null,
}));

vi.mock('@/hooks/use-post-author-profiles', async () => {
  const actual = await vi.importActual<
    typeof import('@/hooks/use-post-author-profiles')
  >('@/hooks/use-post-author-profiles');
  return {
    ...actual,
    usePostAuthorProfiles: () => ({}),
    arePostAuthorProfilesResolved: () => true,
  };
});

vi.mock('@/features/scarces/commerce-sheet-keyboard', () => ({
  useCommerceSheetKeyboard: () => ({
    keyboardStyle: undefined,
    keyboardOpen: false,
  }),
}));

vi.mock('@/features/messages/dm-device-store', () => ({
  readDmDevice: async () => dm.local,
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
        send: async () => ({ message: { id: '1' } }),
        uploadMedia: async () => {
          throw new Error('unused');
        },
      },
    },
  }),
}));

vi.mock('@onsocial/ui', async () => {
  const actual =
    await vi.importActual<typeof import('@onsocial/ui')>('@onsocial/ui');
  return {
    ...actual,
    OsGestureSheet: ({
      open,
      children,
      footer,
      onClose,
      closeAriaLabel,
      verb,
      personName,
      handle,
    }: {
      open: boolean;
      children: ReactNode;
      footer?: ReactNode;
      onClose: () => void;
      closeAriaLabel: string;
      verb?: string;
      personName?: string;
      handle?: string;
    }) =>
      open ? (
        <div
          role="dialog"
          aria-label={
            personName ? `${verb ?? 'Message'} ${personName}` : 'Message'
          }
        >
          <button type="button" onClick={onClose}>
            {closeAriaLabel}
          </button>
          {personName ? <span>{personName}</span> : null}
          {handle ? <span>{`@${handle}`}</span> : null}
          {children}
          {footer}
        </div>
      ) : null,
  };
});

function liveRecord(id: string): DmDeviceRecord {
  return { device_id: id } as DmDeviceRecord;
}

function Host() {
  const [open, setOpen] = useState(true);
  return (
    <DmComposeSheet
      open={open}
      pageAccountId={BOB}
      profileName="Bob"
      onOpenChange={setOpen}
    />
  );
}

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
  dm.local = null;
  dm.devices = {};
  dm.register.mockReset();
  push.mockReset();
});

afterEach(() => {
  cleanup();
});

describe('DmComposeSheet', () => {
  it('registers this device and then shows the composer', async () => {
    dm.register.mockImplementation(async () => {
      dm.local = { id: DEVICE_ID } as DmDeviceKeys;
      dm.devices[ALICE] = [liveRecord(DEVICE_ID)];
      dm.devices[BOB] = [liveRecord('cd'.repeat(32))];
    });
    render(<Host />);
    expect(await screen.findByText('Set up this device')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Message' })).toBeNull();
    fireEvent.click(
      screen.getByRole('button', { name: 'Register this device' })
    );
    expect(
      await screen.findByRole('textbox', { name: 'Message' })
    ).toBeTruthy();
    expect(screen.queryByText('Set up this device')).toBeNull();
  });

  it('offers Try again when registration fails', async () => {
    dm.register.mockRejectedValue(new Error('wallet closed'));
    render(<Host />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Register this device' })
    );
    expect(
      await screen.findByText("This device didn't register.")
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(dm.register).toHaveBeenCalledTimes(2);
  });

  it('does not open a composer for your own account', async () => {
    dm.local = { id: DEVICE_ID } as DmDeviceKeys;
    dm.devices[ALICE] = [liveRecord(DEVICE_ID)];
    render(
      <DmComposeSheet
        open
        pageAccountId="Alice.Testnet"
        profileName="Alice"
        onOpenChange={vi.fn()}
      />
    );
    expect(await screen.findByText("You can't message yourself.")).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Message' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Send' })).toBeNull();
  });

  it('shows the peer-unreachable reason before Send', async () => {
    dm.local = { id: DEVICE_ID } as DmDeviceKeys;
    dm.devices[ALICE] = [liveRecord(DEVICE_ID)];
    dm.devices[BOB] = [];
    render(<Host />);
    expect(await screen.findByText(DM_PEER_NEEDS_DEVICE)).toBeTruthy();
    const field = screen.getByRole('textbox', { name: 'Message' });
    expect((field as HTMLTextAreaElement).rows).toBe(5);
    expect(document.querySelector('.dm-compose-form')).toBeTruthy();
    expect(
      screen.getByRole('button', { name: 'Attach photo or video' })
    ).toBeTruthy();
    expect(
      (screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(screen.getByText('Bob')).toBeTruthy();
    expect(screen.getByText(`@${BOB}`)).toBeTruthy();
  });

  it('asks before discarding a draft', async () => {
    dm.local = { id: DEVICE_ID } as DmDeviceKeys;
    dm.devices[ALICE] = [liveRecord(DEVICE_ID)];
    dm.devices[BOB] = [liveRecord('cd'.repeat(32))];
    render(<Host />);
    const box = await screen.findByRole('textbox', { name: 'Message' });
    fireEvent.change(box, { target: { value: 'On my way' } });
    fireEvent.click(screen.getByRole('button', { name: 'Close message' }));
    const confirm = await screen.findByRole('dialog', {
      name: 'Discard message?',
    });
    expect(
      within(confirm).getByText('This message won’t be sent.')
    ).toBeTruthy();
    expect(within(confirm).getByText('Keep editing')).toBeTruthy();
    expect(
      (screen.getByRole('textbox', { name: 'Message' }) as HTMLTextAreaElement)
        .value
    ).toBe('On my way');
    fireEvent.click(within(confirm).getByText('Discard'));
    expect(screen.queryByRole('dialog', { name: 'Message' })).toBeNull();
  });
});
