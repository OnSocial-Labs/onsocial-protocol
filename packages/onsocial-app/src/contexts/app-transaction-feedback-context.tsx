'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { setReplyPostedAnnouncer } from '@/lib/reply-posted';
import type { TransactionFeedback } from '@/components/ui/transaction-feedback-toast';
import { TransactionFeedbackToast } from '@/components/ui/transaction-feedback-toast';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useNearTransactionFeedback } from '@/hooks/use-near-transaction-feedback';

type FeedbackActions = {
  trackTransaction: ReturnType<
    typeof useNearTransactionFeedback
  >['trackTransaction'];
  setTxResult: (result: TransactionFeedback | null) => void;
  clearTxResult: () => void;
};

const AppTransactionFeedbackContext = createContext<FeedbackActions | null>(
  null
);

function isRewardCredit(result: TransactionFeedback | null): boolean {
  return Boolean(result?.msg.includes(' SOCIAL'));
}

export function AppTransactionFeedbackProvider({
  children,
}: {
  children: ReactNode;
}) {
  const { accountId, sessionFeedback, clearSessionFeedback } = useAppWallet();
  const feedback = useNearTransactionFeedback(accountId);
  const heldReward = useRef<TransactionFeedback | null>(null);
  const resultRef = useRef(feedback.txResult);
  const setResultRef = useRef(feedback.setTxResult);
  const clearResultRef = useRef(feedback.clearTxResult);
  const trackRef = useRef(feedback.trackTransaction);
  useEffect(() => {
    resultRef.current = feedback.txResult;
    setResultRef.current = feedback.setTxResult;
    clearResultRef.current = feedback.clearTxResult;
    trackRef.current = feedback.trackTransaction;
  });
  const result = sessionFeedback ?? feedback.txResult;
  const [spoken, setSpoken] = useState('');

  useEffect(() => {
    setReplyPostedAnnouncer((message) => setSpoken(message));
    return () => setReplyPostedAnnouncer(null);
  }, []);

  const setTxResult = useCallback((next: TransactionFeedback | null) => {
    if (
      next &&
      isRewardCredit(next) &&
      resultRef.current &&
      !isRewardCredit(resultRef.current)
    ) {
      heldReward.current = next;
      return;
    }
    setResultRef.current(next);
  }, []);

  const clearTxResult = useCallback(() => {
    const held = heldReward.current;
    heldReward.current = null;
    if (held) {
      setResultRef.current(held);
      return;
    }
    clearResultRef.current();
  }, []);

  const trackTransaction = useCallback<FeedbackActions['trackTransaction']>(
    (input) => trackRef.current(input),
    []
  );

  const value = useMemo<FeedbackActions>(
    () => ({ trackTransaction, setTxResult, clearTxResult }),
    [clearTxResult, setTxResult, trackTransaction]
  );

  return (
    <AppTransactionFeedbackContext.Provider value={value}>
      {children}
      <span className="sr-only" aria-live="polite">
        {spoken}
      </span>
      <TransactionFeedbackToast
        result={result}
        onClose={sessionFeedback ? clearSessionFeedback : clearTxResult}
      />
    </AppTransactionFeedbackContext.Provider>
  );
}

export function useAppTransactionFeedback() {
  const context = useContext(AppTransactionFeedbackContext);
  if (!context) {
    throw new Error(
      'useAppTransactionFeedback must be used within AppTransactionFeedbackProvider'
    );
  }
  return context;
}

/** Skeleton / inert docks — toast is optional. */
export function useOptionalAppTransactionFeedback() {
  return useContext(AppTransactionFeedbackContext);
}
