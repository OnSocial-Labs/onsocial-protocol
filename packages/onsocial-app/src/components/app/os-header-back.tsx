'use client';

import { ChevronLeftIcon, OsIconAction } from '@onsocial/ui';
import { useOsDockBack } from '@/components/providers/os-face-leave-provider';
import { closeTopDrawer } from '@/lib/drawer-back';
import { resolveOsLeave } from '@/lib/os-leave';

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
  const popOrParent = useOsDockBack(fallbackHref);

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
        popOrParent();
      }}
    >
      <ChevronLeftIcon className="glass-sheet-close-icon" aria-hidden />
    </OsIconAction>
  );
}
