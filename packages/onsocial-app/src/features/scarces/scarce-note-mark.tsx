'use client';

import { EmailFillIcon } from '@onsocial/ui';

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
        event.preventDefault();
        event.stopPropagation();
        onClick();
      }}
    >
      <EmailFillIcon className="scarce-note-mark-icon" aria-hidden />
    </button>
  );
}
