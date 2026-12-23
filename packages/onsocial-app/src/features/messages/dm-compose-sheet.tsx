'use client';

import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
} from 'react';
import dynamic from 'next/dynamic';
import { useRouter } from 'next/navigation';
import {
  isDmMediaContentType,
  type DmDeviceKeys,
  type DmDeviceRecord,
} from '@onsocial/sdk';
import {
  DISCARD_CONFIRM_Z,
  DiscardConfirmSheet,
  ImageIcon,
  OsField,
  OsGestureSheet,
  OsMediaDismiss,
  OsSheetAction,
  OsSheetActions,
  OsSheetFooter,
  PulsingDots,
  osFieldBorderedClassName,
  useDiscardConfirm,
  useScrollLock,
} from '@onsocial/ui';
import { ListLoadError } from '@/components/panels/list-load-error';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useCommerceSheetKeyboard } from '@/features/scarces/commerce-sheet-keyboard';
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
import {
  dmMediaAccept,
  dmMediaSizeError,
  encodeDmPlaintext,
} from '@/features/messages/dm-plaintext';
import { dmWrapPlan, uploadDmAttachment } from '@/features/messages/dm-send';
import { useDmDevice } from '@/features/messages/use-dm-device';
import {
  DmEmptyCopy,
  DmRegisterCard,
} from '@/features/messages/messages-views';
import { useMobileFieldFocusScroll } from '@/hooks/use-mobile-field-focus-scroll';
import { usePageOwnerMood } from '@/hooks/use-page-owner-mood';
import { accountIdsEqual } from '@/lib/account-match';
import { messagesPath } from '@/lib/app-routes';
import { markSheetInitialField } from '@/lib/hold-drawer-still';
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
  mood = null,
  onOpenChange,
  zIndex = SHEET_Z.gesture,
}: {
  open: boolean;
  pageAccountId: string;
  profileName?: string | null;
  mood?: ResolvedMood | null;
  onOpenChange: (open: boolean) => void;
  zIndex?: number;
}) {
  const titleId = useId();
  const formId = useId();
  const mediaInputId = useId();
  const scrollFieldIntoView = useMobileFieldFocusScroll();
  const fileInputRef = useRef<HTMLInputElement>(null);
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
  const [text, setText] = useState('');
  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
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
      setText('');
      setMediaFile(null);
      setPreviewUrl(null);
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
  useEffect(() => {
    setDraftDirty(Boolean(text.trim() || mediaFile));
  }, [mediaFile, text]);

  useEffect(() => {
    if (!mediaFile) {
      setPreviewUrl(null);
      return;
    }
    const url = URL.createObjectURL(mediaFile);
    setPreviewUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [mediaFile]);

  const clearMedia = useCallback(() => {
    setMediaFile(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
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

  const send = async (event?: FormEvent) => {
    event?.preventDefault();
    if (!accountId || !device || isSelf || peerReach !== 'ready') return;
    if (!text.trim() && !mediaFile) return;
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
      const media = mediaFile
        ? [await uploadDmAttachment(client, accountId, device, mediaFile)]
        : [];
      await client.dm.send({
        senderAccountId: accountId,
        device,
        recipientAccountId: pageAccountId,
        recipientDevices: targets.recipients,
        copyDevices: targets.copies,
        plaintext: encodeDmPlaintext({ text: text.trim(), media }),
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
  const composerReady = phase === 'ready' && device && !isSelf;
  const canSend =
    Boolean(composerReady) &&
    peerReach === 'ready' &&
    Boolean(text.trim() || mediaFile) &&
    !sending;

  return (
    <>
      <OsGestureSheet
        open={sheetOpen}
        onClose={requestClose}
        onClosed={handleSheetClosed}
        verb="Message"
        personName={name}
        handle={pageAccountId}
        titleLabel={`Message ${name}`}
        signal="message"
        closeAriaLabel="Close message"
        backdropLabel="Close message"
        moodId={effectiveMood?.id}
        keyboardOpen={keyboardOpen}
        panelStyle={panelStyle}
        size="tall"
        bodyClassName="profile-support-sheet-body"
        titleId={titleId}
        zIndex={zIndex}
        panelClassName="messages-compose-sheet"
        footer={
          composerReady ? (
            <OsSheetFooter keyboardOpen={keyboardOpen}>
              <OsSheetActions layout="stack" tone="frosted-primary" borderless>
                <OsSheetAction
                  type="submit"
                  form={formId}
                  ready={canSend}
                  pending={sending}
                  pendingLabel="Sending"
                  disabled={!canSend}
                >
                  Send
                </OsSheetAction>
              </OsSheetActions>
            </OsSheetFooter>
          ) : undefined
        }
      >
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
        ) : composerReady ? (
          <form
            key={formKey}
            id={formId}
            className="dm-compose-form"
            onSubmit={(event) => void send(event)}
          >
            <OsField label="Message" htmlFor="dm-compose-text">
              <textarea
                id="dm-compose-text"
                ref={markSheetInitialField}
                className={osFieldBorderedClassName}
                value={text}
                onChange={(event) => setText(event.target.value)}
                onFocus={scrollFieldIntoView}
                placeholder="Message"
                aria-label="Message"
                rows={5}
                disabled={sending || discardConfirmOpen}
              />
            </OsField>
            <div className="dm-compose-media">
              <input
                ref={fileInputRef}
                id={mediaInputId}
                type="file"
                accept={dmMediaAccept()}
                className="sr-only"
                disabled={sending || discardConfirmOpen}
                onChange={(event) => {
                  const next = event.target.files?.[0] ?? null;
                  if (!next) {
                    setMediaFile(null);
                    return;
                  }
                  if (!isDmMediaContentType(next.type)) {
                    setSendError('Attach a photo or video.');
                    setMediaFile(null);
                    return;
                  }
                  const tooLarge = dmMediaSizeError(next.size);
                  if (tooLarge) {
                    setSendError(tooLarge);
                    setMediaFile(null);
                    return;
                  }
                  setSendError(null);
                  setMediaFile(next);
                }}
              />
              {previewUrl && mediaFile ? (
                <div className="dm-compose-media-frame">
                  {mediaFile.type.startsWith('video/') ? (
                    <video
                      src={previewUrl}
                      className="dm-compose-media-el"
                      controls
                      playsInline
                      preload="metadata"
                    />
                  ) : (
                    <button
                      type="button"
                      className="dm-compose-media-hit"
                      aria-label="Replace photo or video"
                      disabled={sending || discardConfirmOpen}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      <img
                        src={previewUrl}
                        alt=""
                        className="dm-compose-media-el"
                      />
                    </button>
                  )}
                  <OsMediaDismiss
                    label="Remove media"
                    disabled={sending || discardConfirmOpen}
                    onClick={clearMedia}
                  />
                </div>
              ) : (
                <button
                  type="button"
                  className="os-write-dock-tool"
                  aria-label="Attach photo or video"
                  disabled={sending || discardConfirmOpen}
                  onClick={() => fileInputRef.current?.click()}
                >
                  <ImageIcon className="os-write-dock-media-icon" aria-hidden />
                </button>
              )}
            </div>
            {sendError ? (
              <p className="dm-compose-error" role="alert">
                {sendError}
              </p>
            ) : null}
            {peerReach === 'unreachable' ? (
              <p className="messages-composer-blocked" role="alert">
                {DM_PEER_NEEDS_DEVICE}
              </p>
            ) : null}
          </form>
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
