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
import {
  OsAppChromePage,
  osChromeSubjectClassName,
  PulsingDots,
} from '@onsocial/ui';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { OsHeaderBack } from '@/components/app/os-header-back';
import {
  useOsInAppPop,
  useOsPreviousInAppHref,
} from '@/components/providers/os-face-leave-provider';
import { OsChromeSubject } from '@/components/profile/os-chrome-subject';
import { ListLoadError } from '@/components/panels/list-load-error';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useKnownWalletAccount } from '@/hooks/use-wallet-storage-hint';
import {
  decodeDmPlaintext,
  dmPreviewLabel,
  encodeDmPlaintext,
  type DmPlaintext,
  type DmPlaintextReaction,
} from '@/features/messages/dm-plaintext';
import {
  foldDmReactions,
  reactionEventFromPlain,
  type DmReactionChip,
} from '@/features/messages/dm-reactions';
import {
  activeDmMessagingDevices,
  dmHeldInboxPreview,
  dmPeerAccountId,
  dmThreadIdFor,
  groupDmInbox,
  messagesInThread,
} from '@/features/messages/dm-conversations';
import { DmRestorePanel } from '@/features/messages/dm-backup-panel';
import { readDmDevice } from '@/features/messages/dm-device-store';
import {
  dropRestoredHistory,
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
import {
  formatDmReplyPreview,
  normalizeDmReplyToMessageId,
} from '@/features/messages/dm-reply-gesture';
import { DmMessageActionsSheet } from '@/features/messages/dm-message-actions-sheet';
import {
  DmEmptyCopy,
  DmInbox,
  DmInboxSkeleton,
  DmRegisterCard,
  DmThreadClearance,
  DmThreadSkeleton,
  DmThreadTimeline,
  type DmInboxRow,
  type DmThreadRow,
} from '@/features/messages/messages-views';
import { accountIdsEqual } from '@/lib/account-match';
import {
  DM_DEVICE_INDEX_LIMIT,
  DM_DEVICE_INDEX_TYPE,
  indexedBackupDeviceIsPresent,
  indexedBackupDeviceRecord,
  indexedDmDeviceReadIsComplete,
  indexedLiveDmDevices,
  indexedPeerHasMessagingDevice,
  type IndexedDmDevicePresence,
  type IndexedDmDeviceRow,
} from '@/lib/peer-messaging-reach';
import { takeMessagesPanelViewerDrop } from '@/features/messages/messages-panel-viewer';
import { APP_HOME_PATH, APP_MESSAGES_PATH } from '@/lib/app-routes';
import { profileFaceAccountId } from '@/lib/profile-place-open';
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
import { APP_ACCESS_COPY } from '@/lib/app-access-copy';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import {
  DM_PEER_FACE_CACHE_LIMIT,
  dmPeerFaceCacheKeys,
  peekDmPeerFace,
  rememberDmPeerFace,
  type DmPeerFace,
} from '@/features/messages/dm-peer-face';
import { seedPublicProfileFace } from '@/lib/public-profile-face-seed';
import { emptyCopy, emptyCopyWhenOffline } from '@/lib/empty-copy';
import { OsChromeWhisper } from '@/components/chrome/os-chrome-whisper';
import {
  INFINITE_SCROLL_LEAD_MARGIN,
  useInfiniteScrollSentinel,
} from '@/hooks/use-infinite-scroll-sentinel';
import { useListScrollRestore } from '@/hooks/use-list-scroll-restore';
import { createListScrollMemory } from '@/lib/list-scroll-restore';
import {
  displayName,
  fallbackLabel,
  resolveProfileMediaUrl,
} from '@/lib/profile-display';
import {
  isProfileSearchQuery,
  normalizeProfileSearchQuery,
} from '@/lib/profile-account-search';
import { OsEmptyAction } from '@/lib/os-empty-action';
import { shouldRefreshWhileVisible } from '@/lib/visible-poll';
import {
  isScrolledToEnd,
  pinMessagesToLatest,
} from '@/lib/write-dock-keyboard-hold';
import {
  DM_THREAD_REFRESH_MS,
  newestDmMailboxId,
  runDmMailboxWatch,
} from '@/features/messages/dm-mailbox-watch';
import {
  listAllDeletedIds,
  resetDeletedIdCache,
  takeNewDeletedIds,
} from '@/features/messages/dm-deleted-ids';
import { holdDmMailboxFetches } from '@/lib/dm-mailbox-fetch';
import './messages.css';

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
  reaction?: DmPlaintextReaction;
}

type OpenedMessage = DmPlaintext | 'sealed';

const DM_MEDIA_FETCH_CONCURRENCY = 4;

function dmPeerFace(
  row: { name?: string | null; avatar?: string | null } | null
): DmPeerFace {
  return {
    name: row?.name ?? null,
    avatarUrl: resolveProfileMediaUrl(row?.avatar),
  };
}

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

