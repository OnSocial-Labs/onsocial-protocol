'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import type { DmDeviceKeys, DmDeviceRecord } from '@onsocial/sdk';
import {
  DISCARD_CONFIRM_Z,
  DiscardConfirmSheet,
  OsGestureSheet,
  PulsingDots,
  useDiscardConfirm,
  useScrollLock,
} from '@onsocial/ui';
import { ListLoadError } from '@/components/panels/list-load-error';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useCommerceSheetKeyboard } from '@/features/scarces/commerce-sheet-keyboard';
import { ScarcePartyLine } from '@/features/scarces/scarce-party-line';
import {
  activeDmMessagingDevices,
  dmThreadIdFor,
} from '@/features/messages/dm-conversations';
import {
  DM_PEER_NEEDS_DEVICE,
  dmMailboxFailure,
  mailboxNeedsDeviceSetup,
} from '@/features/messages/dm-device-gate';
import { readDmDevice } from '@/features/messages/dm-device-store';
import { useDmGatewayClient } from '@/features/messages/dm-gateway-auth';
import { encodeDmPlaintext } from '@/features/messages/dm-plaintext';
import { dmWrapPlan, uploadDmAttachment } from '@/features/messages/dm-send';
import { useDmDevice } from '@/features/messages/use-dm-device';
import {
  DmComposer,
  DmEmptyCopy,
  DmRegisterCard,
} from '@/features/messages/messages-views';
import { usePageOwnerMood } from '@/hooks/use-page-owner-mood';
import { accountIdsEqual } from '@/lib/account-match';
import { messagesPath } from '@/lib/app-routes';
import { supportSheetPanelStyle } from '@/lib/moods/resolve';
import type { ResolvedMood } from '@/lib/moods/types';
import { displayName } from '@/lib/profile-display';
import { OsEmptyAction } from '@/lib/os-empty-action';
import { SHEET_Z } from '@/lib/sheet-z';
import './messages.css';

const DmRestorePanel = dynamic(
  () =>
    import('@/features/messages/dm-backup-panel').then(
      (mod) => mod.DmRestorePanel
    ),
  { loading: () => <PulsingDots label="Loading messages" /> }
);

type DevicePhase =
  | 'loading'
  | 'auth'
  | 'error'
  | 'restore'
  | 'register'
  | 'ready';
type PeerReach = 'pending' | 'ready' | 'unreachable';

