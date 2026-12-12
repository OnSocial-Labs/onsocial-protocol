'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { CSSProperties } from 'react';
import Link from 'next/link';
import {
  base64ToBytes,
  type DmDeviceKeys,
  type DmDeviceRecord,
  type DmMailboxMessage,
  type OnSocial,
} from '@onsocial/sdk';
import { OsAppChromePage, osChromeSubjectClassName } from '@onsocial/ui';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { OsHeaderBack } from '@/components/app/os-header-back';
import { OsChromeSubject } from '@/components/profile/os-chrome-subject';
import { ListLoadError } from '@/components/panels/list-load-error';
import { useAppWallet } from '@/contexts/app-wallet-context';
import {
  decodeDmPlaintext,
  dmPreviewLabel,
  encodeDmPlaintext,
  type DmPlaintext,
} from '@/features/messages/dm-plaintext';
import {
  activeDmMessagingDevices,
  dmPeerAccountId,
  dmThreadIdFor,
  groupDmInbox,
  messagesInThread,
} from '@/features/messages/dm-conversations';
import { DmRestorePanel } from '@/features/messages/dm-backup-panel';
import { readDmDevice } from '@/features/messages/dm-device-store';
import {
  readRestoredHistory,
  takeRestoreNotice,
  type RestoredHistoryItem,
} from '@/features/messages/dm-history-store';
import {
  DM_PEER_NEEDS_DEVICE,
  dmMailboxFailure,
  mailboxNeedsDeviceSetup,
} from '@/features/messages/dm-device-gate';
import { dmWrapPlan, uploadDmAttachment } from '@/features/messages/dm-send';
import { useDmGatewayClient } from '@/features/messages/dm-gateway-auth';
import { useDmDevice } from '@/features/messages/use-dm-device';
import { usePageOwnerMood } from '@/hooks/use-page-owner-mood';
import {
  DmComposer,
  DmEmptyCopy,
  DmInbox,
  DmRegisterCard,
  DmThreadTimeline,
  type DmInboxRow,
  type DmThreadRow,
} from '@/features/messages/messages-views';
import { accountIdsEqual } from '@/lib/account-match';
import { APP_HOME_PATH, APP_MESSAGES_PATH } from '@/lib/app-routes';
import {
  pageContentDrawerPanelStyle,
  supportSheetPanelStyle,
} from '@/lib/moods/resolve';
import type { ResolvedMood } from '@/lib/moods/types';
import { portfolioPath } from '@/lib/overlay-routes';
import { OsEmptyAction } from '@/lib/os-empty-action';
import { OsLoadMore } from '@/lib/os-load-more';
import './messages.css';

type OpenedMessage = DmPlaintext | 'sealed';

/** Peer wash + signal hues. Typography stays the OS face. */
function peerThreadMoodProps(mood: ResolvedMood | null): {
  moodId: string | null;
  moodStyle: CSSProperties;
} {
  if (!mood) {
    return { moodId: null, moodStyle: {} };
  }
  const moodSignals = Object.fromEntries(
    Object.entries(supportSheetPanelStyle(mood.cssVars)).filter(([key]) =>
      key.startsWith('--mood-signal-')
    )
  );
  return {
    moodId: mood.id,
    moodStyle: {
      ...pageContentDrawerPanelStyle(mood.cssVars),
      ...moodSignals,
    },
  };
}

type PeerReach = 'pending' | 'ready' | 'unreachable';