function messagesInboxLeaveHref(previous: string | null): string {
  if (previous && profileFaceAccountId(previous)) {
    return previous.split(/[?#]/)[0] || APP_HOME_PATH;
  }
  return APP_HOME_PATH;
}

export function MessagesPanel({
  initialThreadId = null,
  initialPeerId = null,
  walletHintAccountId = null,
}: {
  initialThreadId?: string | null;
  initialPeerId?: string | null;
  walletHintAccountId?: string | null;
}) {
  const {
    accountId,
    isLoading,
    connect,
    hasSocialSession,
    isBootstrappingSession,
    isRestoringSession = false,
    resumeSocialSession,
  } = useAppWallet();
  const knownAccountId = useKnownWalletAccount(walletHintAccountId);
  const viewerAccountId = accountId ?? knownAccountId;
  const popInApp = useOsInAppPop();
  const previousInAppHref = useOsPreviousInAppHref();
  const messagesBackHref = messagesInboxLeaveHref(previousInAppHref());
  const scrollRootRef = useRef<HTMLElement | null>(null);
  const inboxScrollMemoryRef = useRef(createListScrollMemory(0));
  const inboxScrollTopRef = useRef(0);
  const getDmClient = useDmGatewayClient();
  const { registerThisDevice } = useDmDevice();
  // Ignore a stale RSC thread seed after a real viewer change, including logout.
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
  const messagesRef = useRef(messages);
  useLayoutEffect(() => {
    messagesRef.current = messages;
  }, [messages]);
  const [opened, setOpened] = useState<Record<string, OpenedMessage>>({});
  const [mediaUrls, setMediaUrls] = useState<Record<string, string>>({});
  const [mediaFailed, setMediaFailed] = useState<Record<string, boolean>>({});
  const [profiles, setProfiles] = useState<Record<string, DmPeerFace>>({});
  const profilesRef = useRef(profiles);
  useLayoutEffect(() => {
    profilesRef.current = profiles;
  }, [profiles]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [appendError, setAppendError] = useState(false);
  const [peopleFailed, setPeopleFailed] = useState(false);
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
  const [actionMessageId, setActionMessageId] = useState<string | null>(null);
  const [deletingMessage, setDeletingMessage] = useState(false);
  const [deleteFailed, setDeleteFailed] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const focusWriteDock = useFocusWriteDock();
  const [unreachablePeers, setUnreachablePeers] = useState<
    Record<string, boolean>
  >({});
  const loadId = useRef(0);
  const urlsRef = useRef<string[]>([]);
  const openedRef = useRef(opened);
  const sendScroll = useRef(false);
  const ackedIds = useRef(new Set<string>());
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
    setAppendError(false);
    setPeopleFailed(false);
    setOutgoing([]);
    setInboxQuery('');
    setPeopleResult({ query: '', rows: [] });
    setRegisterError(null);
    setChainDevices([]);
    setRestored([]);
    setPeerReach('pending');
    setReplyDraft(null);
    setQuoteFlashId(null);
    setActionMessageId(null);
    setDeletingMessage(false);
    setDeleteFailed(false);
    setCopyFailed(false);
    ackedIds.current = new Set();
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

  useEffect(() => {
    resetDeletedIdCache(accountId ?? undefined);
  }, [accountId]);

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
      await warmSenderDevices(client, [...senders.values()]);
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
    let heldHistory = false;
    try {
      const { client } = await getDmClient(false);
      if (loadId.current !== id) return;
      const keys = await readDmDevice(accountId);
      if (loadId.current !== id) return;
      if (!keys) {
        const registered = await listMailboxDevices(client, accountId);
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
      let registered = await listMailboxDevices(client, accountId);
      if (loadId.current !== id) return;
      // An indexer row for another device is not proof this browser was revoked.
      if (
        mailboxNeedsDeviceSetup({
          localDeviceId: keys.id,
          registeredDeviceIds: registered.map((record) => record.device_id),
        })
      ) {
        registered = await client.dm.listDevices(accountId);
        if (loadId.current !== id) return;
      }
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
      let history = await readRestoredHistory(accountId, keys);
      if (loadId.current !== id) return;
      if (history.length > 0) {
        await fillProfiles(
          client,
          [],
          accountId,
          setProfiles,
          profilesRef,
          history
        );
        if (loadId.current !== id) return;
        heldHistory = true;
        setRestored(history);
        setRestoreNotice(takeRestoreNotice());
      }
      const page = await client.dm.list({ accountId, device: keys });
      if (loadId.current !== id) return;
      const deletedIds = await listAllDeletedIds(client, {
        accountId,
        device: keys,
        firstPage: page,
        isCurrent: () => loadId.current === id,
      });
      if (loadId.current !== id) return;
      const gone = new Set(deletedIds);
      const freshDeleted = takeNewDeletedIds(accountId, deletedIds);
      if (freshDeleted.length > 0) {
        history = await dropRestoredHistory(accountId, keys, freshDeleted);
        if (loadId.current !== id) return;
      }
      const live = page.messages.filter((message) => !gone.has(message.id));
      const decrypted = await openMessages(client, keys, live);
      if (loadId.current !== id) return;
      await fillProfiles(
        client,
        live,
        accountId,
        setProfiles,
        profilesRef,
        history
      );
      if (loadId.current !== id) return;
      setMessages(live);
      setOpened(decrypted);
      setCursor(page.nextCursor);
      setRestored(history);
      setAppendError(false);
      if (history.length === 0) setRestoreNotice(takeRestoreNotice());
      setPhase('ready');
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
      if (heldHistory) {
        setPhase('ready');
        return;
      }
      setPhase((current) => (current === 'ready' ? current : 'error'));
    }
  }, [accountId, getDmClient, openMessages]);

  useEffect(() => {
    if (
      isLoading ||
      isBootstrappingSession ||
      isRestoringSession ||
      !accountId ||
      !hasSocialSession
    ) {
      return;
    }
    const id = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(id);
  }, [
    accountId,
    hasSocialSession,
    isBootstrappingSession,
    isLoading,
    isRestoringSession,
    load,
  ]);

  const refreshMailbox = useCallback(async () => {
    if (!accountId || !device || phase !== 'ready') return;
    const id = loadId.current;
    try {
      const { client } = await getDmClient(false);
      if (loadId.current !== id) return;
      const page = await client.dm.list({ accountId, device });
      if (loadId.current !== id) return;
      const deletedIds = await listAllDeletedIds(client, {
        accountId,
        device,
        firstPage: page,
        isCurrent: () => loadId.current === id,
      });
      if (loadId.current !== id) return;
      const gone = new Set(deletedIds);
      const incoming = page.messages.filter((message) => !gone.has(message.id));
      const freshDeleted = takeNewDeletedIds(accountId, deletedIds);
      if (freshDeleted.length > 0) {
        const drop = new Set(freshDeleted);
        setRestored((current) => current.filter((item) => !drop.has(item.id)));
        void dropRestoredHistory(accountId, device, freshDeleted);
      }
      const keptIds = new Set(
        messagesRef.current
          .filter((message) => !gone.has(message.id))
          .map((message) => message.id)
      );
      const added = incoming.filter((message) => !keptIds.has(message.id));
      if (added.length > 0) {
        await fillProfiles(client, added, accountId, setProfiles, profilesRef);
        if (loadId.current !== id) return;
      }
      const missing = incoming.filter(
        (message) => openedRef.current[message.id] == null
      );
      if (missing.length > 0) {
        const decrypted = await openMessages(client, device, missing);
        if (loadId.current !== id) return;
        await fillProfiles(
          client,
          missing,
          accountId,
          setProfiles,
          profilesRef
        );
        if (loadId.current !== id) return;
        setOpened((current) => ({ ...current, ...decrypted }));
      }
      setMessages((current) => {
        const kept = current.filter((message) => !gone.has(message.id));
        const byId = new Map(incoming.map((message) => [message.id, message]));
        let changed = kept.length !== current.length;
        const next = kept.map((message) => {
          const fresh = byId.get(message.id);
          if (!fresh || fresh.acks === message.acks) return message;
          changed = true;
          return { ...message, acks: fresh.acks };
        });
        const seen = new Set(kept.map((message) => message.id));
        const freshRows = incoming.filter((message) => !seen.has(message.id));
        if (freshRows.length === 0) return changed ? next : current;
        return [...next, ...freshRows];
      });
    } catch (error) {
      if (loadId.current !== id) return;
      if (dmMailboxFailure(error) === 'auth') setPhase('auth');
    }
  }, [accountId, device, getDmClient, openMessages, phase]);

  useEffect(() => {
    if (!device || !accountId || phase !== 'ready') return;
    const abort = new AbortController();
    const releaseFetches = holdDmMailboxFetches();
    runDmMailboxWatch({
      signal: abort.signal,
      latestId: () => newestDmMailboxId(messagesRef.current),
      wait: async (after) => {
        const { client } = await getDmClient(false);
        return client.dm.wait({ accountId, device, after });
      },
      refresh: refreshMailbox,
      fallbackMs: DM_THREAD_REFRESH_MS,
    });
    const onVisible = () => {
      if (!shouldRefreshWhileVisible(document.hidden)) return;
      void refreshMailbox();
    };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      abort.abort();
      releaseFetches();
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [accountId, device, getDmClient, phase, refreshMailbox]);

  useEffect(() => {
    if (!device || !accountId) return;
    const missing = [
      ...messages.flatMap((message) => {
        const body = opened[message.id];
        if (!body || body === 'sealed') return [];
        return body.media.filter(
          (item) => !mediaUrls[item.id] && !mediaFailed[item.id]
        );
      }),
      ...restored.flatMap((item) => {
        if (messages.some((message) => message.id === item.id)) return [];
        return decodeDmPlaintext(item.text).media.filter(
          (media) => !mediaUrls[media.id] && !mediaFailed[media.id]
        );
      }),
    ];
    if (missing.length === 0) return;
    let cancelled = false;
    void (async () => {
      const { client } = await getDmClient(false);
      const queue = [...missing];
      const workers = Array.from(
        { length: Math.min(DM_MEDIA_FETCH_CONCURRENCY, queue.length) },
        async () => {
          while (queue.length > 0) {
            const item = queue.shift();
            if (!item || cancelled) return;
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
                URL.createObjectURL(
                  new Blob([bytes], { type: item.contentType })
                )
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
        }
      );
      await Promise.all(workers);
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
    restored,
  ]);

  const reachForPeer = useCallback(
    (peer: string | null): PeerReach => {
      if (!peer) return 'pending';
      const flag = unreachablePeers[peer];
      if (flag === true) return 'unreachable';
      if (flag === false) return 'ready';
      return 'pending';
    },
    [unreachablePeers]
  );

  const openThread = (id: string) => {
    inboxScrollTopRef.current = scrollRootRef.current?.scrollTop ?? 0;
    setThreadId(id);
    setPeerQuery(null);
    const viewer = accountId ?? viewerAccountId;
    setPeerReach(reachForPeer(viewer ? dmPeerAccountId(id, viewer) : null));
    setReplyDraft(null);
    setQuoteFlashId(null);
    setActionMessageId(null);
    setDeleteFailed(false);
    setCopyFailed(false);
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
    if (actionMessageId) {
      setActionMessageId(null);
      return;
    }
    if (openedThread.current) {
      const href = window.location.href;
      const settleInbox = () => {
        openedThread.current = false;
        setThreadId(null);
        setPeerQuery(null);
        setPeerReach('pending');
        setReplyDraft(null);
        setQuoteFlashId(null);
        setActionMessageId(null);
        const url = new URL(window.location.href);
        url.searchParams.delete('thread');
        url.searchParams.delete('peer');
        window.history.replaceState(
          window.history.state,
          '',
          `${url.pathname}${url.search}`
        );
      };
      const onPop = () => {
        window.removeEventListener('popstate', onPop);
        // A leftover sheet or photo seat can absorb Back and leave ?thread=.
        if (window.location.href === href) settleInbox();
      };
      window.addEventListener('popstate', onPop);
      openedThread.current = false;
      window.history.back();
      window.setTimeout(() => {
        window.removeEventListener('popstate', onPop);
        if (window.location.href === href) settleInbox();
      }, 300);
      return;
    }
    if ((initialPeerId || initialThreadId) && popInApp()) {
      return;
    }
    setThreadId(null);
    setPeerQuery(null);
    setPeerReach('pending');
    setReplyDraft(null);
    setQuoteFlashId(null);
    setActionMessageId(null);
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
      const viewer = accountId ?? viewerAccountId;
      const nextPeer =
        thread && viewer ? dmPeerAccountId(thread, viewer) : peer;
      const currentPeer =
        threadId && viewer ? dmPeerAccountId(threadId, viewer) : peerQuery;
      // A sheet dummy peel fires popstate on this same thread. The peer
      // lookup does not re-run when the peer stays put, so keep the reach
      // that check already settled.
      if ((nextPeer ?? null) !== (currentPeer ?? null)) {
        setPeerReach(nextPeer ? reachForPeer(nextPeer) : 'pending');
      }
      setActionMessageId(null);
      setCopyFailed(false);
      if (thread && thread === threadId) {
        return;
      }
      setReplyDraft(null);
      setQuoteFlashId(null);
      pinThreadToLatestRef.current = Boolean(thread);
      openedThread.current = Boolean(thread);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [accountId, peerQuery, reachForPeer, threadId, viewerAccountId]);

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
    setAppendError(false);
    try {
      const { client } = await getDmClient(false);
      if (loadId.current !== id) return;
      const page = await client.dm.list({
        accountId,
        device,
        cursor,
      });
      if (loadId.current !== id) return;
      const deletedIds = await listAllDeletedIds(client, {
        accountId,
        device,
        firstPage: page,
        isCurrent: () => loadId.current === id,
      });
      if (loadId.current !== id) return;
      const gone = new Set(deletedIds);
      const older = page.messages.filter((message) => !gone.has(message.id));
      const freshDeleted = takeNewDeletedIds(accountId, deletedIds);
      if (freshDeleted.length > 0) {
        const drop = new Set(freshDeleted);
        setRestored((current) => current.filter((item) => !drop.has(item.id)));
        void dropRestoredHistory(accountId, device, freshDeleted);
      }
      const decrypted = await openMessages(client, device, older);
      if (loadId.current !== id) return;
      await fillProfiles(client, older, accountId, setProfiles, profilesRef);
      if (loadId.current !== id) return;
      setMessages((current) => [
        ...current.filter((message) => !gone.has(message.id)),
        ...older,
      ]);
      setOpened((current) => ({ ...current, ...decrypted }));
      setCursor(page.nextCursor);
    } catch (error) {
      if (loadId.current !== id) return;
      if (dmMailboxFailure(error) === 'auth') {
        setPhase('auth');
        return;
      }
      setAppendError(true);
    } finally {
      if (loadId.current === id) setLoadingMore(false);
    }
  };

  const threadViewerId = accountId ?? viewerAccountId;
  const selfPeer =
    threadViewerId != null &&
    peerQuery != null &&
    accountIdsEqual(threadViewerId, peerQuery);
  const activeThreadId =
    threadId ??
    (threadViewerId && peerQuery && !selfPeer
      ? dmThreadIdFor(threadViewerId, peerQuery)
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
          ...(item.reaction ? { reaction: item.reaction } : {}),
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
          ...(item.reaction ? { reaction: item.reaction } : {}),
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
    reaction?: DmPlaintextReaction;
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
      ...(input.reaction ? { reaction: input.reaction } : {}),
    };
    setOutgoing((current) => [...current, item]);
    sendScroll.current = true;
    pinThreadToLatestRef.current = true;
    void deliverOutgoing(item);
  };

  const deleteActionMessage = async () => {
    if (!actionRow || !accountId || !device || deletingMessage) return;
    if (!actionRow.mine) return;
    if (!messages.some((message) => message.id === actionRow.id)) return;
    const messageId = actionRow.id;
    const generation = loadId.current;
    setDeletingMessage(true);
    setDeleteFailed(false);
    try {
      const { client } = await getDmClient(true);
      if (loadId.current !== generation) return;
      await client.dm.deleteMessage({ accountId, device, messageId });
      if (loadId.current !== generation) return;
      setMessages((current) => current.filter((row) => row.id !== messageId));
      setOpened((current) => {
        const next = { ...current };
        delete next[messageId];
        return next;
      });
      setRestored((current) => current.filter((item) => item.id !== messageId));
      void dropRestoredHistory(accountId, device, [messageId]);
      setActionMessageId(null);
    } catch (error) {
      if (loadId.current !== generation) return;
      if (dmMailboxFailure(error) === 'auth') setPhase('auth');
      else setDeleteFailed(true);
    } finally {
      if (loadId.current === generation) setDeletingMessage(false);
    }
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
    peerQuery && !selfPeer
      ? peerQuery
      : activeThreadId && threadViewerId
        ? dmPeerAccountId(activeThreadId, threadViewerId)
        : null;

  useEffect(() => {
    if (!device || !accountId || !activeThreadId || !peerId) return;
    let cancelled = false;
    void (async () => {
      try {
        const { client } = await getDmClient(false);
        if (cancelled) return;
        const listed = await listPeerMessagingDevices(client, peerId);
        if (cancelled) return;
        setPeerReach(
          listed == null
            ? 'ready'
            : activeDmMessagingDevices(listed).length === 0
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

  const shownPeerReach: PeerReach =
    peerReach !== 'pending' ? peerReach : reachForPeer(peerId);

  const knownProfile = peerId
    ? (profiles[peerId] ?? peekDmPeerFace(peerId))
    : undefined;
  useEffect(() => {
    if (!peerId || knownProfile) return;
    let cancelled = false;
    void (async () => {
      const applyMiss = () => {
        if (cancelled) return;
        rememberPeerFace(
          peerId,
          { name: null, avatarUrl: null },
          setProfiles,
          profilesRef
        );
      };
      try {
        const client = await publicProfileClient(getDmClient);
        if (cancelled) return;
        await fillProfiles(
          client,
          [],
          accountId ?? peerId,
          setProfiles,
          profilesRef,
          [],
          [peerId]
        );
        if (!cancelled && profilesRef.current[peerId] == null) applyMiss();
      } catch {
        applyMiss();
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [accountId, getDmClient, knownProfile, peerId]);

  const peerTitle = knownProfile?.name?.trim() || peerId || 'Message';
  const peerHeading = peerId ? (
    <Link
      href={portfolioPath(peerId)}
      className={`${osChromeSubjectClassName} messages-thread-subject`}
      scroll={false}
      title={
        knownProfile?.name?.trim() ? `${peerTitle} (@${peerId})` : peerTitle
      }
    >
      <OsChromeSubject
        accountId={peerId}
        profileName={knownProfile?.name ?? null}
        avatarUrl={knownProfile?.avatarUrl ?? null}
        avatarSize="sm"
        showHandle={false}
        shellLoading={!knownProfile}
        unstyled
      />
    </Link>
  ) : null;
  const rows = mergeInbox(
    inboxRows(messages, opened, accountId ?? '', profiles),
    restoredRows(restored, accountId ?? '', profiles)
  );
  const inboxPeerKey = rows.map((row) => row.peerAccountId).join('\n');

  useEffect(() => {
    if (!device || !accountId || activeThreadId || !inboxPeerKey) {
      return;
    }
    const peers = inboxPeerKey
      .split('\n')
      .filter((peer) => peer && unreachablePeers[peer] === undefined);
    if (peers.length === 0) return;
    let cancelled = false;
    void (async () => {
      try {
        const { client } = await getDmClient(false);
        const flags = await peerReachFlags(client, peers);
        if (!cancelled) {
          setUnreachablePeers((current) => ({ ...current, ...flags }));
        }
      } catch (error) {
        if (cancelled) return;
        if (dmMailboxFailure(error) === 'auth') setPhase('auth');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [
    accountId,
    activeThreadId,
    device,
    getDmClient,
    inboxPeerKey,
    unreachablePeers,
  ]);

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
  const threadMessages = activeThreadId
    ? messagesInThread(messages, activeThreadId)
    : [];
  const threadReactions = foldDmReactions(
    [
      ...threadMessages.flatMap((message) => {
        const event = reactionEventFromPlain(message, opened[message.id]);
        return event ? [event] : [];
      }),
      ...restored.flatMap((item) => {
        if (item.conversationId !== activeThreadId) return [];
        if (messages.some((message) => message.id === item.id)) return [];
        const event = reactionEventFromPlain(
          item,
          decodeDmPlaintext(item.text)
        );
        return event ? [event] : [];
      }),
      ...outgoing.flatMap((item) => {
        if (
          item.threadId !== activeThreadId ||
          !item.reaction ||
          item.status === 'failed'
        ) {
          return [];
        }
        return [
          {
            targetId: item.reaction.messageId,
            senderAccountId: accountId ?? '',
            emoji: item.reaction.emoji,
            remove: item.reaction.remove === true,
            at: item.at,
            id: item.id,
          },
        ];
      }),
    ],
    accountId ?? ''
  );
  const threadRows: DmThreadRow[] = activeThreadId
    ? [
        ...threadItems(
          threadMessages,
          opened,
          accountId ?? '',
          mediaUrls,
          mediaFailed,
          threadReactions,
          peerId
        ),
        ...restored
          .filter((item) => item.conversationId === activeThreadId)
          .filter((item) => !messages.some((message) => message.id === item.id))
          .flatMap((item) => {
            const plain = decodeDmPlaintext(item.text);
            if (plain.reaction) return [];
            return [
              {
                id: item.id,
                mine: item.senderAccountId === accountId,
                text: plain.text,
                sealed: false,
                at: item.createdAt,
                media: plain.media.map((media) => ({
                  id: media.id,
                  contentType: media.contentType,
                  url: mediaUrls[media.id] ?? null,
                  failed: mediaFailed[media.id] ?? false,
                })),
                reactions: threadReactions.get(item.id),
                ...(plain.replyToMessageId
                  ? { replyToMessageId: plain.replyToMessageId }
                  : {}),
                ...(item.senderUnverified ? { senderUnverified: true } : {}),
              },
            ];
          }),
        ...outgoing
          .filter((item) => item.threadId === activeThreadId && !item.reaction)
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
  const failedReactionRetry = new Map<string, string>();
  if (activeThreadId) {
    for (const item of outgoing) {
      if (
        item.threadId !== activeThreadId ||
        !item.reaction ||
        item.status !== 'failed'
      ) {
        continue;
      }
      failedReactionRetry.set(item.reaction.messageId, item.id);
    }
  }
  const threadRowsWithRetry = threadRows.map((row) => {
    const reactionRetryId = failedReactionRetry.get(row.id);
    return reactionRetryId ? { ...row, reactionRetryId } : row;
  });
  const actionRow = actionMessageId
    ? threadRowsWithRetry.find((row) => row.id === actionMessageId)
    : undefined;
  const reactToMessage = (messageId: string, emoji: string) => {
    if (!accountId) return;
    const row = threadRowsWithRetry.find((item) => item.id === messageId);
    if (!row || row.sealed) return;
    const mine =
      row.reactions?.find((reaction) => reaction.mine)?.emoji ?? null;
    setActionMessageId(null);
    send({
      text: '',
      file: null,
      reaction: {
        messageId,
        emoji,
        ...(mine === emoji ? { remove: true } : {}),
      },
    });
  };
  const copyActionText = actionRow
    ? actionRow.text.trim() ||
      (actionRow.media[0]?.contentType.startsWith('video/')
        ? 'Video'
        : actionRow.media.length > 0
          ? 'Photo'
          : '')
    : '';

  const identityPending =
    isLoading ||
    isBootstrappingSession ||
    isRestoringSession ||
    Boolean(viewerAccountId && !accountId);
  const blocked = identityPending
    ? 'loading'
    : !accountId
      ? 'auth'
      : !hasSocialSession
        ? 'access'
        : phase === 'loading'
          ? 'loading'
          : phase === 'auth'
            ? 'access'
            : phase === 'error'
              ? 'error'
              : !device && chainDevices.length > 0
                ? 'restore'
                : !device
                  ? 'register'
                  : null;
  const showThread = !blocked && Boolean(activeThreadId && peerId);
  const mailboxBackup =
    chainDevices.find(
      (record) => record.device_id === 'backup' || record.role === 'backup'
    ) ?? null;
  const paintPeerShell =
    Boolean(peerId) &&
    !selfPeer &&
    (showThread ||
      blocked === 'loading' ||
      blocked === 'auth' ||
      blocked === 'access' ||
      blocked === 'error' ||
      blocked === 'restore' ||
      blocked === 'register');
  const blockedMailbox =
    blocked === 'loading' ? (
      paintPeerShell ? (
        <DmThreadSkeleton />
      ) : (
        <DmInboxSkeleton />
      )
    ) : blocked === 'auth' ? (
      <DmEmptyCopy
        primary={
          peerQuery
            ? `Connect to message ${displayName(peerQuery)}.`
            : 'Connect to read your messages.'
        }
        secondary={peerQuery ? `@${fallbackLabel(peerQuery)}` : undefined}
        action={
          <OsEmptyAction onClick={() => void connect()}>Connect</OsEmptyAction>
        }
      />
    ) : blocked === 'access' ? (
      <DmEmptyCopy
        primary={APP_ACCESS_COPY.missing}
        action={
          <OsEmptyAction onClick={() => void resumeSocialSession()}>
            {APP_ACCESS_COPY.allowAccessLabel}
          </OsEmptyAction>
        }
      />
    ) : blocked === 'error' ? (
      <ListLoadError
        message={emptyCopyWhenOffline("Messages didn't load.")}
        onRetry={() => void load()}
      />
    ) : blocked === 'restore' ? (
      <DmRestorePanel
        backup={mailboxBackup}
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
    ) : null;
  const peerMood = usePageOwnerMood(peerId, paintPeerShell);
  const threadMood = useMemo(() => peerThreadMoodProps(peerMood), [peerMood]);
  const beginReply = (messageId: string, preview: string) => {
    setActionMessageId(null);
    setReplyDraft({ messageId, preview });
    focusWriteDock();
  };
  const jumpToQuotedMessage = (messageId: string) => {
    setQuoteFlashId(messageId);
    window.requestAnimationFrame(() => {
      const row = document.querySelector(`[data-dm-row-key="${messageId}"]`);
      const bubble = row?.querySelector('.messages-bubble');
      if (bubble instanceof HTMLElement) {
        bubble.scrollIntoView({ block: 'center' });
        bubble.focus({ preventScroll: true });
      }
    });
  };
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
    if (!showThread || !accountId || !device || !activeThreadId) return;
    const pending = messages.filter((message) => {
      if (message.conversationId !== activeThreadId) return false;
      if (message.senderAccountId === accountId) return false;
      if (ackedIds.current.has(message.id)) return false;
      return !(message.acks ?? []).some(
        (ack) =>
          ack?.accountId?.trim().toLowerCase() === accountId &&
          ack.deviceId === device.id
      );
    });
    if (pending.length === 0) return;
    let cancelled = false;
    void (async () => {
      const { client } = await getDmClient(false);
      for (const message of pending) {
        if (cancelled) return;
        try {
          ackedIds.current.add(message.id);
          const result = await client.dm.ack({
            accountId,
            device,
            messageId: message.id,
          });
          if (cancelled) return;
          // A mailbox stub can answer 200 without an ack. Do not crash the thread.
          const ack = result?.ack;
          if (!ack?.ackedAt) {
            ackedIds.current.delete(message.id);
            return;
          }
          setMessages((current) =>
            current.map((row) =>
              row.id === message.id
                ? {
                    ...row,
                    acks: [
                      ...(row.acks ?? []).filter(
                        (item) =>
                          !(
                            item?.accountId?.trim().toLowerCase() ===
                              accountId && item.deviceId === device.id
                          )
                      ),
                      {
                        accountId,
                        deviceId: device.id,
                        ackedAt: ack.ackedAt,
                        signature: ack.signature,
                        signatureDomain: ack.signatureDomain,
                      },
                    ],
                  }
                : row
            )
          );
        } catch (error) {
          ackedIds.current.delete(message.id);
          if (cancelled) return;
          if (dmMailboxFailure(error) === 'auth') setPhase('auth');
          return;
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [accountId, activeThreadId, device, getDmClient, messages, showThread]);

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

  useEffect(() => {
    if (
      !showThread ||
      !cursor ||
      loadingMore ||
      appendError ||
      phase !== 'ready'
    ) {
      return;
    }
    const timer = window.setTimeout(() => {
      void loadMore();
    }, 0);
    return () => window.clearTimeout(timer);
    // Thread history walks remaining mailbox pages after the first paint.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- loadMore closes over cursor
  }, [appendError, cursor, loadingMore, phase, showThread]);

  const sealedThread = threadRows.some((row) => row.sealed);
  const inboxShowing = !showThread && blocked == null && !selfPeer;

  useLayoutEffect(() => {
    if (!inboxShowing) return;
    const saved = inboxScrollTopRef.current;
    if (saved <= 0) return;
    inboxScrollMemoryRef.current = createListScrollMemory(saved);
  }, [inboxShowing]);

  useListScrollRestore(
    scrollRootRef,
    inboxScrollMemoryRef,
    `${rows.length}:${inboxShowing ? 'inbox' : 'away'}`,
    inboxShowing
  );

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
      setPeopleFailed(false);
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
          const flags = await peerReachFlags(
            client,
            fresh.map((row) => row.accountId)
          );
          if (cancelled) return;
          const next: DmInboxRow[] = fresh.map((row) => {
            const peer = row.accountId.trim().toLowerCase();
            const notOnMessages = flags[peer] === true;
            const name = row.name?.trim() ?? '';
            return {
              id: dmThreadIdFor(accountId, row.accountId),
              peerAccountId: peer,
              title: name || row.accountId,
              preview: name ? row.accountId : '',
              at: '',
              avatarUrl: resolveProfileMediaUrl(row.avatar),
              notOnMessages,
              nonStartable: notOnMessages,
              hideTime: true,
            };
          });
          setPeopleFailed(false);
          setPeopleResult({ query, rows: next });
        } catch (error) {
          if (cancelled) return;
          if (dmMailboxFailure(error) === 'auth') setPhase('auth');
          setPeopleFailed(true);
          setPeopleResult({ query, rows: [] });
        }
      })();
    }, DM_PEOPLE_SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [accountId, device, getDmClient, inboxPeerKey, peopleActive, peopleQuery]);

  if (selfPeer && blocked == null) {
    return (
      <OsAppScreen
        title="Messages"
        compactChrome
        glassChrome
        dockBack
        backFallbackHref={messagesBackHref}
        leading={null}
        heading={<p className="os-app-screen-title">Messages</p>}
      >
        <OsAppChromePage className="messages-panel">
          <DmEmptyCopy primary="You can't message yourself." />
        </OsAppChromePage>
      </OsAppScreen>
    );
  }

  if (paintPeerShell && peerId && blocked) {
    return (
      <OsAppScreen
        title={peerTitle}
        compactChrome
        glassChrome
        dockBack={false}
        scrollRootRef={scrollRootRef}
        backFallbackHref={APP_MESSAGES_PATH}
        moodId={peerMood ? threadMood.moodId : undefined}
        moodStyle={peerMood ? threadMood.moodStyle : undefined}
        leading={
          <OsHeaderBack fallbackHref={APP_MESSAGES_PATH} onBack={leaveThread} />
        }
        heading={peerHeading}
      >
        <OsAppChromePage className="messages-panel">
          {blockedMailbox}
        </OsAppChromePage>
      </OsAppScreen>
    );
  }

  if (showThread && peerId) {
    return (
      <OsAppScreen
        title={peerTitle}
        compactChrome
        glassChrome
        dockBack={false}
        scrollRootRef={scrollRootRef}
        backFallbackHref={APP_MESSAGES_PATH}
        moodId={peerMood ? threadMood.moodId : undefined}
        moodStyle={peerMood ? threadMood.moodStyle : undefined}
        leading={
          <OsHeaderBack fallbackHref={APP_MESSAGES_PATH} onBack={leaveThread} />
        }
        heading={peerHeading}
        actions={<MessagesPrivateInfoTrigger />}
      >
        <OsAppChromePage
          className={
            actionMessageId
              ? 'messages-panel is-actions-open'
              : 'messages-panel'
          }
        >
          <DmThreadClearance />
          <DmThreadComposer
            peerAccountId={peerId}
            disabled={shownPeerReach !== 'ready'}
            accessPending={false}
            disabledReason={
              shownPeerReach === 'unreachable' ? DM_PEER_NEEDS_DEVICE : null
            }
            replyTo={replyDraft}
            onCancelReply={() => setReplyDraft(null)}
            onSend={send}
          />
          {sealedThread ? (
            <OsChromeWhisper role="status">
              Some messages couldn&apos;t be opened.
            </OsChromeWhisper>
          ) : null}
          {deleteFailed ? (
            <OsChromeWhisper role="alert">
              That message didn&apos;t delete.
            </OsChromeWhisper>
          ) : null}
          {copyFailed ? (
            <OsChromeWhisper role="alert">Couldn&apos;t copy.</OsChromeWhisper>
          ) : null}
          {threadRowsWithRetry.length === 0 ? (
            <DmEmptyCopy primary="No messages yet." />
          ) : (
            <DmThreadTimeline
              rows={threadRowsWithRetry}
              peerLabel={peerTitle}
              quoteFlashId={quoteFlashId}
              pinnedKey={
                pinThreadToLatestRef.current
                  ? (threadRowsWithRetry.at(-1)?.id ?? null)
                  : null
              }
              onRetry={retryOutgoing}
              onReply={beginReply}
              onJumpQuote={jumpToQuotedMessage}
              onHold={setActionMessageId}
            />
          )}
          <DmMessageActionsSheet
            open={Boolean(actionRow)}
            title={
              actionRow?.sealed
                ? "Couldn't open this message."
                : formatDmReplyPreview(
                    actionRow?.text,
                    Boolean(actionRow && actionRow.media.length > 0)
                  )
            }
            canReply={Boolean(
              actionRow && !actionRow.sealed && actionRow.sendState == null
            )}
            canCopy={Boolean(copyActionText) && !actionRow?.sealed}
            canDelete={Boolean(
              actionRow?.mine &&
                actionRow.sendState == null &&
                messages.some((message) => message.id === actionRow.id)
            )}
            deleting={deletingMessage}
            onClose={() => setActionMessageId(null)}
            onDelete={() => void deleteActionMessage()}
            onReply={() => {
              if (!actionRow) return;
              beginReply(
                actionRow.id,
                actionRow.text.trim() ||
                  (actionRow.media.length > 0 ? 'Photo or video' : 'Message')
              );
            }}
            onCopy={() => {
              if (!copyActionText) return;
              setCopyFailed(false);
              const write = navigator.clipboard?.writeText(copyActionText);
              if (!write) {
                setCopyFailed(true);
                return;
              }
              void write.then(
                () => setActionMessageId(null),
                () => setCopyFailed(true)
              );
            }}
            mineEmoji={
              actionRow?.reactions?.find((reaction) => reaction.mine)?.emoji ??
              null
            }
            onReact={
              actionRow && !actionRow.sealed
                ? (emoji) => reactToMessage(actionRow.id, emoji)
                : undefined
            }
          />
          {loadingMore ? (
            <div className="list-append-pending">
              <PulsingDots size="sm" label="Loading more" />
            </div>
          ) : null}
          {appendError ? (
            <ListLoadError
              message={emptyCopyWhenOffline("Older messages didn't load.")}
              onRetry={() => {
                setAppendError(false);
                void loadMore();
              }}
            />
          ) : null}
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
      scrollRootRef={scrollRootRef}
      backFallbackHref={messagesBackHref}
      leading={null}
      heading={
        blocked == null || blocked === 'loading' ? (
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
        {blockedMailbox ? (
          blockedMailbox
        ) : (
          <MessagesInboxResults
            query={inboxQuery}
            rows={visibleInbox}
            people={peopleRows}
            peopleLoading={peopleLoading}
            peopleFailed={peopleFailed}
            restoreNotice={restoreNotice}
            cursor={cursor}
            loadingMore={loadingMore}
            appendError={appendError}
            scrollRootRef={scrollRootRef}
            onOpen={openThread}
            onLoadMore={() => void loadMore()}
            onRetryAppend={() => {
              setAppendError(false);
              void loadMore();
            }}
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
  peopleFailed,
  restoreNotice,
  cursor,
  loadingMore,
  appendError,
  scrollRootRef,
  onOpen,
  onLoadMore,
  onRetryAppend,
}: {
  query: string;
  rows: DmInboxRow[];
  people: DmInboxRow[];
  peopleLoading: boolean;
  peopleFailed: boolean;
  restoreNotice: string | null;
  cursor: string | null;
  loadingMore: boolean;
  appendError: boolean;
  scrollRootRef: { current: HTMLElement | null };
  onOpen: (id: string) => void;
  onLoadMore: () => void;
  onRetryAppend: () => void;
}) {
  const filtering = query.trim().length > 0;
  const showPeople = people.length > 0;
  const empty =
    rows.length === 0 && !showPeople && !peopleLoading && !peopleFailed;
  const sentinelRef = useRef<HTMLDivElement | null>(null);
  useInfiniteScrollSentinel({
    scrollRootRef,
    sentinelRef,
    enabled: !filtering && cursor != null && !loadingMore && !appendError,
    onIntersect: onLoadMore,
    rootMargin: INFINITE_SCROLL_LEAD_MARGIN,
  });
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
      {peopleFailed ? (
        <p role="status">{emptyCopyWhenOffline(emptyCopy.couldntSearch)}</p>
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
      {!filtering && loadingMore ? (
        <div className="list-append-pending">
          <PulsingDots size="sm" label="Loading more" />
        </div>
      ) : null}
      {!filtering && appendError ? (
        <ListLoadError
          message={emptyCopyWhenOffline("Older messages didn't load.")}
          onRetry={onRetryAppend}
        />
      ) : null}
      {!filtering && cursor ? (
        <div
          ref={sentinelRef}
          className="messages-load-sentinel"
          aria-hidden="true"
        />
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
  profiles: Record<string, DmPeerFace>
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
    const profile = profiles[peer] ?? peekDmPeerFace(peer);
    return [
      {
        id: item.conversationId,
        peerAccountId: peer,
        title: profile?.name?.trim() || peer,
        preview: dmPreviewLabel(decodeDmPlaintext(item.text)),
        at: item.createdAt,
        avatarUrl: profile?.avatarUrl ?? null,
        facePending: profile == null,
      },
    ];
  });
}

function inboxRows(
  messages: readonly DmMailboxMessage[],
  opened: Record<string, OpenedMessage>,
  accountId: string,
  profiles: Record<string, DmPeerFace>
): DmInboxRow[] {
  return groupDmInbox(messages).flatMap((message) => {
    const peer = dmPeerAccountId(message.conversationId, accountId);
    if (!peer) return [];
    const profile = profiles[peer] ?? peekDmPeerFace(peer);
    return [
      {
        id: message.conversationId,
        peerAccountId: peer,
        title: profile?.name?.trim() || peer,
        preview: dmHeldInboxPreview(message, messages, opened),
        at: message.createdAt,
        avatarUrl: profile?.avatarUrl ?? null,
        facePending: profile == null,
      },
    ];
  });
}

function threadItems(
  messages: readonly DmMailboxMessage[],
  opened: Record<string, OpenedMessage>,
  accountId: string,
  mediaUrls: Record<string, string>,
  mediaFailed: Record<string, boolean>,
  reactions: Map<string, DmReactionChip[]>,
  peerId: string | null
): DmThreadRow[] {
  return messages.flatMap((message) => {
    const body = opened[message.id];
    const plain = body && body !== 'sealed' ? body : null;
    if (plain?.reaction) return [];
    const mine = message.senderAccountId === accountId;
    const received =
      mine &&
      Boolean(peerId) &&
      (message.acks ?? []).some(
        (ack) => ack?.accountId?.trim().toLowerCase() === peerId
      );
    return [
      {
        id: message.id,
        mine,
        text: plain?.text ?? '',
        sealed: body === 'sealed',
        at: message.createdAt,
        media: (plain?.media ?? []).map((item) => ({
          id: item.id,
          contentType: item.contentType,
          url: mediaUrls[item.id] ?? null,
          failed: mediaFailed[item.id] ?? false,
        })),
        reactions: reactions.get(message.id),
        ...(received ? { received: true } : {}),
        ...(plain?.replyToMessageId
          ? { replyToMessageId: plain.replyToMessageId }
          : {}),
      },
    ];
  });
}

async function fillProfiles(
  client: OnSocial,
  page: readonly DmMailboxMessage[],
  accountId: string,
  setProfiles: (
    update: (current: Record<string, DmPeerFace>) => Record<string, DmPeerFace>
  ) => void,
  profilesRef: { current: Record<string, DmPeerFace> },
  history: readonly RestoredHistoryItem[] = [],
  extraPeers: readonly string[] = []
) {
  const peers = new Set<string>();
  for (const message of page) {
    const peer = dmPeerAccountId(message.conversationId, accountId);
    if (peer) peers.add(peer);
  }
  for (const item of history) {
    const peer = dmPeerAccountId(item.conversationId, accountId);
    if (peer) peers.add(peer);
  }
  for (const peer of extraPeers) {
    const id = peer.trim().toLowerCase();
    if (id) peers.add(id);
  }
  const apply = (peer: string, face: DmPeerFace) => {
    rememberPeerFace(peer, face, setProfiles, profilesRef);
  };
  const missing: string[] = [];
  for (const peer of peers) {
    if (profilesRef.current[peer] != null) continue;
    const cached = peekDmPeerFace(peer);
    if (cached) {
      apply(peer, cached);
      continue;
    }
    missing.push(peer);
  }
  if (missing.length === 0) return;
  try {
    const rows = client.query.profiles.statsForAccounts
      ? await client.query.profiles.statsForAccounts(missing)
      : [];
    const found = new Set<string>();
    for (const row of rows) {
      const peer = row.accountId.trim().toLowerCase();
      found.add(peer);
      apply(peer, dmPeerFace(row));
    }
    await Promise.all(
      missing
        .filter((peer) => !found.has(peer))
        .map(async (peer) => {
          try {
            const row = await client.query.profiles.lookup(peer);
            apply(peer, dmPeerFace(row));
          } catch {
            apply(peer, { name: null, avatarUrl: null });
          }
        })
    );
  } catch {
    await Promise.all(
      missing.map(async (peer) => {
        try {
          const row = await client.query.profiles.lookup(peer);
          apply(peer, dmPeerFace(row));
        } catch {
          apply(peer, { name: null, avatarUrl: null });
        }
      })
    );
  }
}

function rememberPeerFace(
  peer: string,
  face: DmPeerFace,
  setProfiles: (
    update: (current: Record<string, DmPeerFace>) => Record<string, DmPeerFace>
  ) => void,
  profilesRef?: { current: Record<string, DmPeerFace> }
) {
  rememberDmPeerFace(peer, face);
  seedPublicProfileFace({
    accountId: peer,
    displayName: face.name,
    avatarUrl: face.avatarUrl,
  });
  if (profilesRef) {
    profilesRef.current = capPeerFaces({
      ...profilesRef.current,
      [peer]: face,
    });
  }
  setProfiles((current) => capPeerFaces({ ...current, [peer]: face }));
}

function capPeerFaces(
  current: Record<string, DmPeerFace>
): Record<string, DmPeerFace> {
  if (Object.keys(current).length <= DM_PEER_FACE_CACHE_LIMIT) return current;
  const next: Record<string, DmPeerFace> = {};
  for (const key of dmPeerFaceCacheKeys()) {
    const face = current[key] ?? peekDmPeerFace(key);
    if (face) next[key] = face;
  }
  return next;
}

async function publicProfileClient(
  getDmClient: (allowWalletFallback: boolean) => Promise<{ client: OnSocial }>
): Promise<OnSocial> {
  try {
    const { client } = await getDmClient(false);
    return client;
  } catch {
    return createReadOnlyOnSocialClient();
  }
}

async function warmSenderDevices(
  client: OnSocial,
  messages: readonly DmMailboxMessage[]
) {
  const accounts = [
    ...new Set(
      messages
        .map((message) => message.senderAccountId.trim().toLowerCase())
        .filter(Boolean)
    ),
  ];
  const batch = await readIndexedDmDeviceRowsForAccounts(client, accounts);
  await Promise.all(
    messages.map(async (message) => {
      const account = message.senderAccountId.trim().toLowerCase();
      const deviceId = message.senderDeviceId.trim().toLowerCase();
      const rows = batch?.get(account);
      if (rows && indexedDmDeviceReadIsComplete(rows)) {
        const live = indexedLiveDmDevices(rows);
        if (
          !live.some(
            (device) => device.device_id.trim().toLowerCase() === deviceId
          )
        ) {
          return;
        }
      }
      await client.dm
        .getDevice(message.senderAccountId, message.senderDeviceId)
        .catch(() => null);
    })
  );
}

async function readIndexedDmDeviceRows(
  client: OnSocial,
  accountId: string
): Promise<IndexedDmDeviceRow[] | null> {
  try {
    const rows = await client.query.raw.byType(DM_DEVICE_INDEX_TYPE, {
      accountId,
      limit: DM_DEVICE_INDEX_LIMIT,
    });
    if (!indexedDmDeviceReadIsComplete(rows)) return null;
    return rows;
  } catch {
    return null;
  }
}

function presenceAsDeviceRecords(
  devices: readonly IndexedDmDevicePresence[],
  backup: DmDeviceRecord | null
): DmDeviceRecord[] {
  const records: DmDeviceRecord[] = [];
  if (backup) records.push(backup);
  for (const device of devices) {
    if (backup && device.device_id === backup.device_id) continue;
    records.push({
      device_id: device.device_id,
      role: device.role === 'backup' ? 'backup' : undefined,
    } as DmDeviceRecord);
  }
  return records;
}

async function listMailboxDevices(
  client: OnSocial,
  accountId: string
): Promise<DmDeviceRecord[]> {
  const rows = await readIndexedDmDeviceRows(client, accountId);
  if (!rows) return client.dm.listDevices(accountId);
  const devices = indexedLiveDmDevices(rows);
  // An empty indexer page is not proof the chain has no devices. Restore
  // and first-time setup both need the live list_keys read.
  if (devices.length === 0) return client.dm.listDevices(accountId);
  const backup = indexedBackupDeviceRecord(rows);
  if (indexedBackupDeviceIsPresent(devices) && !backup) {
    return client.dm.listDevices(accountId);
  }
  return presenceAsDeviceRecords(devices, backup);
}

async function listPeerMessagingDevices(
  client: OnSocial,
  accountId: string
): Promise<IndexedDmDevicePresence[] | null> {
  const rows = await readIndexedDmDeviceRows(client, accountId);
  if (!rows) {
    try {
      return await client.dm.listDevices(accountId);
    } catch {
      return null;
    }
  }
  const devices = indexedLiveDmDevices(rows);
  // An empty indexer page is not proof the peer has no device.
  if (devices.length === 0 || !indexedPeerHasMessagingDevice(rows)) {
    try {
      return await client.dm.listDevices(accountId);
    } catch {
      return null;
    }
  }
  return devices;
}

async function readIndexedDmDeviceRowsForAccounts(
  client: OnSocial,
  accountIds: readonly string[]
): Promise<Map<string, IndexedDmDeviceRow[]> | null> {
  if (accountIds.length === 0) return new Map();
  try {
    const limit = Math.min(1000, DM_DEVICE_INDEX_LIMIT * accountIds.length);
    const rows = await client.query.raw.byType(DM_DEVICE_INDEX_TYPE, {
      accountIds: [...accountIds],
      limit,
    });
    if (rows.length >= limit) return null;
    const grouped = new Map<string, IndexedDmDeviceRow[]>();
    for (const id of accountIds) grouped.set(id, []);
    for (const row of rows) {
      const id = row.accountId.trim().toLowerCase();
      const list = grouped.get(id);
      if (!list) continue;
      list.push(row);
    }
    for (const [id, list] of grouped) {
      if (!indexedDmDeviceReadIsComplete(list)) {
        const fresh = await readIndexedDmDeviceRows(client, id);
        if (!fresh) return null;
        grouped.set(id, fresh);
      }
    }
    return grouped;
  } catch {
    return null;
  }
}

async function peerReachFlags(
  client: OnSocial,
  accountIds: readonly string[]
): Promise<Record<string, boolean>> {
  const peers = [
    ...new Set(accountIds.map((id) => id.trim().toLowerCase()).filter(Boolean)),
  ];
  const flags: Record<string, boolean> = {};
  if (peers.length === 0) return flags;
  try {
    const batch = await readIndexedDmDeviceRowsForAccounts(client, peers);
    await Promise.all(
      peers.map(async (peer) => {
        const rows =
          batch?.get(peer) ?? (await readIndexedDmDeviceRows(client, peer));
        if (rows && indexedPeerHasMessagingDevice(rows)) {
          flags[peer] = false;
          return;
        }
        const listed = await client.dm.listDevices(peer);
        flags[peer] = activeDmMessagingDevices(listed).length === 0;
      })
    );
  } catch {
    for (const peer of peers) flags[peer] = false;
  }
  return flags;
}
