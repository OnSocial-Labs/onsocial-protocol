'use client';

import {
  writeDockCraftModeLabel,
  type WriteDockCraftMode,
} from '@/lib/os-write-dock-tighten';

interface ComposeCraftFanProps {
  id: string;
  /** Dock blooms into the draft; composer overlays left of Stars. */
  placement: 'dock' | 'composer';
  onPick: (mode: WriteDockCraftMode) => void;
}

/** Tighten stays next to Stars — composer mirrors dock order. */
export const COMPOSE_CRAFT_FAN_MODES: Record<
  ComposeCraftFanProps['placement'],
  readonly WriteDockCraftMode[]
> = {
  dock: ['tighten', 'sharpen', 'clarify'],
  composer: ['clarify', 'sharpen', 'tighten'],
};

/** Craft chips beside Stars — bloom without a plate; exclusive chrome hides the row. */
export function ComposeCraftFan({
  id,
  placement,
  onPick,
}: ComposeCraftFanProps) {
  return (
    <div
      id={id}
      className={`compose-craft-fan compose-craft-fan--${placement}`}
      role="menu"
      aria-label="Craft"
    >
      {COMPOSE_CRAFT_FAN_MODES[placement].map((mode) => (
        <button
          key={mode}
          type="button"
          role="menuitem"
          className="compose-craft-fan-item"
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => onPick(mode)}
        >
          {writeDockCraftModeLabel(mode)}
        </button>
      ))}
    </div>
  );
}
