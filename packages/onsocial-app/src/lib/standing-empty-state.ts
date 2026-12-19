import { emptyCopy } from '@/lib/empty-copy';
import type { StanceDetailKind } from '@/lib/profile-social-standings';

export interface StandingPanelEmptyState {
  primary: string;
  secondary?: string;
  showClearSearch: boolean;
  showDiscover: boolean;
}

export function buildStandingEmptyState({
  kind,
  isSelf,
  displayName,
  query,
  showDiscoverLink,
}: {
  kind: StanceDetailKind;
  isSelf: boolean;
  displayName: string;
  query: string;
  showDiscoverLink: boolean;
}): StandingPanelEmptyState {
  const trimmedQuery = query.trim();

  if (trimmedQuery) {
    return {
      primary: emptyCopy.noMatches,
      showClearSearch: false,
      showDiscover: showDiscoverLink,
    };
  }

  if (kind === 'mutual') {
    return {
      primary: 'No solidarity yet.',
      showClearSearch: false,
      showDiscover: showDiscoverLink,
    };
  }

  if (kind === 'incoming') {
    return {
      primary: isSelf
        ? 'No one stands with you yet.'
        : `No one stands with ${displayName} yet.`,
      showClearSearch: false,
      showDiscover: showDiscoverLink,
    };
  }

  return {
    primary: isSelf
      ? 'You do not stand with anyone yet.'
      : `${displayName} does not stand with anyone yet.`,
    showClearSearch: false,
    showDiscover: showDiscoverLink,
  };
}
