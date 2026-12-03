'use client';

import type { ReactNode } from 'react';
import { SheetBackButton, SheetCloseButton } from '@onsocial/ui';

interface SheetChromeHeaderProps {
  /** Leading content — subject block, search field, or copy. Omit for toolbar-only chrome. */
  children?: ReactNode;
  /** Trailing actions rendered before a trailing close. */
  actions?: ReactNode;
  onClose?: () => void;
  closeAriaLabel?: string;
  /**
   * Leave glyph: `back` = leading ‹ (overlay / place); `close` = trailing ×
   * (drawer / hug / gesture). Default `close`.
   */
  dismiss?: 'back' | 'close';
  /** Content under the main row (chip rails, tabs, filters). */
  toolbar?: ReactNode;
  className?: string;
  /** Overrides the main row recipe (default `.standing-sheet-subject-row`). */
  rowClassName?: string;
  actionsClassName?: string;
  /** `undefined` = `.standing-sheet-toolbar-row`; `null` = no wrapper. */
  toolbarClassName?: string | null;
  /**
   * `compact` — one nav-band row (screen chrome).
   * `title` — eyebrow / amount / sub. The row grows; close and back sit
   * on the amount line. Single-line drawers stay `compact`.
   */
  variant?: 'compact' | 'title';
}

/**
 * One chrome recipe for sheet headers — leading content, trailing actions,
 * leave control, optional toolbar. Always ships `standing-sheet-header--compact`
 * so icon hits match screen chrome. `variant="title"` drops the fixed row
 * height for stacked payout titles. Plain title sheets still use `SheetHeader`
 * from @onsocial/ui.
 */
export function SheetChromeHeader({
  children,
  actions,
  onClose,
  closeAriaLabel = 'Close',
  dismiss = 'close',
  toolbar,
  className,
  rowClassName,
  actionsClassName,
  toolbarClassName,
  variant = 'compact',
}: SheetChromeHeaderProps) {
  const leaveBack = Boolean(onClose) && dismiss === 'back';
  const leaveClose = Boolean(onClose) && dismiss === 'close';
  const showRow =
    Boolean(children) || Boolean(actions) || leaveBack || leaveClose;

  return (
    <header
      className={`standing-sheet-header standing-sheet-header--compact${
        variant === 'title' ? ' standing-sheet-header--title' : ''
      }${className ? ` ${className}` : ''}`}
    >
      {showRow ? (
        <div className={rowClassName ?? 'standing-sheet-subject-row'}>
          {leaveBack && onClose ? (
            <SheetBackButton onClick={onClose} ariaLabel={closeAriaLabel} />
          ) : null}
          {children}
          {actions || leaveClose ? (
            <div
              className={`standing-sheet-actions${
                actionsClassName ? ` ${actionsClassName}` : ''
              }`}
            >
              {actions}
              {leaveClose && onClose ? (
                <SheetCloseButton
                  onClick={onClose}
                  ariaLabel={closeAriaLabel}
                />
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
      {toolbar != null ? (
        toolbarClassName === null ? (
          toolbar
        ) : (
          <div className={toolbarClassName ?? 'standing-sheet-toolbar-row'}>
            {toolbar}
          </div>
        )
      ) : null}
    </header>
  );
}
