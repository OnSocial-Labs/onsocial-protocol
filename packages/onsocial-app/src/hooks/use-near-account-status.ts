'use client';

import { useEffect, useRef, useState } from 'react';
import {
  isNearAccountInputReady,
  normalizeNearAccountId,
} from '@/lib/app-near-account';

export type NearAccountStatus =
  | 'idle'
  | 'invalid'
  | 'checking'
  | 'found'
  | 'missing';

type Phase =
  | { kind: 'checking'; id: string }
  | { kind: 'settled'; id: string; status: 'found' | 'missing' | 'invalid' };

const SETTLE_MS = 420;

/** Same-origin server probe — reliable from browser transfer forms. */
export async function probeNearAccountExists(
  accountId: string
): Promise<boolean> {
  const response = await fetch(
    `/api/account-exists?accountId=${encodeURIComponent(accountId)}`,
    { headers: { accept: 'application/json' } }
  );
  if (!response.ok) {
    throw new Error(`account-exists probe failed (${response.status})`);
  }
  const data = (await response.json()) as {
    exists?: unknown;
    uncertain?: unknown;
  };
  if (data.uncertain === true) {
    throw new Error('Could not verify account');
  }
  return data.exists === true;
}

/**
 * Debounced on-chain account probe.
 * Stays `idle` while typing; only settles after a pause so the field lip
 * does not flash mid-keystroke or flicker on confirm.
 */
export function useNearAccountStatus(accountId: string): NearAccountStatus {
  const [phase, setPhase] = useState<Phase | null>(null);
  const trimmed = accountId.trim();
  const normalized = normalizeNearAccountId(trimmed);
  const ready = isNearAccountInputReady(trimmed);

  useEffect(() => {
    if (!trimmed) return;

    let cancelled = false;
    const timer = window.setTimeout(() => {
      if (cancelled) return;

      if (!ready) {
        setPhase({ kind: 'settled', id: normalized, status: 'invalid' });
        return;
      }

      setPhase({ kind: 'checking', id: normalized });
      void probeNearAccountExists(normalized)
        .then((exists) => {
          if (cancelled) return;
          setPhase({
            kind: 'settled',
            id: normalized,
            status: exists ? 'found' : 'missing',
          });
        })
        .catch(() => {
          if (!cancelled) setPhase(null);
        });
    }, SETTLE_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [normalized, ready, trimmed]);

  if (!trimmed) return 'idle';

  if (
    phase &&
    phase.id === normalized &&
    phase.kind === 'settled' &&
    ((!ready && phase.status === 'invalid') ||
      (ready && (phase.status === 'found' || phase.status === 'missing')))
  ) {
    return phase.status;
  }

  if (phase?.kind === 'checking' && phase.id === normalized && ready) {
    return 'checking';
  }

  // Typing / debounce window — no lip yet.
  return 'idle';
}

function statusFromPhase(
  phase: Phase | undefined,
  trimmed: string,
  normalized: string,
  ready: boolean
): NearAccountStatus {
  if (!trimmed) return 'idle';
  if (
    phase &&
    phase.id === normalized &&
    phase.kind === 'settled' &&
    ((!ready && phase.status === 'invalid') ||
      (ready && (phase.status === 'found' || phase.status === 'missing')))
  ) {
    return phase.status;
  }
  if (phase?.kind === 'checking' && phase.id === normalized && ready) {
    return 'checking';
  }
  return 'idle';
}

/**
 * One debounced probe per row. Status lives with the caller so a submit
 * in that render already sees a settled lip.
 */
export function useNearAccountStatusMap(accountIds: readonly string[]): {
  statuses: NearAccountStatus[];
  failed: boolean[];
  retry: () => void;
} {
  const key = accountIds.map((id) => id.trim()).join('\n');
  const [phases, setPhases] = useState<Record<string, Phase>>({});
  const [failedIds, setFailedIds] = useState<Record<string, true>>({});
  const [retryTick, setRetryTick] = useState(0);
  const probesRef = useRef(new Map<string, () => void>());
  const settledRef = useRef(new Set<string>());

  useEffect(() => {
    const wanted = new Set(
      key.length > 0 ? key.split('\n').filter(Boolean) : []
    );
    for (const [id, cancel] of probesRef.current) {
      if (wanted.has(id)) continue;
      cancel();
      probesRef.current.delete(id);
    }
    for (const trimmed of wanted) {
      if (probesRef.current.has(trimmed) || settledRef.current.has(trimmed)) {
        continue;
      }
      const normalized = normalizeNearAccountId(trimmed);
      const ready = isNearAccountInputReady(trimmed);
      let cancelled = false;
      const timer = window.setTimeout(() => {
        if (cancelled) return;
        if (!ready) {
          settledRef.current.add(trimmed);
          setPhases((prev) => ({
            ...prev,
            [trimmed]: { kind: 'settled', id: normalized, status: 'invalid' },
          }));
          return;
        }
        setPhases((prev) => {
          const existing = prev[trimmed];
          if (
            existing?.kind === 'settled' &&
            existing.id === normalized &&
            (existing.status === 'found' || existing.status === 'missing')
          ) {
            return prev;
          }
          return {
            ...prev,
            [trimmed]: { kind: 'checking', id: normalized },
          };
        });
        void probeNearAccountExists(normalized)
          .then((exists) => {
            if (cancelled) return;
            settledRef.current.add(trimmed);
            setFailedIds((prev) => {
              if (!(trimmed in prev)) return prev;
              const next = { ...prev };
              delete next[trimmed];
              return next;
            });
            setPhases((prev) => ({
              ...prev,
              [trimmed]: {
                kind: 'settled',
                id: normalized,
                status: exists ? 'found' : 'missing',
              },
            }));
          })
          .catch(() => {
            if (cancelled) return;
            probesRef.current.delete(trimmed);
            setFailedIds((prev) =>
              prev[trimmed] ? prev : { ...prev, [trimmed]: true }
            );
            setPhases((prev) => {
              if (!(trimmed in prev)) return prev;
              const next = { ...prev };
              delete next[trimmed];
              return next;
            });
          });
      }, SETTLE_MS);
      probesRef.current.set(trimmed, () => {
        cancelled = true;
        window.clearTimeout(timer);
      });
    }
  }, [key, retryTick]);

  const retry = () => {
    setFailedIds({});
    setRetryTick((tick) => tick + 1);
  };

  useEffect(() => {
    const probes = probesRef.current;
    return () => {
      for (const cancel of probes.values()) cancel();
      probes.clear();
    };
  }, []);

  return {
    statuses: accountIds.map((accountId) => {
      const trimmed = accountId.trim();
      return statusFromPhase(
        phases[trimmed],
        trimmed,
        normalizeNearAccountId(trimmed),
        isNearAccountInputReady(trimmed)
      );
    }),
    failed: accountIds.map((accountId) => Boolean(failedIds[accountId.trim()])),
    retry,
  };
}

/**
 * Lip tint only after a complete id settles.
 * Green = on-chain account found; amber = invalid or not found; idle while typing.
 */
export function nearAccountStatusClass(
  status: NearAccountStatus
): string | undefined {
  if (status === 'found') return 'is-available';
  if (status === 'invalid' || status === 'missing') return 'is-warn';
  return undefined;
}
