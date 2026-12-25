import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { CollectiblesOsEntry } from '@/features/collectibles/collectibles-os-entry';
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
  collectiblesQueryPath,
  loadCollectiblesPageData,
  parseCollectiblesPageQuery,
} from '@/lib/load-collectibles-page';
import {
  APP_WALLET_ACCOUNT_HINT_COOKIE,
  walletAccountHintFromCookie,
} from '@/lib/wallet-account-hint';

export const metadata: Metadata = {
  title: 'Collectibles • OnSocial',
  description: 'Collectibles vault — read, play, and open what you hold.',
};

type CollectiblesOsPageProps = {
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

function firstParam(value: string | string[] | undefined): string {
  return (Array.isArray(value) ? value[0] : value)?.trim() ?? '';
}

export default async function CollectiblesPage({
  searchParams,
}: CollectiblesOsPageProps) {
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
  const hintAccountId = walletAccountHintFromCookie(
    (await cookies()).get(APP_WALLET_ACCOUNT_HINT_COOKIE)?.value
  );
  if (hintAccountId) {
    redirect(collectiblesQueryPath(hintAccountId, query));
  }
  const seedPromise = loadCollectiblesPageData(null);

  return (
    <CollectiblesOsEntry
      seedQuery={query}
      seedPromise={seedPromise}
      walletHintAccountId={hintAccountId}
    />
  );
}
