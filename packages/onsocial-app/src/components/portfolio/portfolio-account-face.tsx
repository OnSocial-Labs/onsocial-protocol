import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { preload } from 'react-dom';
import {
  ipfsImgVariantUrl,
  profileAvatarRequestUrl,
  profileBannerRequestUrl,
} from '@onsocial/ui';
import { resolvePortfolioMood } from '@/lib/moods/resolve';
import { displayName } from '@/lib/profile-display';
import { fetchPublicPageData, resolvePageAvatarMode } from '@/lib/page-data';
import type { PageDrawerMeta } from '@/lib/page-drawer-meta';
import {
  readPageHeroSourceExplicit,
  resolvePageFace,
} from '@/lib/page-face';
import { loadProfileShell } from '@/lib/profile-shell';
import {
  fetchProfileSignals,
  loadProfileSearchRow,
} from '@/lib/profile-signals';
import { resolveDaoPortfolioSummary } from '@/lib/load-dao-page';
import { loadPortfolioHeroDaoContext } from '@/lib/portfolio-hero-path';
import {
  loadPortfolioFaceJobs,
  loadPortfolioFaceOffers,
} from '@/lib/portfolio-face-facts';
import { fetchAuthorArticlePresence } from '@/lib/load-portfolio-writing';
import { loadOwnerPayoutMarksServer } from '@/lib/load-owner-payout-marks-server';
import { fetchCollectionCached } from '@/lib/load-collection-page';
import { loadPinnedDropHoldServer } from '@/lib/load-pinned-drop-hold-server';
import {
  readPinnedBookId,
  readPinnedSongId,
  readPinnedSongStart,
} from '@/lib/page-face';
import { FeedDaoMembershipsProvider } from '@/hooks/use-protocol-dao-memberships';
import { accountIdsEqual } from '@/lib/account-match';
import { PortfolioEssayLeave } from '@/components/portfolio/portfolio-essay-leave';
import { PortfolioDaoOrgChrome } from '@/components/portfolio/portfolio-dao-org-chrome';
import { PortfolioDeferredShelf } from '@/components/portfolio/portfolio-deferred-shelf';
import { PortfolioEndorsementFocusHost } from '@/components/portfolio/portfolio-endorsement-focus-host';
import { PortfolioDepthLinks } from '@/components/portfolio/portfolio-depth-links';
import { PortfolioIdentity } from '@/components/portfolio/portfolio-identity';
import { PortfolioLinks } from '@/components/portfolio/portfolio-links';
import { PortfolioShellRoot } from '@/components/portfolio/portfolio-shell-root';
import { PortfolioProfileSeed } from '@/components/portfolio/portfolio-profile-seed';
import { PortfolioSignalsShell } from '@/components/portfolio/portfolio-signals-shell';
import type { PublicProfileFaceSeedInput } from '@/lib/public-profile-face-seed';
import { ProtocolFacePairFallback } from '@/components/portfolio/protocol-face-pair';
import {
  APP_WALLET_ACCOUNT_HINT_COOKIE,
  walletAccountHintFromCookie,
} from '@/lib/wallet-account-hint';

export type PortfolioAccountFaceSearch = {
  avatar?: string | string[];
  avatarMode?: string | string[];
};

/**
 * One portfolio face. Protocol Governance and Treasury each render one of
 * these inside the pair pager; every other account renders it alone.
 */
