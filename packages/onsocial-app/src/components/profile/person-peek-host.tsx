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
import { usePathname } from 'next/navigation';
import {
  PersonPeekSheet,
  type PersonPeekTarget,
} from '@/components/profile/person-peek-sheet';
import {
  peekPostAuthorBio,
  peekPostAuthorIndustry,
  peekPostAuthorKind,
  prefetchPostAuthorProfiles,
} from '@/hooks/use-post-author-profiles';
import { useLongPress } from '@/hooks/use-long-press';
import {
  peekPublicProfileFace,
  type PublicProfileFaceSeed,
} from '@/lib/public-profile-face-seed';

function faceSeedCoversPeek(seed: PublicProfileFaceSeed | undefined): boolean {
  if (!seed) return false;
  return Boolean(
    seed.aboutKnown ||
      seed.linksKnown ||
      seed.countsKnown ||
      seed.bio ||
      seed.industry
  );
}

export type PersonPeekOpenOptions = {
  /** Map recenter (or equivalent) instead of routing to Network. */
  onOpenNetwork?: (target: PersonPeekTarget) => void;
};

type PersonPeekSession = {
  target: PersonPeekTarget;
  path: string;
  onOpenNetwork?: (target: PersonPeekTarget) => void;
};

type PersonPeekActions = {
  openPersonPeek: (
    target: PersonPeekTarget,
    options?: PersonPeekOpenOptions
  ) => void;
  closePersonPeek: () => void;
};

const PersonPeekActionsContext = createContext<PersonPeekActions | null>(null);

const NOOP_ACTIONS: PersonPeekActions = {
  openPersonPeek: () => {},
  closePersonPeek: () => {},
};

/** Stable open/close — rows subscribe here so peek state does not re-render lists. */
export function usePersonPeek(): PersonPeekActions {
  return useContext(PersonPeekActionsContext) ?? NOOP_ACTIONS;
}

/**
 * Tap vs long-press for a person hit target. Long-press opens the shared peek;
 * tap runs `onTap` (navigate / recenter).
 */
export function usePersonPeekPress(
  target: PersonPeekTarget | null | undefined,
  onTap: (event: {
    preventDefault: () => void;
    stopPropagation?: () => void;
  }) => void,
  options?: PersonPeekOpenOptions
) {
  const { openPersonPeek } = usePersonPeek();
  const optionsRef = useRef(options);
  const targetRef = useRef(target);

  useEffect(() => {
    optionsRef.current = options;
    targetRef.current = target;
  }, [options, target]);

  return useLongPress({
    onClick: onTap,
    onLongPress: () => {
      const next = targetRef.current;
      if (!next) return;
      const accountId = next.accountId?.trim();
      if (!accountId) return;
      if (!faceSeedCoversPeek(peekPublicProfileFace(accountId))) {
        void prefetchPostAuthorProfiles([accountId]);
      }
      openPersonPeek(next, optionsRef.current);
    },
  });
}

/**
 * One peek sheet for the app. Mount under wallet + portal hosts.
 */
export function PersonPeekHost({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [session, setSession] = useState<PersonPeekSession | null>(null);

  const closePersonPeek = useCallback(() => {
    setSession(null);
  }, []);

  const openPersonPeek = useCallback(
    (next: PersonPeekTarget, options?: PersonPeekOpenOptions) => {
      const accountId = next.accountId?.trim();
      if (!accountId) return;
      const faceSeed = peekPublicProfileFace(accountId);
      setSession({
        target: {
          ...next,
          accountId,
          name: next.name ?? (faceSeed?.displayName || null),
          avatarUrl: next.avatarUrl ?? faceSeed?.avatarUrl ?? null,
          isDao: next.isDao ?? (faceSeed?.isDao ? true : undefined),
          kind:
            next.kind ?? faceSeed?.kind ?? peekPostAuthorKind(accountId) ?? null,
          bio: next.bio ?? faceSeed?.bio ?? peekPostAuthorBio(accountId) ?? null,
          industry:
            next.industry ??
            faceSeed?.industry ??
            peekPostAuthorIndustry(accountId) ??
            null,
        },
        path: pathname,
        onOpenNetwork: options?.onOpenNetwork,
      });
    },
    [pathname]
  );

  const onClosed = useCallback(() => {
    setSession(null);
  }, []);

  const actions = useMemo(
    () => ({ openPersonPeek, closePersonPeek }),
    [openPersonPeek, closePersonPeek]
  );

  // Visit / map recenter change the place under the glance — close without an effect.
  const sheetOpen = session != null && session.path === pathname;

  return (
    <PersonPeekActionsContext.Provider value={actions}>
      {children}
      <PersonPeekSheet
        open={sheetOpen}
        onClose={closePersonPeek}
        onClosed={onClosed}
        target={session?.target ?? null}
        onOpenNetwork={session?.onOpenNetwork}
      />
    </PersonPeekActionsContext.Provider>
  );
}
