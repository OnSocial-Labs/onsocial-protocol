'use client';

import { StarsAFillIcon, StarsAIcon } from '@onsocial/ui';
import {
  writeDockTightenAriaLabel,
  type WriteDockTightenPhase,
} from '@/lib/os-write-dock-tighten';

interface OsDockTightenZoneProps {
  phase: WriteDockTightenPhase;
  onToggle: () => void;
}

/** Under-avatar Stars A — Tighten / Revert while composing. */
export function OsDockTightenZone({
  phase,
  onToggle,
}: OsDockTightenZoneProps) {
  const pending = phase === 'pending';
  const applied = phase === 'applied' || pending;
  return (
    <button
      type="button"
      className={`portfolio-summon-tighten portfolio-summon-tighten--stacked${
        pending ? ' is-pending' : ''
      }${applied ? ' is-applied' : ''}`}
      aria-label={writeDockTightenAriaLabel(phase)}
      aria-busy={pending || undefined}
      disabled={pending}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => {
        if (pending) return;
        onToggle();
      }}
    >
      {applied ? (
        <StarsAFillIcon
          className="portfolio-summon-tighten-icon"
          aria-hidden
        />
      ) : (
        <StarsAIcon className="portfolio-summon-tighten-icon" aria-hidden />
      )}
    </button>
  );
}
