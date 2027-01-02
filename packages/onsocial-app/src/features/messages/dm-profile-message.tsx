'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';
import type { DmDeviceKeys, OnSocial } from '@onsocial/sdk';
import { OsWriteDockReplyChip } from '@/components/os/os-write-dock';
import {
  useFocusWriteDock,
  useRegisterWriteDock,
} from '@/contexts/compose-launcher-context';
import { useAppWallet } from '@/contexts/app-wallet-context';
import {
  DM_PEER_NEEDS_DEVICE,
  mailboxNeedsDeviceSetup,
} from '@/features/messages/dm-device-gate';
import { readDmDevice } from '@/features/messages/dm-device-store';
import { useDmGatewayClient } from '@/features/messages/dm-gateway-auth';
import {
  dmComposePayloadError,
  dmMediaAccept,
} from '@/features/messages/dm-plaintext';
import { sendDmPlaintext } from '@/features/messages/dm-send';
import { activeDmMessagingDevices } from '@/features/messages/dm-conversations';
import { APP_MESSAGES_PATH, messagesPath } from '@/lib/app-routes';
import { createAppOnSocialClient } from '@/lib/create-app-onsocial-client';
import { DM_TEXT_MAX_LENGTH, writeDockDraftKey } from '@/lib/os-write-dock';
import {
  DM_DEVICE_INDEX_LIMIT,
  DM_DEVICE_INDEX_TYPE,
  indexedDmDeviceReadIsComplete,
  indexedLiveDmDevices,
  indexedPeerHasMessagingDevice,
  type IndexedDmDeviceRow,
} from '@/lib/peer-messaging-reach';

export type DmProfileMessageTarget = {
  peer: string;
  name: string;
};

type DmProfileMessagePhase = 'checking' | 'ready' | 'blocked';

type DmProfileMessageContextValue = {
  start: (target: DmProfileMessageTarget) => void;
};

const DmProfileMessageContext =
  createContext<DmProfileMessageContextValue | null>(null);

/** Open Message from a profile, peek, or offer. */
export function useStartDmProfileMessage(): (
  target: DmProfileMessageTarget
) => void {
  const context = useContext(DmProfileMessageContext);
  const router = useRouter();
  return useCallback(
    (target: DmProfileMessageTarget) => {
      const peer = target.peer.trim().toLowerCase();
      if (!peer) return;
      if (context) {
        context.start({ peer, name: target.name.trim() || peer });
        return;
      }
      router.push(messagesPath({ peer }));
    },
    [context, router]
  );
}

async function readIndexedRows(
  client: OnSocial,
  accountId: string
): Promise<IndexedDmDeviceRow[] | null> {
  try {
    const rows = (await client.query.raw.byType(DM_DEVICE_INDEX_TYPE, {
      accountId,
      limit: DM_DEVICE_INDEX_LIMIT,
    })) as IndexedDmDeviceRow[];
    if (!indexedDmDeviceReadIsComplete(rows)) return null;
    return rows;
  } catch {
    return null;
  }
}

async function viewerDeviceIsReady(
  client: OnSocial,
  accountId: string,
  keys: DmDeviceKeys
): Promise<boolean> {
  const rows = await readIndexedRows(client, accountId);
  let registered = rows
    ? indexedLiveDmDevices(rows).map((device) => device.device_id)
    : (await client.dm.listDevices(accountId)).map(
        (device) => device.device_id
      );
  if (
    mailboxNeedsDeviceSetup({
      localDeviceId: keys.id,
      registeredDeviceIds: registered,
    })
  ) {
    registered = (await client.dm.listDevices(accountId)).map(
      (device) => device.device_id
    );
  }
  return !mailboxNeedsDeviceSetup({
    localDeviceId: keys.id,
    registeredDeviceIds: registered,
  });
}

async function peerCanReceive(peer: string): Promise<boolean> {
  const client = createAppOnSocialClient(peer);
  const rows = await readIndexedRows(client, peer);
  if (rows && indexedPeerHasMessagingDevice(rows)) return true;
  try {
    const listed = await client.dm.listDevices(peer);
    return activeDmMessagingDevices(listed).length > 0;
  } catch {
    return true;
  }
}

/**
 * Profile Message morphs the shared write dock when this browser can send.
 * Setup stays on Messages. Expand opens that person's thread with the draft.
 */
