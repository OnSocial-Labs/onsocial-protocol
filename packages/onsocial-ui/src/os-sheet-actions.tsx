'use client';

import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from './cn.js';

export const osSheetActionsClassName = 'os-sheet-actions';

/** Expand a lone action to full row width (e.g. stack footers). */
export const osSheetActionExpandedClassName = 'os-sheet-action--expanded';

/** Keep row flex slots while hiding an action (save pending / success). */
export const osSheetActionInertSlotClassName = 'os-sheet-action--inert-slot';

/** Frosted fills without pill borders — preview bars, profile editor footers. */
export const osSheetActionsBorderlessClassName = 'os-sheet-actions--borderless';

export type OsSheetActionsLayout = 'stack' | 'row' | 'row-compact';

/**
 * Frosted glass pill material for sheet footers.
 * `frosted` is an alias of `frosted-primary` (same look as preview bar).
 */
export type OsSheetActionsTone = 'default' | 'frosted' | 'frosted-primary';

/**
 * `md` is `--os-sheet-action-height` (2.875rem) sheet footer default;
 * `sm` is the 1.65rem compact pill for inline rows (Buy / Join / Start).
 */
export type OsSheetActionsSize = 'md' | 'sm';

export interface OsSheetActionsProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode;
  layout?: OsSheetActionsLayout;
  tone?: OsSheetActionsTone;
  size?: OsSheetActionsSize;
  /** Frosted fills without pill borders (pairs with `frosted-primary`). */
  borderless?: boolean;
}

export function OsSheetActions({
  children,
  className,
  layout = 'stack',
  tone = 'default',
  size = 'md',
  borderless = false,
  ...props
}: OsSheetActionsProps) {
  return (
    <div
      className={cn(
        osSheetActionsClassName,
        layout === 'stack' && 'os-sheet-actions--stack',
        layout === 'row' && 'os-sheet-actions--row',
        layout === 'row-compact' && 'os-sheet-actions--row-compact',
        (tone === 'frosted' || tone === 'frosted-primary') &&
          'os-sheet-actions--frosted-primary',
        size === 'sm' && 'os-sheet-actions--sm',
        borderless && osSheetActionsBorderlessClassName,
        className
      )}
      {...props}
    >
      {children}
    </div>
  );
}