export async function PortfolioAccountFace({
  accountId,
  search,
  strict = true,
  showEssayLeave = true,
  honorDeepLinks = true,
  pairActiveAccountId = null,
}: {
  accountId: string;
  search?: PortfolioAccountFaceSearch;
  /** Missing page data 404s the route. The sibling face fails quietly. */
  strict?: boolean;
  showEssayLeave?: boolean;
  /** `?kind=` / `?proposal=` open Proposals on the landing face only. */
  honorDeepLinks?: boolean;
  /** Protocol pair URL face — SSR both kind switches to the same selection. */
  pairActiveAccountId?: string | null;
}) {
  // Signals, offers, owner payout marks, and pinned drops overlap with the
  // shell and page-config waits so SSR avoids sequential post-shell waterfalls.
  const pageDataPromise = fetchPublicPageData(accountId);
  const shellPromise = loadProfileShell(accountId);
  const daoPromise = shellPromise.then(async (shell) => {
    const daoContext = await loadPortfolioHeroDaoContext(accountId, shell);
    const openJobs =
      !daoContext.entity.isDao && shell?.kind === 'org'
        ? await loadPortfolioFaceJobs(accountId)
        : [];
    return { daoContext, openJobs };
  });
  daoPromise.catch(() => undefined);
  const ownerMarksPromise = cookies().then(async (jar) => {
    const walletHintAccountId = walletAccountHintFromCookie(
      jar.get(APP_WALLET_ACCOUNT_HINT_COOKIE)?.value
    );
    const ownerPayoutMarks =
      walletHintAccountId && accountIdsEqual(walletHintAccountId, accountId)
        ? await loadOwnerPayoutMarksServer(accountId).catch(() => null)
        : null;
    return { walletHintAccountId, ownerPayoutMarks };
  });
  ownerMarksPromise.catch(() => undefined);
  const pinnedDropsPromise = pageDataPromise.then(async (data) => {
    if (!data) {
      return {
        songId: null,
        bookId: null,
        songView: null,
        bookView: null,
        songHoldsCopy: null,
        bookHoldsCopy: null,
      };
    }
    const songId = readPinnedSongId(data.config);
    const bookId = readPinnedBookId(data.config);
    const [songView, bookView] = await Promise.all([
      songId ? fetchCollectionCached(songId).catch(() => null) : null,
      bookId ? fetchCollectionCached(bookId).catch(() => null) : null,
    ]);
    const [songHoldsCopy, bookHoldsCopy] = await Promise.all([
      loadPinnedDropHoldServer(accountId, songView),
      loadPinnedDropHoldServer(accountId, bookView),
    ]);
    return {
      songId,
      bookId,
      songView,
      bookView,
      songHoldsCopy,
      bookHoldsCopy,
    };
  });
  pinnedDropsPromise.catch(() => undefined);
  const [data, shell, signals, offersResult, profileRow, articlePresence] =
    await Promise.all([
      pageDataPromise,
      shellPromise,
      fetchProfileSignals(accountId),
      loadPortfolioFaceOffers(accountId),
      loadProfileSearchRow(accountId),
      fetchAuthorArticlePresence(accountId),
    ]);
  if (!data) {
    if (strict) notFound();
    return <ProtocolFacePairFallback />;
  }

  const tagline = data.config.tagline?.trim();
  const mood = resolvePortfolioMood(data.config);
  const committedAvatarMode = resolvePageAvatarMode(data.config, null);
  const committedHeroSource = readPageHeroSourceExplicit(data.config);
  const avatarMode = resolvePageAvatarMode(
    data.config,
    search?.avatarMode ?? search?.avatar ?? null
  );
  const [
    { daoContext, openJobs },
    { walletHintAccountId, ownerPayoutMarks },
    { songId, bookId, songView, bookView, songHoldsCopy, bookHoldsCopy },
  ] = await Promise.all([daoPromise, ownerMarksPromise, pinnedDropsPromise]);
  const { entity: daoEntity, page: daoPage } = daoContext;
  const portfolioBio = resolveDaoPortfolioSummary({
    tagline,
    shellBio: shell?.bio,
    daoPage,
  });
  const name = displayName(
    accountId,
    shell?.name ?? daoPage?.branding.name ?? undefined
  );
  const postCount = Math.max(
    signals?.postCount ?? 0,
    data.stats.postCount ?? 0
  );
  const identityTopics = shell?.tags ?? [];
  const avatarUrl = shell?.avatarUrl ?? daoPage?.branding.avatarUrl ?? null;
  const drawerMeta: PageDrawerMeta = {
    name,
    joinedAt: profileRow?.firstProfileTimestamp ?? null,
    updatedAt: null,
    updatedFields: [],
    postCount,
    guildCount: data.stats.groupCount ?? 0,
    scarceMintCount: 0,
    daoRoleLabels: [],
    tags: identityTopics,
  };
  const daoIncomingStanding = daoEntity.isDao
    ? signals?.standingCount
    : undefined;
  const seedCounts = {
    incoming: signals?.standingCount,
    outgoing: signals?.standingWithCount,
    mutual: signals?.mutualStandingCount,
  };
  const resolvedAvatarMedia =
    shell?.avatarMedia ?? daoPage?.branding.avatarMedia ?? null;
  const resolvedBannerMedia =
    shell?.bannerMedia ?? daoPage?.branding.bannerMedia ?? null;
  const resolvedFace = resolvePageFace({
    config: data.config,
    avatarMode,
    avatarMedia: resolvedAvatarMedia,
    bannerMedia: resolvedBannerMedia,
  });
  const heroPreloadRaw = resolvedFace.hero
    ? resolvedFace.hero.kind === 'video'
      ? resolvedFace.hero.poster?.trim() || ''
      : resolvedFace.hero.url
    : '';
  const heroPreloadSrc = heroPreloadRaw
    ? (ipfsImgVariantUrl(heroPreloadRaw, 1080, null, 'avif') ??
      profileBannerRequestUrl(heroPreloadRaw, 'hero') ??
      heroPreloadRaw)
    : null;
  if (heroPreloadSrc) {
    preload(heroPreloadSrc, { as: 'image', fetchPriority: 'high' });
  }
  const avatarPreloadSrc =
    !resolvedFace.isCoverLayout && avatarUrl
      ? (ipfsImgVariantUrl(avatarUrl, 384, null, 'avif') ??
        profileAvatarRequestUrl(avatarUrl, 'face') ??
        avatarUrl)
      : null;
  if (avatarPreloadSrc && avatarPreloadSrc !== heroPreloadSrc) {
    preload(avatarPreloadSrc, { as: 'image', fetchPriority: 'high' });
  }
  const safeAccountLiteral = JSON.stringify(accountId).replace(
    /</g,
    '\\u003c'
  );
  const faceMediaRevealScript = `(function(a){var f=document.querySelector('.portfolio-frame[data-page-account='+JSON.stringify(a)+']');if(!f)return;var h=f.querySelector('.portfolio-profile-banner,.portfolio-avatar-cover');var av=f.querySelector('.portfolio-avatar img');function ok(el){return !el||(el.complete&&el.naturalWidth>0);}function sync(){if(h&&h.complete&&h.naturalWidth>0)h.classList.add('is-decoded');if(ok(h)&&ok(av))f.setAttribute('data-face-media','ready');}if(h&&!h.complete){h.addEventListener('load',sync,{once:true});h.addEventListener('error',sync,{once:true});}if(av&&!av.complete){av.addEventListener('load',sync,{once:true});av.addEventListener('error',sync,{once:true});}sync();})(${safeAccountLiteral});`;

  // DAO memberships soft-fill beside the @handle after paint so SSR never
  // blocks TTFB on DAO policy RPC.

  return (
    <>
      {showEssayLeave ? <PortfolioEssayLeave accountId={accountId} /> : null}
      <PortfolioProfileSeed
        accountId={accountId}
        displayName={name}
        avatarUrl={avatarUrl}
        counts={seedCounts}
        postCount={postCount}
        activated={Boolean(data.activated)}
        face={
          {
            accountId,
            displayName: name,
            avatarUrl,
            bio: portfolioBio,
            kind: shell?.kind ?? null,
            isDao: daoEntity.isDao,
            moodId: mood.id as PublicProfileFaceSeedInput['moodId'],
            bannerUrl: shell?.bannerUrl ?? null,
            bannerMedia:
              shell?.bannerMedia ?? daoPage?.branding.bannerMedia ?? null,
            avatarMedia:
              shell?.avatarMedia ?? daoPage?.branding.avatarMedia ?? null,
            links: shell?.links ?? null,
            linkNotes: data.config.linkNotes ?? null,
            linkLines: data.config.linkLines ?? null,
            linkImages: data.config.linkImages ?? null,
            heroSource: committedHeroSource,
            avatarMode: committedAvatarMode,
            location: shell?.location ?? null,
            industry: shell?.industry ?? daoPage?.branding.industry ?? null,
            about: daoEntity.isDao
              ? (daoPage?.branding.about ?? null)
              : (shell?.about ?? null),
            lead: shell?.lead ?? daoPage?.branding.lead ?? null,
            aboutAlign:
              shell?.aboutAlign ?? daoPage?.branding.aboutAlign ?? null,
            tags: identityTopics,
            photos: daoEntity.isDao
              ? (daoPage?.branding.photos ?? shell?.photos ?? [])
              : (shell?.photos ?? []),
            photoCount: daoEntity.isDao
              ? (daoPage?.branding.photos.length ?? shell?.photos.length ?? 0)
              : (shell?.photos.length ?? 0),
            offers: offersResult.offers,
            offersKnown: offersResult.known,
            articlePresence,
            aboutKnown: true,
            memberships: null,
            songId,
            songStart: readPinnedSongStart(data.config),
            bookId,
            pinsKnown: true,
            songHoldsCopy,
            bookHoldsCopy,
            standingCount: signals?.standingCount,
            standingWithCount: signals?.standingWithCount,
            mutualStandingCount: signals?.mutualStandingCount,
            endorsementsReceivedCount: signals?.endorsementsReceivedCount,
            endorsementsGivenCount: signals?.endorsementsGivenCount,
            postCount,
            reputation: signals?.reputation?.reputation ?? null,
            reputationRank: signals?.reputation?.rank ?? null,
          } satisfies PublicProfileFaceSeedInput
        }
      />
      <FeedDaoMembershipsProvider memberships={null}>
        <PortfolioShellRoot
          mood={mood}
          pageAccountId={accountId}
          initialSongView={songView}
          initialBookView={bookView}
          initialSongHoldsCopy={songHoldsCopy}
          initialBookHoldsCopy={bookHoldsCopy}
          isDao={daoEntity.isDao}
          profileKind={shell?.kind ?? null}
          avatarMedia={
            shell?.avatarMedia ?? daoPage?.branding.avatarMedia ?? null
          }
          bannerMedia={
            shell?.bannerMedia ?? daoPage?.branding.bannerMedia ?? null
          }
          committedAvatarMode={committedAvatarMode}
          committedHeroSource={committedHeroSource}
          initialAvatarMode={avatarMode}
          config={data.config}
          stats={data.stats}
          profileName={shell?.name ?? daoPage?.branding.name}
          drawerMeta={drawerMeta}
          deferredShelf={
            <PortfolioDeferredShelf
              accountId={accountId}
              drawerName={name}
              drawerTags={identityTopics}
              guildCountHint={data.stats.groupCount ?? 0}
              postCountHint={postCount}
            />
          }
        >
          <PortfolioIdentity
            accountId={accountId}
            profileName={shell?.name ?? daoPage?.branding.name}
            location={shell?.location}
            industry={shell?.industry ?? daoPage?.branding.industry}
            bio={portfolioBio}
            fullBio={
              daoPage?.branding.purpose ?? daoPage?.configPurpose ?? null
            }
            avatarUrl={shell?.avatarUrl ?? daoPage?.branding.avatarUrl}
            mood={mood}
            isDao={daoEntity.isDao}
            profileKind={shell?.kind ?? null}
            kindLabel={daoEntity.kindLabel}
            incomingStandingCount={daoIncomingStanding}
            openJobs={openJobs}
            initialOffers={offersResult.offers}
            offersKnown={offersResult.known}
            pairActiveAccountId={pairActiveAccountId}
            walletHintAccountId={walletHintAccountId}
            ownerPayoutMarks={ownerPayoutMarks}
          />

          {daoEntity.isDao ? null : (
            <PortfolioEndorsementFocusHost accountId={accountId} mood={mood} />
          )}

          {daoEntity.isDao ? (
            <PortfolioDaoOrgChrome
              daoAccountId={accountId}
              daoName={name}
              initialBranding={daoPage?.branding ?? null}
              configName={daoPage?.configName ?? null}
              configPurpose={daoPage?.configPurpose ?? null}
              configMetadata={daoPage?.configMetadata ?? ''}
              honorDeepLinks={honorDeepLinks}
            />
          ) : null}

          {!daoEntity.isDao ? (
            signals ? (
              <PortfolioSignalsShell accountId={accountId} signals={signals} />
            ) : (
              <div className="portfolio-signals" data-signals-seat="reserved" />
            )
          ) : null}
          <PortfolioLinks
            links={shell?.links}
            notes={data.config.linkNotes}
            lines={data.config.linkLines}
            images={data.config.linkImages}
          />
          <PortfolioDepthLinks
            accountId={accountId}
            aboutBio={
              daoEntity.isDao
                ? (daoPage?.branding.about ?? null)
                : (shell?.about ?? null)
            }
            lead={shell?.lead ?? daoPage?.branding.lead ?? null}
            tags={identityTopics}
            photoCount={
              daoEntity.isDao
                ? (daoPage?.branding.photos.length ?? shell?.photos.length ?? 0)
                : (shell?.photos.length ?? 0)
            }
            profileKind={shell?.kind ?? null}
            isDao={daoEntity.isDao}
            articlePresence={articlePresence}
          />
        </PortfolioShellRoot>
        <script
          dangerouslySetInnerHTML={{ __html: faceMediaRevealScript }}
        />
      </FeedDaoMembershipsProvider>
    </>
  );
}
