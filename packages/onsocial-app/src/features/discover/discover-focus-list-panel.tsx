'use client';

import Link from 'next/link';
import { useEffect, useMemo, useRef, useState } from 'react';
import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import type { HashtagCount, TickerCount } from '@onsocial/sdk';
import { DiscoverFocusListSkeleton } from '@/features/discover/discover-loading-skeleton';
import { DISCOVER_SEARCH_DEBOUNCE_MS } from '@/features/discover/discover-omni-search';
import { DiscoverTabLead } from '@/features/discover/discover-tab-lead';
import {
  discoverTopicsLead,
  discoverTickersLead,
} from '@/lib/discover-tab-lead';
import { SECONDARY_ANCHOR_QUERY } from '@/features/home/home-feed-scroll-anchor';
import { homeHashtagPath } from '@/features/home/home-hashtag-search';
import {
  formatTickerDisplay,
  homeTickerPath,
} from '@/features/home/home-ticker-search';
import { useFeedWindow } from '@/features/home/use-feed-window';
import { ListLoadError } from '@/components/panels/list-load-error';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import { emptyCopy } from '@/lib/empty-copy';

const LIST_LIMIT = 24;

type TopicKind = 'hashtag' | 'ticker';

function uniqueFocusRows(
  kind: TopicKind,
  rows: Array<HashtagCount | TickerCount>
): Array<HashtagCount | TickerCount> {
  const seen = new Set<string>();
  const unique: Array<HashtagCount | TickerCount> = [];
  for (const row of rows) {
    const key =
      kind === 'ticker'
        ? (row as TickerCount).ticker
        : (row as HashtagCount).hashtag;
    if (!key || seen.has(key)) continue;
    seen.add(key);
    unique.push(row);
  }
  return unique;
}

/**
 * In-Discover Topics or Tickers browse: trending when empty, prefix search
 * when filtered. Rows open the Home focused feed.
 */
