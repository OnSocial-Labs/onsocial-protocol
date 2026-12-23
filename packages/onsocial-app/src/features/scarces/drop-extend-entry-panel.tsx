'use client';

import { useState } from 'react';
import {
  OsSheetAction,
  OsSheetActions,
  osActionDrawerConfirmBodyClassName,
  osActionDrawerConfirmClassName,
} from '@onsocial/ui';
import {
  DropSaleWindowSheet,
  localDateTimeToMs,
  toDatetimeLocalValue,
} from '@/features/scarces/drop-sale-window-sheet';
import {
  eventClockLabel,
  eventClockRange,
} from '@/features/scarces/ticket-event-facts';
import { SHEET_Z } from '@/lib/sheet-z';

const SALE_CLOSE_MINUTE_MS = 60_000;

/** Same minute the contract uses when a sale close follows a postpone. */
export function saleCloseMatchesEventEnd(
  saleClosesAtMs: number | null | undefined,
  eventEndsAtMs: number | null | undefined
): boolean {
  if (
    saleClosesAtMs == null ||
    eventEndsAtMs == null ||
    !Number.isFinite(saleClosesAtMs) ||
    !Number.isFinite(eventEndsAtMs) ||
    saleClosesAtMs <= 0 ||
    eventEndsAtMs <= 0
  ) {
    return false;
  }
  return (
    Math.floor(saleClosesAtMs / SALE_CLOSE_MINUTE_MS) ===
    Math.floor(eventEndsAtMs / SALE_CLOSE_MINUTE_MS)
  );
}

/** Later of now and the current open. Datetime-local sorts. */
export function postponeOpenBound(
  currentOpenLocal: string,
  floor: string
): string {
  return (
    [floor, currentOpenLocal]
      .map((value) => value.trim())
      .filter(Boolean)
      .sort()
      .at(-1) ?? floor
  );
}

/** Later of now, the current close, and a chosen open. Datetime-local sorts. */
export function postponeCloseBound(
  currentCloseLocal: string,
  openDraft: string,
  floor: string
): string {
  return (
    [floor, currentCloseLocal, openDraft]
      .map((value) => value.trim())
      .filter(Boolean)
      .sort()
      .at(-1) ?? floor
  );
}

export type ExtendVoice = 'entry' | 'access';

/** Current window, in the same clock as the drop page. */
export function postponeNowLine(
  currentStartsAtMs: number | null | undefined,
  currentEndsAtMs: number | null | undefined,
  voice: ExtendVoice = 'entry'
): string | null {
  const start =
    currentStartsAtMs != null &&
    Number.isFinite(currentStartsAtMs) &&
    currentStartsAtMs > 0
      ? currentStartsAtMs
      : null;
  const end =
    currentEndsAtMs != null &&
    Number.isFinite(currentEndsAtMs) &&
    currentEndsAtMs > 0
      ? currentEndsAtMs
      : null;
  if (start != null && end != null) {
    const range = eventClockRange(start, end);
    return range ? `Now ${range}.` : null;
  }
  if (end != null) {
    return `Now ${voice === 'access' ? 'ends' : 'closes'} ${eventClockLabel(end)}.`;
  }
  if (start != null) return `Now opens ${eventClockLabel(start)}.`;
  return null;
}

/** Cell clock. Empty until a draft is chosen. */
export function postponeDraftLabel(local: string): string {
  const ms = localDateTimeToMs(local);
  if (ms == null) return '';
  return eventClockLabel(ms);
}

/** Empty doors-open cell — keep the current clock unless they pick. */
export function postponeOpenEmptyLabel(
  currentStartsAtMs: number | null | undefined
): string {
  const label =
    currentStartsAtMs != null &&
    Number.isFinite(currentStartsAtMs) &&
    currentStartsAtMs > 0
      ? eventClockLabel(currentStartsAtMs)
      : '';
  return label ? `Keep ${label}` : 'Keep current';
}

/** Empty end cell — extending requires a later end. */
export function postponeCloseEmptyLabel(voice: ExtendVoice = 'entry'): string {
  return voice === 'access' ? 'Choose a later end' : 'Choose a later close';
}

/** Start can move only while the original start is still ahead. */
export function postponeStartOpen(
  currentStartsAtMs: number | null | undefined,
  nowMs: number
): boolean {
  return (
    currentStartsAtMs != null &&
    Number.isFinite(currentStartsAtMs) &&
    currentStartsAtMs > nowMs
  );
}

/**
 * Changed doors open must stay ahead of now, strictly later than the
 * current open, and before the new close. Empty draft = keep current.
 */
