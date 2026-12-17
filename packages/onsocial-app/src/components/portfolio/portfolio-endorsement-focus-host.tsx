'use client';

import { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { EndorsementFocusSheet } from '@/components/panels/endorsement-focus-sheet';
import {
  clearPortfolioEndorsementFocus,
} from '@/lib/endorsement-focus';
import type { EndorsementPanelItem } from '@/lib/endorsements-panel-data';
import { emptyCopyWhenOffline } from '@/lib/empty-copy';
import type { ResolvedMood } from '@/lib/moods/types';
import { parsePortfolioEndorsementFocus } from '@/lib/overlay-routes';
import { SHEET_Z } from '@/lib/sheet-z';

interface PortfolioEndorsementFocusHostProps {
  accountId: string;
  mood?: ResolvedMood | null;
}

async function fetchEndorsementFocus(
  accountId: string,
  focus: { id: string | null; issuer: string | null; topic: string | null }
): Promise<EndorsementPanelItem | null> {
  const params = new URLSearchParams({ accountId });
  if (focus.id) params.set('endorsement', focus.id);
  if (focus.issuer) params.set('issuer', focus.issuer);
  if (focus.topic) params.set('topic', focus.topic);
  const response = await fetch(`/api/profile/endorsements?${params}`, {
    cache: 'no-store',
  });
  const body = (await response.json().catch(() => null)) as {
    item?: EndorsementPanelItem | null;
    error?: string;
  } | null;
  if (!response.ok) {
    throw new Error(body?.error ?? 'Could not load endorsement.');
  }
  return body?.item ?? null;
}

function focusLoadErrorMessage(): string {
  return emptyCopyWhenOffline('That endorsement is gone.');
}

function PortfolioEndorsementFocusHostInner({
  accountId,
  mood = null,
}: PortfolioEndorsementFocusHostProps) {
  const searchParams = useSearchParams();
  const [open, setOpen] = useState(false);
  const [item, setItem] = useState<EndorsementPanelItem | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const requestId = useRef(0);
  const openRef = useRef(false);
  const focusKey = searchParams.toString();

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => {
    const focus = parsePortfolioEndorsementFocus(new URLSearchParams(focusKey));
    if (!focus) {
      openRef.current = false;
      queueMicrotask(() => {
        setOpen(false);
        setItem(null);
        setLoading(false);
        setLoadError(null);
      });
      return;
    }

    // Open the shell on the same turn as the deep link — fill when ready.
    // Mark open before the fetch: a fast stub can resolve before the
    // open-state effect commits, and that used to drop the vouch.
    const id = ++requestId.current;
    let cancelled = false;
    openRef.current = true;
    setOpen(true);
    setLoading(true);
    setLoadError(null);
    setItem(null);

    void (async () => {
      try {
        const next = await fetchEndorsementFocus(accountId, focus);
        if (cancelled || id !== requestId.current) return;
        if (!openRef.current && id === requestId.current) {
          // Closed while fetching — do not reopen.
          return;
        }
        if (!next) {
          setItem(null);
          setLoadError(focusLoadErrorMessage());
          setLoading(false);
          return;
        }
        setItem(next);
        setLoadError(null);
        setLoading(false);
      } catch {
        if (cancelled || id !== requestId.current) return;
        if (!openRef.current) return;
        setItem(null);
        setLoadError(focusLoadErrorMessage());
        setLoading(false);
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [accountId, focusKey]);

  const handleOpenChange = useCallback(
    (next: boolean) => {
      openRef.current = next;
      setOpen(next);
      if (next) return;
      setItem(null);
      setLoading(false);
      setLoadError(null);
      clearPortfolioEndorsementFocus(accountId);
    },
    [accountId]
  );

  const handleSuccess = useCallback(() => {
    const focus = parsePortfolioEndorsementFocus(searchParams);
    if (!focus) return;
    const id = ++requestId.current;
    void fetchEndorsementFocus(accountId, focus).then((next) => {
      if (id !== requestId.current) return;
      if (next) {
        setItem(next);
        setLoadError(null);
        setLoading(false);
        return;
      }
      // Remove settled — clear stale focus, do not keep the deleted vouch.
      setItem(null);
      setOpen(false);
      setLoading(false);
      setLoadError(null);
      clearPortfolioEndorsementFocus(accountId);
    });
  }, [accountId, searchParams]);

  return (
    <EndorsementFocusSheet
      open={open}
      item={item}
      loading={loading}
      loadError={loadError}
      pageAccountId={accountId}
      mood={mood}
      zIndex={SHEET_Z.gesture}
      onOpenChange={handleOpenChange}
      onSuccess={handleSuccess}
    />
  );
}

/** Face host — `/@alice?endorsement=` opens the vouch sheet. Skip on DAO faces. */
export function PortfolioEndorsementFocusHost(
  props: PortfolioEndorsementFocusHostProps
) {
  return (
    <Suspense fallback={null}>
      <PortfolioEndorsementFocusHostInner {...props} />
    </Suspense>
  );
}
