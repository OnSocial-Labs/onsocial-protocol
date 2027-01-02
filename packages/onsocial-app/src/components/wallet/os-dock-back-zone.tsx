'use client';

import { ChevronLeftIcon } from '@onsocial/ui';
import { useOsDockBack } from '@/components/providers/os-face-leave-provider';
import { closeTopDrawer } from '@/lib/drawer-back';
import { resolveOsLeave } from '@/lib/os-leave';

interface OsDockBackZoneProps {
  fallbackHref: string;
  ariaLabel?: string;
  onBack?: () => void;
  /** Leading dock segment vs compact stack under avatar while composing. */
  variant?: 'segment' | 'stacked';
}

/** Leading summon segment — unified dock Back (in-tab pop via `onBack`, else cold parent). */
export function OsDockBackZone({
  fallbackHref,
  ariaLabel = 'Back',
  onBack,
  variant = 'segment',
}: OsDockBackZoneProps) {
  const popOrParent = useOsDockBack(fallbackHref);

  return (
    <button
      type="button"
      className={`portfolio-summon-back${
        variant === 'stacked' ? ' portfolio-summon-back--stacked' : ''
      }`}
      aria-label={ariaLabel}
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
      <ChevronLeftIcon className="portfolio-summon-back-icon" aria-hidden />
    </button>
  );
}
