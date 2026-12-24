'use client';

import { OsHugSheet, ProtocolMotionArrow } from '@onsocial/ui';
import { DiscoveryPartyStack } from '@/components/discovery/discovery-party-stack';
import {
  formatWritingShelfTimestamp,
  postTimestampIso,
} from '@/lib/post-display';
import { SHEET_Z } from '@/lib/sheet-z';

/** Personal note already carried on the holdings row. History stays one tap away. */
export function ScarceNoteSheet({
  open,
  title,
  memo,
  senderId = null,
  sentAtMs = null,
  onClose,
  onHistory,
  zIndex = SHEET_Z.overShell,
}: {
  open: boolean;
  title: string;
  memo: string;
  senderId?: string | null;
  sentAtMs?: number | null;
  onClose: () => void;
  onHistory: () => void;
  zIndex?: number;
}) {
  const heading = title.trim() || 'Scarce';
  const note = memo.trim();
  const sender = senderId?.trim() || null;
  const sentIso = sentAtMs ? postTimestampIso(sentAtMs) : undefined;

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
        {note ? (
          <>
            <p className="scarce-note-sheet-text">{note}</p>
            {sender || sentAtMs ? (
              <p className="scarce-note-sheet-meta">
                {sender ? (
                  <DiscoveryPartyStack
                    accountId={sender}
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
