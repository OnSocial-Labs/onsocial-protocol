'use client';

import { EmailFillIcon } from '@onsocial/ui';
import { rememberCollectiblesManageFocus } from '@/features/collectibles/collectibles-manage-focus';

/** Envelope on a held copy whose latest transfer carried a personal note. */
export function ScarceNoteMark({
  label,
  onClick,
}: {
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="scarce-note-mark"
      aria-label={label}
      onClick={(event) => {
        event.stopPropagation();
        rememberCollectiblesManageFocus(event.currentTarget);
        onClick();
      }}
    >
      <EmailFillIcon className="scarce-note-mark-icon" aria-hidden />
    </button>
  );
}
