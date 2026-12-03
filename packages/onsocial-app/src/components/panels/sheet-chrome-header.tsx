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
}

/**
 * One chrome recipe for sheet headers — leading content, trailing actions,
 * leave control, optional toolbar. Always ships `standing-sheet-header--compact`
 * so drawers match screen chrome. Title-centric sheets use `SheetHeader` from
 * @onsocial/ui instead.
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
}: SheetChromeHeaderProps) {
  const leaveBack = Boolean(onClose) && dismiss === 'back';
  const leaveClose = Boolean(onClose) && dismiss === 'close';
  const showRow =
    Boolean(children) || Boolean(actions) || leaveBack || leaveClose;

  return (
    <header
      className={`standing-sheet-header standing-sheet-header--compact${
        className ? ` ${className}` : ''
      }`}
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
