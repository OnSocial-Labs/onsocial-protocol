'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useRouter } from 'next/navigation';
import {
  FocusFillIcon,
  FocusIcon,
  OsSheetAction,
  OsSheetActions,
} from '@onsocial/ui';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { useRegisterDockAction } from '@/contexts/dock-chrome-context';
import { OsRowAction } from '@/lib/os-row-action';
import { useAppWallet } from '@/contexts/app-wallet-context';
import {
  fetchCollectionPreferIndexer,
  type CollectionView,
} from '@/features/scarces/collections-data';
import {
  fetchCollectionRedeemAttendance,
  staffAttendanceHeaderSuffix,
  type CollectionRedeemAttendance,
} from '@/features/scarces/ticket-attendance';
import { CollectionDoorLogSheet } from '@/features/scarces/collection-door-log-sheet';
import { TicketDoorWorkbench } from '@/features/scarces/ticket-door-workbench';
import {
  isPassMediumKind,
  passStaffVoice,
  type PassStaffVoice,
} from '@/features/scarces/ticket-pass-payload';
import { fetchIsCollectionRedeemer } from '@/features/scarces/ticket-redeemers';
import {
  dropDoorFaceLabel,
  ticketStaffConnectHint,
} from '@/features/scarces/ticket-door-voice';
import { LIVE_DROP_SUPPLY_MS } from '@/features/scarces/use-live-drop-supply';
import { useTicketDoorAdmit } from '@/features/scarces/use-ticket-door-admit';
import { eventGuestTallyLine } from '@/features/events/event-guests';
import { useOsDockBack } from '@/components/providers/os-face-leave-provider';
import { accountIdsEqual } from '@/lib/account-match';
import {
  collectionDoorPath,
  collectionPath,
  collectionRedeemPath,
} from '@/lib/app-routes';
import { DOOR_PAGE_CLASS } from '@/lib/os-chrome-page';
import { OsEmptyAction } from '@/lib/os-empty-action';

function DoorEmpty({
  copy,
  dropHref,
  onConnect,
}: {
  copy: ReactNode;
  dropHref?: string;
  onConnect?: () => void;
}) {
  return (
    <div className="market-page-empty">
      <p className="market-page-empty-copy">{copy}</p>
      {onConnect ? (
        <OsEmptyAction onClick={onConnect}>Connect</OsEmptyAction>
      ) : null}
      {dropHref ? (
        <OsEmptyAction href={dropHref}>Back to drop</OsEmptyAction>
      ) : null}
    </div>
  );
}

function DoorFooter({
  stacked,
  children,
}: {
  stacked?: boolean;
  children: ReactNode;
}) {
  return (
    <div
      className={`collection-action-band ticket-door-page-actions${
        stacked ? ' is-stacked' : ''
      }`}
    >
      <div className="commerce-sheet-footer-row">{children}</div>
    </div>
  );
}

/**
 * Staff redeem surface — Door Admit (tickets/memberships) or coupon Redeem.
 * Creator or listed redeemer only; stays open for the next guest after success.
 */
