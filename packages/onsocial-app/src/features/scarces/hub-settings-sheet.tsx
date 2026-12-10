'use client';

import { useCallback, useState } from 'react';
import {
  OsHugSheet,
  OsSurfaceRow,
  OsSurfaceRowList,
  osFloatingPanelCountClassName,
  useScrollLock,
} from '@onsocial/ui';
import type { HubManageSheetId } from '@/features/scarces/hub-manage-sheets';
import { formatProfileCount } from '@/lib/profile-social-standings';
import { SHEET_Z } from '@/lib/sheet-z';

interface HubSettingsSheetProps {
  open: boolean;
  hubName?: string;
  /** Owner-only: look / access / transfer. */
  showOwnerTools: boolean;
  showPublishRequests: boolean;
  publishRequestCount?: number;
  onClose: () => void;
  onOpenSheet: (sheet: HubManageSheetId) => void;
  /** Replace this sheet with the next one. Skips the close slide. */
  onHandoff?: (sheet: HubManageSheetId) => void;
}

/**
 * Settings hub for hub owners / staff — look / access /
 * publish requests / transfer. Roster edits live on Creators (+).
 */
export function HubSettingsSheet({
  open,
  hubName,
  showOwnerTools,
  showPublishRequests,
  publishRequestCount = 0,
  onClose,
  onOpenSheet,
  onHandoff,
}: HubSettingsSheetProps) {
  const [closing, setClosing] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  const sheetOpen = open && !closing;
  useScrollLock(open || closing);

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setClosing(false);
  }

  const requestClose = useCallback(() => {
    if (closing) return;
    setClosing(true);
  }, [closing]);

  const handleClosed = useCallback(() => {
    setClosing(false);
    onClose();
  }, [onClose]);

  const openSheet = (sheet: HubManageSheetId) => {
    if (onHandoff) {
      onHandoff(sheet);
      return;
    }
    onOpenSheet(sheet);
    requestClose();
  };

  return (
    <OsHugSheet
      open={sheetOpen}
      onClose={requestClose}
      onClosed={handleClosed}
      label="Settings"
      copy={hubName?.trim() || 'Hub tools and configuration'}
      closeAriaLabel="Close"
      backdropLabel="Close hub settings"
      zIndex={SHEET_Z.facts}
      headerClassName="guild-settings-sheet-header"
      panelClassName="guild-settings-sheet-panel"
    >
      <OsSurfaceRowList
        className="guild-settings-sheet-list"
        aria-label="Hub settings"
      >
        {showOwnerTools ? (
          <OsSurfaceRow
            label="Edit hub"
            description="Logo, banner, name, and categories"
            onClick={() => openSheet('look')}
          />
        ) : null}

        {showOwnerTools ? (
          <OsSurfaceRow
            label="Access & sales"
            description="Commission and who can create drops"
            onClick={() => openSheet('access')}
          />
        ) : null}

        {showPublishRequests ? (
          <OsSurfaceRow
            label="Publish requests"
            description="Approve creators waiting to publish"
            onClick={() => openSheet('publish-requests')}
            {...(publishRequestCount > 0
              ? {
                  trailing: (
                    <span
                      className={`${osFloatingPanelCountClassName} os-floating-panel-count--solidarity`}
                      aria-hidden
                    >
                      {formatProfileCount(publishRequestCount)}
                    </span>
                  ),
                }
              : {})}
          />
        ) : null}

        {showOwnerTools ? (
          <OsSurfaceRow
            label="Transfer hub"
            description="Hand ownership to another account"
            onClick={() => openSheet('transfer')}
          />
        ) : null}
      </OsSurfaceRowList>
    </OsHugSheet>
  );
}
