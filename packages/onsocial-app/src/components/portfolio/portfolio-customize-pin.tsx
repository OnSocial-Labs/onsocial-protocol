'use client';

import { useEffect, useMemo, useState } from 'react';
import {
  Divider,
  OsHugSheet,
  OsSheetAction,
  OsSheetActions,
  ProtocolMotionArrow,
  osSurfaceRowArrowClassName,
} from '@onsocial/ui';
import { CatalogThumbImage } from '@/components/ui/catalog-thumb-image';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import { nearExplorerTxHref } from '@/lib/app-config';
import {
  customizePinSeatVisible,
  customizePinSummary,
} from '@/lib/customize-pin-display';
import { emptyCopy } from '@/lib/empty-copy';
import { usePortfolioDockRevealAfterSheetClosed } from '@/hooks/use-portfolio-dock-reveal-after-sheet';
import { SHEET_Z } from '@/lib/sheet-z';

const FIND_AFTER = 6;

export type CustomizePinChoice = {
  id: string;
  title: string;
  source: 'released' | 'collected';
  byline: string | null;
  /** Extra find text, usually the creator account. */
  search?: string | null;
  mediaUrl?: string | null;
  /** Album tracks. Present only when there is more than one. */
  tracks?: readonly { title: string }[];
};

/**
 * One current pin on Customize, then a sheet to highlight a choice and Save once.
 * Clear is the empty row in that sheet, confirmed with the same Save.
 */
export function PortfolioCustomizePin({
  label,
  sheetTitle,
  noneLabel,
  findLabel,
  pinnedId,
  pinnedStart = null,
  savedMessage,
  failedMessage,
  choices,
  ready,
  pinEligible,
  disabled,
  applyFailed,
  onSave,
}: {
  label: string;
  sheetTitle: string;
  noneLabel: string;
  findLabel: string;
  pinnedId: string | null;
  /** Opening track, counting from 0. Null starts at the first track. */
  pinnedStart?: number | null;
  savedMessage: string;
  failedMessage: string;
  choices: readonly CustomizePinChoice[];
  ready: boolean;
  /** Null while the saved drop is still resolving. */
  pinEligible: boolean | null;
  disabled: boolean;
  applyFailed: () => boolean;
  onSave: (id: string | null, start?: number | null) => Promise<string | null>;
}) {
  const { setTxResult } = useAppTransactionFeedback();
  const [open, setOpen] = useState(false);
  const [draftId, setDraftId] = useState<string | null>(pinnedId);
  const [draftStart, setDraftStart] = useState(pinnedStart ?? 0);
  const [query, setQuery] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedId, setSavedId] = useState(pinnedId);
  const [savedStart, setSavedStart] = useState(pinnedStart ?? 0);

  useEffect(() => {
    setSavedId(pinnedId);
    setSavedStart(pinnedStart ?? 0);
  }, [pinnedId, pinnedStart]);

  const current = choices.find((entry) => entry.id === savedId) ?? null;
  const draft = choices.find((entry) => entry.id === draftId) ?? null;
  const leftoverClear = Boolean(savedId) && pinEligible === false;
  const summary = customizePinSummary({
    noneLabel,
    pinnedId: leftoverClear ? null : savedId,
    title: current?.title ?? null,
    eligible: leftoverClear ? false : pinEligible,
  });
  const trackCount = draft?.tracks?.length ?? 0;
  const start =
    trackCount > 1
      ? Math.min(Math.max(draftStart, 0), trackCount - 1)
      : draftId === savedId && !draft
        ? savedStart
        : 0;
  const visible = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return [...choices];
    return choices.filter((entry) => {
      if (draftId && entry.id === draftId) return true;
      if (entry.title.toLowerCase().includes(needle)) return true;
      return entry.search?.toLowerCase().includes(needle) ?? false;
    });
  }, [choices, draftId, query]);
  const released = visible.filter((entry) => entry.source === 'released');
  const collected = visible.filter((entry) => entry.source === 'collected');
  const showGroups =
    choices.some((entry) => entry.source === 'released') &&
    choices.some((entry) => entry.source === 'collected');
  const dirty =
    leftoverClear && draftId === null
      ? true
      : draftId !== savedId || (draftId !== null && start !== savedStart);
  const revealDockAfterSheet = usePortfolioDockRevealAfterSheetClosed();
  const typedSearch = query.trim().length > 0;

  if (
    !customizePinSeatVisible({
      pinnedId: savedId,
      choicesReady: ready,
      choiceCount: choices.length,
    })
  ) {
    return null;
  }

  function openSheet() {
    setDraftId(leftoverClear ? null : savedId);
    setDraftStart(leftoverClear ? 0 : savedStart);
    setQuery('');
    setOpen(true);
  }

  function pickAlbum(id: string) {
    if (id !== draftId) setDraftStart(0);
    setDraftId(id);
  }

  async function handleSave() {
    if (!dirty || saving) return;
    setSaving(true);
    try {
      const hash = await onSave(draftId, draftId && start > 0 ? start : null);
      if (hash === null) {
        if (applyFailed()) {
          setTxResult({ type: 'error', msg: failedMessage });
        }
        return;
      }
      setTxResult({
        type: 'success',
        msg: savedMessage,
        explorerHref: nearExplorerTxHref(hash),
      });
      setSavedId(draftId);
      setSavedStart(draftId && start > 0 ? start : 0);
      setOpen(false);
    } finally {
      setSaving(false);
    }
  }

  const showPin = Boolean(current) && !leftoverClear && !summary.pending;

  return (
    <>
      <Divider variant="section" className="customize-sheet-divider" />
      <div className="customize-sheet-section">
        <p className="customize-sheet-label">{label}</p>
        <button
          type="button"
          className="market-listing-row customize-pin-row customize-pin-summary group"
          disabled={disabled}
          onClick={openSheet}
        >
          {showPin ? <PinCover mediaUrl={current?.mediaUrl} /> : null}
          <span className="market-listing-copy">
            <span
              className={
                showPin ? 'market-listing-title' : 'customize-pin-none-label'
              }
            >
              {summary.label}
            </span>
            {showPin && current?.byline ? (
              <span className="customize-song-by">{current.byline}</span>
            ) : null}
            {showPin &&
            current &&
            savedStart > 0 &&
            current.tracks?.[savedStart] ? (
              <span className="customize-song-by">
                Starts with {current.tracks[savedStart].title}
              </span>
            ) : null}
          </span>
          <ProtocolMotionArrow className={osSurfaceRowArrowClassName} />
        </button>
      </div>
      <OsHugSheet
        open={open}
        onClose={() => {
          if (saving) return;
          setOpen(false);
        }}
        onClosed={revealDockAfterSheet}
        label={sheetTitle}
        zIndex={SHEET_Z.nested}
        panelClassName="os-sheet-cap-standard"
      >
        <div className="customize-pin-sheet">
          {choices.length > FIND_AFTER ? (
            <input
              className="customize-song-find"
              type="search"
              value={query}
              placeholder="Find"
              aria-label={findLabel}
              disabled={disabled || saving}
              onChange={(event) => setQuery(event.target.value)}
            />
          ) : null}
          <div className="customize-song-list">
            <button
              type="button"
              className={`customize-pin-none${draftId === null ? ' is-selected' : ''}`}
              disabled={disabled || saving}
              aria-pressed={draftId === null}
              onClick={() => {
                setDraftId(null);
                setDraftStart(0);
              }}
            >
              <span className="customize-pin-none-label">{noneLabel}</span>
            </button>
            {visible.length > 0 ? (
              <>
                <PinGroup
                  label="Released"
                  showLabel={showGroups && released.length > 0}
                  entries={released}
                  draftId={draftId}
                  draftStart={start}
                  disabled={disabled || saving}
                  onPick={pickAlbum}
                  onStart={setDraftStart}
                />
                <PinGroup
                  label="Collected"
                  showLabel={showGroups && collected.length > 0}
                  entries={collected}
                  draftId={draftId}
                  draftStart={start}
                  disabled={disabled || saving}
                  onPick={pickAlbum}
                  onStart={setDraftStart}
                />
              </>
            ) : typedSearch ? (
              <p className="customize-song-empty">{emptyCopy.noMatches}</p>
            ) : null}
          </div>
          <OsSheetActions layout="stack" tone="frosted-primary" borderless>
            <OsSheetAction
              type="button"
              variant="primary"
              ready={dirty && !saving}
              disabled={!dirty || saving || disabled}
              pending={saving}
              pendingLabel="Saving…"
              onClick={() => void handleSave()}
            >
              Save
            </OsSheetAction>
          </OsSheetActions>
        </div>
      </OsHugSheet>
    </>
  );
}