export function postponeStartOk({
  canMoveStart,
  startsMs,
  endsMs,
  nowMs,
  currentStartsAtMs,
}: {
  canMoveStart: boolean;
  startsMs: number | undefined;
  endsMs: number | undefined;
  nowMs: number;
  currentStartsAtMs: number | null | undefined;
}): boolean {
  if (!canMoveStart || startsMs == null) return true;
  if (endsMs == null || startsMs <= nowMs || startsMs >= endsMs) return false;
  if (
    currentStartsAtMs != null &&
    Number.isFinite(currentStartsAtMs) &&
    startsMs <= currentStartsAtMs
  ) {
    return false;
  }
  return true;
}

/**
 * A ticket sale close on an earlier minute than doors close. Postpone leaves
 * it where it is unless the owner moves it too.
 */
export function postponeSaleCloseMovable(
  eventEndsAtMs: number | null | undefined,
  saleClosesAtMs: number | null | undefined,
  voice: ExtendVoice = 'entry'
): boolean {
  if (voice !== 'entry') return false;
  if (
    saleClosesAtMs == null ||
    !Number.isFinite(saleClosesAtMs) ||
    saleClosesAtMs <= 0
  ) {
    return false;
  }
  return !saleCloseMatchesEventEnd(saleClosesAtMs, eventEndsAtMs);
}

/** Sale closes cell. */
export function postponeSaleCloseLabel(
  saleClosesAtMs: number,
  moveSaleClose: boolean
): string {
  return moveSaleClose
    ? 'With doors close'
    : `Keep ${eventClockLabel(saleClosesAtMs)}`;
}

/** What the owner reads before they confirm a new end. `unit` is plural. */
export function postponeEntryLead(
  eventEndsAtMs: number | null | undefined,
  saleClosesAtMs: number | null | undefined,
  voice: ExtendVoice = 'entry',
  unit = 'passes',
  moveSaleClose = false
): string {
  const sold = `${unit.charAt(0).toUpperCase()}${unit.slice(1)} already sold stay valid`;
  const until = voice === 'access' ? 'the new end' : 'the new doors close';
  // A missing close is still capped by the door. Tickets store the event
  // end as that close; either way buying stops at the end being set.
  if (
    moveSaleClose ||
    saleClosesAtMs == null ||
    !Number.isFinite(saleClosesAtMs) ||
    saleClosesAtMs <= 0 ||
    saleCloseMatchesEventEnd(saleClosesAtMs, eventEndsAtMs)
  ) {
    return `The sale runs until ${until}. ${sold}.`;
  }
  return `${sold} until ${until}. The sale still ends ${eventClockLabel(saleClosesAtMs)}.`;
}

/**
 * Owner rain-day panel — pick a new entry / access end, then confirm.
 * `access` has no doors open; the end is the only clock.
 */
