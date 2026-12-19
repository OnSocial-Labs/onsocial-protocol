'use client';

import { useId, type CSSProperties, type ReactNode, type Ref } from 'react';
import {
  GlassSheet,
  type GlassSheetDetent,
  type GlassSheetPresentation,
  type GlassSheetSizing,
} from './glass-sheet.js';
import {
  GestureSheetHeader,
  type GestureSheetSignal,
} from './gesture-sheet-header.js';
import { osHugSheetBodyClassName } from './os-choice-tokens.js';
import { cn } from './cn.js';

/** Shared gesture panel chrome (signal fallbacks + body opacity). */
export const osGestureSheetPanelClassName = 'os-gesture-sheet-panel';

/** Tall commerce / Support / Protocol cap — alias of former profile-support panel. */
export const osGestureSheetPanelTallClassName = 'os-gesture-sheet-panel--tall';

export const osGestureSheetBodyClassName = 'os-gesture-sheet-body';

export type OsGestureSheetSize = 'tall' | 'compact';

export interface OsGestureSheetProps {
  open: boolean;
  onClose: () => void;
  onClosed?: () => void;
  verb: string;
  personName?: string;
  /** Profile link on the header person. Omit when the name is not a destination. */
  personHref?: string;
  /** Accessible name override when the visible title is only the topic. */
  titleLabel?: string;
  handle?: string;
  subject?: string;
  signal: GestureSheetSignal;
  whisper?: ReactNode;
  closeAriaLabel: string;
  backdropLabel?: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Scroll container for nested infinite lists (`.glass-sheet-body`). */
  bodyRef?: Ref<HTMLDivElement | null>;
  moodId?: string;
  panelStyle?: CSSProperties;
  /** Extra panel classes (after shared gesture chrome). */
  panelClassName?: string;
  bodyClassName?: string;
  zIndex?: number;
  /** Adds `is-keyboard-open` for pinned-footer commerce sheets. */
  keyboardOpen?: boolean;
  /**
   * `tall` — Support / scarce / protocol max-height.
   * `compact` — short forms (Endorse compose).
   */
  size?: OsGestureSheetSize;
  sizing?: GlassSheetSizing;
  initialDetent?: GlassSheetDetent;
  peekRatio?: number;
  presentation?: GlassSheetPresentation;
  titleId?: string;
}

/**
 * Face / commerce gesture sheet — GlassSheet hug + GestureSheetHeader.
 * Pair with `os-gesture-sheet-header.css` (panel + header + body inset). Host
 * owns mood resolve and form bodies. Prefer `bodyClassName="profile-support-sheet-body"`
 * in app hosts for shared keyboard/footer overrides; inset comes from
 * `.os-gesture-sheet-body`.
 */
export function OsGestureSheet({
  open,
  onClose,
  onClosed,
  verb,
  personName,
  personHref,
  titleLabel,
  handle,
  subject,
  signal,
  whisper,
  closeAriaLabel,
  backdropLabel,
  children,
  footer,
  bodyRef,
  moodId,
  panelStyle,
  panelClassName,
  bodyClassName,
  zIndex = 56,
  keyboardOpen = false,
  size = 'tall',
  sizing = 'hug',
  initialDetent = 'full',
  peekRatio = 1,
  presentation,
  titleId: titleIdProp,
}: OsGestureSheetProps) {
  const generatedTitleId = useId();
  const titleId = titleIdProp ?? generatedTitleId;

  return (
    <GlassSheet
      open={open}
      onClose={onClose}
      onClosed={onClosed}
      tone="os"
      initialDetent={initialDetent}
      peekRatio={peekRatio}
      zIndex={zIndex}
      ariaLabelledBy={titleId}
      backdropLabel={backdropLabel ?? closeAriaLabel}
      sizing={sizing}
      {...(moodId ? { moodId } : {})}
      {...(presentation ? { presentation } : {})}
      {...(panelStyle ? { panelStyle } : {})}
      {...(footer !== undefined ? { footer } : {})}
      {...(bodyRef != null ? { bodyRef } : {})}
      panelClassName={cn(
        osGestureSheetPanelClassName,
        size === 'tall' && osGestureSheetPanelTallClassName,
        keyboardOpen && 'is-keyboard-open',
        panelClassName
      )}
      bodyClassName={cn(
        osHugSheetBodyClassName,
        osGestureSheetBodyClassName,
        bodyClassName
      )}
      header={
        <>
          <GestureSheetHeader
            titleId={titleId}
            verb={verb}
            {...(personName != null ? { personName } : {})}
            {...(personHref != null ? { personHref } : {})}
            {...(titleLabel != null ? { titleLabel } : {})}
            {...(handle != null ? { handle } : {})}
            {...(subject != null ? { subject } : {})}
            signal={signal}
            closeAriaLabel={closeAriaLabel}
            onClose={onClose}
            {...(whisper != null ? { whisper } : {})}
          />
        </>
      }
    >
      {children}
    </GlassSheet>
  );
}
