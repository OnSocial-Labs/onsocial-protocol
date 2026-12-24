'use client';

import { useEffect, useState } from 'react';
import { OsHugSheet, ProtocolMotionArrow } from '@onsocial/ui';
import { DiscoveryPartyStack } from '@/components/discovery/discovery-party-stack';
import {
  peekScarcePersonalNote,
  prefetchScarcePersonalNote,
} from '@/features/scarces/scarce-note-ahead';
import type { ScarcePersonalNote } from '@/features/scarces/scarce-transfer-note';
import {
  formatWritingShelfTimestamp,
  postTimestampIso,
} from '@/lib/post-display';
import { SHEET_Z } from '@/lib/sheet-z';

/** Latest personal note on one held copy. History stays one tap away. */
export function ScarceNoteSheet({
  open,
  tokenId,
  title,
  onClose,
  onHistory,
  zIndex = SHEET_Z.overShell,
}: {
  open: boolean;
  tokenId: string;
  title: string;
  onClose: () => void;
  onHistory: () => void;
  zIndex?: number;
}) {
  const id = tokenId.trim();
  const heading = title.trim() || 'Scarce';
  const peeked = id ? peekScarcePersonalNote(id) : null;
  const [fetched, setFetched] = useState<{
    id: string;
    note: ScarcePersonalNote | null;
  } | null>(null);
  const note =
    peeked !== undefined
      ? peeked
      : fetched?.id === id
        ? fetched.note
        : undefined;

  useEffect(() => {
    if (!open || !id) return;
    if (peekScarcePersonalNote(id) !== undefined) return;
    let cancelled = false;
    void prefetchScarcePersonalNote(id).then((next) => {
      if (!cancelled) setFetched({ id, note: next });
    });
    return () => {
      cancelled = true;
    };
  }, [open, id]);

  const sentAtMs = note?.sentAtMs ?? null;
  const sentIso = sentAtMs ? postTimestampIso(sentAtMs) : undefined;
  const senderId = note?.senderId ?? null;

  return (
    <OsHugSheet
      open={open}
      onClose={onClose}
      label="Note"
      copy={heading}
      closeAriaLabel="Close note"
      backdropLabel="Close note"
      zIndex={zIndex}
      panelClassName="collection-activity-sheet-panel os-sheet-cap-standard"
      bodyClassName="collection-activity-sheet-body"
    >
      <div className="scarce-note-sheet">
        {note === undefined ? (
          <p className="scarce-note-sheet-status">Loading the note.</p>
        ) : note ? (
          <>
            <p className="scarce-note-sheet-text">{note.memo}</p>
            {senderId || sentAtMs ? (
              <p className="scarce-note-sheet-meta">
                {senderId ? (
                  <DiscoveryPartyStack
                    accountId={senderId}
                    lead={false}
                    handle={false}
                  />
                ) : null}
                {sentAtMs ? (
                  <time
                    className="scarce-note-sheet-when"
                    {...(sentIso ? { dateTime: sentIso } : {})}
                  >
                    {formatWritingShelfTimestamp(sentAtMs)}
                  </time>
                ) : null}
              </p>
            ) : null}
          </>
        ) : (
          <p className="scarce-note-sheet-status">This copy has no note.</p>
        )}
        <button
          type="button"
          className="guild-facts-link group scarce-note-sheet-history"
          onClick={onHistory}
        >
          <span className="guild-facts-link-label">History</span>
          <ProtocolMotionArrow className="guild-facts-link-arrow" />
        </button>
      </div>
    </OsHugSheet>
  );
}
