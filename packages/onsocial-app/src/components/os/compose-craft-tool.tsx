'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { StarsAFillIcon, StarsAIcon } from '@onsocial/ui';
import { ComposeCraftFan } from '@/components/os/compose-craft-fan';
import { useLongPress } from '@/hooks/use-long-press';
import {
  writeDockTightenAriaLabel,
  type WriteDockCraftMode,
  type WriteDockTightenPhase,
} from '@/lib/os-write-dock-tighten';

interface ComposeCraftToolProps {
  phase: WriteDockTightenPhase;
  pendingMode?: WriteDockCraftMode | null;
  busy?: boolean;
  disabled?: boolean;
  onToggle: () => void;
  onCraft: (mode: WriteDockCraftMode) => void;
  /** Parent mutes Post / Publish while the craft plate is open. */
  onFanOpenChange?: (open: boolean) => void;
}

/** Full-composer Stars A — tap opens Tighten / Sharpen; applied tap reverts. */
export function ComposeCraftTool({
  phase,
  pendingMode = null,
  busy = false,
  disabled = false,
  onToggle,
  onCraft,
  onFanOpenChange,
}: ComposeCraftToolProps) {
  const pending = phase === 'pending' || busy;
  const applied = phase === 'applied' || pending;
  const fanId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const [fanOpen, setFanOpen] = useState(false);

  useEffect(() => {
    if (pending || phase === 'applied' || disabled) setFanOpen(false);
  }, [disabled, pending, phase]);

  useEffect(() => {
    onFanOpenChange?.(fanOpen);
    return () => onFanOpenChange?.(false);
  }, [fanOpen, onFanOpenChange]);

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
    if (disabled || pending || phase === 'applied') return;
    setFanOpen(true);
  };

  const longPress = useLongPress({
    onClick: () => {
      if (disabled || pending) return;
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
      className={`guild-composer-craft-wrap${fanOpen ? ' is-fan-open' : ''}`}
    >
      {fanOpen ? (
        <ComposeCraftFan id={fanId} placement="composer" onPick={pick} />
      ) : null}
      <button
        type="button"
        className={`guild-composer-tool guild-composer-tool--tighten${
          applied ? ' is-active is-applied' : ''
        }${pending ? ' is-pending' : ''}`}
        disabled={disabled || pending}
        title={writeDockTightenAriaLabel(phase, pendingMode)}
        aria-label={writeDockTightenAriaLabel(phase, pendingMode)}
        aria-busy={pending || undefined}
        aria-pressed={phase === 'applied'}
        aria-expanded={fanOpen || undefined}
        aria-haspopup={phase === 'ready' ? 'menu' : undefined}
        aria-controls={fanOpen ? fanId : undefined}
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
          <StarsAFillIcon className="guild-composer-tool-icon" />
        ) : (
          <StarsAIcon className="guild-composer-tool-icon" />
        )}
      </button>
    </div>
  );
}
