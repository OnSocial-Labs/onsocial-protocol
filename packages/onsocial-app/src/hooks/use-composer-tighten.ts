'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useOptionalAppTransactionFeedback } from '@/contexts/app-transaction-feedback-context';
import {
  requestTightenDraft,
  writeDockShowTighten,
  writeDockTightenClearsOnEdit,
  type WriteDockTightenPhase,
} from '@/lib/os-write-dock-tighten';
import { txToastError } from '@/lib/transaction-toast-copy';

type TightenSeat = {
  phase: 'ready' | 'applied';
  original: string | null;
};

function seatKeyOf(resetKey: string | number | undefined): string {
  return String(resetKey ?? 'default');
}

/**
 * Shared Tighten / Revert for the write dock and full composer.
 * Parent owns the draft string; this owns phase + original buffer.
 * `resetKey` seats (e.g. thread beat index) keep their own revert buffer.
 */
export function useComposerTighten(input: {
  text: string;
  applyText: (next: string) => void;
  disabled?: boolean;
  viewerAccountId?: string | null;
  /** Seat id — draft key, or formKey:beat.id for thread composers. */
  resetKey?: string | number;
}) {
  const feedback = useOptionalAppTransactionFeedback();
  const setTxResult = feedback?.setTxResult;
  const seatsRef = useRef(new Map<string, TightenSeat>());
  const seatKeyRef = useRef(seatKeyOf(input.resetKey));
  const [phase, setPhase] = useState<WriteDockTightenPhase>('ready');
  const originalRef = useRef<string | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const textRef = useRef(input.text);
  textRef.current = input.text;
  const applyTextRef = useRef(input.applyText);
  applyTextRef.current = input.applyText;
  const disabled = Boolean(input.disabled);

  const writeSeat = useCallback(
    (key: string, next: TightenSeat) => {
      if (next.phase === 'ready' || next.original == null) {
        seatsRef.current.delete(key);
      } else {
        seatsRef.current.set(key, next);
      }
      if (key === seatKeyRef.current) {
        originalRef.current = next.original;
        setPhase(next.phase);
      }
    },
    []
  );

  useEffect(() => {
    const nextKey = seatKeyOf(input.resetKey);
    if (nextKey === seatKeyRef.current) return;
    abortRef.current?.abort();
    abortRef.current = null;
    seatKeyRef.current = nextKey;
    const seat = seatsRef.current.get(nextKey) ?? {
      phase: 'ready' as const,
      original: null,
    };
    originalRef.current = seat.original;
    setPhase(seat.phase);
  }, [input.resetKey]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const busy = phase === 'pending';
  const show =
    writeDockShowTighten(input.text, disabled) ||
    phase === 'pending' ||
    phase === 'applied';

  const onTextChange = useCallback(
    (previousText: string, nextText: string) => {
      if (
        writeDockTightenClearsOnEdit({
          phase,
          previousText,
          nextText,
        })
      ) {
        writeSeat(seatKeyRef.current, { phase: 'ready', original: null });
      }
    },
    [phase, writeSeat]
  );

  const onToggle = useCallback(() => {
    if (disabled || phase === 'pending') return;
    const key = seatKeyRef.current;
    if (phase === 'applied') {
      const original = originalRef.current;
      writeSeat(key, { phase: 'ready', original: null });
      if (original == null) return;
      applyTextRef.current(original);
      return;
    }
    const draft = textRef.current;
    if (!writeDockShowTighten(draft, disabled)) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setPhase('pending');
    void (async () => {
      const result = await requestTightenDraft(
        draft,
        controller.signal,
        input.viewerAccountId
      );
      if (controller.signal.aborted || (!result.ok && result.aborted)) return;
      // Seat may have changed while we waited — only land on the same seat.
      if (seatKeyRef.current !== key) return;
      if (!result.ok) {
        writeSeat(key, { phase: 'ready', original: null });
        setTxResult?.({
          type: 'error',
          msg: txToastError.writeDockTightenFailed,
        });
        return;
      }
      writeSeat(key, { phase: 'applied', original: draft });
      applyTextRef.current(result.text);
    })();
  }, [disabled, input.viewerAccountId, phase, setTxResult, writeSeat]);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    writeSeat(seatKeyRef.current, { phase: 'ready', original: null });
  }, [writeSeat]);

  /** New compose session — drop every beat's revert buffer. */
  const resetAll = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    seatsRef.current.clear();
    originalRef.current = null;
    setPhase('ready');
  }, []);

  return { phase, show, busy, onToggle, onTextChange, reset, resetAll };
}
