/** @vitest-environment jsdom */

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import type { DmDeviceKeys, DmDeviceRecord } from '@onsocial/sdk';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { resolvePortfolioMoodForId } from '@/lib/moods/resolve';
import { DM_PEER_NEEDS_DEVICE } from './dm-device-gate';
import { resetDmReadCursorStore } from './dm-read-cursor';
import { clearDmPeerFaceCache } from './dm-peer-face';
import { resetMessagesPanelViewerForTests } from './messages-panel-viewer';
import { OsWriteDock } from '@/components/os/os-write-dock';
import {
  ComposeLauncherProvider,
  useComposeLauncher,
} from '@/contexts/compose-launcher-context';
import { MessagesPanel } from './messages-panel';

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
      onClearReply={surface.entry.onClearReply}
      onSubmit={surface.entry.onSubmit}
      preserveOverLimitDraft={surface.entry.preserveOverLimitDraft}
    />
  );
}

function renderPanel(ui: React.ReactElement) {
  return render(
    <ComposeLauncherProvider>
      {ui}
      <WriteDockHost />
    </ComposeLauncherProvider>
  );
}

const ALICE = 'alice.testnet';
const BOB = 'bob.testnet';
const DEVICE_ID = 'ab'.repeat(32);

const dm = vi.hoisted(() => {
  const bag = {
    local: null as DmDeviceKeys | null,
    devices: {} as Record<string, DmDeviceRecord[]>,
    register: vi.fn(async () => undefined),
    lookup: async (
      _id: string
    ): Promise<{ name: string | null; avatar: string | null } | null> => null,
    mood: null as ReturnType<typeof resolvePortfolioMoodForId> | null,
    searchFail: false,
    history: [] as Array<Record<string, unknown>>,
    listGate: null as Promise<void> | null,
    listFail: null as Error | null,
    mailbox: [] as Array<Record<string, unknown>>,
    plaintext: null as string | null,
    openText: null as
      | ((message: {
          id?: string;
          senderAccountId?: string;
        }) => Promise<string>)
      | null,
    getDevice: null as
      | ((accountId: string, deviceId: string) => Promise<unknown>)
      | null,
    people: [] as Array<{
      accountId: string;
      name: string | null;
      avatar: string | null;
    }>,
    getClient: async () => ({
      accountId: 'alice.testnet',
      client: {
        dm: {
          listDevices: async (id: string) => bag.devices[id] ?? [],
          getDevice: async (accountId: string, deviceId: string) => {
            if (bag.getDevice) return bag.getDevice(accountId, deviceId);
            return null;
          },
          list: async () => {
            if (bag.listGate) await bag.listGate;
            if (bag.listFail) throw bag.listFail;
            return {
              messages: bag.mailbox,
              nextCursor: null,
              deletedIds: [],
            };
          },
          wait: async () => ({ changed: false, latestId: null }),
          ack: async () => ({
            ack: {
              messageId: 'ack',
              accountId: 'alice.testnet',
              deviceId: DEVICE_ID,
              ackedAt: '2026-01-01T00:00:00.000Z',
              signature: 'sig',
              signatureDomain: 'onsocial-dm-v1:ack',
            },
          }),
          deleteMessage: async () => ({ deleted: true }),
          openText: async (message: {
            id?: string;
            senderAccountId?: string;
          }) => {
            if (bag.openText) return bag.openText(message);
            if (bag.plaintext == null) throw new Error('sealed');
            return bag.plaintext;
          },
          send: async () => {
            throw new Error("That message didn't send.");
          },
        },
        query: {
          profiles: {
            lookup: (id: string) => bag.lookup(id),
            statsForAccounts: async (ids: string[]) => {
              const rows = await Promise.all(
                ids.map(async (id) => {
                  const row = await bag.lookup(id);
                  return row
                    ? { accountId: id, name: row.name, avatar: row.avatar }
                    : null;
                })
              );
              return rows.filter(Boolean);
            },
            search: async (opts?: { query?: string }) => {
              if (bag.searchFail) throw new Error('search down');
              const needle = (opts?.query ?? '').toLowerCase();
              return bag.people.filter(
                (row) =>
                  row.accountId.toLowerCase().includes(needle) ||
                  (row.name ?? '').toLowerCase().includes(needle)
              );
            },
          },
        },
      },
    }),
  };
  return bag;
});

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

