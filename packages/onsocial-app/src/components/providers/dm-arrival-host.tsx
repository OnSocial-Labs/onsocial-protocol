'use client';

/**
 * Watches the mailbox while the app is open, so a private message can
 * announce itself outside Messages. The action toast stays for results.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import type { DmDeviceKeys, DmMailboxMessage, OnSocial } from '@onsocial/sdk';
import { useAppWallet } from '@/contexts/app-wallet-context';
import {
  DmArrivalBanner,
  type DmArrivalNotice,
} from '@/features/messages/dm-arrival-banner';
import {
  DM_ARRIVAL_POLL_MS,
  dmArrivalPreview,
  dmArrivalThreadIsOpen,
  newestUnseenPeerMessage,
  rememberDmArrivalIds,
} from '@/features/messages/dm-arrival';
import { dmPeerAccountId } from '@/features/messages/dm-conversations';
import { readDmDevice } from '@/features/messages/dm-device-store';
import { useDmGatewayClient } from '@/features/messages/dm-gateway-auth';
import { decodeDmPlaintext } from '@/features/messages/dm-plaintext';
import {
  mergeDmPeerTimes,
  peerMessageTimes,
} from '@/features/messages/dm-read-cursor';
import { messagesPath } from '@/lib/app-routes';
import { displayName, resolveProfileMediaUrl } from '@/lib/profile-display';
import { shouldRefreshWhileVisible } from '@/lib/visible-poll';
import {
  newestDmMailboxId,
  runDmMailboxWatch,
} from '@/features/messages/dm-mailbox-watch';

async function openPreview(
  client: OnSocial,
  keys: DmDeviceKeys,
  message: DmMailboxMessage
): Promise<string> {
  try {
    return dmArrivalPreview(
      decodeDmPlaintext(await client.dm.openText(message, keys))
    );
  } catch {
    return dmArrivalPreview('sealed');
  }
}

export function DmArrivalHost() {
  const router = useRouter();
  const pathname = usePathname();
  const { accountId, isConnected, hasSocialSession } = useAppWallet();
  const getDmClient = useDmGatewayClient();
  const [notice, setNotice] = useState<DmArrivalNotice | null>(null);
  const seenRef = useRef(new Set<string>());
  const primedRef = useRef(false);
  const accountRef = useRef<string | null>(null);
  const flightRef = useRef(false);
  const latestIdRef = useRef<string | null>(null);
  const deviceRef = useRef<DmDeviceKeys | null>(null);

  const clearNotice = useCallback(() => setNotice(null), []);

  useEffect(() => {
    const next = accountId?.trim().toLowerCase() || null;
    if (accountRef.current === next) return;
    accountRef.current = next;
    seenRef.current = new Set();
    primedRef.current = false;
    latestIdRef.current = null;
    deviceRef.current = null;
    setNotice(null);
  }, [accountId]);

  const tick = useCallback(async () => {
    if (!accountId || !isConnected || !hasSocialSession) return;
    if (!shouldRefreshWhileVisible(document.hidden)) return;
    if (flightRef.current) return;
    flightRef.current = true;
    try {
      const keys = await readDmDevice(accountId);
      if (!keys) return;
      deviceRef.current = keys;
      const { client } = await getDmClient(false);
      const page = await client.dm.list({ accountId, device: keys });
      latestIdRef.current = newestDmMailboxId(page.messages);
      if (accountRef.current !== accountId.trim().toLowerCase()) return;
      mergeDmPeerTimes(
        accountId,
        peerMessageTimes(
          page.messages.map((message) => ({
            id: message.id,
            conversationId: message.conversationId,
            senderAccountId: message.senderAccountId,
            createdAt: message.createdAt,
          })),
          accountId
        )
      );
      if (!primedRef.current) {
        rememberDmArrivalIds(seenRef.current, page.messages);
        primedRef.current = true;
        return;
      }
      const incoming = newestUnseenPeerMessage(
        page.messages,
        accountId,
        seenRef.current
      );
      rememberDmArrivalIds(seenRef.current, page.messages);
      if (!incoming) return;
      const peer = dmPeerAccountId(incoming.conversationId, accountId);
      if (!peer) return;
      const path =
        typeof window === 'undefined' ? pathname : window.location.pathname;
      const search =
        typeof window === 'undefined' ? '' : window.location.search;
      if (
        dmArrivalThreadIsOpen({
          pathname: path,
          search,
          conversationId: incoming.conversationId,
          peerAccountId: peer,
        })
      ) {
        setNotice(null);
        return;
      }
      let name = displayName(peer);
      let avatarUrl: string | null = null;
      try {
        const row = await client.query.profiles.lookup(peer);
        name = displayName(peer, row?.name ?? null);
        avatarUrl = resolveProfileMediaUrl(row?.avatar);
      } catch {
        // The spoken name still identifies the person.
      }
      const preview = await openPreview(client, keys, incoming);
      if (accountRef.current !== accountId.trim().toLowerCase()) return;
      setNotice({
        messageId: incoming.id,
        conversationId: incoming.conversationId,
        peerAccountId: peer,
        name,
        preview,
        avatarUrl,
      });
    } catch {
      // A missed poll stays quiet. The next visible tick tries again.
    } finally {
      flightRef.current = false;
    }
  }, [accountId, getDmClient, hasSocialSession, isConnected, pathname]);

  useEffect(() => {
    if (!accountId || !isConnected || !hasSocialSession) return;
    const start = window.setTimeout(() => {
      void tick();
    }, 0);
    const abort = new AbortController();
    runDmMailboxWatch({
      signal: abort.signal,
      latestId: () => latestIdRef.current,
      wait: async (after) => {
        const keys = deviceRef.current ?? (await readDmDevice(accountId));
        if (!keys) return { changed: false };
        deviceRef.current = keys;
        const { client } = await getDmClient(false);
        return client.dm.wait({ accountId, device: keys, after });
      },
      refresh: tick,
      fallbackMs: DM_ARRIVAL_POLL_MS,
    });
    const onVisible = () => {
      void tick();
    };
    window.addEventListener('focus', onVisible);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearTimeout(start);
      abort.abort();
      window.removeEventListener('focus', onVisible);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [accountId, getDmClient, hasSocialSession, isConnected, tick]);

  useEffect(() => {
    if (!notice) return;
    const hideIfReading = () => {
      if (
        dmArrivalThreadIsOpen({
          pathname: window.location.pathname,
          search: window.location.search,
          conversationId: notice.conversationId,
          peerAccountId: notice.peerAccountId,
        })
      ) {
        setNotice(null);
      }
    };
    hideIfReading();
    // Thread open uses history.pushState, which does not change the Next path.
    const timer = window.setInterval(hideIfReading, 250);
    window.addEventListener('popstate', hideIfReading);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('popstate', hideIfReading);
    };
  }, [notice, pathname]);

  return (
    <DmArrivalBanner
      notice={notice}
      onDismiss={clearNotice}
      onOpen={() => {
        if (!notice) return;
        const href = messagesPath({ threadId: notice.conversationId });
        setNotice(null);
        router.push(href);
      }}
    />
  );
}