export function DmComposeSheet({
  open,
  pageAccountId,
  profileName = null,
  avatarUrl = null,
  mood = null,
  onOpenChange,
  zIndex = SHEET_Z.gesture,
}: {
  open: boolean;
  pageAccountId: string;
  profileName?: string | null;
  avatarUrl?: string | null;
  mood?: ResolvedMood | null;
  onOpenChange: (open: boolean) => void;
  zIndex?: number;
}) {
  const titleId = useId();
  const router = useRouter();
  const { accountId, connect } = useAppWallet();
  const isSelf = accountId != null && accountIdsEqual(accountId, pageAccountId);
  const getDmClient = useDmGatewayClient();
  const { registerThisDevice } = useDmDevice();
  const [closing, setClosing] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  const [formKey, setFormKey] = useState(0);
  const [phase, setPhase] = useState<DevicePhase>('loading');
  const [device, setDevice] = useState<DmDeviceKeys | null>(null);
  const [chainDevices, setChainDevices] = useState<DmDeviceRecord[]>([]);
  const [registering, setRegistering] = useState(false);
  const [registerError, setRegisterError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [sendError, setSendError] = useState<string | null>(null);
  const [peerReach, setPeerReach] = useState<PeerReach>('pending');
  const reachKey =
    open && phase === 'ready' && device && !isSelf
      ? `${device.id}\n${pageAccountId}`
      : '';
  const [trackedReach, setTrackedReach] = useState(reachKey);
  if (trackedReach !== reachKey) {
    setTrackedReach(reachKey);
    setPeerReach('pending');
  }
  const [draftDirty, setDraftDirty] = useState(false);
  const loadGen = useRef(0);

  const sheetOpen = open && !closing;
  useScrollLock(open || closing);
  const name = displayName(pageAccountId, profileName ?? undefined);
  const fetchedMood = usePageOwnerMood(pageAccountId, open || closing);
  const effectiveMood = mood ?? fetchedMood;
  const { keyboardStyle, keyboardOpen } = useCommerceSheetKeyboard(sheetOpen);
  const panelStyle = useMemo(() => {
    const moodStyle = effectiveMood
      ? (supportSheetPanelStyle(effectiveMood.cssVars) as CSSProperties)
      : undefined;
    if (!moodStyle && !keyboardStyle) return undefined;
    return { ...moodStyle, ...keyboardStyle };
  }, [effectiveMood, keyboardStyle]);

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setFormKey((key) => key + 1);
      setPhase('loading');
      setDevice(null);
      setChainDevices([]);
      setRegisterError(null);
      setSendError(null);
      setPeerReach('pending');
      setDraftDirty(false);
    }
  }

  const finishClose = useCallback(() => {
    setClosing(true);
  }, []);
  const {
    discardConfirmOpen,
    requestCloseOrConfirm,
    clearDiscardConfirm,
    keepEditing,
    discard,
  } = useDiscardConfirm({
    open,
    dirty: draftDirty,
    pending: sending || registering,
    onClose: finishClose,
  });
  const requestClose = useCallback(() => {
    if (!requestCloseOrConfirm()) return;
    finishClose();
  }, [finishClose, requestCloseOrConfirm]);
  const handleSheetClosed = useCallback(() => {
    clearDiscardConfirm();
    setClosing(false);
    onOpenChange(false);
  }, [clearDiscardConfirm, onOpenChange]);
  const onDraftChange = useCallback((dirty: boolean) => {
    setDraftDirty(dirty);
  }, []);

  const loadDevice = useCallback(async () => {
    if (!accountId) {
      setPhase('auth');
      return;
    }
    const id = ++loadGen.current;
    setPhase((current) => (current === 'ready' ? current : 'loading'));
    try {
      const { client } = await getDmClient(false);
      if (loadGen.current !== id) return;
      const keys = await readDmDevice(accountId);
      if (loadGen.current !== id) return;
      const registered = await client.dm.listDevices(accountId);
      if (loadGen.current !== id) return;
      const needsSetup =
        !keys ||
        mailboxNeedsDeviceSetup({
          localDeviceId: keys.id,
          registeredDeviceIds: registered.map((record) => record.device_id),
        });
      if (needsSetup) {
        setDevice(null);
        setChainDevices(registered);
        setPhase(registered.length > 0 ? 'restore' : 'register');
        return;
      }
      setChainDevices([]);
      setDevice(keys);
      setPhase('ready');
    } catch (error) {
      if (loadGen.current !== id) return;
      const failure = dmMailboxFailure(error);
      if (failure === 'auth') {
        setPhase('auth');
        return;
      }
      if (failure === 'setup') {
        setDevice(null);
        setPhase('register');
        return;
      }
      setPhase('error');
    }
  }, [accountId, getDmClient]);

  useEffect(() => {
    if (!open || !accountId) return;
    const timer = window.setTimeout(() => {
      void loadDevice();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [accountId, loadDevice, open]);

  useEffect(() => {
    if (!open || phase !== 'ready' || !device) return;
    let cancelled = false;
    void (async () => {
      try {
        const { client } = await getDmClient(false);
        if (cancelled) return;
        const listed = await client.dm.listDevices(pageAccountId);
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
  }, [device, getDmClient, open, pageAccountId, phase]);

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
    void loadDevice();
  };

  const send = async (input: { text: string; file: File | null }) => {
    if (!accountId || !device || isSelf || peerReach === 'unreachable') return;
    setSending(true);
    setSendError(null);
    try {
      const { client } = await getDmClient(true);
      const targets = await dmWrapPlan({
        client,
        accountId,
        device,
        peer: pageAccountId,
      });
      if ('error' in targets) {
        setSendError(targets.error);
        throw new Error(targets.error);
      }
      const media = input.file
        ? [await uploadDmAttachment(client, accountId, device, input.file)]
        : [];
      await client.dm.send({
        senderAccountId: accountId,
        device,
        recipientAccountId: pageAccountId,
        recipientDevices: targets.recipients,
        copyDevices: targets.copies,
        plaintext: encodeDmPlaintext({ text: input.text, media }),
      });
      setDraftDirty(false);
      finishClose();
      router.push(
        messagesPath({
          threadId: dmThreadIdFor(accountId, pageAccountId),
        })
      );
    } catch (error) {
      if (dmMailboxFailure(error) === 'auth') {
        setPhase('auth');
        throw error;
      }
      const message = error instanceof Error ? error.message : '';
      if (
        message === 'Attach a photo or video.' ||
        message.startsWith('Photos and videos') ||
        message === DM_PEER_NEEDS_DEVICE ||
        message === 'They have too many devices to message at once.'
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

  const backup =
    chainDevices.find(
      (record) => record.device_id === 'backup' || record.role === 'backup'
    ) ?? null;

  return (
    <>
      <OsGestureSheet
        open={sheetOpen}
        onClose={requestClose}
        onClosed={handleSheetClosed}
        verb="Message"
        titleLabel={`Message ${name}`}
        signal="message"
        closeAriaLabel="Close message"
        backdropLabel="Close message"
        moodId={effectiveMood?.id}
        keyboardOpen={keyboardOpen}
        panelStyle={panelStyle}
        bodyClassName="profile-support-sheet-body"
        titleId={titleId}
        zIndex={zIndex}
        panelClassName="messages-compose-sheet"
        footer={
          phase === 'ready' && device && !isSelf ? (
            <div className="messages-compose-footer">
              <DmComposer
                key={formKey}
                variant="sheet"
                pending={sending}
                error={sendError}
                sendBlockedReason={
                  peerReach === 'unreachable' ? DM_PEER_NEEDS_DEVICE : null
                }
                sendLocked={peerReach === 'pending'}
                onDraftChange={onDraftChange}
                onSend={send}
              />
            </div>
          ) : undefined
        }
      >
        <ScarcePartyLine
          accountId={pageAccountId}
          displayNameValue={profileName}
          avatarUrl={avatarUrl}
        />
        {isSelf ? (
          <p className="messages-composer-blocked" role="status">
            You can&apos;t message yourself.
          </p>
        ) : phase === 'loading' ? (
          <PulsingDots label="Loading messages" />
        ) : phase === 'auth' ? (
          <DmEmptyCopy
            primary="Sign in to read your messages."
            action={
              <OsEmptyAction onClick={() => void connect()}>
                Sign in
              </OsEmptyAction>
            }
          />
        ) : phase === 'error' ? (
          <ListLoadError
            message="Messages didn't load."
            onRetry={() => void loadDevice()}
          />
        ) : phase === 'restore' ? (
          <DmRestorePanel
            backup={backup}
            freshPending={registering}
            onStartFresh={() => void register()}
            onRestored={() => void loadDevice()}
          />
        ) : phase === 'register' ? (
          <DmRegisterCard
            registering={registering}
            error={registerError}
            onRegister={() => void register()}
          />
        ) : null}
      </OsGestureSheet>
      <DiscardConfirmSheet
        open={discardConfirmOpen}
        onDiscard={discard}
        onKeepEditing={keepEditing}
        title="Discard message?"
        body="This message won’t be sent."
        zIndex={Math.max(DISCARD_CONFIRM_Z, zIndex + 2)}
      />
    </>
  );
}
