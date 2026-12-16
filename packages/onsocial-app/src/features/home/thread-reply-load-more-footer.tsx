'use client';

import type { RefObject } from 'react';
import { PulsingDots } from '@onsocial/ui';
import { CatalogStatusLine } from '@/lib/catalog-status-line';
import { OsLoadMore } from '@/lib/os-load-more';

/** Reply-thread pagination footer — sentinel append or inline retry after failure. */
export function ThreadReplyLoadMoreFooter({
  hasMore,
  loadingMore,
  loadMoreError,
  onRetry,
  sentinelRef,
}: {
  hasMore: boolean;
  loadingMore: boolean;
  loadMoreError: string | null;
  onRetry: () => void;
  sentinelRef: RefObject<HTMLDivElement | null>;
}) {
  if (loadMoreError) {
    return (
      <div className="dao-discover-load-more">
        <CatalogStatusLine>{loadMoreError}</CatalogStatusLine>
        <OsLoadMore
          onClick={onRetry}
          pending={loadingMore}
          disabled={loadingMore}
        >
          {loadingMore ? 'Loading…' : 'Try again'}
        </OsLoadMore>
      </div>
    );
  }
  if (!hasMore && !loadingMore) return null;
  return (
    <div className="dao-discover-load-more">
      <div ref={sentinelRef} className="protocol-feed-sentinel" aria-hidden />
      {loadingMore ? (
        <div className="list-append-pending">
          <PulsingDots size="sm" label="Loading more" />
        </div>
      ) : null}
    </div>
  );
}