'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

/** Same arm window as marketplace delist — second tap confirms. */
export const STEP_BACK_ARM_MS = 4_000;

/**
 * Two-step step-back for standing controls. Stand stays one tap; unstand arms first.
 */
export function useStepBackArm(standingActive: boolean) {
  const [armedStepBack, setArmedStepBack] = useState(false);
  const timerRef = useRef<number | null>(null);

  const clearStepBackArm = useCallback(() => {
    if (timerRef.current != null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setArmedStepBack(false);
  }, []);

  const armStepBack = useCallback(() => {
    clearStepBackArm();
    setArmedStepBack(true);
    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      setArmedStepBack(false);
    }, STEP_BACK_ARM_MS);
  }, [clearStepBackArm]);

  useEffect(() => {
    if (!standingActive) clearStepBackArm();
  }, [standingActive, clearStepBackArm]);

  useEffect(() => () => clearStepBackArm(), [clearStepBackArm]);

  return { armedStepBack, armStepBack, clearStepBackArm };
}

export function standingStepBackAriaLabel(
  subjectLabel: string,
  viewerStanding: boolean,
  armedStepBack: boolean
): string {
  if (!viewerStanding) return `Stand with ${subjectLabel}`;
  if (armedStepBack) return `Confirm step back from ${subjectLabel}`;
  return `Step back from ${subjectLabel}`;
}