'use client';

import { useRouter } from 'next/navigation';
import { MultiplyIcon, OsIconAction } from '@onsocial/ui';
import { OS_INDEX_LEAVE_HREF } from '@/lib/os-leave';
import { navigateAppHref } from '@/lib/profile-place-open';

/** Opt-in header drawer dismiss (×). Overlay / place leave uses leading ‹ (`SheetBackButton` / `OsHeaderBack`) or `dockBack`. */
interface ContextualBackProps {
  fallbackHref?: string;
}

export function ContextualBack({ fallbackHref = OS_INDEX_LEAVE_HREF }: ContextualBackProps) {
  const router = useRouter();

  return (
    <OsIconAction
      ariaLabel="Close"
      onClick={() => {
        navigateAppHref(router, fallbackHref);
      }}
    >
      <MultiplyIcon className="glass-sheet-close-icon" aria-hidden />
    </OsIconAction>
  );
}