export function DiscoverFocusListPanel({
  kind,
  filterPrefix,
  tabId,
  initialRows = null,
}: {
  kind: TopicKind;
  filterPrefix: string;
  tabId: string;
  /** SSR trending seed when the filter is empty. */
  initialRows?: Array<HashtagCount | TickerCount> | null;
}) {
  const [rows, setRows] = useState<Array<HashtagCount | TickerCount>>(() =>
    !filterPrefix && initialRows ? uniqueFocusRows(kind, initialRows) : []
  );
  const [error, setError] = useState<string | null>(null);
  const [reloadNonce, setReloadNonce] = useState(0);
  const requestKey = `${kind}\0${filterPrefix}`;
  const [settledKey, setSettledKey] = useState<string | null>(() =>
    !filterPrefix && initialRows != null ? `${kind}\0${filterPrefix}` : null
  );
  const hasPaintedRef = useRef(
    Boolean(!filterPrefix && initialRows && initialRows.length > 0)
  );
  const loading = settledKey !== requestKey;

  useEffect(() => {
    let cancelled = false;
    const soft = !filterPrefix && hasPaintedRef.current;
    const timer = window.setTimeout(
      () => {
        void (async () => {
          try {
            const client = createReadOnlyOnSocialClient();
            const next =
              kind === 'ticker'
                ? filterPrefix
                  ? await client.query.tickers.search(filterPrefix, {
                      limit: LIST_LIMIT,
                    })
                  : await client.query.tickers.trending({ limit: LIST_LIMIT })
                : filterPrefix
                  ? await client.query.hashtags.search(filterPrefix, {
                      limit: LIST_LIMIT,
                    })
                  : await client.query.hashtags.trending({ limit: LIST_LIMIT });
            if (!cancelled) {
              setRows(uniqueFocusRows(kind, next));
              setError(null);
              setSettledKey(`${kind}\0${filterPrefix}`);
              hasPaintedRef.current = next.length > 0 && !filterPrefix;
            }
          } catch {
            if (cancelled) return;
            if (!soft) {
              setRows([]);
              setError(
                kind === 'ticker'
                  ? 'Could not load tickers.'
                  : 'Could not load topics.'
              );
              setSettledKey(`${kind}\0${filterPrefix}`);
            }
          }
        })();
      },
      filterPrefix ? DISCOVER_SEARCH_DEBOUNCE_MS : 0
    );

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [filterPrefix, kind, reloadNonce]);

  const showColdSkeleton = loading && rows.length === 0 && !filterPrefix;
  const isRefreshing = loading && rows.length > 0;
  const listRef = useRef<HTMLUListElement | null>(null);
  const rowKeys = useMemo(
    () =>
      rows.map((row) =>
        kind === 'ticker'
          ? `t-${(row as TickerCount).ticker}`
          : `h-${(row as HashtagCount).hashtag}`
      ),
    [kind, rows]
  );
  const { windowed, start, end, topSpacer, bottomSpacer, registerRow } =
    useFeedWindow({
      keys: rowKeys,
      hostRef: listRef,
      anchorQuery: SECONDARY_ANCHOR_QUERY,
      estimate: 48,
    });

  const emptyPrimary = filterPrefix
    ? emptyCopy.noMatches
    : kind === 'ticker'
      ? 'No trending tickers yet.'
      : 'No trending topics yet.';

  return (
    <div
      id={tabId}
      className="discover-focus-list"
      role="tabpanel"
      aria-label={kind === 'ticker' ? 'Tickers' : 'Topics'}
      aria-busy={loading || undefined}
    >
      <DiscoverTabLead>
        {kind === 'ticker'
          ? discoverTickersLead(filterPrefix)
          : discoverTopicsLead(filterPrefix)}
      </DiscoverTabLead>

      {showColdSkeleton ? (
        <>
          <p className="sr-only">
            Loading {kind === 'ticker' ? 'tickers' : 'topics'}…
          </p>
          <DiscoverFocusListSkeleton />
        </>
      ) : (
        <OsPageBodyAppear>
          {!loading && error ? (
            <ListLoadError
              message={error}
              onRetry={() => {
                setError(null);
                setSettledKey(null);
                setReloadNonce((value) => value + 1);
              }}
            />
          ) : null}

          {!loading && !error && rows.length === 0 ? (
            <div className="standing-panel-empty-state">
              <p className="standing-panel-empty-primary">{emptyPrimary}</p>
              {filterPrefix ? null : (
                <p className="standing-panel-empty-secondary">
                  Open one to see matching posts in Home.
                </p>
              )}
            </div>
          ) : null}

          {rows.length > 0 ? (
            <div
              className={`discover-focus-list-body${
                isRefreshing ? ' is-refreshing' : ''
              }`}
            >
              <ul ref={listRef} className="discover-focus-rows">
                {windowed && topSpacer > 0 ? (
                  <li
                    style={{ height: topSpacer }}
                    aria-hidden="true"
                    data-feed-window-spacer="top"
                  />
                ) : null}
                {rows.slice(start, end).map((row, index) => {
                  const key = rowKeys[start + index];
                  if (!key) return null;
                  if (kind === 'ticker') {
                    const item = row as TickerCount;
                    return (
                      <li
                        key={key}
                        ref={registerRow(key)}
                        data-secondary-key={key}
                      >
                        <Link
                          href={homeTickerPath(item.ticker)}
                          className="discover-focus-row discover-focus-row--ticker"
                        >
                          <span className="discover-focus-row-label">
                            {formatTickerDisplay(item.ticker)}
                          </span>
                          <span className="discover-focus-row-meta">
                            {item.postCount}
                          </span>
                        </Link>
                      </li>
                    );
                  }

                  const item = row as HashtagCount;
                  return (
                    <li
                      key={key}
                      ref={registerRow(key)}
                      data-secondary-key={key}
                    >
                      <Link
                        href={homeHashtagPath(item.hashtag)}
                        className="discover-focus-row"
                      >
                        <span className="discover-focus-row-label">
                          #{item.hashtag}
                        </span>
                        <span className="discover-focus-row-meta">
                          {item.postCount}
                        </span>
                      </Link>
                    </li>
                  );
                })}
                {windowed && bottomSpacer > 0 ? (
                  <li
                    style={{ height: bottomSpacer }}
                    aria-hidden="true"
                    data-feed-window-spacer="bottom"
                  />
                ) : null}
              </ul>
            </div>
          ) : null}
        </OsPageBodyAppear>
      )}
    </div>
  );
}