vi.mock('@/hooks/use-page-owner-mood', () => ({
  usePageOwnerMood: (accountId: string | null, enabled: boolean) =>
    enabled && accountId ? dm.mood : null,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({
    push: vi.fn(),
    replace: vi.fn(),
    back: vi.fn(),
    prefetch: vi.fn(),
  }),
}));

const wallet = vi.hoisted(() => ({
  hasSocialSession: true,
  resumeSocialSession: vi.fn(async () => true),
}));

vi.mock('@/contexts/app-wallet-context', () => ({
  useAppWallet: () => ({
    accountId: ALICE,
    isLoading: false,
    isConnected: true,
    hasSocialSession: wallet.hasSocialSession,
    isBootstrappingSession: false,
    isRestoringSession: false,
    connect: vi.fn(),
    resumeSocialSession: wallet.resumeSocialSession,
  }),
}));

vi.mock('@/lib/create-readonly-onsocial-client', () => ({
  createReadOnlyOnSocialClient: () => ({
    query: {
      profiles: {
        lookup: (id: string) => dm.lookup(id),
        statsForAccounts: async (ids: string[]) => {
          const rows = await Promise.all(
            ids.map(async (id) => {
              const row = await dm.lookup(id);
              return row
                ? { accountId: id, name: row.name, avatar: row.avatar }
                : null;
            })
          );
          return rows.filter(Boolean);
        },
      },
    },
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
    actions,
    moodId,
    moodStyle,
  }: {
    title: string;
    children: React.ReactNode;
    footer?: React.ReactNode;
    heading?: React.ReactNode;
    leading?: React.ReactNode;
    actions?: React.ReactNode;
    moodId?: string | null;
    moodStyle?: Record<string, string>;
  }) => (
    <section
      data-testid="os-app-screen"
      data-mood={moodId === undefined ? 'protocol' : (moodId ?? '')}
      {...(moodStyle !== undefined
        ? { 'data-mood-style': JSON.stringify(moodStyle) }
        : {})}
    >
      <h1>{title}</h1>
      {leading}
      {heading}
      {actions}
      <div className="os-app-screen-body">{children}</div>
      {footer}
    </section>
  ),
}));

vi.mock('@/features/messages/dm-device-store', () => ({
  readDmDevice: async () => dm.local,
}));

vi.mock('@/features/messages/dm-history-store', () => ({
  readRestoredHistory: async () => dm.history,
  takeRestoreNotice: () => null,
  dropRestoredHistory: async () => dm.history,
}));

vi.mock('@/features/messages/use-dm-device', () => ({
  useDmDevice: () => ({
    registerThisDevice: dm.register,
    revokeDevice: vi.fn(),
  }),
}));

vi.mock('@/features/messages/dm-gateway-auth', () => ({
  useDmGatewayClient: () => dm.getClient,
}));

function liveRecord(id: string): DmDeviceRecord {
  return {
    device_id: id,
    ed25519: 'aaaa',
    ml_kem1024: 'bbbb',
  } as DmDeviceRecord;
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
});

afterEach(() => {
  cleanup();
  dm.local = null;
  dm.devices = {};
  dm.mood = null;
  dm.mailbox = [];
  dm.history = [];
  dm.listGate = null;
  dm.listFail = null;
  dm.plaintext = null;
  dm.openText = null;
  dm.getDevice = null;
  dm.people = [];
  dm.lookup = async () => null;
  dm.searchFail = false;
  wallet.hasSocialSession = true;
  wallet.resumeSocialSession.mockClear();
  clearDmPeerFaceCache();
  dm.register.mockReset();
  dm.register.mockResolvedValue(undefined);
  resetDmReadCursorStore();
  resetMessagesPanelViewerForTests();
});

