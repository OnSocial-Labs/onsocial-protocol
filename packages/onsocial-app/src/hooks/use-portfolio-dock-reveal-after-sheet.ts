'use client';

import { useCallback } from 'react';
import { useRequestDockReveal } from '@/contexts/dock-chrome-context';
import { schedulePortfolioDockRevealIfClear } from '@/lib/portfolio-dock-reveal';

export function usePortfolioDockRevealAfterSheetClosed() {
  const requestDockReveal = useRequestDockReveal();
  return useCallback(() => {
    schedulePortfolioDockRevealIfClear(requestDockReveal);
  }, [requestDockReveal]);
}