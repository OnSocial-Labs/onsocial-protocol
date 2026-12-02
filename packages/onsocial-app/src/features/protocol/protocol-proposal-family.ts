/**
 * Proposal family lens for DAO feeds — coarse buckets over status chips.
 * Badges (Mood / Boost / …) stay specific; family groups them for filtering.
 */

import {
  PROTOCOL_FAMILY_PARAM,
  PROTOCOL_PROPOSAL_PARAM,
  PROTOCOL_SEARCH_PARAM,
  PROTOCOL_STATUS_PARAM,
  daoPath,
  daoPortfolioPath,
  parseProtocolFeedStatus,
  parseProtocolSearchQuery,
} from '@/lib/app-routes';
import { replaceBrowserUrl } from '@/lib/sync-browser-url-query';

export type ProtocolProposalFamily =
  | 'all'
  | 'face'
  | 'boost'
  | 'support'
  | 'treasury'
  | 'membership'
  | 'config';

export const PROTOCOL_FEED_FAMILY_OPTIONS: Array<{
  id: ProtocolProposalFamily;
  label: string;
}> = [
  { id: 'all', label: 'All' },
  { id: 'face', label: 'Face' },
  { id: 'boost', label: 'Boost' },
  { id: 'support', label: 'Support' },
  { id: 'treasury', label: 'Treasury' },
  { id: 'membership', label: 'Members' },
  { id: 'config', label: 'Config' },
];

/** Map a presentation action badge to a feed family. */
export function protocolProposalFamilyFromBadge(
  badge: string | null | undefined
): ProtocolProposalFamily {
  const value = badge?.trim().toLowerCase() ?? '';
  switch (value) {
    case 'mood':
    case 'post':
    case 'profile':
      return 'face';
    case 'boost':
      return 'boost';
    case 'support':
      return 'support';
    case 'transfer':
    case 'treasury':
      return 'treasury';
    case 'join':
    case 'leave':
    case 'role':
    case 'remove role':
    case 'policy':
    case 'parameters':
    case 'vote policy':
    case 'staking':
      return 'membership';
    case 'hub':
    case 'config':
    case 'season':
    case 'upgrade':
    case 'ownership':
    case 'signal':
    case 'call':
    default:
      return 'config';
  }
}

export function parseProtocolProposalFamily(
  raw: string | null | undefined
): ProtocolProposalFamily {
  const value = raw?.trim().toLowerCase() ?? '';
  switch (value) {
    case 'face':
    case 'boost':
    case 'support':
    case 'treasury':
    case 'membership':
    case 'members':
      return value === 'members' ? 'membership' : value;
    case 'config':
      return 'config';
    case 'all':
    default:
      return 'all';
  }
}

/**
 * Portfolio query that should open the Proposals overlay.
 * Matches `daoPortfolioPath` — proposal id, status, search, or family `kind`.
 */
export function hasDaoProposalsDeepLink(searchParams: {
  get(name: string): string | null;
}): boolean {
  return Boolean(
    searchParams.get(PROTOCOL_PROPOSAL_PARAM)?.trim() ||
      searchParams.get(PROTOCOL_STATUS_PARAM)?.trim() ||
      searchParams.get(PROTOCOL_SEARCH_PARAM)?.trim() ||
      parseProtocolProposalFamily(searchParams.get(PROTOCOL_FAMILY_PARAM)) !==
        'all'
  );
}

/**
 * Drop sticky `?proposal=` so face → Proposals opens the feed, not the last
 * shared detail. Preserves status / family / search.
 */
export function clearDaoProposalDeepLink(daoAccountId: string): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  if (!params.get(PROTOCOL_PROPOSAL_PARAM)?.trim()) return false;
  return replaceBrowserUrl(
    daoPortfolioPath(daoAccountId, {
      status: parseProtocolFeedStatus(params.get(PROTOCOL_STATUS_PARAM)),
      family: parseProtocolProposalFamily(params.get(PROTOCOL_FAMILY_PARAM)),
      proposal: null,
      q: parseProtocolSearchQuery(params.get(PROTOCOL_SEARCH_PARAM)),
    })
  );
}

/**
 * Leave the Proposals overlay — strip every feed deep-link query so the face
 * URL is clean. `history.replaceState` alone leaves Next `searchParams` stale;
 * callers should `router.replace` the live href after close (see org chrome).
 */
export function clearDaoProposalsOverlayDeepLink(daoAccountId: string): boolean {
  if (typeof window === 'undefined') return false;
  const params = new URLSearchParams(window.location.search);
  if (
    !params.get(PROTOCOL_PROPOSAL_PARAM)?.trim() &&
    !params.get(PROTOCOL_STATUS_PARAM)?.trim() &&
    !params.get(PROTOCOL_SEARCH_PARAM)?.trim() &&
    parseProtocolProposalFamily(params.get(PROTOCOL_FAMILY_PARAM)) === 'all'
  ) {
    return false;
  }
  return replaceBrowserUrl(daoPath(daoAccountId));
}

/** Live address bar — prefer over Next searchParams after replaceState. */
export function liveDaoProposalsSearchParams(): URLSearchParams {
  if (typeof window === 'undefined') return new URLSearchParams();
  return new URLSearchParams(window.location.search);
}

export const DAO_SUBMITTED_PROPOSAL_EVENT = 'onsocial:dao-submitted-proposal';

export type DaoSubmittedProposalDetail = {
  daoAccountId: string;
  proposalId: number | null;
};

/**
 * After add_proposal confirms: shareable `/@dao?proposal=N` and open Proposals
 * on that card. `proposalId` null still opens the feed.
 * Uses replace (not push) — dock Back owns leave; an extra history entry was
 * getting popped and bouncing detail back to the list.
 */
export function openDaoSubmittedProposal(
  daoAccountId: string,
  proposalId: number | null
): void {
  if (typeof window === 'undefined') return;
  if (proposalId != null && Number.isInteger(proposalId)) {
    replaceBrowserUrl(daoPortfolioPath(daoAccountId, { proposal: proposalId }));
  }
  window.dispatchEvent(
    new CustomEvent<DaoSubmittedProposalDetail>(DAO_SUBMITTED_PROPOSAL_EVENT, {
      detail: { daoAccountId, proposalId },
    })
  );
}
