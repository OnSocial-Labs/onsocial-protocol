'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckIcon,
  CopyIcon,
  Divider,
  OsSheetAction,
  OsSheetActions,
  PulsingDots,
  ShareIcon,
} from '@onsocial/ui';
import { OsMediaFaceShell } from '@/components/os/os-media-face-shell';
import { DropArtOverlay } from '@/features/scarces/drop-artwork-preview';
import { AccountAvatar } from '@/components/profile/account-avatar';
import { useAppWallet } from '@/contexts/app-wallet-context';
import {
  commercePartyLines,
  fetchCollectionCreatorFace,
  type CollectionCreatorFace,
} from '@/features/scarces/collection-creator-face';
import {
  parseTicketPassLivePayload,
  signTicketPassLive,
  isTicketPassLiveFresh,
  ticketPassLiveMatchesSessionKey,
} from '@/features/scarces/ticket-pass-live';
import {
  downloadTicketPassPicture,
  renderTicketPassPicture,
  shareTicketPassPicture,
  ticketPassOffersSavePicture,
  ticketPassPictureFilename,
} from '@/features/scarces/ticket-pass-picture';
import {
  clearSavedTicketPass,
  readSavedTicketPass,
  ticketPassSavedTtlMs,
  writeSavedTicketPass,
} from '@/features/scarces/ticket-pass-saved';
import {
  showPassQrHint,
  showPassQrPlate,
  ticketPassLiveCodePreview,
  ticketPassSeatLabel,
  ticketPassStatusLabel,
  type PassStaffVoice,
} from '@/features/scarces/ticket-pass-payload';
import { registerTicketPassPresentation } from '@/features/scarces/ticket-pass-gateway';
import { isTicketPassPresentQr } from '@/features/scarces/ticket-pass-present';
import { TicketPassQr } from '@/features/scarces/ticket-pass-qr';
import { TicketClaimRefundAction } from '@/features/scarces/ticket-claim-refund-action';
import {
  TICKET_PASS_ALLOW_ACCESS,
  TICKET_PASS_CHECKING_DOOR,
  TICKET_PASS_CONNECT_LIVE,
  TICKET_PASS_PREPARING_CODE,
  TICKET_PASS_REGISTER_OFFLINE,
  TICKET_PASS_SAVING_DOOR,
  TICKET_PASS_TRY_AGAIN,
  TICKET_PASS_VERIFY_FAILED,
  ticketPassRecoveryHint,
  ticketPassRecoveryKindFromDoorFailure,
  type TicketPassRecoveryKind,
} from '@/features/scarces/ticket-door-voice';
import { restoreViewerSocialSession } from '@/features/scarces/ticket-show-pass-session';
import {
  savedTicketPassDoorEligible,
  savedTicketPassNeedsAppAccessRecovery,
} from '@/features/scarces/ticket-pass-saved-door';
import { OS_COPY_FEEDBACK_MS } from '@/lib/os-copy-feedback';
import {
  peekShowPassStatus,
  prefetchShowPass,
} from '@/features/scarces/show-pass-ahead';
import {
  fetchTicketTokenStatus,
  type TicketTokenStatus,
} from '@/features/scarces/ticket-token-status';
import { QuantityCount } from '@/features/scarces/quantity-count';
import { visibleQuantity } from '@/features/scarces/quantity-count-format';
import { resolveScarceMediaUrl } from '@/features/market/market-listings';
import { IpfsImg, ipfsImgSrcSet } from '@onsocial/ui';
import { EDITOR_MARK_WIDTHS, TICKET_MARK_SIZES } from '@/lib/hero-img-variants';
import { accountIdsEqual } from '@/lib/account-match';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { SCARCE_Z } from '@/features/scarces/scarce-overlay-z';

/**
 * Show pass — small cover, event name, then a saved QR.
 * The code is signed once and kept on this device. Download writes the PNG.
 * On a phone, Save shares that picture so the guest can keep it in Photos.
 * Copy puts the door scan code (`os4`) or full signed pass for staff paste.
 * The seat row shows a short preview, never the full string.
 * Tap the live QR to enlarge it in the same overlay as cover art.
 */
