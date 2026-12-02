'use client';

import { useEffect, useState, type MouseEvent } from 'react';
import Link from 'next/link';
import { IpfsImg, ipfsImgSrcSet } from '@onsocial/ui';
import { AccountAvatar } from '@/components/profile/account-avatar';
import { usePersonPeekPress } from '@/components/profile/person-peek-host';
import { MarketListSkeleton } from '@/features/market/market-list-skeleton';
import {
  isDiscoverCatalogQuery,
  visibleCatalogSectionIds,
  type DiscoverCatalogSectionId,
} from '@/features/discover/discover-catalog';
import { DiscoverArticleRow } from '@/features/discover/discover-article-row';
import {
  discoverArticleCoverKey,
  useDiscoverArticleCovers,
} from '@/features/discover/use-discover-article-covers';
import {
  loadDiscoverCatalog,
  type DiscoverCatalogArticle,
  type DiscoverCatalogResults,
} from '@/features/discover/discover-catalog-search';
import { useDiscoverPanel } from '@/features/discover/discover-panel-context';
import {
  APP_EVENTS_PATH,
  dropsPath,
  collectionPath,
  parseInAppDropLayerHref,
} from '@/lib/app-routes';
import { collectionCreatorFaceSeed } from '@/features/scarces/collection-creator-face';
import { DropPlaceLink } from '@/features/scarces/drop-place-open';
import { seedCollectionViewFromPeek } from '@/features/scarces/collection-page-view';
import { useOpenDiscoverArticle } from '@/features/discover/use-open-discover-article';
import { usePostThreadLayer } from '@/features/home/post-thread-layer';
import { usePostAuthorProfiles } from '@/hooks/use-post-author-profiles';
import { usePostEngagement } from '@/hooks/use-post-engagement';
import { portfolioPath } from '@/lib/overlay-routes';

const SECTION_LABEL: Record<DiscoverCatalogSectionId, string> = {
  people: 'People',
  articles: 'Articles',
  books: 'Books',
  music: 'Music',
  events: 'Events',
};

function faceInitial(label: string): string {
  const trimmed = label.trim();
  return trimmed ? trimmed.slice(0, 1).toUpperCase() : '?';
}

function CatalogFace({
  accountId,
  name,
  avatarUrl,
}: {
  accountId: string;
  name: string;
  avatarUrl?: string | null;
}) {
  return (
    <AccountAvatar
      accountId={accountId}
      src={avatarUrl}
      fallbackInitial={faceInitial(name)}
      size="lg"
    />
  );
}

function CatalogCover({ src }: { src: string | null }) {
  const srcSet = ipfsImgSrcSet(src, [128, 384]);
  return (
    <span
      className={`market-listing-thumb drops-discovery-thumb${
        src ? ' has-media' : ''
      }`}
    >
      {src ? (
        <IpfsImg
          src={src}
          srcSet={srcSet}
          sizes={srcSet ? '88px' : undefined}
          alt=""
          loading="lazy"
          decoding="async"
        />
      ) : (
        <span className="market-listing-thumb-fallback" />
      )}
    </span>
  );
}