export function MessagesPanel({
  initialThreadId = null,
  initialPeerId = null,
}: {
  initialThreadId?: string | null;
  initialPeerId?: string | null;
}) {
  const { accountId, isLoading, connect } = useAppWallet();
  const getDmClient = useDmGatewayClient();
  const { registerThisDevice } = useDmDevice();
  const [threadId, setThreadId] = useState<string | null>(initialThreadId);
  const [peerQuery, setPeerQuery] = useState<string | null>(initialPeerId);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'auth' | 'error'>(
    'loading'
  );
  const [device, setDevice] = useState<DmDeviceKeys | null>(null);
  const [messages, setMessages] = useState<DmMailboxMessage[]>([]);
  const [opened, setOpened] = useState<Record<string, OpenedMessage>>({});
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({});
  const [mediaFailed, setMediaFailed] = useState<Record<string, boolean>>({});
  const [profiles, setProfiles] = useState<
    Record<string, { name: string | null; avatar: string | null }>
  >({});
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [registerError, setRegisterError] = useState<string | null>(null);
  const [chainDevices, setChainDevices] = useState<DmDeviceRecord[]>([]);
  const [restored, setRestored] = useState<RestoredHistoryItem[]>([]);
  const [restoreNotice, setRestoreNotice] = useState<string | null>(null);
  const [peerReach, setPeerReach] = useState<PeerReach>('pending');
  const [unreachablePeers, setUnreachablePeers] = useState<
    Record<string, boolean>
  >({});
  const loadId = useRef(0);
  const urlsRef = useRef<string[]>([]);
  const openedThread = useRef(false);
  const [trackedAccount, setTrackedAccount] = useState(accountId);
  // Account switch has to drop in-flight loads and blob URLs before paint.
  /* eslint-disable react-hooks/refs -- generation moves with the account */
  if (trackedAccount !== accountId) {
    const previous = trackedAccount;
    setTrackedAccount(accountId);
    loadId.current += 1;
    setMessages([]);
    setOpened({});
    setMediaUrls({});
    setMediaFailed({});
    setProfiles({});
    setDevice(null);
    setCursor(null);
    setSendError(null);
    setRegisterError(null);
    setChainDevices([]);
    setRestored([]);
    setPeerReach('pending');
    setUnreachablePeers({});
    // First sign-in keeps ?thread= / ?peer=. A real account switch drops them.
    if (previous) {
      setThreadId(null);
      setPeerQuery(null);
      openedThread.current = false;
    }
    setPhase(accountId ? 'loading' : 'ready');
    for (const url of urlsRef.current) URL.revokeObjectURL(url);
    urlsRef.current = [];
  }
  // eslint-enable react-hooks/refs

  useEffect(() => {
    const urls = urlsRef;
    return () => {
      for (const url of urls.current) URL.revokeObjectURL(url);
    };
  }, []);

  const rememberUrl = (id: string, url: string) => {
    urlsRef.current.push(url);
    setMediaUrls((current) => ({ ...current, [id]: url }));
  };

  const openMessages = useCallback(
    async (
      client: OnSocial,
      keys: DmDeviceKeys,
      page: readonly DmMailboxMessage[]
    ) => {
      const next: Record<string, OpenedMessage> = {};
      for (const message of page) {
        try {
          next[message.id] = decodeDmPlaintext(
            await client.dm.openText(message, keys)
          );
        } catch {
          next[message.id] = 'sealed';
        }
      }
      return next;
    },
    []
  );

  const load = useCallback(async () => {
    if (!accountId) return;
    const id = ++loadId.current;
    setPhase((current) => (current === 'ready' ? current : 'loading'));
    try {
      const { client } = await getDmClient(false);
      if (loadId.current !== id) return;
      const keys = await readDmDevice(accountId);
      if (loadId.current !== id) return;
      if (!keys) {
        const registered = await client.dm.listDevices(accountId);
        if (loadId.current !== id) return;
        setChainDevices(registered);
        setDevice(null);
        setMessages([]);
        setOpened({});
        setRestored([]);
        setCursor(null);
        setPhase('ready');
        return;
      }
      setChainDevices([]);
      const registered = await client.dm.listDevices(accountId);
      if (loadId.current !== id) return;
      if (
        mailboxNeedsDeviceSetup({
          localDeviceId: keys.id,
          registeredDeviceIds: registered.map((record) => record.device_id),
        })
      ) {
        setChainDevices(registered);
        setDevice(null);
        setMessages([]);
        setOpened({});
        setCursor(null);
        setPhase('ready');
        return;
      }
      setDevice(keys);
      const page = await client.dm.list({ accountId, device: keys });
      if (loadId.current !== id) return;
      const decrypted = await openMessages(client, keys, page.messages);
      if (loadId.current !== id) return;
      setMessages(page.messages);
      setOpened(decrypted);
      setCursor(page.nextCursor);
      setRestored(await readRestoredHistory(accountId, keys));
      setRestoreNotice(takeRestoreNotice());
      setPhase('ready');
      void fillProfiles(client, page.messages, accountId, setProfiles);
    } catch (error) {
      if (loadId.current !== id) return;
      const failure = dmMailboxFailure(error);
      if (failure === 'auth') {
        setPhase('auth');
        return;
      }
      if (failure === 'setup') {
        setDevice(null);
        setMessages([]);
        setOpened({});
        setCursor(null);
        setPhase('ready');
        return;
      }
      setPhase('error');
    }
  }, [accountId, getDmClient, openMessages]);

  useEffect(() => {
    if (isLoading || !accountId) return;
    const id = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(id);
  }, [accountId, isLoading, load]);

  useEffect(() => {
    if (!device || !accountId) return;
    const missing = messages.flatMap((message) => {
      const body = opened[message.id];
      if (!body || body === 'sealed') return [];
      return body.media.filter(
        (item) => !mediaUrls[item.id] && !mediaFailed[item.id]
      );
    });
    if (missing.length === 0) return;
    let cancelled = false;
    void (async () => {
      const { client } = await getDmClient(false);
      for (const item of missing) {
        if (cancelled) return;
        try {
          const downloaded = await client.dm.downloadMedia({
            accountId,
            device,
            id: item.id,
          });
          const key = base64ToBytes(item.key);
          const nonce = base64ToBytes(item.nonce);
          if (!key || !nonce) throw new Error('Media key is missing.');
          const plain = client.dm.openMedia({
            key,
            nonce,
            ciphertext: downloaded.ciphertext,
          });
          if (cancelled) return;
          const bytes = plain.buffer.slice(
            plain.byteOffset,
            plain.byteOffset + plain.byteLength
          ) as ArrayBuffer;
          rememberUrl(
            item.id,
            URL.createObjectURL(new Blob([bytes], { type: item.contentType }))
          );
        } catch (error) {
          if (cancelled) return;
          if (dmMailboxFailure(error) === 'auth') {
            setPhase('auth');
            return;
          }
          setMediaFailed((current) => ({ ...current, [item.id]: true }));
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    accountId,
    device,
    getDmClient,
    mediaFailed,
    mediaUrls,
    messages,
    opened,
  ]);

  const openThread = (id: string) => {
    setThreadId(id);
    setPeerQuery(null);
    setSendError(null);
    setPeerReach('pending');
    const url = new URL(window.location.href);
    url.searchParams.delete('peer');
    url.searchParams.set('thread', id);
    window.history.pushState(
      { dmThread: id },
      '',
      `${url.pathname}${url.search}`
    );
    openedThread.current = true;
  };

  const leaveThread = () => {
    if (openedThread.current) {
      openedThread.current = false;
      window.history.back();
      return;
    }
    setThreadId(null);
    setPeerQuery(null);
    setPeerReach('pending');
    const url = new URL(window.location.href);
    url.searchParams.delete('thread');
    url.searchParams.delete('peer');
    window.history.replaceState(null, '', `${url.pathname}${url.search}`);
  };

  useEffect(() => {
    const onPop = () => {
      const params = new URLSearchParams(window.location.search);
      const thread = params.get('thread');
      const peer = params.get('peer')?.trim().toLowerCase() || null;
      setThreadId(thread);
      setPeerQuery(thread ? null : peer);
      setPeerReach('pending');
      openedThread.current = Boolean(thread);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const register = async () => {
    setRegistering(true);
    setRegisterError(null);
    try {
      await registerThisDevice();
    } catch {
      setRegisterError("This device didn't register.");
      return;
    } finally {
      setRegistering(false);
    }
    await load();
  };

  const loadMore = async () => {
    if (!accountId || !device || !cursor || loadingMore) return;
    const id = loadId.current;
    setLoadingMore(true);
    try {
      const { client } = await getDmClient(false);
      if (loadId.current !== id) return;
      const page = await client.dm.list({
        accountId,
        device,
        cursor,
      });
      if (loadId.current !== id) return;
      const decrypted = await openMessages(client, device, page.messages);
      if (loadId.current !== id) return;
      setMessages((current) => [...current, ...page.messages]);
      setOpened((current) => ({ ...current, ...decrypted }));
      setCursor(page.nextCursor);
      void fillProfiles(client, page.messages, accountId, setProfiles);
    } catch (error) {
      if (loadId.current === id && dmMailboxFailure(error) === 'auth') {
        setPhase('auth');
        return;
      }
      throw error;
    } finally {
      if (loadId.current === id) setLoadingMore(false);
    }
  };

  const selfPeer =
    accountId != null &&
    peerQuery != null &&
    accountIdsEqual(accountId, peerQuery);
  const activeThreadId =
    threadId ??
    (accountId && peerQuery && !selfPeer
      ? dmThreadIdFor(accountId, peerQuery)
      : null);

  const send = async (input: { text: string; file: File | null }) => {
    if (!accountId || !device || !activeThreadId) return;
    const peer = dmPeerAccountId(activeThreadId, accountId);
    if (!peer) return;
    setSending(true);
    setSendError(null);
    try {
      const { client } = await getDmClient(true);
      const targets = await dmWrapPlan({
        client,
        accountId,
        device,
        peer,
      });
      if ('error' in targets) {
        setSendError(targets.error);
        throw new Error(targets.error);
      }
      const media = input.file
        ? [await uploadDmAttachment(client, accountId, device, input.file)]
        : [];
      const sent = await client.dm.send({
        senderAccountId: accountId,
        device,
        recipientAccountId: peer,
        recipientDevices: targets.recipients,
        copyDevices: targets.copies,
        plaintext: encodeDmPlaintext({ text: input.text, media }),
      });
      const wrap =
        sent.envelope.wraps.find(
          (item) => item.recipientDeviceId === device.id
        ) ?? sent.envelope.wraps[0];
      if (!wrap) {
        setSendError("That message didn't send.");
        throw new Error('Message has no wrap.');
      }
      const optimistic: DmMailboxMessage = {
        id: sent.message.id,
        conversationId: sent.message.conversationId,
        senderAccountId: accountId,
        recipientAccountId: peer,
        senderDeviceId: device.id,
        createdAt: sent.message.createdAt,
        ciphertext: sent.envelope.ciphertext,
        nonce: sent.envelope.nonce,
        signature: sent.envelope.signature,
        signatureDomain: sent.envelope.signatureDomain,
        wrapHashes: sent.envelope.wrapHashes,
        wrap,
        acks: [],
      };
      setMessages((current) => [...current, optimistic]);
      setOpened((current) => ({
        ...current,
        [optimistic.id]: { text: input.text, media },
      }));
      const attached = media[0];
      if (input.file && attached) {
        rememberUrl(attached.id, URL.createObjectURL(input.file));
      }
    } catch (error) {
      if (dmMailboxFailure(error) === 'auth') {
        setPhase('auth');
        throw error;
      }
      const message = error instanceof Error ? error.message : '';
      if (
        message === 'Attach a photo or video.' ||
        message.startsWith('Photos and videos')
      ) {
        setSendError(message);
      } else {
        setSendError((current) => current ?? "That message didn't send.");
      }
      throw error;
    } finally {
      setSending(false);
    }
  };

  const peerId =
    activeThreadId && accountId
      ? dmPeerAccountId(activeThreadId, accountId)
      : null;

  useEffect(() => {
    if (!device || !accountId || !activeThreadId || !peerId) return;
    let cancelled = false;
    void (async () => {
      try {
        const { client } = await getDmClient(false);
        if (cancelled) return;
        const listed = await client.dm.listDevices(peerId);
        if (cancelled) return;
        setPeerReach(
          activeDmMessagingDevices(listed).length === 0
            ? 'unreachable'
            : 'ready'
        );
      } catch (error) {
        if (cancelled) return;
        if (dmMailboxFailure(error) === 'auth') {
          setPhase('auth');
          return;
        }
        setPeerReach('ready');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [accountId, activeThreadId, device, getDmClient, peerId]);

  const knownProfile = peerId ? profiles[peerId] : undefined;
  useEffect(() => {
    if (!device || !accountId || !peerId || knownProfile) return;
    let cancelled = false;
    void (async () => {
      try {
        const { client } = await getDmClient(false);
        if (cancelled) return;
        const row = await client.query.profiles.lookup(peerId);
        if (cancelled) return;
        setProfiles((current) => ({
          ...current,
          [peerId]: {
            name: row?.name ?? null,
            avatar: row?.avatar ?? null,
          },
        }));
      } catch {
        if (!cancelled) {
          setProfiles((current) =>
            current[peerId]
              ? current
              : { ...current, [peerId]: { name: null, avatar: null } }
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [accountId, device, getDmClient, knownProfile, peerId]);

  const peerTitle = knownProfile?.name?.trim() || peerId || 'Message';
  const rows = mergeInbox(
    inboxRows(messages, opened, accountId ?? '', profiles),
    restoredRows(restored, accountId ?? '', profiles)
  );
  const inboxPeerKey = rows.map((row) => row.peerAccountId).join('\n');

  useEffect(() => {
    if (!device || !accountId || activeThreadId || !inboxPeerKey) {
      return;
    }
    const peers = inboxPeerKey.split('\n');
    let cancelled = false;
    void (async () => {
      try {
        const { client } = await getDmClient(false);
        const flags: Record<string, boolean> = {};
        await Promise.all(
          peers.map(async (peer) => {
            try {
              const listed = await client.dm.listDevices(peer);
              flags[peer] = activeDmMessagingDevices(listed).length === 0;
            } catch {
              flags[peer] = false;
            }
          })
        );
        if (!cancelled) setUnreachablePeers(flags);
      } catch (error) {
        if (cancelled) return;
        if (dmMailboxFailure(error) === 'auth') setPhase('auth');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [accountId, activeThreadId, device, getDmClient, inboxPeerKey]);

  const inboxRowsWithReach = rows.map((row) => ({
    ...row,
    notOnMessages: unreachablePeers[row.peerAccountId] === true,
  }));
  const threadRows = activeThreadId
    ? [
        ...threadItems(
          messagesInThread(messages, activeThreadId),
          opened,
          accountId ?? '',
          mediaUrls,
          mediaFailed
        ),
        ...restored
          .filter((item) => item.conversationId === activeThreadId)
          .filter((item) => !messages.some((message) => message.id === item.id))
          .map((item) => ({
            id: item.id,
            mine: item.senderAccountId === accountId,
            text: item.text,
            sealed: false,
            at: item.createdAt,
            media: [],
            ...(item.senderUnverified ? { senderUnverified: true } : {}),
          })),
      ].sort((a, b) => (a.at < b.at ? -1 : a.at > b.at ? 1 : 0))
    : [];

  const blocked =
    isLoading || (accountId && phase === 'loading')
      ? 'loading'
      : !accountId || phase === 'auth'
        ? 'auth'
        : phase === 'error'
          ? 'error'
          : !device && chainDevices.length > 0
            ? 'restore'
            : !device
              ? 'register'
              : null;
  const showThread = !blocked && Boolean(activeThreadId && peerId);
  const peerMood = usePageOwnerMood(peerId, showThread);
  const threadMood = useMemo(() => peerThreadMoodProps(peerMood), [peerMood]);

  if (showThread && peerId) {
    return (
      <OsAppScreen
        title={peerTitle}
        compactChrome
        glassChrome
        dockBack={false}
        backFallbackHref={APP_MESSAGES_PATH}
        moodId={threadMood.moodId}
        moodStyle={threadMood.moodStyle}
        leading={
          <OsHeaderBack fallbackHref={APP_MESSAGES_PATH} onBack={leaveThread} />
        }
        heading={
          <Link
            href={portfolioPath(peerId)}
            className={`${osChromeSubjectClassName} messages-thread-subject`}
            scroll={false}
            title={
              knownProfile?.name?.trim()
                ? `${peerTitle} (@${peerId})`
                : peerTitle
            }
          >
            <OsChromeSubject
              accountId={peerId}
              profileName={knownProfile?.name ?? null}
              avatarUrl={knownProfile?.avatar ?? null}
              avatarSize="sm"
              unstyled
            />
          </Link>
        }
        footer={
          <DmComposer
            pending={sending}
            error={sendError}
            sendBlockedReason={
              peerReach === 'unreachable' ? DM_PEER_NEEDS_DEVICE : null
            }
            sendLocked={peerReach === 'pending'}
            onSend={send}
          />
        }
      >
        <OsAppChromePage className="messages-panel">
          {threadRows.length === 0 ? (
            <DmEmptyCopy primary="No messages yet." />
          ) : (
            <DmThreadTimeline rows={threadRows} peerLabel={peerTitle} />
          )}
        </OsAppChromePage>
      </OsAppScreen>
    );
  }

  return (
    <OsAppScreen
      title="Messages"
      compactChrome
      glassChrome
      dockBack
      backFallbackHref={APP_HOME_PATH}
      leading={null}
      heading={<p className="os-app-screen-title">Messages</p>}
    >
      <OsAppChromePage className="messages-panel">
        {blocked === 'loading' ? (
          <div role="status" aria-label="Loading messages">
            {Array.from({ length: 4 }, (_, index) => (
              <div key={index} className="os-surface-row" aria-hidden>
                <span className="os-surface-row-copy">
                  <span className="os-surface-row-label">&nbsp;</span>
                  <span className="os-surface-row-description">&nbsp;</span>
                </span>
              </div>
            ))}
          </div>
        ) : blocked === 'auth' ? (
          <DmEmptyCopy
            primary="Sign in to read your messages."
            action={
              <OsEmptyAction onClick={() => void connect()}>
                Sign in
              </OsEmptyAction>
            }
          />
        ) : blocked === 'error' ? (
          <ListLoadError
            message="Messages didn't load."
            onRetry={() => void load()}
          />
        ) : blocked === 'restore' ? (
          <DmRestorePanel
            backup={
              chainDevices.find(
                (record) =>
                  record.device_id === 'backup' || record.role === 'backup'
              ) ?? null
            }
            freshPending={registering}
            onStartFresh={() => void register()}
            onRestored={() => void load()}
          />
        ) : blocked === 'register' ? (
          <DmRegisterCard
            registering={registering}
            error={registerError}
            onRegister={() => void register()}
          />
        ) : rows.length === 0 ? (
          <>
            {restoreNotice ? (
              <p className="messages-backup-error" role="alert">
                {restoreNotice}
              </p>
            ) : null}
            <DmEmptyCopy primary="No messages yet." />
          </>
        ) : restoreNotice ? (
          <>
            <p className="messages-backup-error" role="alert">
              {restoreNotice}
            </p>
            <DmInbox rows={inboxRowsWithReach} onOpen={openThread} />
          </>
        ) : (
          <>
            <DmInbox rows={inboxRowsWithReach} onOpen={openThread} />
            {cursor ? (
              <OsLoadMore pending={loadingMore} onClick={() => void loadMore()}>
                Load more
              </OsLoadMore>
            ) : null}
          </>
        )}
      </OsAppChromePage>
    </OsAppScreen>
  );
}

function mergeInbox(primary: DmInboxRow[], extra: DmInboxRow[]): DmInboxRow[] {
  const seen = new Set(primary.map((row) => row.id));
  return [...primary, ...extra.filter((row) => !seen.has(row.id))].sort(
    (a, b) => (a.at < b.at ? 1 : a.at > b.at ? -1 : 0)
  );
}

function restoredRows(
  items: readonly RestoredHistoryItem[],
  accountId: string,
  profiles: Record<string, { name: string | null; avatar: string | null }>
): DmInboxRow[] {
  const latest = new Map<string, RestoredHistoryItem>();
  for (const item of items) {
    const current = latest.get(item.conversationId);
    if (!current || item.createdAt > current.createdAt) {
      latest.set(item.conversationId, item);
    }
  }
  return [...latest.values()].flatMap((item) => {
    const peer = dmPeerAccountId(item.conversationId, accountId);
    if (!peer) return [];
    const profile = profiles[peer];
    return [
      {
        id: item.conversationId,
        peerAccountId: peer,
        title: profile?.name?.trim() || peer,
        preview: item.text || 'Encrypted message',
        at: item.createdAt,
        avatarUrl: profile?.avatar ?? null,
      },
    ];
  });
}

function inboxRows(
  messages: readonly DmMailboxMessage[],
  opened: Record<string, OpenedMessage>,
  accountId: string,
  profiles: Record<string, { name: string | null; avatar: string | null }>
): DmInboxRow[] {
  return groupDmInbox(messages).flatMap((message) => {
    const peer = dmPeerAccountId(message.conversationId, accountId);
    if (!peer) return [];
    const body = opened[message.id];
    const profile = profiles[peer];
    return [
      {
        id: message.conversationId,
        peerAccountId: peer,
        title: profile?.name?.trim() || peer,
        preview:
          !body || body === 'sealed'
            ? 'Encrypted message'
            : dmPreviewLabel(body),
        at: message.createdAt,
        avatarUrl: profile?.avatar ?? null,
      },
    ];
  });
}

function threadItems(
  messages: readonly DmMailboxMessage[],
  opened: Record<string, OpenedMessage>,
  accountId: string,
  mediaUrls: Record<string, string>,
  mediaFailed: Record<string, boolean>
): DmThreadRow[] {
  return messages.map((message) => {
    const body = opened[message.id];
    const plain = body && body !== 'sealed' ? body : null;
    return {
      id: message.id,
      mine: message.senderAccountId === accountId,
      text: plain?.text ?? '',
      sealed: body === 'sealed',
      at: message.createdAt,
      media: (plain?.media ?? []).map((item) => ({
        id: item.id,
        contentType: item.contentType,
        url: mediaUrls[item.id] ?? null,
        failed: mediaFailed[item.id] ?? false,
      })),
    };
  });
}

async function fillProfiles(
  client: OnSocial,
  page: readonly DmMailboxMessage[],
  accountId: string,
  setProfiles: (
    update: (
      current: Record<string, { name: string | null; avatar: string | null }>
    ) => Record<string, { name: string | null; avatar: string | null }>
  ) => void
) {
  const peers = new Set<string>();
  for (const message of page) {
    const peer = dmPeerAccountId(message.conversationId, accountId);
    if (peer) peers.add(peer);
  }
  await Promise.all(
    [...peers].map(async (peer) => {
      try {
        const row = await client.query.profiles.lookup(peer);
        setProfiles((current) => ({
          ...current,
          [peer]: {
            name: row?.name ?? null,
            avatar: row?.avatar ?? null,
          },
        }));
      } catch {
        setProfiles((current) => current);
      }
    })
  );
}
