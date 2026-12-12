'use client';

import { useState } from 'react';
import { InfoDrawer, OsIconAction, QuestionMarkCircleIcon } from '@onsocial/ui';
import { SHEET_Z } from '@/lib/sheet-z';

export const DM_PRIVATE_INFO_TITLE = 'Private messages';

export const DM_PRIVATE_INFO_SUMMARY =
  'Messages stay encrypted on this device. Register this device before you can read or send.';

export const DM_PRIVATE_INFO_DETAIL =
  'A backup is a passkey or a 12-word list. It covers messages sent after you set it up. A new device restores that backup, or takes a short QR transfer from a device that already has the history.';

export function MessagesPrivateInfoDrawer({
  open,
  onClose,
}: {
  open: boolean;
  onClose: () => void;
}) {
  return (
    <InfoDrawer
      open={open}
      onClose={onClose}
      title={DM_PRIVATE_INFO_TITLE}
      summary={DM_PRIVATE_INFO_SUMMARY}
      detail={DM_PRIVATE_INFO_DETAIL}
      zIndex={SHEET_Z.nested}
    />
  );
}

export function MessagesPrivateInfoTrigger() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <OsIconAction
        className="messages-private-info"
        ariaLabel="About private messages"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen(true)}
      >
        <QuestionMarkCircleIcon
          className="glass-sheet-icon-action-glyph"
          aria-hidden
        />
      </OsIconAction>
      <MessagesPrivateInfoDrawer open={open} onClose={() => setOpen(false)} />
    </>
  );
}
