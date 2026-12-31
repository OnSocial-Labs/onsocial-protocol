'use client';

import {
  createContext,
  createElement,
  useContext,
  useEffect,
  useLayoutEffect,
  useState,
  type PropsWithChildren,
} from 'react';
import {
  fetchDaoMembershipsClient,
  peekDaoMembershipsClient,
} from '@/lib/fetch-dao-roles-client';
import { peekPublicProfileFace } from '@/lib/public-profile-face-seed';
import {
  EMPTY_PROTOCOL_DAO_MEMBERSHIPS,
  type ProtocolDaoMemberships,
} from '@/lib/protocol-dao-memberships';

function peekKnownMemberships(
  accountId: string
): ProtocolDaoMemberships | undefined {
  return (
    peekDaoMembershipsClient(accountId) ??
    peekPublicProfileFace(accountId)?.memberships ??
    undefined
  );
}

const useClientLayoutEffect =
  typeof window === 'undefined' ? useEffect : useLayoutEffect;

function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  );
}

const FeedDaoMembershipsContext = createContext<Record<
  string,
  ProtocolDaoMemberships
> | null>(null);

/** Page-level dao-role batch. Keys are lowercase account ids. */
export function FeedDaoMembershipsProvider({
  memberships,
  children,
}: PropsWithChildren<{
  memberships: Record<string, ProtocolDaoMemberships> | null;
}>) {
  return createElement(
    FeedDaoMembershipsContext.Provider,
    { value: memberships },
    children
  );
}

/**
 * Soft-fill protocol Governance / Treasury membership for person faces & lists.
 * A page seed is the first paint. Otherwise it joins the page batch in
 * flight, and only then asks per account.
 */
export function useProtocolDaoMemberships(
  accountId: string,
  enabled: boolean
): ProtocolDaoMemberships | null {
  const normalized = accountId.trim().toLowerCase();
  const pageSeed = useContext(FeedDaoMembershipsContext);
  const seeded =
    pageSeed && Object.prototype.hasOwnProperty.call(pageSeed, normalized)
      ? pageSeed[normalized]
      : undefined;
  const [memberships, setMemberships] = useState<ProtocolDaoMemberships | null>(
    seeded ?? null
  );
  const [resolvedKey, setResolvedKey] = useState<string | null>(
    seeded !== undefined ? normalized : null
  );

  useClientLayoutEffect(() => {
    if (seeded !== undefined) return;
    if (!enabled || !normalized) return;
    const cached = peekKnownMemberships(accountId);
    if (!cached) return;
    setMemberships(cached);
    setResolvedKey(normalized);
  }, [accountId, enabled, normalized, seeded]);

  useEffect(() => {
    if (seeded !== undefined) return;
    if (!enabled || !normalized) {
      return;
    }

    let cancelled = false;
    const controller = new AbortController();

    void (async () => {
      try {
        const data = await fetchDaoMembershipsClient(
          accountId,
          controller.signal
        );
        if (cancelled) return;
        setMemberships(data);
        setResolvedKey(normalized);
      } catch (error) {
        // Abort = unmount / account change — keep unresolved so we retry.
        if (cancelled || isAbortError(error)) return;
        setMemberships(EMPTY_PROTOCOL_DAO_MEMBERSHIPS);
        setResolvedKey(normalized);
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [accountId, enabled, normalized, seeded]);

  if (seeded !== undefined) return seeded;
  if (!enabled || !normalized || resolvedKey !== normalized) {
    return null;
  }
  return memberships;
}
