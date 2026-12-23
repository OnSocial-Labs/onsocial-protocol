'use client';

import { useCallback, useState } from 'react';
import {
  OsSheetFooter,
  OsHugSheet,
  OsSheetAction,
  OsSheetActions,
  useScrollLock,
} from '@onsocial/ui';
import { SHEET_Z } from '@/lib/sheet-z';

export type DropStartConfirmPhase =
  | 'review'
  | 'uploading'
  | 'ready'
  | 'listing';

export type DropStartSummaryRow = {
  label: string;
  value: string;
};

interface DropStartConfirmSheetProps {
  open: boolean;
  phase: DropStartConfirmPhase;
  rows: readonly DropStartSummaryRow[];
  /** Quiet note under the summary (e.g. media uploads first). */
  note?: string | null;
  /** Why Publish cannot go yet (e.g. not enough NEAR). Holds the button. */
  blockedReason?: string | null;
  uploadLabel?: string;
  onClose: () => void;
  /** Abort the uploads in flight; finished files stay pinned. */
  onCancelUpload: () => void;
  onConfirm: () => void;
}

/**
 * Start-drop confirm → upload → ready → wallet. One sheet morphs through
 * phases so pin/start never feel like two separate product steps.
 */

export function dropStartConfirmCopy(
  phase: DropStartConfirmPhase,
  uploadLabel = 'Uploading…'
): { title: string; status: string | null; primaryLabel: string } {
  if (phase === 'uploading') {
    return {
      title: 'Uploading',
      status: uploadLabel,
      primaryLabel: uploadLabel,
    };
  }
  if (phase === 'ready') {
    return {
      title: 'Ready to publish',
      status: null,
      primaryLabel: 'Confirm in wallet',
    };
  }
  if (phase === 'listing') {
    return {
      title: 'Confirm in wallet',
      status: null,
      primaryLabel: 'Confirm in wallet',
    };
  }
  return { title: 'Drop summary', status: null, primaryLabel: 'Publish' };
}
export function DropStartConfirmSheet({
  open,
  phase,
  rows,
  note = null,
  blockedReason = null,
  uploadLabel = 'Uploading…',
  onClose,
  onCancelUpload,
  onConfirm,
}: DropStartConfirmSheetProps) {
  const [closing, setClosing] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  const sheetOpen = open && !closing;
  useScrollLock(open || closing);
  const uploading = phase === 'uploading';
  const closeLocked = phase === 'listing';

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setClosing(false);
  }

  const requestClose = useCallback(() => {
    if (closeLocked) return;
    if (uploading) onCancelUpload();
    setClosing(true);
  }, [closeLocked, uploading, onCancelUpload]);

  const handleClosed = useCallback(() => {
    setClosing(false);
    onClose();
  }, [onClose]);

  const { title, status, primaryLabel } = dropStartConfirmCopy(
    phase,
    uploadLabel
  );

  const primaryPending = uploading || phase === 'listing';
  const showRows = phase === 'review' || phase === 'ready';
  const blocked = showRows && Boolean(blockedReason);
  const primaryReady = showRows && !blocked;

  return (
    <OsHugSheet
      open={sheetOpen}
      onClose={requestClose}
      onClosed={handleClosed}
      chrome="choice"
      label={title}
      closeAriaLabel="Close drop summary"
      backdropLabel="Close drop summary"
      showClose={!closeLocked}
      zIndex={SHEET_Z.nestedConfirm}
      bodyClassName="drop-start-confirm-body"
      footer={
        <OsSheetFooter>
          <OsSheetActions layout="stack" tone="frosted-primary" borderless>
            <OsSheetAction
              type="button"
              variant="primary"
              ready={primaryReady}
              pending={primaryPending}
              pendingLabel={primaryLabel}
              disabled={primaryPending || blocked}
              onClick={onConfirm}
            >
              {primaryLabel}
            </OsSheetAction>
            {uploading ? (
              <OsSheetAction
                type="button"
                variant="ghost"
                onClick={onCancelUpload}
              >
                Cancel upload
              </OsSheetAction>
            ) : null}
          </OsSheetActions>
        </OsSheetFooter>
      }
    >
      {status ? <p className="drop-start-confirm-summary">{status}</p> : null}
      {showRows ? (
        <section className="drop-start-confirm-rows">
          {rows.map((row) => (
            <div key={row.label} className="drop-start-confirm-row">
              <span className="drop-start-confirm-label">{row.label}</span>
              <span className="drop-start-confirm-value">{row.value}</span>
            </div>
          ))}
        </section>
      ) : null}
      {note && showRows ? (
        <p className="drop-start-confirm-note">{note}</p>
      ) : null}
      {blocked ? (
        <p className="profile-support-error" role="alert">
          {blockedReason}
        </p>
      ) : null}
    </OsHugSheet>
  );
}
