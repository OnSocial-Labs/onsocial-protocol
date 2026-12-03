'use client';

import { useLayoutEffect, type ReactNode, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import {
  useOverlayChromeRegister,
  useOverlayHeaderPortal,
} from '@/contexts/overlay-chrome-context';
import { useOverlayDismiss } from '@/contexts/overlay-dismiss-context';
import { SheetBackButton } from '@onsocial/ui';

export function OverlayPanelChrome({
  ariaTitle,
  title,
  hideTitle = false,
  toolbar,
  headerActions,
  scrollBodyRef,
}: {
  ariaTitle: string;
  title?: string;
  /** No visual header — page body is the title (About). */
  hideTitle?: boolean;
  toolbar?: ReactNode;
  /** Icon actions after the title — tools only (leave is leading ‹). */
  headerActions?: ReactNode;
  scrollBodyRef?: RefObject<HTMLDivElement | null>;
}) {
  const registerChrome = useOverlayChromeRegister();
  const headerPortal = useOverlayHeaderPortal();
  const close = useOverlayDismiss();
  const hasToolbar = Boolean(toolbar);

  useLayoutEffect(() => {
    registerChrome({
      ariaTitle,
      scrollBodyRef,
      hideHeader: hideTitle && !hasToolbar,
    });
  }, [ariaTitle, hasToolbar, hideTitle, registerChrome, scrollBodyRef]);

  if (!headerPortal) {
    return null;
  }

  const leaveControl = (
    <SheetBackButton onClick={close} ariaLabel="Back" />
  );

  const headerContent = toolbar ? (
    <>
      <h2 id="overlay-title" className="sr-only">
        {ariaTitle}
      </h2>
      {toolbar}
    </>
  ) : hideTitle ? (
    <h2 id="overlay-title" className="sr-only">
      {ariaTitle}
    </h2>
  ) : (
    <header className="glass-sheet-header">
      <div className="glass-sheet-header-copy">
        <div className="glass-sheet-header-title-row">
          {leaveControl}
          <h2 id="overlay-title" className="glass-sheet-header-title">
            {title ?? ariaTitle}
          </h2>
          {headerActions ? (
          <div className="standing-sheet-actions standing-sheet-actions--payout">
            {headerActions}
          </div>
          ) : null}
        </div>
      </div>
    </header>
  );

  return createPortal(headerContent, headerPortal);
}
