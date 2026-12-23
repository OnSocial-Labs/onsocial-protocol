'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  type ReactNode,
  type RefObject,
} from 'react';
import { ChevronDownIcon, useOsReveal } from '@onsocial/ui';
import './create-disclosure.css';

/** Closed is 0. Open height is the measured section — shared create fold. */
function useCreateReveal(open: boolean) {
  const { hostRef, clipRef, innerRef, measure } = useOsReveal<HTMLDivElement>();
  const measureClosed = useCallback(() => {
    measure({ closedPx: 0 });
  }, [measure]);

  useLayoutEffect(() => {
    measureClosed();
  }, [measureClosed, open]);

  useEffect(() => {
    const inner = innerRef.current;
    if (!inner || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => measureClosed());
    observer.observe(inner);
    return () => observer.disconnect();
  }, [innerRef, measureClosed]);

  return {
    hostRef,
    clipRef: clipRef as RefObject<HTMLDivElement | null>,
    innerRef: innerRef as RefObject<HTMLDivElement | null>,
  };
}

/** Chevron disclosure — same motion language as New drop Description / More. */
export function CreateDisclosure({
  open,
  label,
  controlsId,
  disabled,
  className,
  onClick,
}: {
  open: boolean;
  label: string;
  controlsId: string;
  disabled?: boolean;
  className?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className={`create-disclosure${open ? ' is-open' : ''}${
        className ? ` ${className}` : ''
      }`}
      disabled={disabled}
      aria-expanded={open}
      aria-controls={controlsId}
      onClick={onClick}
    >
      <span>{label}</span>
      <ChevronDownIcon className="create-disclosure-chevron" aria-hidden />
    </button>
  );
}

/** Measured fold body for a create disclosure — refs stay local (react-hooks/refs). */
export function CreateRevealPanel({
  open,
  id,
  children,
  className,
  onOpened,
}: {
  open: boolean;
  id: string;
  children: ReactNode;
  className?: string;
  /** After a user open finishes growing — focus here so the keyboard does not jolt the fold. */
  onOpened?: () => void;
}) {
  const { hostRef, clipRef, innerRef } = useCreateReveal(open);
  const onOpenedRef = useRef(onOpened);
  const wasOpenRef = useRef(open);

  useLayoutEffect(() => {
    onOpenedRef.current = onOpened;
  });

  useEffect(() => {
    const opening = open && !wasOpenRef.current;
    wasOpenRef.current = open;
    const clip = clipRef.current;
    if (!opening || !clip || !onOpenedRef.current) return;
    const moving = getComputedStyle(clip)
      .transitionDuration.split(',')
      .some((duration) => parseFloat(duration) > 0);
    if (!moving) {
      onOpenedRef.current?.();
      return;
    }
    const settle = (event: TransitionEvent) => {
      if (event.target !== clip) return;
      disarm();
      if (event.type === 'transitionend') onOpenedRef.current?.();
    };
    const disarm = () => {
      clip.removeEventListener('transitionend', settle);
      clip.removeEventListener('transitioncancel', settle);
    };
    clip.addEventListener('transitionend', settle);
    clip.addEventListener('transitioncancel', settle);
    return disarm;
  }, [open, clipRef]);

  return (
    <div
      ref={hostRef}
      className={`create-reveal os-reveal${open ? ' is-open' : ''}${
        className ? ` ${className}` : ''
      }`}
    >
      <div ref={clipRef} id={id} className="os-reveal-clip">
        <div
          ref={innerRef}
          className="os-reveal-inner create-reveal-body"
          inert={open ? undefined : true}
          aria-hidden={open ? undefined : true}
        >
          {children}
        </div>
      </div>
    </div>
  );
}
