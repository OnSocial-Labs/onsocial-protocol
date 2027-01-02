'use client';

import { useEffect, useState, type MouseEvent } from 'react';
import Link from 'next/link';
import {
  IpfsImg,
  ipfsImgSrcSet,
  profileAvatarPriorityForIndex,
  type ProfileAvatarPriority,
} from '@onsocial/ui';
import { AccountAvatar } from '@/components/profile/account-avatar';
import { OsChromeListAlert } from '@/components/chrome/os-chrome-whisper';
import { ListLoadError } from '@/components/panels/list-load-error';
import { ProfileSocialListSkeleton } from '@/components/panels/profile-social-list-row';
import { usePersonPeekPress } from '@/components/profile/person-peek-host';
import {
  peekPostAuthorBio,
  peekPostAuthorIndustry,
  peekPostAuthorKind,
} from '@/hooks/use-post-author-profiles';
import { isDaoStandingTarget } from '@/lib/dao-standing-account';
import { personPeekTargetFromListAccount } from '@/lib/person-peek-target';
import { seedProfileEntityRows } from '@/lib/profile-row-entity';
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
  type DiscoverCatalogDrop,
  type DiscoverCatalogPerson,
  type DiscoverCatalogResults,
} from '@/features/discover/discover-catalog-search';
import { DISCOVER_SEARCH_DEBOUNCE_MS } from '@/features/discover/discover-omni-search';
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
import { isPersonalPostDeleted } from '@/features/home/personal-post-delete';
import { usePersonalPostDeleteEpoch } from '@/features/home/use-personal-post-deleted';
import { usePostThreadLayer } from '@/features/home/post-thread-layer';
import { usePostAuthorProfiles } from '@/hooks/use-post-author-profiles';
import { usePostEngagement } from '@/hooks/use-post-engagement';
import { emptyCopy } from '@/lib/empty-copy';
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
  priority = 'lazy',
}: {
  accountId: string;
  name: string;
  avatarUrl?: string | null;
  priority?: ProfileAvatarPriority;
}) {
  return (
    <AccountAvatar
      accountId={accountId}
      src={avatarUrl}
      fallbackInitial={faceInitial(name)}
      size="lg"
      priority={priority}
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
  facePriority,
  coverUrl,
  saleSeed,
  onOpen,
}: {
  href: string;
  title: string;
  meta?: string;
  face?: DiscoverCatalogPerson;
  facePriority?: ProfileAvatarPriority;
  coverUrl?: string | null;
  saleSeed?: {
    startTimeMs: number | null;
    endTimeMs: number | null;
    status: DiscoverCatalogDrop['status'];
    soldOut: boolean;
    paused: boolean;
    cancelled: boolean;
  } | null;
  onOpen?: (event: MouseEvent<HTMLAnchorElement>) => void;
}) {
  const className = `market-listing-row discover-catalog-row${
    face ? ' discover-catalog-row--face' : ''
  }`;
  const drop = parseInAppDropLayerHref(href);
  const personPeek = Boolean(face && !drop);
  const seedPerson = () => {
    if (!personPeek || !face) return;
    seedProfileEntityRows([
      {
        accountId: face.accountId,
        name: face.name?.trim() || title,
        avatarUrl: face.avatarUrl ?? null,
        bio: face.bio,
        kind: face.kind,
        industry: face.industry,
        moodId: face.moodId,
        standingCount: face.standingCount,
        standingWithCount: face.standingWithCount,
        mutualStandingCount: face.mutualStandingCount,
        endorsementsReceivedCount: face.endorsementsReceivedCount,
        endorsementsGivenCount: face.endorsementsGivenCount,
        reputation: face.reputation,
      },
    ]);
  };
  const peekPress = usePersonPeekPress(
    personPeek && face
      ? personPeekTargetFromListAccount({
          accountId: face.accountId,
          name: face.name?.trim() || title,
          avatarUrl: face.avatarUrl ?? null,
          bio: face.bio ?? peekPostAuthorBio(face.accountId) ?? null,
          kind: face.kind ?? peekPostAuthorKind(face.accountId) ?? null,
          industry:
            face.industry ?? peekPostAuthorIndustry(face.accountId) ?? null,
          isDao: isDaoStandingTarget(
            face.accountId,
            (face.kind ?? peekPostAuthorKind(face.accountId)) === 'dao'
          ),
        })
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
        startTimeMs: saleSeed?.startTimeMs,
        endTimeMs: saleSeed?.endTimeMs,
        status: saleSeed?.status,
        soldOut: saleSeed?.soldOut,
        paused: saleSeed?.paused,
        cancelled: saleSeed?.cancelled,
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
          priority={facePriority}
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
        onPointerDown={(event) => {
          seedPerson();
          peekPress.onPointerDown(event);
        }}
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
  usePersonalPostDeleteEpoch();
  const liveArticles = (results?.articles ?? []).filter(
    (article) => !isPersonalPostDeleted(article)
  );
  const { covers: articleCovers, posts: articlePosts } =
    useDiscoverArticleCovers(liveArticles);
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
      // Soft-keep prior results — never blank to skeleton mid-type.
      void loadDiscoverCatalog(trimmed)
        .then((next) => {
          if (!cancelled) setResults(next);
        })
        .catch(() => {
          if (cancelled) return;
          setResults((prev) =>
            prev
              ? { ...prev, failed: true, partial: true }
              : {
                  people: [],
                  articles: [],
                  books: [],
                  music: [],
                  events: [],
                  peopleHasMore: false,
                  articlesHasMore: false,
                  booksHasMore: false,
                  musicHasMore: false,
                  eventsHasMore: false,
                  failed: true,
                  partial: false,
                }
          );
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, DISCOVER_SEARCH_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(handle);
    };
  }, [closeDiscoverArticles, query]);

  const counts = {
    people: results?.people.length ?? 0,
    articles: liveArticles.length,
    books: results?.books.length ?? 0,
    music: results?.music.length ?? 0,
    events: results?.events.length ?? 0,
  };
  const sections = visibleCatalogSectionIds(counts);
  const empty = !loading && results != null && sections.length === 0;
  const coldFail = Boolean(results?.failed && sections.length === 0);
  const softRefreshing = loading && results != null;

  const retryCatalog = () => {
    const trimmed = query.trim();
    if (!isDiscoverCatalogQuery(trimmed)) return;
    setLoading(true);
    void loadDiscoverCatalog(trimmed)
      .then((next) => setResults(next))
      .catch(() => {
        setResults((prev) =>
          prev
            ? { ...prev, failed: true }
            : {
                people: [],
                articles: [],
                books: [],
                music: [],
                events: [],
                peopleHasMore: false,
                articlesHasMore: false,
                booksHasMore: false,
                musicHasMore: false,
                eventsHasMore: false,
                failed: true,
                partial: false,
              }
        );
      })
      .finally(() => setLoading(false));
  };

  return (
    <div
      role="region"
      aria-label="Search results"
      className={`discover-catalog${softRefreshing ? ' is-refreshing' : ''}`}
      aria-busy={loading || undefined}
    >
      {loading && results == null ? (
        <ProfileSocialListSkeleton rowVariant="discover" />
      ) : null}
      {coldFail ? (
        <ListLoadError
          message={emptyCopy.couldntSearch}
          onRetry={retryCatalog}
        />
      ) : null}
      {results?.partial && sections.length > 0 ? (
        <OsChromeListAlert
          message={emptyCopy.someResultsDidntLoad}
          onRetry={retryCatalog}
        />
      ) : null}
      {empty && !results?.failed ? (
        <div className="standing-panel-empty-state">
          <p className="standing-panel-empty-primary">{emptyCopy.noMatches}</p>
        </div>
      ) : null}
      {results && !coldFail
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
                  ? results.people.map((person, index) => (
                      <CatalogRow
                        key={person.accountId}
                        href={portfolioPath(person.accountId)}
                        title={person.name}
                        meta={
                          person.name === person.accountId
                            ? undefined
                            : person.accountId
                        }
                        face={person}
                        facePriority={profileAvatarPriorityForIndex(index)}
                      />
                    ))
                  : null}
                {id === 'articles'
                  ? liveArticles.map((article) => (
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
                        saleSeed={drop}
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
                        saleSeed={drop}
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
                        saleSeed={drop}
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