export function TicketDoorPagePanel({
  collectionId,
  initial,
  voice: voiceProp,
}: {
  collectionId: string;
  initial: CollectionView | null;
  /** Route voice; wrong-kind drops redirect to the matching staff page. */
  voice: PassStaffVoice;
}) {
  const router = useRouter();
  const { accountId, isConnected, connect } = useAppWallet();
  const [view, setView] = useState<CollectionView | null>(initial);
  const [redeemerCheck, setRedeemerCheck] = useState<{
    key: string;
    ok: boolean;
  } | null>(null);
  const [attendance, setAttendance] =
    useState<CollectionRedeemAttendance | null>(null);
  const [attendanceRefresh, setAttendanceRefresh] = useState(0);
  const [scansOpen, setScansOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void fetchCollectionPreferIndexer(collectionId).then((next) => {
      if (!cancelled && next) setView(next);
    });
    return () => {
      cancelled = true;
    };
  }, [collectionId]);

  const kindVoice = view ? passStaffVoice(view.kind) : voiceProp;

  useEffect(() => {
    if (!view || !isPassMediumKind(view.kind)) return;
    if (kindVoice === voiceProp) return;
    router.replace(
      kindVoice === 'redeem'
        ? collectionRedeemPath(collectionId)
        : collectionDoorPath(collectionId)
    );
  }, [collectionId, kindVoice, router, view, voiceProp]);

  const isOwner =
    Boolean(accountId) &&
    Boolean(view?.creatorId) &&
    accountIdsEqual(accountId!, view!.creatorId);

  const redeemerKey =
    accountId && isPassMediumKind(view?.kind)
      ? `${collectionId}:${accountId}`
      : null;

  useEffect(() => {
    if (!redeemerKey || !accountId) return;
    let cancelled = false;
    void fetchIsCollectionRedeemer(collectionId, accountId).then((ok) => {
      if (!cancelled) setRedeemerCheck({ key: redeemerKey, ok });
    });
    return () => {
      cancelled = true;
    };
  }, [accountId, collectionId, redeemerKey]);

  const isRedeemer =
    redeemerKey != null &&
    redeemerCheck?.key === redeemerKey &&
    redeemerCheck.ok;
  const accessReady = redeemerKey == null || redeemerCheck?.key === redeemerKey;

  const canStaff =
    isPassMediumKind(view?.kind) &&
    (isOwner || isRedeemer) &&
    view?.maxRedeems != null &&
    view.maxRedeems > 0 &&
    kindVoice === voiceProp;

  const doorActive = Boolean(canStaff && accessReady && isConnected);
  const door = useTicketDoorAdmit({
    collectionId,
    active: doorActive,
    afterAdmit: 'ready-next',
    voice: voiceProp,
    onAdmitted: () => {
      setAttendanceRefresh((n) => n + 1);
    },
  });

  const cameraLive = door.cameraActive || door.cameraOpening;
  useRegisterDockAction(
    doorActive && !door.status
      ? {
          ariaLabel: cameraLive ? 'Stop camera' : 'Start camera',
          pressed: cameraLive,
          disabled: door.lookupPending || door.admitPending,
          onClick: () => {
            if (door.cameraActive || door.cameraOpening) door.stopCamera();
            else void door.startCamera();
          },
          icon: cameraLive ? (
            <FocusFillIcon
              className="portfolio-summon-compose-icon"
              aria-hidden
            />
          ) : (
            <FocusIcon className="portfolio-summon-compose-icon" aria-hidden />
          ),
        }
      : null
  );

  useEffect(() => {
    if (!doorActive) return;
    let cancelled = false;
    let timer = 0;
    const load = () => {
      void fetchCollectionRedeemAttendance(collectionId).then((next) => {
        if (!cancelled && next) setAttendance(next);
      });
    };
    const arm = () => {
      window.clearInterval(timer);
      timer = 0;
      if (document.hidden) return;
      timer = window.setInterval(load, LIVE_DROP_SUPPLY_MS);
    };
    const onVisibility = () => {
      if (document.hidden) {
        window.clearInterval(timer);
        timer = 0;
        return;
      }
      load();
      arm();
    };
    load();
    arm();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [attendanceRefresh, collectionId, doorActive]);

  const eventName = view?.title?.trim() || 'Drop';
  const dropHref = collectionPath(collectionId);
  // Soft-open drop parks under Admit — pop the place trail, don't push a
  // second drop panel (that fought dock / scroll and crashed).
  const leaveDoor = useOsDockBack(dropHref);
  const stopCamera = door.stopCamera;
  const onDockBack = useCallback(() => {
    stopCamera();
    leaveDoor();
  }, [leaveDoor, stopCamera]);
  const redeemVoice = voiceProp === 'redeem';
  const screenTitle = view ? eventName : redeemVoice ? 'Redeem' : 'Admit';
  const attendanceOpts =
    doorActive && attendance && attendance.collectionId === collectionId
      ? {
          voice: voiceProp,
          minted: attendance.minted,
          redeemedCount: attendance.redeemedCount,
          fullyRedeemedCount: attendance.fullyRedeemedCount,
          maxRedeems: attendance.maxRedeems ?? view?.maxRedeems ?? null,
        }
      : null;
  const attendanceSuffix = attendanceOpts
    ? staffAttendanceHeaderSuffix(attendanceOpts)
    : null;
  const screenSubtitle = attendanceSuffix
    ? `${redeemVoice ? 'Redeem' : 'Admit'} · ${attendanceSuffix}`
    : redeemVoice
      ? 'Redeem'
      : 'Admit';
  const scansAttendanceLine =
    attendance && attendance.collectionId === collectionId
      ? eventGuestTallyLine({
          kind: 'in',
          present: Math.min(
            attendance.minted,
            attendance.fullyRedeemedCount
          ),
          sold: attendance.minted,
          redeemed: redeemVoice,
        })
      : null;
  let body: ReactNode;
  let footer: ReactNode = null;

  if (!view) {
    body = <DoorEmpty copy="Drop not found." dropHref={dropHref} />;
  } else if (
    !isPassMediumKind(view.kind) ||
    view.maxRedeems == null ||
    view.maxRedeems <= 0
  ) {
    body = (
      <DoorEmpty
        copy={
          redeemVoice
            ? 'This drop does not use coupon redeem.'
            : 'This drop does not use Show pass check-in.'
        }
        dropHref={dropHref}
      />
    );
  } else if (kindVoice !== voiceProp) {
    body = <DoorEmpty copy="Opening the right staff page…" />;
  } else if (!isConnected) {
    body = (
      <DoorEmpty
        copy={ticketStaffConnectHint(voiceProp)}
        onConnect={() => void connect()}
      />
    );
  } else if (!accessReady) {
    body = (
      <DoorEmpty
        copy={redeemVoice ? 'Checking redeem access…' : 'Checking door access…'}
      />
    );
  } else if (!canStaff) {
    body = (
      <DoorEmpty
        copy={
          redeemVoice
            ? 'Only the creator or redeem staff can redeem here.'
            : 'Only the creator or door staff can admit here.'
        }
        dropHref={dropHref}
      />
    );
  } else {
    body = (
      <TicketDoorWorkbench
        eventName={eventName}
        videoRef={door.videoRef}
        cameraActive={door.cameraActive}
        cameraOpening={door.cameraOpening}
        cameraError={door.cameraError}
        scanHint={door.scanHint}
        manualInput={door.manualInput}
        setManualInput={door.setManualInput}
        lookupPending={door.lookupPending}
        admitPending={door.admitPending}
        lookupError={door.lookupError}
        setLookupError={door.setLookupError}
        status={door.status}
        lastAdmittedTokenId={door.lastAdmittedTokenId}
        applyLookup={door.applyLookup}
        voice={voiceProp}
        admitConfirmed={door.admitConfirmed}
        canAdmit={door.canAdmit}
      />
    );
    const primaryPending = door.admitPending;
    const primaryPendingLabel = redeemVoice ? 'Redeeming…' : 'Admitting…';
    const scanNext = () => {
      door.resetSession();
      void door.startCamera();
    };
    if (door.canAdmit) {
      const primaryLabel = !door.admitConfirmed
        ? 'Confirm'
        : redeemVoice
          ? 'Redeem'
          : 'Admit';
      footer = (
        <DoorFooter stacked={door.admitConfirmed}>
          <OsSheetActions layout="stack" tone="frosted-primary" borderless>
            <OsSheetAction
              type="button"
              variant="primary"
              ready
              pending={door.admitConfirmed ? primaryPending : false}
              pendingLabel={primaryPendingLabel}
              disabled={door.admitConfirmed && primaryPending}
              onClick={() => {
                if (!door.admitConfirmed) door.confirmAdmit();
                else void door.handleAdmit();
              }}
            >
              {primaryLabel}
            </OsSheetAction>
            {door.admitConfirmed ? (
              <OsSheetAction
                type="button"
                variant="ghost"
                onClick={() => door.clearAdmitConfirm()}
                disabled={door.admitPending}
              >
                Back
              </OsSheetAction>
            ) : null}
          </OsSheetActions>
        </DoorFooter>
      );
    } else if (door.status) {
      footer = (
        <DoorFooter>
          <OsSheetActions layout="stack" tone="frosted-primary" borderless>
            <OsSheetAction
              type="button"
              variant="primary"
              ready
              onClick={scanNext}
            >
              {redeemVoice ? 'Next coupon' : 'Next guest'}
            </OsSheetAction>
          </OsSheetActions>
        </DoorFooter>
      );
    }
  }

  return (
    <OsAppScreen
      title={screenTitle}
      subtitle={screenSubtitle}
      dockBack
      backFallbackHref={dropHref}
      onDockBack={onDockBack}
      glassChrome
      footer={footer}
      actions={
        view && canStaff && accessReady && isConnected ? (
          <OsRowAction
            className="ticket-door-scans-action"
            onClick={() => setScansOpen(true)}
            aria-label={
              redeemVoice ? 'Open redeem log' : 'Open door log'
            }
          >
            {dropDoorFaceLabel('scans', voiceProp)}
          </OsRowAction>
        ) : null
      }
    >
      <div className={DOOR_PAGE_CLASS}>{body}</div>
      {view && canStaff && accessReady && isConnected ? (
        <CollectionDoorLogSheet
          open={scansOpen}
          onClose={() => setScansOpen(false)}
          collectionId={collectionId}
          voice={voiceProp}
          attendanceLine={scansAttendanceLine}
          revision={attendanceRefresh}
          liveRefresh={doorActive}
        />
      ) : null}
    </OsAppScreen>
  );
}
