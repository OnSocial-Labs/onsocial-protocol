'use client';

import type { ReactNode } from 'react';
import { cn, OsSheetAction, OsSheetActions } from '@onsocial/ui';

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
        onClick={onClick}
        disabled={disabled}
        active={active}
        aria-label={ariaLabel}
        aria-expanded={ariaExpanded}
        aria-controls={ariaControls}
      >
        {children}
      </OsSheetAction>
    </OsSheetActions>
  );
}
