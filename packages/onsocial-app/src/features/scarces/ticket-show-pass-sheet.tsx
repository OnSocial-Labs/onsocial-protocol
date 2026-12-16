'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { CheckIcon, CopyIcon, Divider, ShareIcon } from '@onsocial/ui';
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
import { TICKET_PASS_CONNECT_LIVE } from '@/features/scarces/ticket-door-voice';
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
import { restoreAppSocialSession } from '@/lib/app-social-session';
import {
  getCachedAppSocialSession,
  setCachedAppSocialSession,
} from '@/lib/app-social-session-cache';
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
  const { accountId } = useAppWallet();
  const presentationPendingRef = useRef(false);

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
      const saved = readSavedTicketPass(tokenId);
      const cached =
        saved && isTicketPassLiveFresh(saved.expMs)
          ? saved.qrValue?.trim() || null
          : null;
      setLivePayload(cached);
      setLiveError(null);
      setLiveReady(Boolean(cached));
      // Keep latched holder face across reopen — wipe only when the token changes.
    }
  }

  useEffect(() => {
    setHolderFace(null);
    setHolderFetchOwnerId(null);
    setHolderFetchDone(false);
  }, [tokenId]);

  const statusLoading = open && !statusReady;

  const passCode = livePayload?.trim() || '';
  const savedForCopy = readSavedTicketPass(tokenId);
  const codeToCopy =
    passCode || savedForCopy?.payload?.trim() || '';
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
    if (!open || presentationPendingRef.current) return;
    const saved = readSavedTicketPass(tokenId);
    if (!saved || !isTicketPassLiveFresh(saved.expMs)) return;
    const qrValue = saved.qrValue?.trim();
    if (!qrValue) return;
    setLivePayload(qrValue);
    setLiveError(null);
    setLiveReady(true);
  }, [open, tokenId]);

  useEffect(() => {
    if (!open) return;
    const id = tokenId.trim();
    if (!id) return;
    let cancelled = false;
    const refresh = () => {
      void prefetchShowPass({
        collectionId,
        tokenId: id,
        seedTitle: title,
        seedCover: cover,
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
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [collectionId, cover, open, title, tokenId]);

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
      const beginPresentation = () => {
        if (cancelled) return;
        presentationPendingRef.current = true;
        setPresentationPending(true);
        setLivePayload(null);
        setLiveError(null);
      };

      try {
      const owner = status?.ownerId?.trim() || '';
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

      if (savedForOwner && saved) {
        const viewer = accountId?.trim() || '';
        const canResign =
          Boolean(viewer) && Boolean(owner) && accountIdsEqual(viewer, owner);
        let sessionKey = '';
        if (canResign) {
          let session = getCachedAppSocialSession(viewer);
          if (!session) {
            session = await restoreAppSocialSession(viewer);
            if (session) setCachedAppSocialSession(viewer, session);
          }
          sessionKey = session?.key?.publicKey ?? '';
        }
        const sameKey =
          !sessionKey ||
          ticketPassLiveMatchesSessionKey(saved.payload, sessionKey);
        if (sameKey && saved.qrValue?.trim()) {
          if (!cancelled) {
            setLivePayload(saved.qrValue);
            setLiveError(null);
            setLiveReady(true);
            setPresentationPending(false);
          }
          return;
        }
        if (sameKey && canResign && sessionKey) {
          beginPresentation();
          const session =
            getCachedAppSocialSession(viewer) ??
            (await restoreAppSocialSession(viewer));
          if (session) setCachedAppSocialSession(viewer, session);
          if (session?.key?.publicKey) {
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
              setLivePayload(registered.qrValue);
              setLiveError(null);
              setLiveReady(true);
              return;
            }
          }
        }
      }

      if (!status) {
        if (!cancelled) {
          setLiveReady(true);
          if (!savedFresh) {
            setLivePayload(null);
            setLiveError(statusError ?? 'Pass code unavailable.');
          }
        }
        return;
      }

      const viewer = accountId?.trim() || '';
      if (!viewer) {
        if (!cancelled) {
          setLivePayload(null);
          setLiveError(TICKET_PASS_CONNECT_LIVE);
          setLiveReady(true);
        }
        return;
      }
      // Guest / other holder: no QR — status + identity only (no scold note).
      if (!owner || !accountIdsEqual(viewer, owner)) {
        if (!cancelled) {
          setLivePayload(null);
          setLiveError(null);
          setLiveReady(true);
        }
        return;
      }

      let session = getCachedAppSocialSession(viewer);
      if (!session) {
        session = await restoreAppSocialSession(viewer);
        if (session) setCachedAppSocialSession(viewer, session);
      }
      if (!session?.key?.sign) {
        if (!cancelled) {
          setLivePayload(null);
          setLiveError('Enable your App session to save this pass.');
          setLiveReady(true);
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
        setLivePayload(null);
        setLiveError('Could not save pass code.');
        setLiveReady(true);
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
        setLivePayload(null);
        setLiveError(
          'Could not save your door QR. Stay online and reopen Show pass, or copy the full pass below for staff to paste.'
        );
        setLiveReady(true);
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
      setLivePayload(registered.qrValue);
      setLiveError(null);
      setLiveReady(true);
      } finally {
        presentationPendingRef.current = false;
        if (!cancelled) setPresentationPending(false);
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
  ]);

  // Prop / schedule title first — status metadata must not replace a painted name.
  const name = (title.trim() || status?.title?.trim() || 'Pass');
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
    : !passCode && statusLoading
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
    livePayload,
    liveReady,
    liveError,
    viewerIsOwner,
    presentationPending,
  });
  const preparingOwnerCode =
    showQrPlate && !livePayload?.trim() && viewerIsOwner;
  const qrHint = showPassQrHint({
    livePayload,
    liveReady,
    liveError,
    viewerIsOwner,
    presentationPending,
    connectLiveHint: TICKET_PASS_CONNECT_LIVE,
  });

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
      keepDock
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
            livePayload ? (
              <button
                type="button"
                className="ticket-show-pass-qr ticket-show-pass-qr--zoom"
                onClick={() => setQrEnlargeOpen(true)}
                aria-label={`Enlarge pass code for ${name}`}
                aria-haspopup="dialog"
                aria-expanded={qrEnlargeOpen}
              >
                <TicketPassQr
                  value={livePayload}
                  title={`QR for ${name}`}
                  className="ticket-show-pass-qr-code"
                />
              </button>
            ) : (
              <div className="ticket-show-pass-qr" aria-busy>
                <p className="ticket-show-pass-hint">{qrHint}</p>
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
      {livePayload && qrEnlargeOpen ? (
        <DropArtOverlay
          open={qrEnlargeOpen}
          label={`Pass code for ${name}`}
          closeAriaLabel="Close enlarged pass code"
          onClose={() => setQrEnlargeOpen(false)}
        >
          <div className="ticket-show-pass-qr-zoom">
            <TicketPassQr
              value={livePayload}
              title={`QR for ${name}`}
              className="ticket-show-pass-qr-zoom-code"
            />
          </div>
        </DropArtOverlay>
      ) : null}
    </OsMediaFaceShell>
  );
}
