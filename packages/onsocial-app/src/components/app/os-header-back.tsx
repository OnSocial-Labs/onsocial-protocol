'use client';

import { useRouter } from 'next/navigation';
import { ChevronLeftIcon, OsIconAction } from '@onsocial/ui';
import { closeTopDrawer } from '@/lib/drawer-back';
import { resolveOsLeave } from '@/lib/os-leave';
import { navigateAppHref } from '@/lib/profile-place-open';

interface OsHeaderBackProps {
  fallbackHref: string;
  ariaLabel?: string;
  onBack?: () => void;
  /** Leaving mid-write (e.g. publishing) would drop the work in flight. */
  disabled?: boolean;
}

/**
 * Compact-chrome leave — chevron in the header on composer-first screens
 * (Post, Messages thread) so the write dock stays avatar + field only.
 */
export function OsHeaderBack({
  fallbackHref,
  ariaLabel = 'Back',
  onBack,
  disabled = false,
}: OsHeaderBackProps) {
  const router = useRouter();

  return (
    <OsIconAction
      ariaLabel={ariaLabel}
      disabled={disabled}
      onClick={() => {
        if (closeTopDrawer()) return;
        const leave = resolveOsLeave({ onBack, fallbackHref });
        if (leave.kind === 'callback') {
          onBack?.();
          return;
        }
        navigateAppHref(router, leave.href);
      }}
    >
      <ChevronLeftIcon className="glass-sheet-close-icon" aria-hidden />
    </OsIconAction>
  );
}