export function DmProfileMessageProvider({
  children,
}: {
  children: ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const { accountId, isConnected, hasSocialSession } = useAppWallet();
  const getDmClient = useDmGatewayClient();
  const focusWriteDock = useFocusWriteDock();
  const [target, setTarget] = useState<DmProfileMessageTarget | null>(null);
  const [phase, setPhase] = useState<DmProfileMessagePhase>('checking');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const deviceRef = useRef<DmDeviceKeys | null>(null);
  const flight = useRef(0);
  const originPath = useRef<string | null>(null);
  const accountRef = useRef(accountId);

  const clear = useCallback(() => {
    flight.current += 1;
    deviceRef.current = null;
    originPath.current = null;
    setTarget(null);
    setPhase('checking');
    setError(null);
    setPending(false);
  }, []);

  const start = useCallback(
    (next: DmProfileMessageTarget) => {
      originPath.current = pathname;
      setTarget(next);
      setPhase('checking');
      setError(null);
      setPending(false);
      queueMicrotask(() => focusWriteDock());
    },
    [focusWriteDock, pathname]
  );

  const value = useMemo(() => ({ start }), [start]);

  useEffect(() => {
    if (!target) return;
    if (originPath.current && pathname !== originPath.current) clear();
  }, [clear, pathname, target]);

  useEffect(() => {
    if (accountRef.current === accountId) return;
    accountRef.current = accountId;
    clear();
  }, [accountId, clear]);

  useEffect(() => {
    if (!target) return;
    const peer = target.peer;
    const generation = ++flight.current;
    void (async () => {
      const openSetup = () => {
        if (flight.current !== generation) return;
        clear();
        router.push(messagesPath({ peer }));
      };
      if (!accountId || !isConnected || !hasSocialSession) {
        openSetup();
        return;
      }
      try {
        const keys = await readDmDevice(accountId);
        if (flight.current !== generation) return;
        if (!keys) {
          openSetup();
          return;
        }
        const { client } = await getDmClient(false);
        if (flight.current !== generation) return;
        const ready = await viewerDeviceIsReady(client, accountId, keys);
        if (flight.current !== generation) return;
        if (!ready) {
          openSetup();
          return;
        }
        deviceRef.current = keys;
        const reachable = await peerCanReceive(peer);
        if (flight.current !== generation) return;
        setPhase(reachable ? 'ready' : 'blocked');
      } catch {
        openSetup();
      }
    })();
  }, [
    accountId,
    clear,
    getDmClient,
    hasSocialSession,
    isConnected,
    router,
    target,
  ]);

  const above = useMemo(() => {
    if (!target) return null;
    return (
      <OsWriteDockReplyChip
        kicker="Message"
        cancelLabel="Cancel message"
        label={target.name}
        onCancel={clear}
      />
    );
  }, [clear, target]);

  const handleExpand = useCallback(() => {
    if (!target || phase !== 'ready') return;
    const peer = target.peer;
    clear();
    router.push(messagesPath({ peer }));
  }, [clear, phase, router, target]);

  const handleSubmit = useCallback(
    async (payload: { text: string; files: File[] }) => {
      if (!target || !accountId || phase !== 'ready' || pending) return false;
      if (payload.text.length > DM_TEXT_MAX_LENGTH) return false;
      const problem = dmComposePayloadError(payload.text, payload.files);
      if (problem === '') return false;
      if (problem) {
        setError(problem);
        return false;
      }
      const keys = deviceRef.current;
      if (!keys) return false;
      setPending(true);
      setError(null);
      try {
        const { client } = await getDmClient(true);
        await sendDmPlaintext({
          client,
          accountId,
          device: keys,
          peer: target.peer,
          text: payload.text.trim(),
          file: payload.files[0] ?? null,
        });
        const peer = target.peer;
        clear();
        router.push(messagesPath({ peer }));
        return true;
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : '';
        const known =
          message === 'Attach a photo or video.' ||
          message.startsWith('Photos and videos') ||
          message === 'Messages need to be 64 KB or smaller.' ||
          message === DM_PEER_NEEDS_DEVICE ||
          message === 'They have too many devices to message at once.';
        setError(known ? message : "That message didn't send.");
        return false;
      } finally {
        setPending(false);
      }
    },
    [accountId, clear, getDmClient, pending, phase, router, target]
  );

  const checking = phase === 'checking';
  const blocked = phase === 'blocked';
  const composeLabel = blocked ? DM_PEER_NEEDS_DEVICE : 'Message';

  useRegisterWriteDock(
    target && !pathname.startsWith(APP_MESSAGES_PATH)
      ? {
          placeholder: composeLabel,
          ariaLabel: composeLabel,
          disabled: blocked,
          pending,
          accessPending: checking,
          error,
          above,
          accept: dmMediaAccept(),
          revision: `${target.peer}:${phase}:${error ?? ''}`,
          draftKey:
            phase === 'ready'
              ? writeDockDraftKey('dm', target.peer)
              : undefined,
          preserveOverLimitDraft: true,
          onExpand: phase === 'ready' ? handleExpand : undefined,
          onClearReply: clear,
          onSubmit: handleSubmit,
        }
      : null
  );

  return (
    <DmProfileMessageContext.Provider value={value}>
      {children}
    </DmProfileMessageContext.Provider>
  );
}
