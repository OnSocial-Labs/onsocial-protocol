'use client';

import { useCallback } from 'react';
import { useAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import {
  composeFailureFeedback,
  type ComposeAction,
} from '@/lib/compose-failure';

/** Toasts a compose write that threw before the chain answered. */
export function useComposeFailure() {
  const { setTxResult } = useAppTransactionFeedback();
  return useCallback(
    (cause: unknown, action: ComposeAction) => {
      const feedback = composeFailureFeedback(cause, action);
      if (feedback) setTxResult(feedback);
    },
    [setTxResult]
  );
}