export function TicketShowPassSheet({
  open,
  onClose,
  title,
  cover = null,
  collectionId,
  tokenId,
  eventEndsAtMs = null,
  whenLabel = null,
  placeLabel = null,
  voice,
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  cover?: string | null;
  collectionId: string;
  tokenId: string;
  eventEndsAtMs?: number | null;
  whenLabel?: string | null;
  placeLabel?: string | null;
  /** Coupon drops use redeem wording. Tickets and memberships stay on check-in. */
  voice?: PassStaffVoice;
}) {
  const [wasOpen, setWasOpen] = useState(open);
  const [status, setStatus] = useState<TicketTokenStatus | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [statusReady, setStatusReady] = useState(false);
  const [thumbFailed, setThumbFailed] = useState(false);
  const [artEnlargeOpen, setArtEnlargeOpen] = useState(false);
  const [qrEnlargeOpen, setQrEnlargeOpen] = useState(false);
  const [livePayload, setLivePayload] = useState<string | null>(null);
  const [liveError, setLiveError] = useState<string | null>(null);
  const [liveReady, setLiveReady] = useState(false);
  const [presentationPending, setPresentationPending] = useState(false);
  const [exporting, setExporting] = useState<'download' | 'share' | null>(null);
  const [exportNote, setExportNote] = useState<string | null>(null);
  const [canSave, setCanSave] = useState(false);
  const [codeCopied, setCodeCopied] = useState(false);
  const [holderFace, setHolderFace] = useState<CollectionCreatorFace | null>(
    null
  );
  const [holderFetchOwnerId, setHolderFetchOwnerId] = useState<string | null>(
    null
  );
  const [holderFetchDone, setHolderFetchDone] = useState(false);
  const [doorEligible, setDoorEligible] = useState(false);
  const [doorChecking, setDoorChecking] = useState(false);
  const [passRecoveryKind, setPassRecoveryKind] =
    useState<TicketPassRecoveryKind | null>(null);
  const [accessPending, setAccessPending] = useState(false);
  const [passRefreshKey, setPassRefreshKey] = useState(0);
  const [qrRevealed, setQrRevealed] = useState(false);
  const { accountId, resumeSocialSession } = useAppWallet();
  const presentationPendingRef = useRef(false);
  const accessPendingRef = useRef(false);
  const passRecoveryStickyRef = useRef<TicketPassRecoveryKind | null>(null);
  const lastPassTokenRef = useRef(tokenId);

  const commitPassRecoveryKind = useCallback(
    (kind: TicketPassRecoveryKind | null) => {
      setPassRecoveryKind(kind);
      if (kind) {
        passRecoveryStickyRef.current = kind;
      } else if (!accessPendingRef.current) {
        passRecoveryStickyRef.current = null;
      }
    },
    []
  );

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      const peeked = peekShowPassStatus(tokenId);
      if (peeked) {
        setStatus(peeked.status);
        setStatusError(peeked.statusError);
        setStatusReady(true);
      } else {
        setStatus(null);
        setStatusError(null);
        setStatusReady(false);
      }
      setThumbFailed(false);
      setArtEnlargeOpen(false);
      setQrEnlargeOpen(false);
      setExporting(null);
      setExportNote(null);
      setCodeCopied(false);
      setPresentationPending(false);
      presentationPendingRef.current = false;
      accessPendingRef.current = false;
      setAccessPending(false);
      setLivePayload(null);
      setLiveError(null);
      setLiveReady(false);
      setDoorEligible(false);
      commitPassRecoveryKind(null);
      passRecoveryStickyRef.current = null;
      const peekOwner = peeked?.status?.ownerId?.trim() || '';
      const viewerOnOpen = accountId?.trim() || '';
      setDoorChecking(
        Boolean(
          viewerOnOpen &&
            (!peekOwner || accountIdsEqual(viewerOnOpen, peekOwner))
        )
      );
      lastPassTokenRef.current = tokenId;
      // Keep latched holder face across reopen — wipe only when the token changes.
    }
  }

  useEffect(() => {
    setHolderFace(null);
    setHolderFetchOwnerId(null);
    setHolderFetchDone(false);
  }, [tokenId]);

  useEffect(() => {
    if (!open || lastPassTokenRef.current === tokenId) return;
    lastPassTokenRef.current = tokenId;
    setLivePayload(null);
    setLiveError(null);
    setLiveReady(false);
    setDoorEligible(false);
    commitPassRecoveryKind(null);
    passRecoveryStickyRef.current = null;
    accessPendingRef.current = false;
    setAccessPending(false);
    const viewer = accountId?.trim() || '';
    setDoorChecking(Boolean(viewer));
  }, [accountId, commitPassRecoveryKind, open, tokenId]);

  const statusLoading = open && !statusReady;

  const passCode = doorEligible ? livePayload?.trim() || '' : '';
  const savedForCopy = useMemo(
    () => readSavedTicketPass(tokenId),
    [passRefreshKey, tokenId]
  );
  const activeRecoveryKind =
    passRecoveryKind ?? (accessPending ? passRecoveryStickyRef.current : null);
  const showAppAccessCta = activeRecoveryKind !== null;
  const codeToCopy =
    passCode ||
    (liveError === TICKET_PASS_REGISTER_OFFLINE
      ? savedForCopy?.payload?.trim() || ''
      : '');
  const passCodePreview = codeToCopy
    ? ticketPassLiveCodePreview(codeToCopy)
    : '';
  const copyCodeAriaLabel = isTicketPassPresentQr(codeToCopy)
    ? 'Copy door scan code'
    : 'Copy full pass for staff paste';
  const copyCodeCopiedAriaLabel = isTicketPassPresentQr(codeToCopy)
    ? 'Door scan code copied'
    : 'Full pass copied for paste';
  const copyPassCode = useCallback(async () => {
    if (!codeToCopy) return;
    try {
      await navigator.clipboard.writeText(codeToCopy);
      setCodeCopied(true);
      window.setTimeout(() => setCodeCopied(false), OS_COPY_FEEDBACK_MS);
    } catch {
      /* clipboard refused — the preview stays so the guest can retry */
    }
  }, [codeToCopy]);

  useEffect(() => {
    if (!passCode) {
      setQrRevealed(false);
      return;
    }
    setQrRevealed(false);
    const frame = window.requestAnimationFrame(() => {
      setQrRevealed(true);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [passCode]);

  useEffect(() => {
    if (!open) return;
    const id = tokenId.trim();
    if (!id) return;
    let cancelled = false;
    const refresh = () => {
      void prefetchShowPass({
        collectionId,
        tokenId: id,
        revalidateStatus: true,
      }).then((ahead) => {
        if (cancelled) return;
        setStatus(ahead.status);
        setStatusError(ahead.statusError);
        setStatusReady(true);
      });
    };
    refresh();
    // Guest may keep the sheet open while Door admits — refresh on return.
    const onVisibility = () => {
      if (document.hidden) return;
      refresh();
      setPassRefreshKey((key) => key + 1);
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [collectionId, open, tokenId]);

  const ownerId = status?.ownerId?.trim() || '';
  const shouldFetchHolder = open && Boolean(ownerId);
  const holderFaceForOwner =
    shouldFetchHolder && holderFetchOwnerId === ownerId ? holderFace : null;
  const holderReady = shouldFetchHolder
    ? holderFetchOwnerId === ownerId && holderFetchDone
    : !open || statusReady;

  useEffect(() => {
    if (!shouldFetchHolder) return;
    let cancelled = false;
    const client = createReadOnlyOnSocialClient();
    void fetchCollectionCreatorFace(client, ownerId)
      .then((face) => {
        if (cancelled) return;
        setHolderFetchOwnerId(ownerId);
        setHolderFace(face);
        setHolderFetchDone(true);
      })
      .catch(() => {
        if (cancelled) return;
        setHolderFetchOwnerId(ownerId);
        setHolderFace({ avatarUrl: null, displayName: null });
        setHolderFetchDone(true);
      });
    return () => {
      cancelled = true;
    };
  }, [shouldFetchHolder, ownerId]);

  useEffect(() => {
    if (!open) return;
    setCanSave(ticketPassOffersSavePicture());
  }, [open]);

  useEffect(() => {
    if (!open || !statusReady) return;

    let cancelled = false;

    const ensureSavedPass = async () => {
      if (accessPendingRef.current) return;

      const beginPresentation = () => {
        if (cancelled) return;
        presentationPendingRef.current = true;
        setPresentationPending(true);
        setLivePayload(null);
        setLiveError(null);
        setDoorEligible(false);
      };

      const endPassPrepare = () => {
        presentationPendingRef.current = false;
        setPresentationPending(false);
        setDoorChecking(false);
      };

      const finishLive = (qrValue: string | null, error: string | null) => {
        if (cancelled) return;
        const code = qrValue?.trim() || '';
        setLivePayload(code || null);
        setLiveError(error);
        setDoorEligible(Boolean(code));
        setLiveReady(true);
        commitPassRecoveryKind(null);
        endPassPrepare();
      };

      const owner = status?.ownerId?.trim() || '';
      const viewer = accountId?.trim() || '';
      const viewerIsOwner =
        Boolean(viewer) && Boolean(owner) && accountIdsEqual(viewer, owner);

      if (viewerIsOwner) {
        setDoorChecking(true);
        setDoorEligible(false);
        setLivePayload(null);
        if (!accessPendingRef.current) {
          commitPassRecoveryKind(null);
        }
      }

      try {
        const saved = readSavedTicketPass(tokenId);
        const savedFresh = Boolean(
          saved &&
            isTicketPassLiveFresh(saved.expMs) &&
            parseTicketPassLivePayload(saved.payload, collectionId)
        );
        const savedForOwner =
          savedFresh &&
          Boolean(saved && (!owner || accountIdsEqual(saved.ownerId, owner)));

        if (saved && owner && !accountIdsEqual(saved.ownerId, owner)) {
          clearSavedTicketPass(tokenId);
        }

        if (savedForOwner && saved && owner) {
          const door = await savedTicketPassDoorEligible(saved, {
            ownerId: owner,
            collectionId,
          });
          if (cancelled) return;
          if (door.ok) {
            finishLive(door.qrValue, null);
            return;
          }
          if (savedTicketPassNeedsAppAccessRecovery(door.reason)) {
            const resignSession = viewerIsOwner
              ? await restoreViewerSocialSession(viewer)
              : null;
            const resignKey = resignSession?.key?.publicKey ?? '';
            const sessionCanSign =
              Boolean(resignSession?.key?.sign) && Boolean(resignKey);
            const sameKeySignedPass =
              sessionCanSign &&
              ticketPassLiveMatchesSessionKey(saved.payload, resignKey);
            const canResignFresh = sessionCanSign && !sameKeySignedPass;
            // Same-key presentation miss: keep going so the saved proof can
            // re-register, then sign a new door code if that register fails.
            const canReregisterSameKey =
              door.reason === 'presentation' && sameKeySignedPass;
            if (!canResignFresh && !canReregisterSameKey) {
              if (!cancelled) {
                const recoveryKind = ticketPassRecoveryKindFromDoorFailure(
                  door.reason
                );
                setLivePayload(null);
                setDoorEligible(false);
                setLiveReady(true);
                if (recoveryKind) {
                  commitPassRecoveryKind(recoveryKind);
                  setLiveError(ticketPassRecoveryHint(recoveryKind));
                } else {
                  commitPassRecoveryKind(null);
                  setLiveError(TICKET_PASS_VERIFY_FAILED);
                }
                endPassPrepare();
              }
              return;
            }
          }

          if (viewerIsOwner) {
            const session = await restoreViewerSocialSession(viewer);
            if (
              session?.key?.publicKey &&
              ticketPassLiveMatchesSessionKey(
                saved.payload,
                session.key.publicKey
              ) &&
              door.reason === 'presentation'
            ) {
              beginPresentation();
              const registered = await registerTicketPassPresentation({
                accountId: viewer,
                signedPayload: saved.payload,
                sessionPublicKey: session.key.publicKey,
              });
              if (cancelled) return;
              if (registered) {
                writeSavedTicketPass({
                  tokenId: saved.tokenId,
                  ownerId: saved.ownerId,
                  payload: saved.payload,
                  expMs: saved.expMs,
                  presentationId: registered.passId,
                  qrValue: registered.qrValue,
                });
                finishLive(registered.qrValue, null);
                return;
              }
            }
          }
        }

        if (!status) {
          if (!cancelled) {
            setLivePayload(null);
            setDoorEligible(false);
            setLiveError(
              savedFresh && viewerIsOwner
                ? (statusError ?? 'Pass code unavailable.')
                : savedFresh
                  ? null
                  : (statusError ?? 'Pass code unavailable.')
            );
            setLiveReady(true);
            endPassPrepare();
          }
          return;
        }

        if (!viewer) {
          if (!cancelled) {
            setLivePayload(null);
            setLiveError(TICKET_PASS_CONNECT_LIVE);
            setLiveReady(true);
            setDoorEligible(false);
            endPassPrepare();
          }
          return;
        }
        // Guest / other holder: no QR — status + identity only (no scold note).
        if (!owner || !accountIdsEqual(viewer, owner)) {
          if (!cancelled) {
            setLivePayload(null);
            setLiveError(null);
            setLiveReady(true);
            setDoorEligible(false);
            endPassPrepare();
          }
          return;
        }

        const session = await restoreViewerSocialSession(viewer);
        if (!session?.key?.sign) {
          if (!cancelled) {
            setLivePayload(null);
            commitPassRecoveryKind('enable_session');
            setLiveError(ticketPassRecoveryHint('enable_session'));
            setLiveReady(true);
            setDoorEligible(false);
            endPassPrepare();
          }
          return;
        }

        beginPresentation();

        const next = await signTicketPassLive({
          session,
          collectionId,
          tokenId,
          ttlMs: ticketPassSavedTtlMs({
            nowMs: Date.now(),
            eventEndsAtMs,
          }),
        });
        if (cancelled) return;
        const parsed = next
          ? parseTicketPassLivePayload(next, collectionId)
          : null;
        if (!next || !parsed) {
          finishLive(null, 'Could not save pass code.');
          return;
        }

        const registered = await registerTicketPassPresentation({
          accountId: viewer,
          signedPayload: next,
          sessionPublicKey: session.key.publicKey,
        });
        if (cancelled) return;
        if (!registered) {
          writeSavedTicketPass({
            tokenId: parsed.tokenId,
            ownerId: owner,
            payload: next,
            expMs: parsed.expMs,
          });
          finishLive(null, TICKET_PASS_REGISTER_OFFLINE);
          return;
        }

        writeSavedTicketPass({
          tokenId: parsed.tokenId,
          ownerId: owner,
          payload: next,
          expMs: parsed.expMs,
          presentationId: registered.passId,
          qrValue: registered.qrValue,
        });
        finishLive(registered.qrValue, null);
      } catch {
        if (!cancelled) {
          setLivePayload(null);
          setLiveError(TICKET_PASS_VERIFY_FAILED);
          setDoorEligible(false);
          setLiveReady(true);
          commitPassRecoveryKind(null);
          endPassPrepare();
        }
      } finally {
        if (cancelled) {
          presentationPendingRef.current = false;
        }
      }
    };

    void ensureSavedPass();
    return () => {
      cancelled = true;
    };
  }, [
    accountId,
    collectionId,
    eventEndsAtMs,
    open,
    status,
    statusError,
    statusReady,
    tokenId,
    passRefreshKey,
    commitPassRecoveryKind,
  ]);

  // Prop / schedule title first — status metadata must not replace a painted name.
  const name = title.trim() || status?.title?.trim() || 'Pass';
  const coverUrl = resolveScarceMediaUrl(cover?.trim() || null);
  const statusUrl = resolveScarceMediaUrl(status?.mediaUrl?.trim() || null);
  const media = thumbFailed ? null : coverUrl || statusUrl;
  // Edition seat art variants via the g9 route; plain covers no-op as before.
  const mediaSrcSet = ipfsImgSrcSet(media, EDITOR_MARK_WIDTHS);
  const statusLine = status
    ? ticketPassStatusLabel({
        isValid: status.isValid,
        isFullyRedeemed: status.isFullyRedeemed,
        isRevoked: status.isRevoked,
        isExpired: status.isExpired,
        isRefunded: status.isRefunded,
        redeemCount: status.redeemCount,
        maxRedeems: status.maxRedeems,
        voice,
      })
    : !passCode && statusLoading && !doorChecking && !presentationPending
      ? 'Checking…'
      : !passCode
        ? (statusError ?? '')
        : '';

  const toneClass = status
    ? status.isValid
      ? ' is-valid'
      : status.isFullyRedeemed
        ? ' is-used'
        : ' is-invalid'
    : '';

  const { name: holderName, handle: holderHandle } = ownerId
    ? commercePartyLines(ownerId, holderFaceForOwner?.displayName)
    : { name: '', handle: '' };
  const holderAccount = holderHandle ? `@${holderHandle}` : '';
  const viewerId = accountId?.trim() || '';
  const viewerIsOwner =
    Boolean(viewerId) && Boolean(ownerId) && accountIdsEqual(viewerId, ownerId);
  const showQrPlate = showPassQrPlate({
    livePayload: passCode || null,
    liveReady,
    liveError,
    viewerIsOwner,
    presentationPending,
    doorChecking,
    connectLiveHint: TICKET_PASS_CONNECT_LIVE,
  });
  const preparingOwnerCode = showQrPlate && !passCode && viewerIsOwner;
  const qrHint = showPassQrHint({
    livePayload: passCode || null,
    liveReady,
    liveError,
    viewerIsOwner,
    presentationPending,
    doorChecking,
    connectLiveHint: TICKET_PASS_CONNECT_LIVE,
  });
  const passRecoveryHint = activeRecoveryKind
    ? ticketPassRecoveryHint(activeRecoveryKind)
    : null;
  const showVerifyRetry =
    viewerIsOwner &&
    liveReady &&
    !passCode &&
    !showAppAccessCta &&
    liveError === TICKET_PASS_VERIFY_FAILED;
  const plateRecoveryOpen = showAppAccessCta || showVerifyRetry;
  const qrPlateLoading =
    !accessPending &&
    (doorChecking ||
      presentationPending ||
      (viewerIsOwner && !liveReady && !plateRecoveryOpen));
  const qrPlatePending =
    showQrPlate && !passCode && qrPlateLoading && !plateRecoveryOpen;
  const qrPlatePendingLabel =
    qrHint ||
    (doorChecking
      ? TICKET_PASS_CHECKING_DOOR
      : presentationPending
        ? TICKET_PASS_SAVING_DOOR
        : TICKET_PASS_PREPARING_CODE);

  const handleAllowAppAccess = useCallback(async () => {
    if (accessPendingRef.current) return;
    accessPendingRef.current = true;
    setAccessPending(true);
    try {
      const ready = await resumeSocialSession({
        renewIfExpired: true,
        bootstrapIfMissing: true,
      });
      if (ready) {
        setPassRefreshKey((key) => key + 1);
      }
    } finally {
      accessPendingRef.current = false;
      setAccessPending(false);
    }
  }, [resumeSocialSession]);

  const handleVerifyRetry = useCallback(() => {
    setLiveError(null);
    setLiveReady(false);
    setDoorChecking(true);
    setPassRefreshKey((key) => key + 1);
  }, []);

  const noteExport = useCallback((note: string) => {
    setExportNote(note);
    window.setTimeout(() => setExportNote(null), OS_COPY_FEEDBACK_MS);
  }, []);

  const buildPassPicture = useCallback(async () => {
    if (!passCode) return null;
    return renderTicketPassPicture({
      title: name,
      whenLabel,
      placeLabel,
      statusLabel: statusLine,
      seatLabel: ticketPassSeatLabel(tokenId, voice),
      holderName: holderName || null,
      holderAccount: holderAccount || null,
      holderAvatarUrl: holderFaceForOwner?.avatarUrl ?? null,
      qrValue: passCode,
      coverUrl: media,
      valid: Boolean(status?.isValid),
    });
  }, [
    holderAccount,
    holderFaceForOwner?.avatarUrl,
    holderName,
    media,
    name,
    passCode,
    placeLabel,
    status?.isValid,
    statusLine,
    tokenId,
    voice,
    whenLabel,
  ]);

  const downloadPicture = useCallback(async () => {
    if (!passCode || exporting) return;
    setExporting('download');
    setExportNote(null);
    try {
      const blob = await buildPassPicture();
      if (!blob) {
        noteExport('Could not download');
        return;
      }
      downloadTicketPassPicture(blob, ticketPassPictureFilename(name));
      // The browser Save dialog or download tray is the confirmation.
      // "Downloaded" was landing before that dialog was confirmed.
    } catch {
      noteExport('Could not download');
    } finally {
      setExporting(null);
    }
  }, [buildPassPicture, exporting, name, noteExport, passCode]);

  const sharePicture = useCallback(async () => {
    if (!passCode || exporting) return;
    setExporting('share');
    setExportNote(null);
    try {
      const blob = await buildPassPicture();
      if (!blob) {
        noteExport('Could not share');
        return;
      }
      const shared = await shareTicketPassPicture(
        blob,
        ticketPassPictureFilename(name),
        name
      );
      // Share sheet is the confirmation — no in-pass toast on success.
      if (shared === 'unavailable') noteExport('Could not share');
    } catch {
      noteExport('Could not share');
    } finally {
      setExporting(null);
    }
  }, [buildPassPicture, exporting, name, noteExport, passCode]);

  return (
    <OsMediaFaceShell
      open={open}
      onClose={onClose}
      title={name}
      closeAriaLabel="Back from pass"
      zIndex={SCARCE_Z.nestedOverCommerce}
      screenHeader
      className="ticket-pass-slide"
      contentClassName="ticket-pass-slide-body"
    >
      <div className="ticket-show-pass">
        <div className="ticket-show-pass-body">
          <div className="ticket-show-pass-mark-seat">
            {media ? (
              <button
                type="button"
                className="ticket-show-pass-mark-btn"
                onClick={() => setArtEnlargeOpen(true)}
                aria-label={`View artwork for ${name}`}
              >
                <IpfsImg
                  src={media}
                  srcSet={mediaSrcSet}
                  sizes={mediaSrcSet ? TICKET_MARK_SIZES : undefined}
                  alt=""
                  className="ticket-show-pass-mark"
                  onError={() => setThumbFailed(true)}
                />
              </button>
            ) : null}
          </div>
          <p className="ticket-show-pass-name">{name}</p>
          {/* When / place seats from frame 1 — late schedule must not shove Expired. */}
          <p
            className={`ticket-show-pass-when${
              whenLabel ? '' : ' is-reserved'
            }`}
          >
            {whenLabel || <span aria-hidden>When</span>}
          </p>
          <p
            className={`ticket-show-pass-when${
              placeLabel ? '' : ' is-reserved'
            }`}
          >
            {placeLabel || <span aria-hidden>Place</span>}
          </p>
          {/* One line from the first paint, so a late status cannot drop the QR. */}
          <div className="ticket-show-pass-status-slot">
            {statusLine ? (
              <p className={`ticket-show-pass-status${toneClass}`}>
                {statusLine}
              </p>
            ) : null}
          </div>

          {showQrPlate ? (
            passCode ? (
              <button
                type="button"
                className="ticket-show-pass-qr ticket-show-pass-qr--zoom"
                onClick={() => setQrEnlargeOpen(true)}
                aria-label={`Enlarge pass code for ${name}`}
                aria-haspopup="dialog"
                aria-expanded={qrEnlargeOpen}
              >
                <TicketPassQr
                  value={passCode}
                  title={`QR for ${name}`}
                  className={`ticket-show-pass-qr-code${
                    qrRevealed ? ' is-revealed' : ''
                  }`}
                />
              </button>
            ) : (
              <div
                className={`ticket-show-pass-qr${
                  qrPlatePending ? ' is-pending' : ''
                }${plateRecoveryOpen ? ' is-recovery' : ''}`}
                aria-busy={qrPlatePending || accessPending || undefined}
                {...(plateRecoveryOpen
                  ? { role: 'status' as const, 'aria-live': 'polite' as const }
                  : {})}
              >
                {qrPlatePending ? (
                  <PulsingDots
                    size="md"
                    className="ticket-show-pass-qr-pending"
                    label={qrPlatePendingLabel}
                  />
                ) : showAppAccessCta ? (
                  <>
                    {passRecoveryHint ? (
                      <p className="ticket-show-pass-hint">
                        {passRecoveryHint}
                      </p>
                    ) : null}
                    <OsSheetActions
                      layout="row-compact"
                      tone="frosted-primary"
                      size="sm"
                      borderless
                      className="ticket-show-pass-recovery-actions"
                    >
                      <OsSheetAction
                        type="button"
                        variant="primary"
                        ready={!accessPending}
                        pending={accessPending}
                        pendingLabel="Allowing…"
                        disabled={accessPending}
                        onClick={() => void handleAllowAppAccess()}
                      >
                        {TICKET_PASS_ALLOW_ACCESS}
                      </OsSheetAction>
                    </OsSheetActions>
                  </>
                ) : showVerifyRetry ? (
                  <>
                    <p className="ticket-show-pass-hint">
                      {TICKET_PASS_VERIFY_FAILED}
                    </p>
                    <OsSheetActions
                      layout="row-compact"
                      tone="frosted-primary"
                      size="sm"
                      borderless
                      className="ticket-show-pass-recovery-actions"
                    >
                      <OsSheetAction
                        type="button"
                        variant="primary"
                        ready
                        onClick={handleVerifyRetry}
                      >
                        {TICKET_PASS_TRY_AGAIN}
                      </OsSheetAction>
                    </OsSheetActions>
                  </>
                ) : viewerIsOwner && liveError ? (
                  <p className="ticket-show-pass-hint">{liveError}</p>
                ) : null}
              </div>
            )
          ) : qrHint ? (
            <p className="ticket-show-pass-qr-note" role="status">
              {qrHint}
            </p>
          ) : null}

          <div className="ticket-show-pass-footer">
            <div
              className={`ticket-show-pass-identity${
                ownerId || statusLoading ? '' : ' is-solo'
              }`}
            >
              {ownerId || statusLoading ? (
                <>
                  <AccountAvatar
                    accountId={ownerId || undefined}
                    src={holderFaceForOwner?.avatarUrl ?? null}
                    fallbackInitial={
                      holderReady ? holderName || ownerId : undefined
                    }
                    size="sm"
                    shellLoading={!holderReady || statusLoading}
                    className="ticket-show-pass-holder-avatar"
                  />
                  <div className="ticket-show-pass-identity-copy">
                    <p
                      className={`ticket-show-pass-holder-name${
                        holderName ? '' : ' is-reserved'
                      }`}
                    >
                      {holderName || <span aria-hidden>Holder</span>}
                    </p>
                    <p
                      className={`ticket-show-pass-holder-account${
                        holderAccount ? '' : ' is-reserved'
                      }`}
                    >
                      {holderAccount || <span aria-hidden>@handle</span>}
                    </p>
                  </div>
                </>
              ) : null}
            </div>

            <Divider variant="detail" className="ticket-show-pass-divider" />

            <div className="ticket-show-pass-meta">
              <span className="ticket-show-pass-seat">
                {ticketPassSeatLabel(tokenId, voice)}
                {visibleQuantity(status?.redeemCount) ? (
                  <>
                    {' · '}
                    <QuantityCount
                      quantity={status?.redeemCount}
                      verb={voice === 'redeem' ? 'redeemed' : 'admitted'}
                    />
                  </>
                ) : null}
              </span>
              {codeToCopy ? (
                <button
                  type="button"
                  className={`ticket-show-pass-code${
                    codeCopied ? ' is-copied' : ''
                  }`}
                  onClick={() => void copyPassCode()}
                  aria-label={
                    codeCopied ? copyCodeCopiedAriaLabel : copyCodeAriaLabel
                  }
                >
                  <span className="ticket-show-pass-code-preview">
                    {passCodePreview}
                  </span>
                  <span className="ticket-show-pass-code-copy" aria-hidden>
                    <CopyIcon className="ticket-show-pass-code-icon" />
                    <CheckIcon className="ticket-show-pass-code-icon ticket-show-pass-code-tick" />
                  </span>
                </button>
              ) : preparingOwnerCode ? (
                <span className="ticket-show-pass-code is-reserved" aria-hidden>
                  <span className="ticket-show-pass-code-preview">••••</span>
                  <span className="ticket-show-pass-code-copy">
                    <CopyIcon className="ticket-show-pass-code-icon" />
                  </span>
                </span>
              ) : null}
            </div>

            {passCode || preparingOwnerCode ? (
              <div className="ticket-show-pass-actions">
                {passCode ? (
                  <button
                    type="button"
                    className="ticket-show-pass-action"
                    onClick={() => void downloadPicture()}
                    disabled={exporting != null}
                  >
                    Download
                  </button>
                ) : (
                  <span
                    className="ticket-show-pass-action is-reserved"
                    aria-hidden
                  >
                    Download
                  </span>
                )}
                {canSave ? (
                  passCode ? (
                    <button
                      type="button"
                      className="ticket-show-pass-share"
                      onClick={() => void sharePicture()}
                      disabled={exporting != null}
                      aria-label={
                        exporting === 'share' ? 'Sharing pass' : 'Share pass'
                      }
                    >
                      <ShareIcon
                        className="ticket-show-pass-share-icon"
                        aria-hidden
                      />
                    </button>
                  ) : (
                    <span
                      className="ticket-show-pass-share is-reserved"
                      aria-hidden
                    >
                      <ShareIcon className="ticket-show-pass-share-icon" />
                    </span>
                  )
                ) : null}
              </div>
            ) : null}
            {exportNote ? (
              <p className="ticket-show-pass-export-note" role="status">
                {exportNote}
              </p>
            ) : null}

            <TicketClaimRefundAction
              collectionId={collectionId}
              tokenId={tokenId}
              status={status}
              onClaimed={() => {
                setStatusReady(false);
                void fetchTicketTokenStatus(tokenId)
                  .then((next) => {
                    setStatus(next);
                    setStatusReady(true);
                  })
                  .catch(() => {
                    setStatusReady(true);
                  });
              }}
            />
          </div>
        </div>
      </div>
      {media && artEnlargeOpen ? (
        <DropArtOverlay
          open={artEnlargeOpen}
          src={media}
          label={name}
          onClose={() => setArtEnlargeOpen(false)}
        />
      ) : null}
      {passCode && qrEnlargeOpen ? (
        <DropArtOverlay
          open={qrEnlargeOpen}
          label={`Pass code for ${name}`}
          closeAriaLabel="Close enlarged pass code"
          onClose={() => setQrEnlargeOpen(false)}
        >
          <div className="ticket-show-pass-qr-zoom">
            <TicketPassQr
              value={passCode}
              title={`QR for ${name}`}
              className={`ticket-show-pass-qr-zoom-code${
                qrRevealed ? ' is-revealed' : ''
              }`}
            />
          </div>
        </DropArtOverlay>
      ) : null}
    </OsMediaFaceShell>
  );
}
