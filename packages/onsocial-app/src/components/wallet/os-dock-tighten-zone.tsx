'use client';

import { useEffect, useId, useRef } from 'react';
import { StarsAFillIcon, StarsAIcon } from '@onsocial/ui';
import { ComposeCraftFan } from '@/components/os/compose-craft-fan';
import { useLongPress } from '@/hooks/use-long-press';
import {
  writeDockTightenAriaLabel,
  type WriteDockCraftMode,
  type WriteDockTightenPhase,
} from '@/lib/os-write-dock-tighten';

interface OsDockTightenZoneProps {
  phase: WriteDockTightenPhase;
  pendingMode?: WriteDockCraftMode | null;
  fanOpen: boolean;
  setFanOpen: (open: boolean) => void;
  onToggle: () => void;
  onCraft: (mode: WriteDockCraftMode) => void;
}

/** Under-avatar Stars A — tap opens Tighten / Sharpen; applied tap reverts. */
export function OsDockTightenZone({
  phase,
  pendingMode = null,
  fanOpen,
  setFanOpen,
  onToggle,
  onCraft,
}: OsDockTightenZoneProps) {
  const pending = phase === 'pending';
  const applied = phase === 'applied' || pending;
  const fanId = useId();
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (pending || phase === 'applied') setFanOpen(false);
  }, [pending, phase, setFanOpen]);

  useEffect(() => {
    if (!fanOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      const root = rootRef.current;
      const target = event.target;
      if (root && target instanceof Node && root.contains(target)) return;
      setFanOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => document.removeEventListener('pointerdown', onPointerDown);
  }, [fanOpen]);

  const openFan = () => {
    if (pending || phase === 'applied') return;
    setFanOpen(true);
  };

  const longPress = useLongPress({
    onClick: () => {
      if (pending) return;
      if (phase === 'applied') {
        onToggle();
        return;
      }
      if (fanOpen) {
        setFanOpen(false);
        return;
      }
      openFan();
    },
    onLongPress: openFan,
  });

  const pick = (mode: WriteDockCraftMode) => {
    setFanOpen(false);
    onCraft(mode);
  };

  return (
    <div
      ref={rootRef}
      className={`portfolio-summon-tighten-wrap${fanOpen ? ' is-fan-open' : ''}`}
    >
      {fanOpen ? (
        <ComposeCraftFan id={fanId} placement="dock" onPick={pick} />
      ) : null}
      <button
        type="button"
        className={`portfolio-summon-tighten portfolio-summon-tighten--stacked${
          pending ? ' is-pending' : ''
        }${applied ? ' is-applied' : ''}`}
        aria-label={writeDockTightenAriaLabel(phase, pendingMode)}
        aria-busy={pending || undefined}
        aria-expanded={fanOpen || undefined}
        aria-haspopup={phase === 'ready' ? 'menu' : undefined}
        aria-controls={fanOpen ? fanId : undefined}
        disabled={pending}
        onPointerDown={(event) => {
          // Keep the compose field focused so mobile keys stay up.
          event.preventDefault();
          longPress.onPointerDown(event);
        }}
        onPointerMove={longPress.onPointerMove}
        onPointerUp={longPress.onPointerUp}
        onPointerCancel={longPress.onPointerCancel}
        onClick={longPress.onClick}
        onContextMenu={longPress.onContextMenu}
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
    </div>
  );
}
