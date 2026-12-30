'use client';

import { useEffect, useRef } from 'react';
import { registerBackLayer } from '@onsocial/ui';

/**
 * While a feed reply bar is open, Back closes that reply and stays on the page.
 * Opening a post takes this dummy over, same as a sheet dummy.
 */
export function useReplyDockHistory(active: boolean, onBack: () => void): void {
  const onBackRef = useRef(onBack);

  useEffect(() => {
    onBackRef.current = onBack;
  }, [onBack]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (!active) return;
    return registerBackLayer(() => {
      onBackRef.current();
    });
  }, [active]);
}
