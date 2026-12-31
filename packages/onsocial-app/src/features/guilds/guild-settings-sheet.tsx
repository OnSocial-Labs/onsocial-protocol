'use client';

import { useCallback, useRef, useState } from 'react';
import {
  OsHugSheet,
  OsSurfaceRow,
  OsSurfaceRowList,
  useScrollLock,
} from '@onsocial/ui';
import { GuildCountBadge } from '@/features/guilds/guild-count-badge';
import {
  guildSettingsActions,
  type GuildSettingsActionId,
  type GuildSettingsViewer,
} from '@/features/guilds/guild-settings-actions';
import { SHEET_Z } from '@/lib/sheet-z';

interface GuildSettingsSheetProps {
  open: boolean;
  guildName?: string;
  viewer: GuildSettingsViewer | null;
  /** Active governance count, shown on the proposals row. */
  activeProposalCount?: number;
  /** People waiting to join. Shown on the requests row. */
  pendingRequestCount?: number;
  onClose: () => void;
  /** Replace this sheet with the next one. Skips the close slide. */
  onHandoff?: (id: GuildSettingsActionId) => void;
  onEditGuild: () => void;
  onOpenRooms: () => void;
  onOpenGroupStorage: () => void;
  onOpenProposals?: () => void;
  onOpenRequests?: () => void;
}

/**
 * Settings hub. Requests lead for reviewers, then proposals.
 * Rooms and storage stay with owners and admins. The hero gear opens this.
 * Stay mounted with `open={…}` so a handoff can fade this sheet out.
 */
export function GuildSettingsSheet({
  open,
  guildName,
  viewer,
  activeProposalCount = 0,
  pendingRequestCount = 0,
  onClose,
  onHandoff,
  onEditGuild,
  onOpenRooms,
  onOpenGroupStorage,
  onOpenProposals,
  onOpenRequests,
}: GuildSettingsSheetProps) {
  const [closing, setClosing] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  const [openEpoch, setOpenEpoch] = useState(0);
  const closeEpoch = useRef(0);
  const sheetOpen = open && !closing;
  useScrollLock(open || closing);
  const actions = guildSettingsActions(viewer);

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setOpenEpoch(openEpoch + 1);
      setClosing(false);
    }
  }

  const requestClose = useCallback(() => {
    if (closing) return;
    closeEpoch.current = openEpoch;
    setClosing(true);
  }, [closing, openEpoch]);

  const handleClosed = useCallback(() => {
    const started = closeEpoch.current;
    setClosing(false);
    if (started !== openEpoch) return;
    onClose();
  }, [onClose, openEpoch]);

  const select = useCallback(
    (id: GuildSettingsActionId) => {
      if (onHandoff) {
        onHandoff(id);
        return;
      }
      if (id === 'requests') onOpenRequests?.();
      if (id === 'proposals') onOpenProposals?.();
      if (id === 'edit') onEditGuild();
      if (id === 'rooms') onOpenRooms();
      if (id === 'storage') onOpenGroupStorage();
      requestClose();
    },
    [
      onEditGuild,
      onHandoff,
      onOpenGroupStorage,
      onOpenProposals,
      onOpenRequests,
      onOpenRooms,
      requestClose,
    ]
  );

  return (
    <OsHugSheet
      open={sheetOpen}
      onClose={requestClose}
      onClosed={handleClosed}
      label="Settings"
      copy={guildName?.trim() || 'Guild tools and configuration'}
      closeAriaLabel="Close"
      backdropLabel="Close guild settings"
      zIndex={SHEET_Z.facts}
      history={false}
      headerClassName="guild-settings-sheet-header"
      panelClassName="guild-settings-sheet-panel"
    >
      <OsSurfaceRowList
        className="guild-settings-sheet-list"
        aria-label="Guild settings"
      >
        {actions.map((action) => (
          <OsSurfaceRow
            key={action.id}
            label={action.label}
            description={action.description}
            leading={
              action.id === 'proposals' ? (
                <GuildCountBadge count={activeProposalCount} />
              ) : action.id === 'requests' ? (
                <GuildCountBadge
                  count={pendingRequestCount}
                  tone="solidarity"
                />
              ) : undefined
            }
            onClick={() => select(action.id)}
          />
        ))}
      </OsSurfaceRowList>
    </OsHugSheet>
  );
}
