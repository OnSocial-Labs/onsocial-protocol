'use client';

import { useParams } from 'next/navigation';
import { OsAppScreen } from '@/components/app/os-app-screen';
import { SeriesPageSkeleton } from '@/features/scarces/series-page-skeleton';
import {
  humanizeSeriesId,
  seriesRouteLoadingBackHref,
} from '@/features/scarces/series-page-view';
import { osChromePageClassName } from '@/lib/os-chrome-page';

function paramSegment(raw: string | string[] | undefined): string {
  const id = Array.isArray(raw) ? raw[0] : raw;
  if (typeof id !== 'string' || !id.trim()) return '';
  try {
    return decodeURIComponent(id);
  } catch {
    return id;
  }
}

/** Route `loading.tsx` — visitor shop when the creator segment is known. */
export function SeriesRouteLoadingScreen() {
  const params = useParams<{ creatorId?: string; seriesId?: string }>();
  const creatorId = paramSegment(params.creatorId);
  const seriesId = paramSegment(params.seriesId);
  const backHref = seriesRouteLoadingBackHref(creatorId);
  const title = seriesId ? humanizeSeriesId(seriesId) : 'Series';

  return (
    <OsAppScreen
      title={title}
      dockBack
      backFallbackHref={backHref}
      immersiveHeader
    >
      <div aria-hidden className="os-chrome-glass" />
      <div className={osChromePageClassName('market-page', 'series-page')}>
        <SeriesPageSkeleton />
      </div>
    </OsAppScreen>
  );
}
