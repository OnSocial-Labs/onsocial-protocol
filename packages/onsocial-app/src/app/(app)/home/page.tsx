import type { Metadata } from 'next';
import { cookies, headers } from 'next/headers';
import Link from 'next/link';
import { Suspense } from 'react';
import {
  OnSocialMark,
  OsAppChromePage,
  OsAppChromeToolbarRail,
} from '@onsocial/ui';
import {
  HOME_FEED_COLD_SKELETON_FRAMES,
  PostRowSkeleton,
} from '@/features/home/post-card';
import { parseHomeFeedFocus } from '@/features/home/home-feed-focus';
import {
  HOME_FEED_LENS_COOKIE,
  homeFeedLensFromCookie,
} from '@/features/home/home-feed-lens';
import { HomeFeedRoute } from '@/features/home/home-feed-route';
import {
  HOME_FEED_SORT_COOKIE,
  resolveHomeFeedSort,
} from '@/features/home/home-feed-sort';
import { shouldSeedHomeFeedPage } from '@/features/home/home-feed-speculative';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { loadHomeFeedPage } from '@/lib/load-home-feed-page';
import { APP_DISCOVER_PATH } from '@/lib/app-routes';
import {
  HOME_FEED_SESSION_HINT_COOKIE,
  homeFeedSessionHintPresent,
} from '@/lib/home-feed-session';
import {
  APP_WALLET_ACCOUNT_HINT_COOKIE,
  walletAccountHintFromCookie,
} from '@/lib/wallet-account-hint';

export const metadata: Metadata = {
  title: 'Home • OnSocial',
  description: 'Your OnSocial home feed.',
};

type HomePageProps = {
  searchParams?: Promise<{
    tag?: string | string[];
    ticker?: string | string[];
    place?: string | string[];
  }>;
};

function firstParam(value: string | string[] | undefined): string | null {
  if (Array.isArray(value)) return value[0] ?? null;
  return value ?? null;
}

/**
 * Streamed cold-load shell — the same OsAppScreen column the live feed paints
 * in, so skeletons hold the 36rem app column instead of the full page width.
 * The interactive chip bar waits for hydration; the rail keeps chrome height.
 */
function HomeFeedFallback() {
  return (
    <OsAppScreen
      title="Home"
      compactChrome
      glassChrome
      leading={null}
      toolbar={
        <OsAppChromeToolbarRail className="home-feed-compact-chrome">
          <Link
            href={APP_DISCOVER_PATH}
            className="home-feed-discover-link"
            aria-label="Discover"
            title="Discover"
            scroll={false}
          >
            <OnSocialMark className="home-feed-discover-mark" aria-hidden />
          </Link>
        </OsAppChromeToolbarRail>
      }
    >
      <OsAppChromePage className="home-feed">
        <PostRowSkeleton rows={4} frames={HOME_FEED_COLD_SKELETON_FRAMES} />
      </OsAppChromePage>
    </OsAppScreen>
  );
}

export default function HomePage({ searchParams }: HomePageProps) {
  return (
    <Suspense fallback={<HomeFeedFallback />}>
      <HomeFeedSeed searchParams={searchParams} />
    </Suspense>
  );
}

/**
 * A full load renders the public page for the chosen sort into the feed session slot.
 * Opening Home from inside the app seeds only when no saved list is marked.
 * A saved list still wins, including the line you left. A focused URL, or a
 * signed-in browser opening Pulse or Saved, skips the seed.
 */
async function HomeFeedSeed({
  searchParams,
}: {
  searchParams: HomePageProps['searchParams'];
}) {
  const resolved = await searchParams;
  const focus = parseHomeFeedFocus({
    tag: firstParam(resolved?.tag),
    ticker: firstParam(resolved?.ticker),
    place: firstParam(resolved?.place),
  });
  const rscHeader = (await headers()).get('rsc');
  const jar = await cookies();
  const savedList = jar.get(HOME_FEED_SESSION_HINT_COOKIE)?.value;
  const sort = resolveHomeFeedSort(jar.get(HOME_FEED_SORT_COOKIE)?.value);
  const walletHint = walletAccountHintFromCookie(
    jar.get(APP_WALLET_ACCOUNT_HINT_COOKIE)?.value
  );
  const paint = shouldSeedHomeFeedPage({
    rscHeader,
    hasFocus: focus != null,
    hasSavedList: homeFeedSessionHintPresent(savedList),
    lens: homeFeedLensFromCookie(
      jar.get(HOME_FEED_LENS_COOKIE)?.value,
      walletHint != null
    ),
  })
    ? await loadHomeFeedPage({ sort })
    : null;
  return <HomeFeedRoute paint={paint} sort={sort} />;
}
