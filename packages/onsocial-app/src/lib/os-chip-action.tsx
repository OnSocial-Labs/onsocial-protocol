'use client';

import type { ReactNode } from 'react';
import {
  cn,
  OsSheetAction,
  OsSheetActions,
  osSheetActionInertSlotClassName,
} from '@onsocial/ui';

export const osChipActionClassName = 'os-chip-action';

/**
 * Quiet additive / settings chip (+ room, Enable all, disclosure).
 * Same `OsSheetAction` primitive — `ghost` intent, `sm` placement.
 * Prefer this over hand-rolled `guild-secondary-button` chips.
 * List reorder uses `OsOrderControls`, not this chip.
 * Pagination “Show more” stays on `OsLoadMore`.
 */
export function OsChipAction({
  onClick,
  className,
  disabled,
  active,
  pending,
  pendingLabel,
  inertSlot,
  'aria-label': ariaLabel,
  'aria-expanded': ariaExpanded,
  'aria-controls': ariaControls,
  children,
}: {
  onClick?: () => void;
  className?: string;
  disabled?: boolean;
  /** Selected wash for a disclosure chip that is currently open. */
  active?: boolean;
  /** Dots replace the label; the chip keeps its width. */
  pending?: boolean;
  pendingLabel?: string;
  /** Keeps the chip's width in the row while there is nothing to do. */
  inertSlot?: boolean;
  'aria-label'?: string;
  'aria-expanded'?: boolean;
  'aria-controls'?: string;
  children: ReactNode;
}) {
  return (
    <OsSheetActions
      className={cn(osChipActionClassName, className)}
      layout="row-compact"
      size="sm"
      borderless
    >
      <OsSheetAction
        type="button"
        variant="ghost"
        className={inertSlot ? osSheetActionInertSlotClassName : undefined}
        onClick={onClick}
        disabled={disabled || inertSlot}
        active={active}
        pending={pending}
        pendingLabel={pendingLabel}
        tabIndex={inertSlot ? -1 : undefined}
        aria-hidden={inertSlot || undefined}
        aria-label={ariaLabel}
        aria-expanded={ariaExpanded}
        aria-controls={ariaControls}
      >
        {children}
      </OsSheetAction>
    </OsSheetActions>
  );
}