function CatalogRow({
  href,
  title,
  meta,
  face,
  coverUrl,
  onOpen,
}: {
  href: string;
  title: string;
  meta?: string;
  face?: {
    accountId: string;
    name?: string;
    avatarUrl?: string | null;
  };
  coverUrl?: string | null;
  onOpen?: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const className = `market-listing-row discover-catalog-row${
    face ? ' discover-catalog-row--face' : ''
  }`;
  const drop = parseInAppDropLayerHref(href);
  const personPeek = Boolean(face && !drop);
  const peekPress = usePersonPeekPress(
    personPeek && face
      ? {
          accountId: face.accountId,
          name: face.name?.trim() || title,
          avatarUrl: face.avatarUrl,
        }
      : null,
    () => {
      /* Tap keeps Link navigation for people. */
    }
  );
  const dropInitial = drop
    ? seedCollectionViewFromPeek({
        collectionId: drop.collectionId,
        title,
        coverUrl,
        creatorId: face?.accountId,
      })
    : null;
  const dropCreator = face
    ? collectionCreatorFaceSeed({
        displayName: face.name,
        avatarUrl: face.avatarUrl,
      })
    : null;
  const body = (
    <>
      {face ? (
        <CatalogFace
          accountId={face.accountId}
          name={face.name?.trim() || title}
          avatarUrl={face.avatarUrl}
        />
      ) : (
        <CatalogCover src={coverUrl ?? null} />
      )}
      <div className="market-listing-copy">
        <span className="market-listing-title">{title}</span>
        {meta ? <p className="drops-discovery-deal">{meta}</p> : null}
      </div>
    </>
  );
  if (drop) {
    return (
      <DropPlaceLink
        href={href}
        initial={dropInitial}
        initialCreator={dropCreator}
        className={className}
        onClick={onOpen}
      >
        {body}
      </DropPlaceLink>
    );
  }
  if (personPeek) {
    return (
      <Link
        href={href}
        scroll={false}
        className={className}
        onPointerDown={peekPress.onPointerDown}
        onPointerMove={peekPress.onPointerMove}
        onPointerUp={peekPress.onPointerUp}
        onPointerCancel={peekPress.onPointerCancel}
        onClick={peekPress.onClick}
        onContextMenu={peekPress.onContextMenu}
      >
        {body}
      </Link>
    );
  }
  return (
    <Link href={href} scroll={false} className={className} onClick={onOpen}>
      {body}
    </Link>
  );
}

/** Keep the grouped-search words on the catalog the More link opens. */
function withSearch(href: string, q: string): string {
  const trimmed = q.trim();
  if (!trimmed) return href;
  const [path, search = ''] = href.split('?');
  const params = new URLSearchParams(search);
  params.set('q', trimmed);
  const qs = params.toString();
  return qs ? `${path}?${qs}` : path;
}

function MoreLink({ href, label }: { href: string; label: string }) {
  return (
    <Link
      href={href}
      scroll={false}
      className="os-surface-chip"
      aria-label={label}
    >
      More
    </Link>
  );
}

export function DiscoverCatalogResults({ query }: { query: string }) {
  const { setTab } = useDiscoverPanel();
  const { openDiscoverArticles, closeDiscoverArticles } = usePostThreadLayer();
  const [results, setResults] = useState<DiscoverCatalogResults | null>(null);
  const [loading, setLoading] = useState(true);
  const articleAuthors = usePostAuthorProfiles(
    (results?.articles ?? []).map((article) => article.accountId)
  );
  const { covers: articleCovers, posts: articlePosts } =
    useDiscoverArticleCovers(results?.articles ?? []);
  const { engagement: articleEngagement } = usePostEngagement(articlePosts);
  const openArticle = useOpenDiscoverArticle(articlePosts, articleCovers);

  const openArticleFromRow = (
    article: DiscoverCatalogArticle,
    event: MouseEvent<HTMLAnchorElement>
  ) => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
      return;
    }
    event.preventDefault();
    openArticle(article);
  };

  useEffect(() => {
    const trimmed = query.trim();
    if (!isDiscoverCatalogQuery(trimmed)) return;
    let cancelled = false;
    const handle = window.setTimeout(() => {
      closeDiscoverArticles(trimmed);
      setLoading(true);
      setResults(null);
      void loadDiscoverCatalog(trimmed)
        .then((next) => {
          if (!cancelled) setResults(next);
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [closeDiscoverArticles, query]);

  const counts = {
    people: results?.people.length ?? 0,
    articles: results?.articles.length ?? 0,
    books: results?.books.length ?? 0,
    music: results?.music.length ?? 0,
    events: results?.events.length ?? 0,
  };
  const sections = visibleCatalogSectionIds(counts);
  const empty = !loading && results != null && sections.length === 0;

  return (
    <div role="region" aria-label="Search results" className="discover-catalog">
      {loading && results == null ? <MarketListSkeleton rows={4} /> : null}
      {results?.failed && sections.length === 0 ? (
        <p className="market-section-title">Couldn’t search.</p>
      ) : null}
      {results?.partial ? (
        <p className="market-section-title">Some results didn’t load.</p>
      ) : null}
      {empty && !results?.failed ? (
        <p className="market-section-title">Nothing matches.</p>
      ) : null}
      {results
        ? sections.map((id) => (
            <section
              key={id}
              className="market-section"
              aria-labelledby={`discover-catalog-${id}`}
            >
              <h2
                id={`discover-catalog-${id}`}
                className="market-section-title"
              >
                {SECTION_LABEL[id]}
              </h2>
              <div role="list">
                {id === 'people'
                  ? results.people.map((person) => (
                      <CatalogRow
                        key={person.accountId}
                        href={portfolioPath(person.accountId)}
                        title={person.name}
                        meta={
                          person.name === person.accountId
                            ? undefined
                            : person.accountId
                        }
                        face={{
                          accountId: person.accountId,
                          name: person.name,
                          avatarUrl: person.avatarUrl,
                        }}
                      />
                    ))
                  : null}
                {id === 'articles'
                  ? results.articles.map((article) => (
                      <DiscoverArticleRow
                        key={`${article.accountId}/${article.postId}`}
                        accountId={article.accountId}
                        postId={article.postId}
                        title={article.title}
                        profileName={
                          articleAuthors[article.accountId]?.displayName
                        }
                        avatarUrl={articleAuthors[article.accountId]?.avatarUrl}
                        cover={
                          articleCovers[
                            discoverArticleCoverKey(
                              article.accountId,
                              article.postId
                            )
                          ]
                        }
                        blockTimestamp={article.blockTimestamp}
                        likeCount={
                          articleEngagement[
                            `${article.accountId}:${article.postId}`
                          ]?.reactionCount
                        }
                        onOpen={(event) => openArticleFromRow(article, event)}
                      />
                    ))
                  : null}
                {id === 'books'
                  ? results.books.map((drop) => (
                      <CatalogRow
                        key={drop.collectionId}
                        href={collectionPath(drop.collectionId)}
                        title={drop.title}
                        meta={drop.meta}
                        coverUrl={drop.imageUrl}
                      />
                    ))
                  : null}
                {id === 'music'
                  ? results.music.map((drop) => (
                      <CatalogRow
                        key={drop.collectionId}
                        href={collectionPath(drop.collectionId)}
                        title={drop.title}
                        meta={drop.meta}
                        coverUrl={drop.imageUrl}
                      />
                    ))
                  : null}
                {id === 'events'
                  ? results.events.map((drop) => (
                      <CatalogRow
                        key={drop.collectionId}
                        href={collectionPath(drop.collectionId)}
                        title={drop.title}
                        meta={drop.meta}
                        coverUrl={drop.imageUrl}
                      />
                    ))
                  : null}
              </div>
              {id === 'articles' && results.articlesHasMore ? (
                <button
                  type="button"
                  className="os-surface-chip"
                  aria-label="More articles"
                  onClick={() => openDiscoverArticles(query)}
                >
                  More
                </button>
              ) : null}
              {id === 'people' && results.peopleHasMore ? (
                <button
                  type="button"
                  className="os-surface-chip"
                  aria-label="More people"
                  onClick={() => setTab('profiles')}
                >
                  More
                </button>
              ) : null}
              {id === 'books' && results.booksHasMore ? (
                <MoreLink
                  href={withSearch(dropsPath({ kind: 'writing' }), query)}
                  label="More books"
                />
              ) : null}
              {id === 'music' && results.musicHasMore ? (
                <MoreLink
                  href={withSearch(dropsPath({ kind: 'audio' }), query)}
                  label="More music"
                />
              ) : null}
              {id === 'events' && results.eventsHasMore ? (
                <MoreLink
                  href={withSearch(APP_EVENTS_PATH, query)}
                  label="More events"
                />
              ) : null}
            </section>
          ))
        : null}
    </div>
  );
}
