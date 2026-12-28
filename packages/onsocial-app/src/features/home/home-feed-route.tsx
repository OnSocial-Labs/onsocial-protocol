'use client';

import { HomePagePanel } from '@/features/home/home-feed';
import type { HomeFeedSort } from '@/features/home/home-feed-sort';
import type { HomeFeedPaint } from '@/lib/load-home-feed-page';

/**
 * Cold home visit. A saved session still wins: HomePagePanel reads memory
 * before this seed, and sessionStorage replaces it before paint.
 */
export function HomeFeedRoute({
  paint,
  sort = 'hot',
}: {
  paint: HomeFeedPaint | null;
  sort?: HomeFeedSort;
}) {
  return (
    <HomePagePanel
      initialPage={paint?.page ?? null}
      initialSort={sort}
      initialEngagement={paint?.engagement ?? null}
      initialScarceEmbeds={paint?.scarceEmbeds ?? null}
      initialQuoted={paint?.quoted ?? null}
      initialTallies={paint?.tallies ?? null}
      initialMemberships={paint?.memberships ?? null}
    />
  );
}
