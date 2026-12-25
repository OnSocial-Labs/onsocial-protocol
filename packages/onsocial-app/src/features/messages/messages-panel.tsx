'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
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
  markDmThreadRead,
  peerMessageTimes,
  publishDmPeerTimes,
  threadIsUnread,
  useDmReadCursor,
  type DmPeerMessage,
} from '@/features/messages/dm-read-cursor';
import {
  DM_PEER_NEEDS_DEVICE,
  dmMailboxFailure,
  mailboxNeedsDeviceSetup,
} from '@/features/messages/dm-device-gate';
import { dmWrapPlan, uploadDmAttachment } from '@/features/messages/dm-send';
import { useDmGatewayClient } from '@/features/messages/dm-gateway-auth';
import { useDmDevice } from '@/features/messages/use-dm-device';
import { useFocusWriteDock } from '@/contexts/compose-launcher-context';
import { usePageOwnerMood } from '@/hooks/use-page-owner-mood';
import {
  DmThreadComposer,
  type DmComposerReply,
} from '@/features/messages/dm-thread-composer';
import { normalizeDmReplyToMessageId } from '@/features/messages/dm-reply-gesture';
import {
  DmEmptyCopy,
  DmInbox,
  DmRegisterCard,
  DmThreadClearance,
  DmThreadTimeline,
  type DmInboxRow,
  type DmThreadRow,
} from '@/features/messages/messages-views';
import { accountIdsEqual } from '@/lib/account-match';
import { takeMessagesPanelViewerDrop } from '@/features/messages/messages-panel-viewer';
import { APP_HOME_PATH, APP_MESSAGES_PATH } from '@/lib/app-routes';
import {
  pageContentDrawerPanelStyle,
  supportSheetPanelStyle,
} from '@/lib/moods/resolve';
import type { ResolvedMood } from '@/lib/moods/types';
import { portfolioPath } from '@/lib/overlay-routes';
import {
  DM_PEOPLE_SEARCH_DEBOUNCE_MS,
  filterDmInboxRows,
  MessagesInboxSearch,
} from '@/features/messages/messages-inbox-search';
import { MessagesPrivateInfoTrigger } from '@/features/messages/messages-private-info-drawer';
import { emptyCopy } from '@/lib/empty-copy';
import { displayName, fallbackLabel } from '@/lib/profile-display';
import {
  isProfileSearchQuery,
  normalizeProfileSearchQuery,
} from '@/lib/profile-account-search';
import { OsEmptyAction } from '@/lib/os-empty-action';
import { OsLoadMore } from '@/lib/os-load-more';
import { shouldRefreshWhileVisible } from '@/lib/visible-poll';
import {
  isScrolledToEnd,
  pinMessagesToLatest,
} from '@/lib/write-dock-keyboard-hold';
import './messages.css';

const DM_VISIBLE_REFRESH_MS = 4_000;

