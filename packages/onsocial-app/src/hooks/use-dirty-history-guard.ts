'use client';

import { useEffect, useRef } from 'react';
import {
  ensureBackStackDummy,
  noteGlassSheetHistoryLeave,
  registerBackLayer,
} from '@onsocial/ui';

/** Mark a create-page leave so the dummy Back seat is stripped in place. */
export function noteCreatePageLeave(): void {
  noteGlassSheetHistoryLeave();
}

/**
 * Browser Back on a dirty create page asks the same discard question as
 * header Back. A sheet on top still closes first.
 */
export function useDirtyHistoryGuard(
  active: boolean,
  onLeaveAttempt: () => void
): void {
  const onLeaveAttemptRef = useRef(onLeaveAttempt);

  useEffect(() => {
    onLeaveAttemptRef.current = onLeaveAttempt;
  }, [onLeaveAttempt]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!active) return;

    return registerBackLayer(() => {
      onLeaveAttemptRef.current();
      ensureBackStackDummy();
    });
  }, [active]);
}