export function DropExtendEntryPanel({
  currentEndsAtMs,
  currentStartsAtMs = null,
  saleClosesAtMs = null,
  voice = 'entry',
  unit = 'passes',
  pending,
  onConfirm,
}: {
  currentEndsAtMs?: number | null;
  currentStartsAtMs?: number | null;
  /** Sale `end_time` in ms. Empty when the sale has no close. */
  saleClosesAtMs?: number | null;
  voice?: ExtendVoice;
  /** Plural, e.g. `coupons`. */
  unit?: string;
  pending: boolean;
  onConfirm: (input: {
    newExpiresAtMs: number;
    newStartsAtMs?: number;
    moveSaleClose?: boolean;
  }) => void;
}) {
  const [nowMs] = useState(() => Date.now());
  const floor = toDatetimeLocalValue(new Date(nowMs + 60_000));
  const currentLocal =
    currentEndsAtMs != null
      ? toDatetimeLocalValue(new Date(currentEndsAtMs))
      : '';
  const currentOpenLocal =
    currentStartsAtMs != null
      ? toDatetimeLocalValue(new Date(currentStartsAtMs))
      : '';
  const access = voice === 'access';
  const canMoveStart = !access && postponeStartOpen(currentStartsAtMs, nowMs);
  const [draft, setDraft] = useState('');
  const [startDraft, setStartDraft] = useState('');
  const [pickerOpen, setPickerOpen] = useState(false);
  const [startPickerOpen, setStartPickerOpen] = useState(false);
  const saleCloseMovable = postponeSaleCloseMovable(
    currentEndsAtMs,
    saleClosesAtMs,
    voice
  );
  const [moveSaleClose, setMoveSaleClose] = useState(false);
  const movesSaleClose = saleCloseMovable && moveSaleClose;

  const endsMs = draft ? localDateTimeToMs(draft) : undefined;
  const startsMs = startDraft ? localDateTimeToMs(startDraft) : undefined;
  const laterThanCurrent =
    currentEndsAtMs == null || (endsMs != null && endsMs > currentEndsAtMs);
  const startOk = postponeStartOk({
    canMoveStart,
    startsMs,
    endsMs,
    nowMs,
    currentStartsAtMs,
  });
  const canConfirm =
    endsMs != null && endsMs > nowMs && laterThanCurrent && startOk && !pending;
  const openMin = postponeOpenBound(currentOpenLocal, floor);
  const closeMin = postponeCloseBound(currentLocal, startDraft, floor);
  const nowLine = postponeNowLine(
    access ? null : currentStartsAtMs,
    currentEndsAtMs,
    voice
  );
  const endTitle = access ? 'Access ends' : 'Doors close';

  return (
    <div className={osActionDrawerConfirmClassName}>
      <p className={osActionDrawerConfirmBodyClassName}>
        {postponeEntryLead(
          currentEndsAtMs,
          saleClosesAtMs,
          voice,
          unit,
          movesSaleClose
        )}
      </p>
      {nowLine ? (
        <p className={osActionDrawerConfirmBodyClassName}>{nowLine}</p>
      ) : null}
      {canMoveStart ? (
        <div className={`drop-schedule-cell${startDraft ? ' has-value' : ''}`}>
          <button
            type="button"
            className="drop-schedule-cell-main"
            disabled={pending}
            onClick={() => setStartPickerOpen(true)}
          >
            <span className="drop-schedule-cell-label">Doors open</span>
            <span className="drop-schedule-cell-value">
              {startDraft
                ? postponeDraftLabel(startDraft)
                : postponeOpenEmptyLabel(currentStartsAtMs)}
            </span>
          </button>
        </div>
      ) : null}
      <div className={`drop-schedule-cell${draft ? ' has-value' : ''}`}>
        <button
          type="button"
          className="drop-schedule-cell-main"
          disabled={pending}
          onClick={() => setPickerOpen(true)}
        >
          <span className="drop-schedule-cell-label">
            {access ? 'Ends' : 'Doors close'}
          </span>
          <span className="drop-schedule-cell-value">
            {draft ? postponeDraftLabel(draft) : postponeCloseEmptyLabel(voice)}
          </span>
        </button>
      </div>
      {saleCloseMovable && saleClosesAtMs != null ? (
        <div
          className={`drop-schedule-cell${moveSaleClose ? ' has-value' : ''}`}
        >
          <button
            type="button"
            className="drop-schedule-cell-main"
            aria-pressed={moveSaleClose}
            disabled={pending}
            onClick={() => setMoveSaleClose((on) => !on)}
          >
            <span className="drop-schedule-cell-label">Sale closes</span>
            <span className="drop-schedule-cell-value">
              {postponeSaleCloseLabel(saleClosesAtMs, moveSaleClose)}
            </span>
          </button>
        </div>
      ) : null}
      <OsSheetActions layout="stack" tone="frosted-primary" borderless>
        <OsSheetAction
          type="button"
          variant="primary"
          ready={canConfirm}
          pending={pending}
          pendingLabel={access ? 'Extending…' : 'Postponing…'}
          disabled={!canConfirm}
          onClick={() => {
            if (endsMs == null) return;
            onConfirm({
              newExpiresAtMs: endsMs,
              ...(startsMs != null ? { newStartsAtMs: startsMs } : {}),
              ...(movesSaleClose ? { moveSaleClose: true } : {}),
            });
          }}
        >
          {access ? 'Extend' : 'Postpone'}
        </OsSheetAction>
      </OsSheetActions>
      {canMoveStart ? (
        <DropSaleWindowSheet
          open={startPickerOpen}
          field="eventStarts"
          value={startDraft}
          minValue={openMin}
          maxValue={draft || undefined}
          allowClear
          title="Doors open"
          minError="Must be later than the current open."
          maxError="Must be before doors close."
          zIndex={SHEET_Z.nestedConfirm}
          onClose={() => setStartPickerOpen(false)}
          onChange={(next) => {
            setStartDraft(next);
            setStartPickerOpen(false);
          }}
        />
      ) : null}
      <DropSaleWindowSheet
        open={pickerOpen}
        field={access ? 'access' : 'eventEnds'}
        value={draft}
        minValue={closeMin}
        allowClear={false}
        title={endTitle}
        minError={
          startDraft && startDraft === closeMin
            ? 'Must be later than doors open.'
            : access
              ? 'Must be later than the current end.'
              : 'Must be later than the current close.'
        }
        zIndex={SHEET_Z.nestedConfirm}
        onClose={() => setPickerOpen(false)}
        onChange={(next) => {
          setDraft(next);
          setPickerOpen(false);
        }}
      />
    </div>
  );
}