function PinCover({ mediaUrl }: { mediaUrl?: string | null }) {
  return (
    <span className="market-listing-thumb" aria-hidden>
      {mediaUrl ? (
        <CatalogThumbImage src={mediaUrl} />
      ) : (
        <span className="market-listing-thumb-fallback" />
      )}
    </span>
  );
}

function PinGroup({
  label,
  showLabel,
  entries,
  draftId,
  draftStart,
  disabled,
  onPick,
  onStart,
}: {
  label: string;
  showLabel: boolean;
  entries: readonly CustomizePinChoice[];
  draftId: string | null;
  draftStart: number;
  disabled: boolean;
  onPick: (id: string) => void;
  onStart: (index: number) => void;
}) {
  if (entries.length === 0) return null;
  return (
    <>
      {showLabel ? <p className="customize-song-group">{label}</p> : null}
      {entries.map((entry) => {
        const selected = entry.id === draftId;
        const tracks =
          selected && entry.tracks && entry.tracks.length > 1
            ? entry.tracks
            : null;
        return (
          <div className="customize-pin-album" key={entry.id}>
            <button
              type="button"
              className={`market-listing-row customize-pin-row${selected ? ' is-selected' : ''}`}
              disabled={disabled}
              aria-pressed={selected}
              onClick={() => onPick(entry.id)}
            >
              <PinCover mediaUrl={entry.mediaUrl} />
              <span className="market-listing-copy">
                <span className="market-listing-title">{entry.title}</span>
                {entry.byline ? (
                  <span className="customize-song-by">{entry.byline}</span>
                ) : null}
              </span>
            </button>
            {tracks ? (
              <div className="customize-pin-tracks">
                {tracks.map((track, index) => {
                  const trackSelected = index === draftStart;
                  return (
                    <button
                      key={`${entry.id}-${index}`}
                      type="button"
                      className={`customize-pin-track${trackSelected ? ' is-selected' : ''}`}
                      disabled={disabled}
                      aria-pressed={trackSelected}
                      onClick={() => onStart(index)}
                    >
                      <span className="customize-pin-track-index">
                        {index + 1}
                      </span>
                      <span className="customize-pin-track-title">
                        {track.title}
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>
        );
      })}
    </>
  );
}
