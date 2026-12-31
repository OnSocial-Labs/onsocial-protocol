import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { resolvePortfolioMood } from '@/lib/moods/resolve';
import { displayName } from '@/lib/profile-display';
import { fetchPublicPageData, resolvePageAvatarMode } from '@/lib/page-data';
import type { PageDrawerMeta } from '@/lib/page-drawer-meta';
import { readPageHeroSourceExplicit } from '@/lib/page-face';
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
import { resolveDaoMembershipsForAccounts } from '@/lib/fetch-page-drawer-meta';
import { loadOwnerPayoutMarksServer } from '@/lib/load-owner-payout-marks-server';
import { FeedDaoMembershipsProvider } from '@/hooks/use-protocol-dao-memberships';
import { accountIdsEqual } from '@/lib/account-match';
import type { ProtocolDaoMemberships } from '@/lib/protocol-dao-memberships';
import { PortfolioEssayLeave } from '@/components/portfolio/portfolio-essay-leave';
import { PortfolioDaoOrgChrome } from '@/components/portfolio/portfolio-dao-org-chrome';
import { PortfolioDeferredShelf } from '@/components/portfolio/portfolio-deferred-shelf';
import { PortfolioEndorsementFocusHost } from '@/components/portfolio/portfolio-endorsement-focus-host';
import { PortfolioIdentity } from '@/components/portfolio/portfolio-identity';
import { PortfolioLinks } from '@/components/portfolio/portfolio-links';
import { PortfolioShellRoot } from '@/components/portfolio/portfolio-shell-root';
import { PortfolioProfileSeed } from '@/components/portfolio/portfolio-profile-seed';
import { PortfolioSignalsShell } from '@/components/portfolio/portfolio-signals-shell';
import {
  seedPublicProfileFace,
  type PublicProfileFaceSeed,
} from '@/lib/public-profile-face-seed';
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
  // Signals and offers share the shell wait so they cannot insert above links.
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
  const [
    data,
    shell,
    signals,
    offersResult,
    profileRow,
    articlePresence,
    membershipsByAccount,
  ] = await Promise.all([
    fetchPublicPageData(accountId),
    shellPromise,
    fetchProfileSignals(accountId),
    loadPortfolioFaceOffers(accountId),
    loadProfileSearchRow(accountId),
    fetchAuthorArticlePresence(accountId),
    resolveDaoMembershipsForAccounts([accountId]).catch(() => ({})),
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
  const { daoContext, openJobs } = await daoPromise;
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
    ? (signals?.standingCount ?? data.stats.standingCount ?? 0)
    : 0;
  const seedCounts = {
    incoming: signals?.standingCount ?? 0,
    outgoing: signals?.standingWithCount ?? 0,
    mutual: signals?.mutualStandingCount ?? 0,
  };
  const jar = await cookies();
  const walletHintAccountId = walletAccountHintFromCookie(
    jar.get(APP_WALLET_ACCOUNT_HINT_COOKIE)?.value
  );
  const memberships =
    (membershipsByAccount as Record<string, ProtocolDaoMemberships>)[
      accountId.trim().toLowerCase()
    ] ?? null;
  const ownerPayoutMarks =
    walletHintAccountId && accountIdsEqual(walletHintAccountId, accountId)
      ? await loadOwnerPayoutMarksServer(accountId).catch(() => null)
      : null;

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
      />
      {seedPublicProfileFace({
        accountId,
        displayName: name,
        avatarUrl,
        bio: portfolioBio,
        kind: shell?.kind ?? null,
        isDao: daoEntity.isDao,
        moodId: mood.id as PublicProfileFaceSeed['moodId'],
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
        tags: identityTopics,
        photoCount: daoEntity.isDao
          ? (daoPage?.branding.photos.length ?? shell?.photos.length ?? 0)
          : (shell?.photos.length ?? 0),
        offers: offersResult.offers,
        offersKnown: offersResult.known,
        articlePresence,
        memberships,
        standingCount: signals?.standingCount,
        standingWithCount: signals?.standingWithCount,
        mutualStandingCount: signals?.mutualStandingCount,
        endorsementsReceivedCount: signals?.endorsementsReceivedCount,
        endorsementsGivenCount: signals?.endorsementsGivenCount,
        postCount,
        reputation: signals?.reputation?.reputation ?? null,
        reputationRank: signals?.reputation?.rank ?? null,
      })}
      <FeedDaoMembershipsProvider
        memberships={
          memberships ? { [accountId.trim().toLowerCase()]: memberships } : null
        }
      >
        <PortfolioShellRoot
          mood={mood}
          pageAccountId={accountId}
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
          reserveShelf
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
            aboutBio={
              daoEntity.isDao
                ? (daoPage?.branding.about ?? null)
                : (shell?.about ?? null)
            }
            fullBio={
              daoPage?.branding.purpose ?? daoPage?.configPurpose ?? null
            }
            lead={shell?.lead ?? daoPage?.branding.lead ?? null}
            tags={identityTopics}
            photoCount={
              daoEntity.isDao
                ? (daoPage?.branding.photos.length ?? shell?.photos.length ?? 0)
                : (shell?.photos.length ?? 0)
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
            articlePresence={articlePresence}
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
        </PortfolioShellRoot>
      </FeedDaoMembershipsProvider>
    </>
  );
}