interface OutgoingDm {
  id: string;
  threadId: string;
  text: string;
  file: File | null;
  previewUrl: string | null;
  contentType: string | null;
  at: string;
  status: 'pending' | 'failed';
  replyToMessageId?: string;
}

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
      ...(mood.cssVars['--mood-surface']
        ? ({
            '--mood-surface': mood.cssVars['--mood-surface'],
          } as CSSProperties)
        : {}),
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
  // Remount after SeasonParticipationGate reseeds from stale RSC searchParams.
  // Ignore that seed after a real viewer change, including logout.
  const dropThreadSeedRef = useRef<boolean | null>(null);
  /* eslint-disable react-hooks/refs -- remount seed is recorded once */
  if (dropThreadSeedRef.current === null) {
    dropThreadSeedRef.current = takeMessagesPanelViewerDrop(accountId ?? null);
  }
  const dropThreadSeed = dropThreadSeedRef.current === true;
  /* eslint-enable react-hooks/refs */
  const [threadId, setThreadId] = useState<string | null>(
    dropThreadSeed ? null : initialThreadId
  );
  const [peerQuery, setPeerQuery] = useState<string | null>(
    dropThreadSeed ? null : initialPeerId
  );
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
  const [registerError, setRegisterError] = useState<string | null>(null);
  const [outgoing, setOutgoing] = useState<OutgoingDm[]>([]);
  const [inboxQuery, setInboxQuery] = useState('');
  const [peopleResult, setPeopleResult] = useState<{
    query: string;
    rows: DmInboxRow[];
  }>({ query: '', rows: [] });
  const [chainDevices, setChainDevices] = useState<DmDeviceRecord[]>([]);
  const [restored, setRestored] = useState<RestoredHistoryItem[]>([]);
  const [restoreNotice, setRestoreNotice] = useState<string | null>(null);
  const [peerReach, setPeerReach] = useState<PeerReach>('pending');
  const [replyDraft, setReplyDraft] = useState<DmComposerReply | null>(null);
  const [quoteFlashId, setQuoteFlashId] = useState<string | null>(null);
  const focusWriteDock = useFocusWriteDock();
  const [unreachablePeers, setUnreachablePeers] = useState<
    Record<string, boolean>
  >({});
  const loadId = useRef(0);
  const urlsRef = useRef<string[]>([]);
  const openedRef = useRef(opened);
  const sendScroll = useRef(false);
  const pinThreadToLatestRef = useRef(true);
  useEffect(() => {
    openedRef.current = opened;
  }, [opened]);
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
    setOutgoing([]);
    setInboxQuery('');
    setPeopleResult({ query: '', rows: [] });
    setRegisterError(null);
    setChainDevices([]);
    setRestored([]);
    setPeerReach('pending');
    setReplyDraft(null);
    setQuoteFlashId(null);
    setUnreachablePeers({});
    // First sign-in keeps ?thread= / ?peer=. A real account switch drops them.
    const droppedThread = takeMessagesPanelViewerDrop(accountId ?? null);
    if (previous || droppedThread) {
      dropThreadSeedRef.current = true;
      setThreadId(null);
      setPeerQuery(null);
      openedThread.current = false;
    }
    setPhase(accountId ? 'loading' : 'ready');
    for (const url of urlsRef.current) URL.revokeObjectURL(url);
    urlsRef.current = [];
  }
  // eslint-enable react-hooks/refs

  useLayoutEffect(() => {
    if (!dropThreadSeedRef.current) return;
    const url = new URL(window.location.href);
    if (!url.searchParams.has('thread') && !url.searchParams.has('peer')) {
      return;
    }
    url.searchParams.delete('thread');
    url.searchParams.delete('peer');
    window.history.replaceState(null, '', `${url.pathname}${url.search}`);
  }, [accountId, dropThreadSeed]);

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
      const senders = new Map<string, DmMailboxMessage>();
      for (const message of page) {
        senders.set(
          `${message.senderAccountId}\n${message.senderDeviceId}`,
          message
        );
      }
      await Promise.all(
        [...senders.values()].map((message) =>
          client.dm
            .getDevice(message.senderAccountId, message.senderDeviceId)
            .catch(() => null)
        )
      );
      const opened = await Promise.all(
        page.map(async (message) => {
          try {
            return [
              message.id,
              decodeDmPlaintext(await client.dm.openText(message, keys)),
            ] as const;
          } catch {
            return [message.id, 'sealed'] as const;
          }
        })
      );
      return Object.fromEntries(opened);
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
      const history = await readRestoredHistory(accountId, keys);
      if (loadId.current !== id) return;
      if (history.length > 0) {
        setRestored(history);
        setRestoreNotice(takeRestoreNotice());
        setPhase('ready');
      }
      const page = await client.dm.list({ accountId, device: keys });
      if (loadId.current !== id) return;
      const decrypted = await openMessages(client, keys, page.messages);
      if (loadId.current !== id) return;
      setMessages(page.messages);
      setOpened(decrypted);
      setCursor(page.nextCursor);
      setRestored(history);
      if (history.length === 0) setRestoreNotice(takeRestoreNotice());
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
      setPhase((current) => (current === 'ready' ? current : 'error'));
    }
  }, [accountId, getDmClient, openMessages]);

  useEffect(() => {
    if (isLoading || !accountId) return;
    const id = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(id);
  }, [accountId, isLoading, load]);

  const refreshMailbox = useCallback(async () => {
    if (!accountId || !device || phase !== 'ready') return;
    const id = loadId.current;
    try {
      const { client } = await getDmClient(false);
      if (loadId.current !== id) return;
      const page = await client.dm.list({ accountId, device });
      if (loadId.current !== id) return;
      const incoming = page.messages;
      setMessages((current) => {
        const seen = new Set(current.map((message) => message.id));
        const added = incoming.filter((message) => !seen.has(message.id));
        return added.length === 0 ? current : [...current, ...added];
      });
      const missing = incoming.filter(
        (message) => openedRef.current[message.id] == null
      );
      if (missing.length > 0) {
        const decrypted = await openMessages(client, device, missing);
        if (loadId.current !== id) return;
        setOpened((current) => ({ ...current, ...decrypted }));
        void fillProfiles(client, missing, accountId, setProfiles);
      }
    } catch (error) {
      if (loadId.current !== id) return;
      if (dmMailboxFailure(error) === 'auth') setPhase('auth');
    }
  }, [accountId, device, getDmClient, openMessages, phase]);

  useEffect(() => {
    if (!device || !accountId || phase !== 'ready') return;
    const tick = () => {
      if (!shouldRefreshWhileVisible(document.hidden)) return;
      void refreshMailbox();
    };
    const timer = window.setInterval(tick, DM_VISIBLE_REFRESH_MS);
    const onVisible = () => tick();
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [accountId, device, phase, refreshMailbox]);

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
    setPeerReach('pending');
    setReplyDraft(null);
    setQuoteFlashId(null);
    pinThreadToLatestRef.current = true;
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
    setReplyDraft(null);
    setQuoteFlashId(null);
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
      setReplyDraft(null);
      setQuoteFlashId(null);
      pinThreadToLatestRef.current = Boolean(thread);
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

  const failOutgoing = (localId: string, generation: number) => {
    if (loadId.current !== generation) return;
    setOutgoing((current) =>
      current.map((item) =>
        item.id === localId ? { ...item, status: 'failed' as const } : item
      )
    );
  };

  const deliverOutgoing = async (item: OutgoingDm) => {
    if (!accountId || !device) return;
    const peer = dmPeerAccountId(item.threadId, accountId);
    const generation = loadId.current;
    const owner = accountId;
    const keys = device;
    if (!peer) {
      failOutgoing(item.id, generation);
      return;
    }
    try {
      const { client } = await getDmClient(true);
      if (loadId.current !== generation) return;
      const targets = await dmWrapPlan({
        client,
        accountId: owner,
        device: keys,
        peer,
      });
      if (loadId.current !== generation) return;
      if ('error' in targets) {
        failOutgoing(item.id, generation);
        return;
      }
      const media = item.file
        ? [await uploadDmAttachment(client, owner, keys, item.file)]
        : [];
      if (loadId.current !== generation) return;
      const sent = await client.dm.send({
        senderAccountId: owner,
        device: keys,
        recipientAccountId: peer,
        recipientDevices: targets.recipients,
        copyDevices: targets.copies,
        plaintext: encodeDmPlaintext({
          text: item.text,
          media,
          ...(item.replyToMessageId
            ? { replyToMessageId: item.replyToMessageId }
            : {}),
        }),
      });
      if (loadId.current !== generation) return;
      const wrap =
        sent.envelope.wraps.find(
          (wrapItem) => wrapItem.recipientDeviceId === keys.id
        ) ?? sent.envelope.wraps[0];
      if (!wrap) {
        failOutgoing(item.id, generation);
        return;
      }
      const optimistic: DmMailboxMessage = {
        id: sent.message.id,
        conversationId: sent.message.conversationId,
        senderAccountId: owner,
        recipientAccountId: peer,
        senderDeviceId: keys.id,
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
        [optimistic.id]: {
          text: item.text,
          media,
          ...(item.replyToMessageId
            ? { replyToMessageId: item.replyToMessageId }
            : {}),
        },
      }));
      const attached = media[0];
      if (attached && item.previewUrl) {
        setMediaUrls((current) =>
          current[attached.id]
            ? current
            : { ...current, [attached.id]: item.previewUrl as string }
        );
      }
      setOutgoing((current) => current.filter((row) => row.id !== item.id));
    } catch (error) {
      if (loadId.current !== generation) return;
      if (dmMailboxFailure(error) === 'auth') setPhase('auth');
      failOutgoing(item.id, generation);
    }
  };

  const send = (input: {
    text: string;
    file: File | null;
    replyToMessageId?: string;
  }) => {
    if (!accountId || !device || !activeThreadId) return;
    const peer = dmPeerAccountId(activeThreadId, accountId);
    if (!peer) return;
    const previewUrl = input.file ? URL.createObjectURL(input.file) : null;
    if (previewUrl) urlsRef.current.push(previewUrl);
    const replyToMessageId = normalizeDmReplyToMessageId(
      input.replyToMessageId
    );
    const item: OutgoingDm = {
      id: `local-${crypto.randomUUID()}`,
      threadId: activeThreadId,
      text: input.text,
      file: input.file,
      previewUrl,
      contentType: input.file?.type ?? null,
      at: new Date().toISOString(),
      status: 'pending',
      ...(replyToMessageId ? { replyToMessageId } : {}),
    };
    setOutgoing((current) => [...current, item]);
    sendScroll.current = true;
    pinThreadToLatestRef.current = true;
    void deliverOutgoing(item);
  };

  const retryOutgoing = (id: string) => {
    const item = outgoing.find((row) => row.id === id);
    if (!item || item.status !== 'failed') return;
    setOutgoing((current) =>
      current.map((row) =>
        row.id === id ? { ...row, status: 'pending' as const } : row
      )
    );
    void deliverOutgoing({ ...item, status: 'pending' });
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

  const readCursor = useDmReadCursor(accountId);
  const historyPeers = useMemo(() => {
    const fromMailbox: DmPeerMessage[] = messages.map((message) => ({
      id: message.id,
      conversationId: message.conversationId,
      senderAccountId: message.senderAccountId,
      createdAt: message.createdAt,
    }));
    const seen = new Set(fromMailbox.map((message) => message.id));
    const fromRestored: DmPeerMessage[] = restored.flatMap((item) =>
      seen.has(item.id)
        ? []
        : [
            {
              id: item.id,
              conversationId: item.conversationId,
              senderAccountId: item.senderAccountId,
              createdAt: item.createdAt,
            },
          ]
    );
    return peerMessageTimes([...fromMailbox, ...fromRestored], accountId ?? '');
  }, [accountId, messages, restored]);
  const historyKey = historyPeers
    ? Object.entries(historyPeers)
        .map(([id, times]) => `${id}:${times.join(',')}`)
        .join('|')
    : '';

  useEffect(() => {
    if (!accountId || !device || phase !== 'ready') return;
    publishDmPeerTimes(accountId, historyPeers);
  }, [accountId, device, historyKey, historyPeers, phase]);

  const inboxRowsWithReach = rows.map((row) => ({
    ...row,
    notOnMessages: unreachablePeers[row.peerAccountId] === true,
    unread: threadIsUnread(readCursor, row.id, historyPeers[row.id] ?? []),
  }));
  const visibleInbox = filterDmInboxRows(inboxRowsWithReach, inboxQuery);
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
          .map((item) => {
            const plain = decodeDmPlaintext(item.text);
            return {
              id: item.id,
              mine: item.senderAccountId === accountId,
              text: plain.text,
              sealed: false,
              at: item.createdAt,
              media: [],
              ...(plain.replyToMessageId
                ? { replyToMessageId: plain.replyToMessageId }
                : {}),
              ...(item.senderUnverified ? { senderUnverified: true } : {}),
            };
          }),
        ...outgoing
          .filter((item) => item.threadId === activeThreadId)
          .map((item) => ({
            id: item.id,
            mine: true,
            text: item.text,
            sealed: false as const,
            at: item.at,
            media:
              item.previewUrl && item.contentType
                ? [
                    {
                      id: item.id,
                      contentType: item.contentType,
                      url: item.previewUrl,
                      failed: false,
                    },
                  ]
                : [],
            sendState: item.status,
            ...(item.replyToMessageId
              ? { replyToMessageId: item.replyToMessageId }
              : {}),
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
  const beginReply = (messageId: string, preview: string) => {
    setReplyDraft({ messageId, preview });
    focusWriteDock();
  };
  const jumpToQuotedMessage = (messageId: string) => {
    const row = document.querySelector(`[data-dm-row-key="${messageId}"]`);
    const bubble = row?.querySelector('.messages-bubble');
    if (bubble instanceof HTMLElement) {
      bubble.scrollIntoView({ block: 'center' });
      bubble.focus({ preventScroll: true });
    }
    setQuoteFlashId(messageId);
  };
  const peerMood = usePageOwnerMood(peerId, showThread);
  const threadMood = useMemo(() => peerThreadMoodProps(peerMood), [peerMood]);
  const threadReadAt = activeThreadId
    ? (readCursor.readAt[activeThreadId] ?? null)
    : null;
  const threadLatestAt = useMemo(() => {
    if (!activeThreadId) return null;
    const times = [
      ...messages
        .filter((message) => message.conversationId === activeThreadId)
        .map((message) => message.createdAt),
      ...restored
        .filter((item) => item.conversationId === activeThreadId)
        .map((item) => item.createdAt),
    ];
    return times.reduce<string | null>(
      (max, at) => (max == null || at > max ? at : max),
      null
    );
  }, [activeThreadId, messages, restored]);

  useEffect(() => {
    if (!showThread || !accountId || !activeThreadId || phase !== 'ready') {
      return;
    }
    if (!threadLatestAt) {
      if (!threadReadAt) {
        markDmThreadRead(accountId, activeThreadId, new Date().toISOString());
      }
      return;
    }
    markDmThreadRead(accountId, activeThreadId, threadLatestAt);
  }, [
    accountId,
    activeThreadId,
    phase,
    showThread,
    threadLatestAt,
    threadReadAt,
  ]);

  useEffect(() => {
    if (!quoteFlashId) return undefined;
    const timer = window.setTimeout(() => setQuoteFlashId(null), 1100);
    return () => window.clearTimeout(timer);
  }, [quoteFlashId]);

  const lastThreadId = threadRows.at(-1)?.id ?? null;
  useEffect(() => {
    if (!showThread) return;
    const el = document.querySelector('.os-app-screen-body');
    if (!(el instanceof HTMLElement)) return;
    const onScroll = () => {
      pinThreadToLatestRef.current = isScrolledToEnd(
        el.scrollTop,
        el.scrollHeight,
        el.clientHeight
      );
    };
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [showThread, activeThreadId]);

  useLayoutEffect(() => {
    if (!showThread || !pinThreadToLatestRef.current) return;
    const scroller = document.querySelector('.os-app-screen-body');
    if (scroller instanceof HTMLElement) pinMessagesToLatest(scroller);
  }, [lastThreadId, mediaUrls, showThread, threadRows.length, activeThreadId]);

  useLayoutEffect(() => {
    if (!showThread || !sendScroll.current || !lastThreadId) return;
    const row = document.querySelector(`[data-dm-row-key="${lastThreadId}"]`);
    const bubble = row?.querySelector('.messages-bubble');
    const scroller = document.querySelector('.os-app-screen-body');
    if (
      !(bubble instanceof HTMLElement) ||
      !(scroller instanceof HTMLElement)
    ) {
      return;
    }
    const dock = document.querySelector<HTMLElement>(
      '.portfolio-summon-dock .os-write-dock, .os-write-dock'
    );
    const chip = dock?.querySelector<HTMLElement>('.os-write-dock-reply');
    const dockTop = Math.min(
      dock?.getBoundingClientRect().top ?? window.innerHeight,
      chip?.getBoundingClientRect().top ?? Number.POSITIVE_INFINITY
    );
    const gapRaw = getComputedStyle(document.documentElement)
      .getPropertyValue('--os-dock-clearance-gap')
      .trim();
    const rootPx = Number.parseFloat(
      getComputedStyle(document.documentElement).fontSize
    );
    const gapPx = gapRaw.endsWith('rem')
      ? Number.parseFloat(gapRaw) * rootPx
      : Number.parseFloat(gapRaw) || 0;
    const overflow = bubble.getBoundingClientRect().bottom - (dockTop - gapPx);
    if (overflow > 0) scroller.scrollTop += overflow;
    if (!lastThreadId.startsWith('local-')) sendScroll.current = false;
  }, [lastThreadId, replyDraft, showThread, threadRows.length]);

  const peopleQuery = normalizeProfileSearchQuery(inboxQuery);
  const peopleActive =
    Boolean(accountId && device) &&
    !activeThreadId &&
    phase === 'ready' &&
    isProfileSearchQuery(peopleQuery);
  const peopleSettled = peopleResult.query === peopleQuery;
  const peopleRows = peopleActive && peopleSettled ? peopleResult.rows : [];
  const peopleLoading = peopleActive && !peopleSettled;

  useEffect(() => {
    if (!peopleActive || !accountId) return;
    const query = peopleQuery;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const { client } = await getDmClient(false);
          if (cancelled) return;
          const found = await client.query.profiles.search({
            query,
            limit: 8,
          });
          if (cancelled) return;
          const known = new Set(
            inboxPeerKey
              .split('\n')
              .filter(Boolean)
              .map((id) => id.toLowerCase())
          );
          const fresh = found.filter((row) => {
            const id = row.accountId.trim().toLowerCase();
            return (
              Boolean(id) && !accountIdsEqual(id, accountId) && !known.has(id)
            );
          });
          const next: DmInboxRow[] = [];
          for (const row of fresh) {
            let notOnMessages = false;
            try {
              const listed = await client.dm.listDevices(row.accountId);
              notOnMessages = activeDmMessagingDevices(listed).length === 0;
            } catch {
              notOnMessages = false;
            }
            if (cancelled) return;
            const name = row.name?.trim() ?? '';
            next.push({
              id: dmThreadIdFor(accountId, row.accountId),
              peerAccountId: row.accountId.trim().toLowerCase(),
              title: name || row.accountId,
              preview: name ? row.accountId : '',
              at: '',
              avatarUrl: row.avatar ?? null,
              notOnMessages,
              nonStartable: notOnMessages,
              hideTime: true,
            });
          }
          if (cancelled) return;
          setPeopleResult({ query, rows: next });
        } catch (error) {
          if (cancelled) return;
          if (dmMailboxFailure(error) === 'auth') setPhase('auth');
          setPeopleResult({ query, rows: [] });
        }
      })();
    }, DM_PEOPLE_SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [accountId, device, getDmClient, inboxPeerKey, peopleActive, peopleQuery]);

  if (showThread && peerId) {
    return (
      <OsAppScreen
        title={peerTitle}
        compactChrome
        glassChrome
        dockBack={false}
        backFallbackHref={APP_MESSAGES_PATH}
        moodId={peerMood ? threadMood.moodId : undefined}
        moodStyle={peerMood ? threadMood.moodStyle : undefined}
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
        actions={<MessagesPrivateInfoTrigger />}
      >
        <OsAppChromePage className="messages-panel">
          <DmThreadClearance />
          <DmThreadComposer
            peerAccountId={peerId}
            disabled={peerReach !== 'ready'}
            disabledReason={
              peerReach === 'unreachable' ? DM_PEER_NEEDS_DEVICE : null
            }
            replyTo={replyDraft}
            onCancelReply={() => setReplyDraft(null)}
            onSend={send}
          />
          {peerReach === 'unreachable' ? (
            <p className="messages-composer-blocked" role="alert">
              {DM_PEER_NEEDS_DEVICE}
            </p>
          ) : null}
          {threadRows.length === 0 ? (
            <DmEmptyCopy primary="No messages yet." />
          ) : (
            <DmThreadTimeline
              rows={threadRows}
              peerLabel={peerTitle}
              quoteFlashId={quoteFlashId}
              onRetry={retryOutgoing}
              onReply={beginReply}
              onJumpQuote={jumpToQuotedMessage}
            />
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
      heading={
        blocked == null ? (
          <MessagesInboxSearch
            value={inboxQuery}
            onValueChange={setInboxQuery}
          />
        ) : (
          <p className="os-app-screen-title">Messages</p>
        )
      }
      actions={blocked == null ? <MessagesPrivateInfoTrigger /> : undefined}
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
            primary={
              peerQuery
                ? `Sign in to message ${displayName(peerQuery)}.`
                : 'Sign in to read your messages.'
            }
            secondary={peerQuery ? `@${fallbackLabel(peerQuery)}` : undefined}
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
        ) : (
          <MessagesInboxResults
            query={inboxQuery}
            rows={visibleInbox}
            people={peopleRows}
            peopleLoading={peopleLoading}
            restoreNotice={restoreNotice}
            cursor={cursor}
            loadingMore={loadingMore}
            onOpen={openThread}
            onLoadMore={() => void loadMore()}
          />
        )}
      </OsAppChromePage>
    </OsAppScreen>
  );
}

function MessagesInboxResults({
  query,
  rows,
  people,
  peopleLoading,
  restoreNotice,
  cursor,
  loadingMore,
  onOpen,
  onLoadMore,
}: {
  query: string;
  rows: DmInboxRow[];
  people: DmInboxRow[];
  peopleLoading: boolean;
  restoreNotice: string | null;
  cursor: string | null;
  loadingMore: boolean;
  onOpen: (id: string) => void;
  onLoadMore: () => void;
}) {
  const filtering = query.trim().length > 0;
  const showPeople = people.length > 0;
  const empty = rows.length === 0 && !showPeople && !peopleLoading;
  return (
    <>
      {restoreNotice ? (
        <p className="messages-backup-error" role="alert">
          {restoreNotice}
        </p>
      ) : null}
      {peopleLoading ? (
        <p role="status">{emptyCopy.lookingForMatches}</p>
      ) : null}
      {rows.length > 0 ? <DmInbox rows={rows} onOpen={onOpen} /> : null}
      {showPeople ? (
        <DmInbox rows={people} label="People" onOpen={onOpen} />
      ) : null}
      {empty ? (
        <DmEmptyCopy
          primary={filtering ? emptyCopy.noMatches : 'No messages yet.'}
        />
      ) : null}
      {!filtering && cursor ? (
        <OsLoadMore pending={loadingMore} onClick={onLoadMore}>
          Load more
        </OsLoadMore>
      ) : null}
    </>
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
        preview: dmPreviewLabel(decodeDmPlaintext(item.text)),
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
      ...(plain?.replyToMessageId
        ? { replyToMessageId: plain.replyToMessageId }
        : {}),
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
