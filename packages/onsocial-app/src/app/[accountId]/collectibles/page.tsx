import type { Metadata } from 'next';
import { headers } from 'next/headers';
import { CollectiblesPagePanel } from '@/features/collectibles/collectibles-page-panel';
import { COLLECTIBLES_HELD_KINDS_HEADER } from '@/lib/collectibles-held-kinds';
import {
  COLLECTIBLES_SEARCH_PARAM,
  COLLECTIBLES_SERIES_PARAM,
  MARKET_AUDIO_FORMAT_PARAM,
  MARKET_CREATOR_PARAM,
  MARKET_FACETS_PARAM,
  MARKET_KIND_PARAM,
  MARKET_SORT_PARAM,
} from '@/lib/app-routes';
import {
  parseCollectiblesPageQuery,
  resolveCollectiblesVaultHeldChrome,
} from '@/lib/load-collectibles-page';
import { resolveAccountId } from '@/lib/resolve-account';

type PanelRouteProps = {
  params: Promise<{
    accountId: string;
  }>;
  searchParams?: Promise<{
    [COLLECTIBLES_SEARCH_PARAM]?: string | string[];
    [MARKET_KIND_PARAM]?: string | string[];
    [MARKET_FACETS_PARAM]?: string | string[];
    [MARKET_AUDIO_FORMAT_PARAM]?: string | string[];
    [MARKET_CREATOR_PARAM]?: string | string[];
    [COLLECTIBLES_SERIES_PARAM]?: string | string[];
    [MARKET_SORT_PARAM]?: string | string[];
  }>;
};

export async function generateMetadata(): Promise<Metadata> {
  return {
    title: 'Collectibles • OnSocial',
    description: 'Collectibles vault — read, play, and open what you hold.',
  };
}

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? '';
}

export default async function PortfolioCollectiblesPage({
  params,
  searchParams,
}: PanelRouteProps) {
  const accountId = await resolveAccountId(params);
  const resolved = (await searchParams) ?? {};
  const query = parseCollectiblesPageQuery({
    q: firstParam(resolved[COLLECTIBLES_SEARCH_PARAM]),
    kind: firstParam(resolved[MARKET_KIND_PARAM]),
    facets: firstParam(resolved[MARKET_FACETS_PARAM]),
    audioFormat: firstParam(resolved[MARKET_AUDIO_FORMAT_PARAM]),
    creator: firstParam(resolved[MARKET_CREATOR_PARAM]),
    series: firstParam(resolved[COLLECTIBLES_SERIES_PARAM]),
    sort: firstParam(resolved[MARKET_SORT_PARAM]),
  });
  // Kind / search replace must not remount via loading.tsx. Once this vault
  // is remembered, skip the holdings await. First visit uses the seed the
  // page already starts so loading chrome matches holdings.
  const heldCookie = (await headers()).get(COLLECTIBLES_HELD_KINDS_HEADER);
  const { heldKinds, creatorCount, seedPromise } =
    await resolveCollectiblesVaultHeldChrome(accountId, heldCookie);

  return (
    <CollectiblesPagePanel
      shell="portfolio"
      pageAccountId={accountId}
      seedQuery={query}
      seedPromise={seedPromise}
      seedHeldKinds={heldKinds}
      seedCreatorCount={creatorCount}
    />
  );
}
