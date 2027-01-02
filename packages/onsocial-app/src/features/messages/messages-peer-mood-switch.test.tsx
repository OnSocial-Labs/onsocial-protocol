/** @vitest-environment jsdom */

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type {
  DmDeviceKeys,
  DmDeviceRecord,
  DmMailboxMessage,
} from '@onsocial/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { invalidatePageOwnerMoodCache } from '@/hooks/use-page-owner-mood';
import { MessagesPanel } from './messages-panel';
import { resetMessagesPanelViewerForTests } from './messages-panel-viewer';

const ALICE = 'alice.testnet';
const CAROL = 'carol.testnet';
const BOB = 'bob.testnet';
const DEVICE_ID = 'ab'.repeat(32);

const gate = vi.hoisted(() => ({
  resolvers: {} as Record<string, (config: { mood: { id: string } }) => void>,
}));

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
    hasSocialSession: true,
    isBootstrappingSession: false,
    connect: vi.fn(),
  }),
}));

vi.mock('@/lib/read-page-config', () => ({
  fetchPageConfigFromBrowserProxy: (accountId: string) =>
    new Promise<{ mood: { id: string } }>((resolve) => {
      gate.resolvers[accountId] = resolve;
    }),
}));

vi.mock('@/components/providers/os-face-leave-provider', () => ({
  useOsInAppPop: () => () => false,
  useOsDockBack: () => () => undefined,
  useOsPreviousInAppHref: () => () => null,
}));

vi.mock('@/components/app/os-app-screen', () => ({
  OsAppScreen: ({
    title,
    children,
    footer,
    heading,
    leading,
    moodId,
  }: {
    title: string;
    children: React.ReactNode;
    footer?: React.ReactNode;
    heading?: React.ReactNode;
    leading?: React.ReactNode;
    moodId?: string | null;
  }) => (
    <section
      data-testid="os-app-screen"
      data-mood={moodId === undefined ? 'protocol' : (moodId ?? '')}
    >
      <h1>{title}</h1>
      {leading}
      {heading}
      {children}
      {footer}
    </section>
  ),
}));

vi.mock('@/features/messages/dm-device-store', () => ({
  readDmDevice: async () => ({ id: DEVICE_ID }) as DmDeviceKeys,
}));

vi.mock('@/features/messages/dm-history-store', () => ({
  readRestoredHistory: async () => [],
  takeRestoreNotice: () => null,
}));

vi.mock('@/features/messages/use-dm-device', () => ({
  useDmDevice: () => ({
    registerThisDevice: vi.fn(),
    revokeDevice: vi.fn(),
  }),
}));

function liveRecord(id: string): DmDeviceRecord {
  return {
    device_id: id,
    ed25519: 'aaaa',
    ml_kem1024: 'bbbb',
  } as DmDeviceRecord;
}

function mailbox(peer: string): DmMailboxMessage {
  return {
    id: `msg-${peer}`,
    conversationId: [ALICE, peer].sort().join('::'),
    senderAccountId: peer,
    senderDeviceId: 'cd'.repeat(32),
    recipientAccountId: ALICE,
    createdAt:
      peer === CAROL ? '2026-06-01T12:00:00.000Z' : '2026-06-01T12:05:00.000Z',
    acks: [],
  } as unknown as DmMailboxMessage;
}

vi.mock('@/features/messages/dm-gateway-auth', () => ({
  useDmGatewayClient: () => async () => ({
    accountId: ALICE,
    client: {
      dm: {
        listDevices: async (id: string) =>
          id === ALICE
            ? [liveRecord(DEVICE_ID)]
            : [liveRecord('cd'.repeat(32))],
        getDevice: async () => null,
        list: async () => ({
          messages: [mailbox(CAROL), mailbox(BOB)],
          nextCursor: null,
        }),
        wait: async () => ({ changed: false, latestId: null }),
        ack: async () => ({
          ack: {
            messageId: 'ack',
            accountId: ALICE,
            deviceId: DEVICE_ID,
            ackedAt: '2026-01-01T00:00:00.000Z',
            signature: 'sig',
            signatureDomain: 'onsocial-dm-v1:ack',
          },
        }),
        openText: async () => 'hello',
      },
      query: {
        profiles: {
          lookup: async () => null,
          statsForAccounts: async () => [],
        },
      },
    },
  }),
}));

function screenMood(): string | null {
  return screen.getByTestId('os-app-screen').getAttribute('data-mood');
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
    onchange: null,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
    dispatchEvent() {
      return false;
    },
  })) as typeof window.matchMedia;
});

afterEach(() => {
  cleanup();
  gate.resolvers = {};
  invalidatePageOwnerMoodCache();
  resetMessagesPanelViewerForTests();
});

describe('peer mood does not leak across DM threads', () => {
  it('keeps the viewer mood until peer B mood resolves', async () => {
    render(
      <MessagesPanel initialThreadId={[ALICE, CAROL].sort().join('::')} />
    );
    expect(await screen.findByRole('heading', { name: CAROL })).toBeTruthy();
    await waitFor(() => {
      expect(typeof gate.resolvers[CAROL]).toBe('function');
    });
    gate.resolvers[CAROL]({ mood: { id: 'journal' } });
    await waitFor(() => {
      expect(screenMood()).toBe('journal');
    });

    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(
      await screen.findByRole('heading', { name: 'Messages' })
    ).toBeTruthy();
    expect(screenMood()).toBe('protocol');

    fireEvent.click(screen.getByRole('button', { name: new RegExp(BOB) }));
    expect(await screen.findByRole('heading', { name: BOB })).toBeTruthy();
    expect(screenMood()).toBe('protocol');

    gate.resolvers[BOB]!({ mood: { id: 'gold' } });
    await waitFor(() => {
      expect(screenMood()).toBe('gold');
    });
  });
});
