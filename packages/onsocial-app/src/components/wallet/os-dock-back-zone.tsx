'use client';

import { useRouter } from 'next/navigation';
import { ChevronLeftIcon } from '@onsocial/ui';
import { closeTopDrawer } from '@/lib/drawer-back';
import { resolveOsLeave } from '@/lib/os-leave';
import { navigateAppHref } from '@/lib/profile-place-open';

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
  const router = useRouter();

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
        navigateAppHref(router, leave.href);
      }}
    >
      <ChevronLeftIcon className="portfolio-summon-back-icon" aria-hidden />
    </button>
  );
}