describe('MessagesPanel deep links', () => {
  it('shows device setup instead of an empty thread when this device is unregistered', async () => {
    renderPanel(<MessagesPanel initialThreadId={`${ALICE}::${BOB}`} />);
    expect(await screen.findByText('Set up this device')).toBeTruthy();
    expect(
      screen.getByText(
        /The wallet asks you to sign to set up Messages on this device/
      )
    ).toBeTruthy();
    expect(screen.queryByText(/NEP-413/)).toBeNull();
    expect(screen.queryByText(/storage allowance/i)).toBeNull();
    expect(screen.queryByText('No messages yet.')).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Message' })).toBeNull();
  });

  it('retries device registration from the load error', async () => {
    dm.register.mockRejectedValue(new Error('wallet closed'));
    renderPanel(<MessagesPanel />);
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
    renderPanel(<MessagesPanel initialPeerId={BOB} />);
    expect(await screen.findByRole('heading', { name: BOB })).toBeTruthy();
    const field = await screen.findByRole('textbox', { name: 'Message' });
    expect((field as HTMLTextAreaElement).rows).toBe(1);
    expect(document.querySelector('.os-write-dock')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Messages' })).toBeNull();
    const over = `${'t'.repeat(4092)}THREADU1`;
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
  });

  it('ignores ?peer= when it is this account', async () => {
    dm.local = { id: DEVICE_ID } as DmDeviceKeys;
    dm.devices[ALICE] = [liveRecord(DEVICE_ID)];
    renderPanel(<MessagesPanel initialPeerId="Alice.Testnet" />);
    expect(await screen.findByText("You can't message yourself.")).toBeTruthy();
    expect(screen.getByRole('heading', { name: 'Messages' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Message' })).toBeNull();
    expect(screen.queryByText('No messages yet.')).toBeNull();
  });

  it('disables Send before typing when the peer has no live device', async () => {
    dm.local = { id: DEVICE_ID } as DmDeviceKeys;
    dm.devices[ALICE] = [liveRecord(DEVICE_ID)];
    dm.devices[BOB] = [
      { device_id: 'backup', role: 'backup' } as DmDeviceRecord,
    ];
    renderPanel(<MessagesPanel initialThreadId={`${ALICE}::${BOB}`} />);
    expect(
      await screen.findByRole('textbox', { name: DM_PEER_NEEDS_DEVICE })
    ).toBeTruthy();
    expect(
      (
        screen.getByRole('textbox', {
          name: DM_PEER_NEEDS_DEVICE,
        }) as HTMLTextAreaElement
      ).disabled
    ).toBe(true);
  });

  it('washes the thread with the peer mood and leaves the inbox on the viewer default', async () => {
    dm.local = { id: DEVICE_ID } as DmDeviceKeys;
    dm.devices[ALICE] = [liveRecord(DEVICE_ID)];
    dm.devices[BOB] = [liveRecord('cd'.repeat(32))];
    dm.mood = resolvePortfolioMoodForId({}, 'journal');
    const { unmount } = renderPanel(
      <MessagesPanel initialThreadId={`${ALICE}::${BOB}`} />
    );
    await screen.findByRole('heading', { name: BOB });
    expect(
      await screen.findByRole('textbox', { name: 'Message' })
    ).toBeTruthy();
    const thread = screen.getByTestId('os-app-screen');
    expect(thread.getAttribute('data-mood')).toBe('journal');
    const style = JSON.parse(
      thread.getAttribute('data-mood-style') ?? '{}'
    ) as Record<string, string>;
    expect(style['--mood-preset-bg']).toBeTruthy();
    expect(style['--mood-preset-bg-light']).toBeTruthy();
    expect(style['--mood-surface']).toBeTruthy();
    expect(style['--mood-signal-endorse']).toBeTruthy();
    expect(style['--mood-font-display']).toBeUndefined();
    expect(style['--signal-endorse']).toBeUndefined();
    unmount();

    renderPanel(<MessagesPanel />);
    const inbox = await screen.findByTestId('os-app-screen');
    expect(inbox.getAttribute('data-mood')).toBe('protocol');
    expect(inbox.hasAttribute('data-mood-style')).toBe(false);
    expect(screen.getByRole('heading', { name: 'Messages' })).toBeTruthy();
  });

  it('links the peer avatar and name to their portfolio', async () => {
    dm.local = { id: DEVICE_ID } as DmDeviceKeys;
    dm.devices[ALICE] = [liveRecord(DEVICE_ID)];
    dm.devices[BOB] = [liveRecord('cd'.repeat(32))];
    dm.lookup = async (id) =>
      id === BOB
        ? { name: 'Ada Lovelace', avatar: 'https://cdn.example/ada.png' }
        : null;
    renderPanel(<MessagesPanel initialPeerId={BOB} />);
    const link = await screen.findByRole('link', { name: /Ada Lovelace/ });
    expect(link.getAttribute('href')).toBe(`/@${BOB}`);
    expect(link.className).toContain('os-chrome-subject');
    expect(link.className).toContain('messages-thread-subject');
    expect(link.querySelector('.os-chrome-subject__name')?.textContent).toBe(
      'Ada Lovelace'
    );
    expect(link.querySelector('.os-chrome-subject__handle')).toBeNull();
    expect(link.querySelector('.profile-avatar')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
  });

  it('paints a stored ipfs:// avatar through the media CDN', async () => {
    dm.local = { id: DEVICE_ID } as DmDeviceKeys;
    dm.devices[ALICE] = [liveRecord(DEVICE_ID)];
    dm.devices[BOB] = [liveRecord('cd'.repeat(32))];
    dm.lookup = async (id) =>
      id === BOB ? { name: 'Ada Lovelace', avatar: 'ipfs://bafyada' } : null;
    renderPanel(<MessagesPanel initialPeerId={BOB} />);
    const link = await screen.findByRole('link', { name: /Ada Lovelace/ });
    await waitFor(() => {
      const src = link.querySelector('img')?.getAttribute('src') ?? '';
      expect(src).toMatch(/^https:\/\/.+\/ipfs\/bafyada$/);
    });
    expect(document.querySelector('img[src^="ipfs:"]')).toBeNull();
  });

  it('filters the inbox, badges people who are not on messages, and marks a thread unread', async () => {
    dm.local = { id: DEVICE_ID } as DmDeviceKeys;
    dm.devices[ALICE] = [liveRecord(DEVICE_ID)];
    dm.devices[BOB] = [liveRecord('cd'.repeat(32))];
    dm.plaintext = 'See you at the studio.';
    dm.lookup = async (id) =>
      id === BOB ? { name: 'Ada Lovelace', avatar: null } : null;
    dm.mailbox = [
      {
        id: 'm1',
        conversationId: `${ALICE}::${BOB}`,
        senderAccountId: BOB,
        recipientAccountId: ALICE,
        senderDeviceId: 'cd'.repeat(32),
        createdAt: '2026-06-01T12:00:00.000Z',
        ciphertext: 'c',
        nonce: 'n',
        signature: 's',
        signatureDomain: 'onsocial-dm-v1',
        wrapHashes: [],
        wrap: {},
        acks: [],
      },
    ];
    dm.people = [{ accountId: 'dave.testnet', name: 'Dave', avatar: null }];
    renderPanel(<MessagesPanel />);
    const row = await screen.findByRole('button', { name: /Ada Lovelace/ });
    expect(row.textContent).toMatch(/unread/i);
    expect(row.closest('.standing-row.messages-inbox-row')).toBeTruthy();
    const pip = row
      .closest('.messages-inbox-row')
      ?.querySelector('.messages-unread-pip');
    expect(pip?.getAttribute('aria-hidden')).toBe('true');
    expect(pip?.hasAttribute('aria-label')).toBe(false);
    fireEvent.change(
      screen.getByRole('textbox', { name: 'Search messages and people' }),
      { target: { value: 'zzz' } }
    );
    expect(await screen.findByText('No matches.')).toBeTruthy();
    fireEvent.change(
      screen.getByRole('textbox', { name: 'Search messages and people' }),
      { target: { value: 'dave' } }
    );
    const dave = await screen.findByRole('button', { name: /Dave/ });
    expect(dave.closest('.messages-inbox-row')?.textContent).toMatch(
      /Not on messages yet/
    );
    expect((dave as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(dave);
    expect(
      screen
        .queryAllByRole('textbox')
        .some((field) => field.getAttribute('aria-label') === 'Message')
    ).toBe(false);
    fireEvent.change(
      screen.getByRole('textbox', { name: 'Search messages and people' }),
      { target: { value: '' } }
    );
    fireEvent.click(
      await screen.findByRole('button', { name: /Ada Lovelace/ })
    );
    expect(
      await screen.findByRole('textbox', { name: 'Message' })
    ).toBeTruthy();
  });

  it('deletes a sent message from the thread actions', async () => {
    dm.local = { id: DEVICE_ID } as DmDeviceKeys;
    dm.devices[ALICE] = [liveRecord(DEVICE_ID)];
    dm.devices[BOB] = [liveRecord('cd'.repeat(32))];
    dm.plaintext = 'Meet at noon.';
    dm.lookup = async (id) =>
      id === BOB ? { name: 'Ada Lovelace', avatar: null } : null;
    dm.mailbox = [
      {
        id: 'm-alice',
        conversationId: `${ALICE}::${BOB}`,
        senderAccountId: ALICE,
        recipientAccountId: BOB,
        senderDeviceId: DEVICE_ID,
        createdAt: '2026-06-01T12:01:00.000Z',
        ciphertext: 'c',
        nonce: 'n',
        signature: 's',
        signatureDomain: 'onsocial-dm-v1',
        wrapHashes: [],
        wrap: {},
        acks: [],
      },
    ];
    renderPanel(<MessagesPanel initialThreadId={`${ALICE}::${BOB}`} />);
    const bubble = await screen.findByText('Meet at noon.');
    fireEvent.contextMenu(bubble.closest('li') ?? bubble);
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Delete?' }));
    await waitFor(() => {
      expect(screen.queryByText('Meet at noon.')).toBeNull();
    });
  });

  it('still shows the other messages when one sender lookup fails', async () => {
    dm.local = { id: DEVICE_ID } as DmDeviceKeys;
    dm.devices[ALICE] = [liveRecord(DEVICE_ID)];
    dm.devices[BOB] = [liveRecord('cd'.repeat(32))];
    dm.getDevice = async (accountId) => {
      if (accountId === BOB) throw new Error('NEAR RPC failed.');
      return liveRecord(DEVICE_ID);
    };
    dm.openText = async (message) => {
      if (message.senderAccountId === BOB) throw new Error('sender lookup');
      return 'Still readable.';
    };
    dm.mailbox = [
      {
        id: 'm-bob',
        conversationId: `${ALICE}::${BOB}`,
        senderAccountId: BOB,
        recipientAccountId: ALICE,
        senderDeviceId: 'cd'.repeat(32),
        createdAt: '2026-06-01T12:00:00.000Z',
        ciphertext: 'c',
        nonce: 'n',
        signature: 's',
        signatureDomain: 'onsocial-dm-v1',
        wrapHashes: [],
        wrap: {},
        acks: [],
      },
      {
        id: 'm-alice',
        conversationId: `${ALICE}::${BOB}`,
        senderAccountId: ALICE,
        recipientAccountId: BOB,
        senderDeviceId: DEVICE_ID,
        createdAt: '2026-06-01T12:01:00.000Z',
        ciphertext: 'c',
        nonce: 'n',
        signature: 's',
        signatureDomain: 'onsocial-dm-v1',
        wrapHashes: [],
        wrap: {},
        acks: [],
      },
    ];
    renderPanel(<MessagesPanel initialThreadId={`${ALICE}::${BOB}`} />);
    expect(await screen.findByText('Still readable.')).toBeTruthy();
    expect(screen.getByText("Couldn't open this message.")).toBeTruthy();
    expect(screen.queryByText("Messages didn't load.")).toBeNull();
  });

  it('shows a pending bubble, then one retry alert when send fails', async () => {
    dm.local = { id: DEVICE_ID } as DmDeviceKeys;
    dm.devices[ALICE] = [liveRecord(DEVICE_ID)];
    dm.devices[BOB] = [liveRecord('cd'.repeat(32))];
    renderPanel(<MessagesPanel initialThreadId={`${ALICE}::${BOB}`} />);
    const field = await screen.findByRole('textbox', { name: 'Message' });
    await waitFor(() => {
      expect((field as HTMLTextAreaElement).disabled).toBe(false);
    });
    fireEvent.change(field, { target: { value: 'hello there' } });
    await waitFor(() => {
      expect(
        (screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement)
          .disabled
      ).toBe(false);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByText('hello there')).toBeTruthy();
    const retry = await screen.findByRole('button', {
      name: "Couldn't send · Retry",
    });
    expect(retry.tagName).toBe('BUTTON');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    expect(screen.getByRole('alert').textContent).toMatch(/Couldn't send/);
    fireEvent.click(retry);
    expect(
      await screen.findByRole('button', { name: "Couldn't send · Retry" })
    ).toBeTruthy();
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });

  it('keeps Send ready when Back lands on the same thread', async () => {
    dm.local = { id: DEVICE_ID } as DmDeviceKeys;
    dm.devices[ALICE] = [liveRecord(DEVICE_ID)];
    dm.devices[BOB] = [liveRecord('cd'.repeat(32))];
    window.history.replaceState(
      null,
      '',
      `/messages?thread=${encodeURIComponent(`${ALICE}::${BOB}`)}`
    );
    renderPanel(<MessagesPanel initialThreadId={`${ALICE}::${BOB}`} />);
    const field = await screen.findByRole('textbox', { name: 'Message' });
    await waitFor(() => {
      expect((field as HTMLTextAreaElement).disabled).toBe(false);
    });
    fireEvent.change(field, { target: { value: 'hello there' } });
    await waitFor(() => {
      expect(
        (screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement)
          .disabled
      ).toBe(false);
    });
    window.dispatchEvent(new PopStateEvent('popstate'));
    expect((field as HTMLTextAreaElement).disabled).toBe(false);
    expect(
      (screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement)
        .disabled
    ).toBe(false);
    window.history.replaceState(null, '', '/');
  });

  it('keeps the viewer mood on a thread until the peer mood loads', async () => {
    dm.local = { id: DEVICE_ID } as DmDeviceKeys;
    dm.devices[ALICE] = [liveRecord(DEVICE_ID)];
    dm.devices[BOB] = [liveRecord('cd'.repeat(32))];
    dm.mood = null;
    renderPanel(<MessagesPanel initialThreadId={`${ALICE}::${BOB}`} />);
    await screen.findByRole('heading', { name: BOB });
    expect(screen.getByTestId('os-app-screen').getAttribute('data-mood')).toBe(
      'protocol'
    );
  });

  it('lands a reopened thread on the latest message', async () => {
    dm.local = { id: DEVICE_ID } as DmDeviceKeys;
    dm.devices[ALICE] = [liveRecord(DEVICE_ID)];
    dm.devices[BOB] = [liveRecord('cd'.repeat(32))];
    dm.openText = async (message) =>
      message.id === 'm11' ? 'Latest note.' : `Earlier note ${message.id}.`;
    dm.mailbox = Array.from({ length: 12 }, (_, index) => ({
      id: `m${index}`,
      conversationId: `${ALICE}::${BOB}`,
      senderAccountId: BOB,
      recipientAccountId: ALICE,
      senderDeviceId: 'cd'.repeat(32),
      createdAt: `2026-06-01T12:${String(index).padStart(2, '0')}:00.000Z`,
      ciphertext: 'c',
      nonce: 'n',
      signature: 's',
      signatureDomain: 'onsocial-dm-v1',
      wrapHashes: [],
      wrap: {},
      acks: [],
    }));
    const scrollHeight = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'scrollHeight'
    );
    const clientHeight = Object.getOwnPropertyDescriptor(
      HTMLElement.prototype,
      'clientHeight'
    );
    Object.defineProperty(HTMLElement.prototype, 'scrollHeight', {
      configurable: true,
      get() {
        return this.classList?.contains('os-app-screen-body') ? 2400 : 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, 'clientHeight', {
      configurable: true,
      get() {
        return this.classList?.contains('os-app-screen-body') ? 480 : 0;
      },
    });
    try {
      renderPanel(<MessagesPanel initialThreadId={`${ALICE}::${BOB}`} />);
      expect(await screen.findByText('Latest note.')).toBeTruthy();
      const body = document.querySelector('.os-app-screen-body');
      expect(body).toBeTruthy();
      await waitFor(() => {
        expect((body as HTMLElement).scrollTop).toBe(1920);
      });
      fireEvent.click(screen.getByRole('button', { name: 'Back' }));
      expect(
        await screen.findByRole('heading', { name: 'Messages' })
      ).toBeTruthy();
      (document.querySelector('.os-app-screen-body') as HTMLElement).scrollTop =
        0;
      fireEvent.click(screen.getByRole('button', { name: /Latest note/ }));
      expect(await screen.findByText('Latest note.')).toBeTruthy();
      await waitFor(() => {
        expect(
          (document.querySelector('.os-app-screen-body') as HTMLElement)
            .scrollTop
        ).toBe(1920);
      });
    } finally {
      if (scrollHeight) {
        Object.defineProperty(
          HTMLElement.prototype,
          'scrollHeight',
          scrollHeight
        );
      }
      if (clientHeight) {
        Object.defineProperty(
          HTMLElement.prototype,
          'clientHeight',
          clientHeight
        );
      }
    }
  });

  it('asks for App access when the wallet is connected without a session', async () => {
    wallet.hasSocialSession = false;
    renderPanel(<MessagesPanel />);
    expect(
      await screen.findByText('Allow access so this device can sign for you.')
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Allow access' }));
    expect(wallet.resumeSocialSession).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Connect to read your messages.')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Connect' })).toBeNull();
    expect(
      screen.queryByRole('textbox', { name: 'Search messages and people' })
    ).toBeNull();
  });

  it('keeps the peer thread shell when App access is missing', async () => {
    wallet.hasSocialSession = false;
    dm.lookup = async (id) =>
      id === BOB ? { name: 'Ada Lovelace', avatar: null } : null;
    renderPanel(<MessagesPanel initialPeerId={BOB} />);
    expect(
      await screen.findByText('Allow access so this device can sign for you.')
    ).toBeTruthy();
    expect(
      await screen.findByRole('link', { name: /Ada Lovelace/ })
    ).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Allow access' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Messages' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Back' })).toBeTruthy();
  });

  it('shimmers the peer face until the public profile lands', async () => {
    wallet.hasSocialSession = false;
    let release: (() => void) | undefined;
    dm.lookup = (id) =>
      new Promise((resolve) => {
        release = () =>
          resolve(id === BOB ? { name: 'Ada Lovelace', avatar: null } : null);
      });
    renderPanel(<MessagesPanel initialPeerId={BOB} />);
    expect(
      await screen.findByText('Allow access so this device can sign for you.')
    ).toBeTruthy();
    expect(
      document.querySelector('.profile-avatar.is-shell-loading')
    ).toBeTruthy();
    release?.();
    expect(
      await screen.findByRole('link', { name: /Ada Lovelace/ })
    ).toBeTruthy();
    expect(
      document.querySelector('.profile-avatar.is-shell-loading')
    ).toBeNull();
  });

  it("says Couldn't search when people search fails", async () => {
    dm.local = { id: DEVICE_ID } as DmDeviceKeys;
    dm.devices[ALICE] = [liveRecord(DEVICE_ID)];
    dm.searchFail = true;
    renderPanel(<MessagesPanel />);
    expect(await screen.findByText('No messages yet.')).toBeTruthy();
    fireEvent.change(
      screen.getByRole('textbox', { name: 'Search messages and people' }),
      { target: { value: 'dave' } }
    );
    expect(await screen.findByText("Couldn't search.")).toBeTruthy();
    expect(screen.queryByText('No matches.')).toBeNull();
  });

  it('keeps the last opened preview until a newer message opens', async () => {
    dm.local = { id: DEVICE_ID } as DmDeviceKeys;
    dm.devices[ALICE] = [liveRecord(DEVICE_ID)];
    dm.devices[BOB] = [liveRecord('cd'.repeat(32))];
    dm.lookup = async (id) =>
      id === BOB ? { name: 'Ada Lovelace', avatar: null } : null;
    const first = {
      id: 'm1',
      conversationId: `${ALICE}::${BOB}`,
      senderAccountId: BOB,
      recipientAccountId: ALICE,
      senderDeviceId: 'cd'.repeat(32),
      createdAt: '2026-06-01T12:00:00.000Z',
      ciphertext: 'c',
      nonce: 'n',
      signature: 's',
      signatureDomain: 'onsocial-dm-v1',
      wrapHashes: [],
      wrap: {},
      acks: [],
    };
    const second = {
      ...first,
      id: 'm2',
      createdAt: '2026-06-01T12:05:00.000Z',
    };
    dm.mailbox = [first];
    let release: (() => void) | undefined;
    const newerOpen = new Promise<void>((resolve) => {
      release = resolve;
    });
    let openingNewer = false;
    dm.openText = async (message) => {
      if (message.id === 'm2') {
        openingNewer = true;
        await newerOpen;
        return 'Latest note.';
      }
      return 'See you at the studio.';
    };
    renderPanel(<MessagesPanel />);
    expect(await screen.findByText('See you at the studio.')).toBeTruthy();
    dm.mailbox = [first, second];
    fireEvent.focus(window);
    await waitFor(() => {
      expect(openingNewer).toBe(true);
    });
    expect(screen.getByText('See you at the studio.')).toBeTruthy();
    expect(screen.queryByText('Encrypted message')).toBeNull();
    expect(screen.queryByText('Latest note.')).toBeNull();
    release?.();
    expect(await screen.findByText('Latest note.')).toBeTruthy();
    expect(screen.queryByText('See you at the studio.')).toBeNull();
  });

  it('holds restored history until the live mailbox opens', async () => {
    dm.local = { id: DEVICE_ID } as DmDeviceKeys;
    dm.devices[ALICE] = [liveRecord(DEVICE_ID)];
    dm.devices[BOB] = [liveRecord('cd'.repeat(32))];
    dm.lookup = async (id) =>
      id === BOB ? { name: 'Ada Lovelace', avatar: null } : null;
    dm.history = [
      {
        id: 'restored-1',
        conversationId: `${ALICE}::${BOB}`,
        senderAccountId: BOB,
        recipientAccountId: ALICE,
        createdAt: '2026-05-01T12:00:00.000Z',
        text: 'Restored line.',
      },
    ];
    dm.mailbox = [
      {
        id: 'm1',
        conversationId: `${ALICE}::${BOB}`,
        senderAccountId: BOB,
        recipientAccountId: ALICE,
        senderDeviceId: 'cd'.repeat(32),
        createdAt: '2026-06-01T12:00:00.000Z',
        ciphertext: 'c',
        nonce: 'n',
        signature: 's',
        signatureDomain: 'onsocial-dm-v1',
        wrapHashes: [],
        wrap: {},
        acks: [],
      },
    ];
    dm.plaintext = 'Live line.';
    let release: (() => void) | undefined;
    dm.listGate = new Promise<void>((resolve) => {
      release = resolve;
    });
    renderPanel(<MessagesPanel />);
    expect(await screen.findByLabelText('Loading messages')).toBeTruthy();
    expect(
      screen.getByRole('textbox', { name: 'Search messages and people' })
    ).toBeTruthy();
    expect(screen.queryByText('Restored line.')).toBeNull();
    release?.();
    expect(await screen.findByText('Live line.')).toBeTruthy();
  });

  it('keeps restored history when the live mailbox fails', async () => {
    dm.local = { id: DEVICE_ID } as DmDeviceKeys;
    dm.devices[ALICE] = [liveRecord(DEVICE_ID)];
    dm.devices[BOB] = [liveRecord('cd'.repeat(32))];
    dm.lookup = async (id) =>
      id === BOB ? { name: 'Ada Lovelace', avatar: null } : null;
    dm.history = [
      {
        id: 'restored-1',
        conversationId: `${ALICE}::${BOB}`,
        senderAccountId: BOB,
        recipientAccountId: ALICE,
        createdAt: '2026-05-01T12:00:00.000Z',
        text: 'Restored line.',
      },
    ];
    dm.listFail = new Error('offline');
    renderPanel(<MessagesPanel />);
    expect(await screen.findByText('Restored line.')).toBeTruthy();
    expect(screen.queryByText("Messages didn't load.")).toBeNull();
  });

  it('renders when localStorage throws SecurityError', async () => {
    const descriptor = Object.getOwnPropertyDescriptor(window, 'localStorage');
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get() {
        throw new DOMException('Blocked', 'SecurityError');
      },
    });
    try {
      expect(() => resetDmReadCursorStore()).not.toThrow();
      renderPanel(<MessagesPanel />);
      expect(
        await screen.findByRole('heading', { name: 'Messages' })
      ).toBeTruthy();
    } finally {
      if (descriptor) {
        Object.defineProperty(window, 'localStorage', descriptor);
      }
    }
  });
});
