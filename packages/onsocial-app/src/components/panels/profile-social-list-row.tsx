'use client';

import Link from 'next/link';
import {
  Divider,
  ProtocolMotionArrow,
  standingIdentityLabel,
} from '@onsocial/ui';
import { StandingIdentity } from '@/components/profile/standing-identity';
import { usePersonPeekPress } from '@/components/profile/person-peek-host';
import { StandingRelationshipSignal } from '@/components/ui/standing-relationship-signal';
import { StandingToggle } from '@/components/ui/standing-toggle';
import { useStandingButtonClick } from '@/hooks/use-standing-button-click';
import { PostRichText } from '@/features/home/post-rich-text';
import { ProtocolNameTrailing } from '@/features/protocol/protocol-name-trailing';
import { DiscoverDirectoryActions } from '@/features/discover/discover-directory-actions';
import { discoverDirectoryActionVisibility } from '@/features/discover/discover-directory-action-visibility';
import { portfolioPath } from '@/lib/overlay-routes';
import { daoPath } from '@/lib/app-routes';
import { isDaoStandingTarget } from '@/lib/dao-standing-account';
import { offerLineLabel } from '@onsocial/sdk';
import { hiringLineLabel } from '@/lib/profile-jobs';
import type { ProfileListAccount } from '@/lib/profile-list-account';
import { personPeekTargetFromListAccount } from '@/lib/person-peek-target';
import { isProfileListAccountDisplayReady } from '@/lib/profile-list-display';
import { standingTimeMeta } from '@/lib/standing-list-meta';
import { formatFaceReputation } from '@/lib/profile-display';
import { formatProfileCount } from '@/lib/profile-social-standings';
import { seedPublicProfileFaceFromListAccount } from '@/lib/public-profile-face-seed';

export type ProfileStandingTimeMode = 'always' | 'viewer-only' | 'never';

export type ProfileSocialListDensity = 'ledger' | 'person';

export type ProfileSocialListSkeletonRowVariant =
  | 'standing'
  | 'person'
  | 'discover'
  | 'guild-member'
  | 'leaderboard';

function resolveStandingTimeMeta(
  account: ProfileListAccount,
  mode: ProfileStandingTimeMode
) {
  if (mode === 'never') return null;
  if (mode === 'viewer-only' && !account.viewerStanding) return null;
  return standingTimeMeta(account);
}

function accountLabel(account: ProfileListAccount): string {
  return standingIdentityLabel(account.accountId, account.name).label;
}

function MetricCount({
  value,
  tone,
}: {
  value: number;
  tone: 'standing' | 'solidarity' | 'endorse' | 'reputation';
}) {
  return (
    <span
      className={`standing-row-metric-value standing-row-metric-value--${tone}${
        value === 0 ? ' is-zero' : ''
      }`}
    >
      {formatProfileCount(value)}
    </span>
  );
}

function ProfileRowMetrics({
  account,
  isDao = false,
}: {
  account: ProfileListAccount;
  isDao?: boolean;
}) {
  if (isDao) {
    return (
      <div className="standing-row-metrics">
        <span
          className="standing-row-metric"
          aria-label={`${formatProfileCount(account.standingCount)} stand with them`}
        >
          <ProtocolMotionArrow static className="standing-row-metric-arrow" />
          <MetricCount value={account.standingCount} tone="standing" />
        </span>
      </div>
    );
  }

  return (
    <div className="standing-row-metrics">
      <span
        className="standing-row-metric"
        aria-label={`${formatProfileCount(account.standingCount)} stand with them`}
      >
        <ProtocolMotionArrow static className="standing-row-metric-arrow" />
        <MetricCount value={account.standingCount} tone="standing" />
      </span>
      <span
        className="standing-row-metric"
        aria-label={`They stand with ${formatProfileCount(account.standingWithCount)}`}
      >
        <MetricCount value={account.standingWithCount} tone="standing" />
        <ProtocolMotionArrow static className="standing-row-metric-arrow" />
      </span>
      <span className="standing-row-metric-sep" aria-hidden>
        ·
      </span>
      <span
        className="standing-row-metric"
        aria-label={`${formatProfileCount(account.mutualStandingCount)} solidarity connections`}
      >
        <ProtocolMotionArrow
          direction="in"
          static
          className="standing-row-metric-arrow standing-row-metric-arrow--solidarity"
        />
        <MetricCount value={account.mutualStandingCount} tone="solidarity" />
        <ProtocolMotionArrow
          static
          className="standing-row-metric-arrow standing-row-metric-arrow--solidarity"
        />
      </span>
      <span className="standing-row-metric-sep" aria-hidden>
        ·
      </span>
      <span
        className="standing-row-metric"
        aria-label={`${formatProfileCount(account.endorsementsReceivedCount)} endorsements received`}
      >
        <ProtocolMotionArrow
          static
          className="standing-row-metric-arrow standing-row-metric-arrow--endorse"
        />
        <MetricCount value={account.endorsementsReceivedCount} tone="endorse" />
      </span>
      <span
        className="standing-row-metric"
        aria-label={`${formatProfileCount(account.endorsementsGivenCount)} endorsements given`}
      >
        <MetricCount value={account.endorsementsGivenCount} tone="endorse" />
        <ProtocolMotionArrow
          static
          className="standing-row-metric-arrow standing-row-metric-arrow--endorse"
        />
      </span>
      {!isDao &&
      account.kind !== 'dao' &&
      typeof account.reputation === 'number' &&
      account.reputation > 0 ? (
        <>
          <span className="standing-row-metric-sep" aria-hidden>
            ·
          </span>
          <span
            className="standing-row-metric"
            aria-label={`Reputation ${formatFaceReputation(account.reputation)}`}
          >
            <ProtocolMotionArrow
              static
              className="standing-row-metric-arrow standing-row-metric-arrow--reputation"
            />
            <span className="standing-row-metric-value standing-row-metric-value--reputation">
              {formatFaceReputation(account.reputation)}
            </span>
          </span>
        </>
      ) : null}
    </div>
  );
}

export function ProfileSocialListSkeletonRow({
  rowVariant = 'standing',
}: {
  rowVariant?: ProfileSocialListSkeletonRowVariant;
}) {
  const showTimeShimmer =
    rowVariant === 'standing' || rowVariant === 'guild-member';
  const showLedgerShimmer =
    rowVariant === 'standing' || rowVariant === 'discover';
  const isGuildMember = rowVariant === 'guild-member';
  const isLeaderboard = rowVariant === 'leaderboard';

  if (isLeaderboard) {
    return (
      <div
        className="standing-row leaderboard-row leaderboard-row--skeleton standing-row--skeleton"
        aria-hidden
      >
        <div className="standing-row-main">
          <div className="leaderboard-row-rank" aria-hidden>
            <div className="standing-row-shimmer leaderboard-row-shimmer-rank" />
            <div className="standing-row-shimmer leaderboard-row-shimmer-rank-dense" />
          </div>
          <div className="standing-row-avatar standing-row-shimmer" />
          <div className="standing-row-copy">
            <div className="standing-row-shimmer standing-row-shimmer-line leaderboard-row-shimmer-name" />
            <div className="standing-row-shimmer standing-row-shimmer-line-bio leaderboard-row-shimmer-meta" />
          </div>
        </div>
        <div className="standing-row-aside leaderboard-row-aside">
          <div className="leaderboard-row-value">
            <div className="standing-row-shimmer leaderboard-row-shimmer-primary" />
            <div className="standing-row-shimmer leaderboard-row-shimmer-unit" />
          </div>
        </div>
      </div>
    );
  }

  if (isGuildMember) {
    return (
      <div
        className="standing-row guild-member-row guild-member-row--skeleton"
        aria-hidden
      >
        <div className="standing-row-main">
          <div className="standing-row-shimmer standing-row-avatar" />
          <div className="standing-row-copy">
            <span className="standing-row-head">
              <span className="standing-row-name-row guild-member-row-name-row">
                <div className="standing-row-shimmer standing-row-shimmer-line" />
                <div className="standing-row-shimmer standing-row-shimmer-pill guild-member-row-badge-shimmer" />
              </span>
              <div className="standing-row-shimmer standing-row-shimmer-line-sm" />
            </span>
          </div>
        </div>
        <div className="drops-discovery-head-trail">
          <div className="standing-row-shimmer standing-row-shimmer-time" />
          <div className="standing-row-shimmer guild-member-row-menu-shimmer" />
        </div>
      </div>
    );
  }

  return (
    <div
      className={`standing-row standing-row--skeleton${
        showLedgerShimmer ? ' standing-row--ledger' : ''
      }`}
      aria-hidden
    >
      <div className="standing-row-main">
        <div className="standing-row-avatar standing-row-shimmer" />
        <div className="standing-row-copy">
          <div className="standing-row-name-row standing-row-skeleton-name">
            <div className="standing-row-shimmer standing-row-shimmer-line" />
          </div>
          <div className="standing-row-skeleton-handle">
            <div className="standing-row-shimmer standing-row-shimmer-line-sm" />
          </div>
        </div>
      </div>
      <div className="standing-row-aside standing-row-aside--skeleton">
        {showTimeShimmer ? (
          <div className="standing-row-shimmer standing-row-shimmer-time" />
        ) : null}
        <div className="standing-row-shimmer standing-row-shimmer-pill" />
      </div>
      {showLedgerShimmer ? (
        <div className="standing-row-ledger">
          <div className="standing-row-skeleton-bio">
            <div className="standing-row-shimmer standing-row-shimmer-line-bio" />
          </div>
          <div className="standing-row-skeleton-metrics">
            <div className="standing-row-shimmer standing-row-shimmer-line-xs" />
          </div>
        </div>
      ) : null}
    </div>
  );
}

export function ProfileSocialListRow({
  account,
  showSolidarityBadge,
  standingTimeMode = 'always',
  density = 'ledger',
  viewerAccountId,
  canUpdateStanding,
  isPending,
  viewerRelationshipLoading,
  onUpdateStanding,
  directoryLine,
  asideTime,
  avatarPriority = 'lazy',
}: {
  account: ProfileListAccount;
  showSolidarityBadge?: boolean;
  standingTimeMode?: ProfileStandingTimeMode;
  /** Ledger is standings. Person is likes, fans, and other gesture rosters. */
  density?: ProfileSocialListDensity;
  viewerAccountId: string | null;
  canUpdateStanding?: boolean;
  isPending?: boolean;
  viewerRelationshipLoading?: boolean;
  onUpdateStanding?: (shouldStand: boolean) => void;
  /**
   * Offers / Hiring directory faces: face line replaces bio, and the aside
   * is See offers / See hiring only — no Standing toggle or standing-age chip.
   */
  directoryLine?: 'offers' | 'hiring';
  /**
   * Stamp in the shared aside. When set, it replaces the standing-since time
   * so a roster can keep this row and still show its own clock.
   */
  asideTime?: { label: string; description: string } | null;
  avatarPriority?: 'eager' | 'lazy';
}) {
  const ledger = density === 'ledger';
  const isDirectoryFace = Boolean(directoryLine);
  const displayReady = isProfileListAccountDisplayReady(account);
  const isDaoTarget = displayReady
    ? isDaoStandingTarget(account.accountId, account.isDao)
    : false;
  const peekPress = usePersonPeekPress(
    displayReady
      ? {
          ...personPeekTargetFromListAccount(account),
          isDao: isDaoTarget,
        }
      : null,
    () => {
      /* Tap keeps the row Link navigation. */
    }
  );

  const canShowViewerRelationship =
    Boolean(viewerAccountId) && viewerAccountId !== account.accountId;
  const isResolvingViewerRelationship = Boolean(
    canUpdateStanding &&
      onUpdateStanding &&
      viewerRelationshipLoading &&
      !isPending
  );
  const relationshipKnown =
    canShowViewerRelationship && !isResolvingViewerRelationship;
  const viewerStandsWithAccount =
    relationshipKnown && Boolean(account.viewerStanding);
  const theyStandWithViewer =
    relationshipKnown && Boolean(account.theyStandWithViewer);
  const sharedSolidarity =
    showSolidarityBadge && viewerStandsWithAccount && theyStandWithViewer;
  const showEndorsedYou =
    relationshipKnown && Boolean(account.targetEndorsedViewer);
  const showEndorsedThem = relationshipKnown && Boolean(account.viewerEndorsed);
  const rowLabel = accountLabel(account);
  const standButton = useStandingButtonClick({
    subjectLabel: rowLabel,
    viewerStanding: viewerStandsWithAccount,
    pending: Boolean(isPending),
    onStand: () => onUpdateStanding?.(true),
    onStepBack: () => onUpdateStanding?.(false),
  });

  if (!displayReady) {
    return (
      <ProfileSocialListSkeletonRow
        rowVariant={ledger ? 'standing' : 'person'}
      />
    );
  }

  seedPublicProfileFaceFromListAccount(account, viewerAccountId);

  const bio = account.bio?.trim();
  const hiringHint =
    (account.openJobsCount ?? 0) > 0
      ? hiringLineLabel(account.openJobsCount ?? 0)
      : null;
  const offerHint =
    (account.offerCount ?? 0) > 0
      ? offerLineLabel(account.offerCount ?? 0)
      : null;
  const directoryFaceLine = account.faceLine?.trim() || null;
  const directoryFallback =
    directoryLine === 'offers'
      ? offerHint
      : directoryLine === 'hiring'
        ? hiringHint
        : null;
  const timeMeta =
    asideTime !== undefined
      ? asideTime
      : isDirectoryFace || isResolvingViewerRelationship
        ? null
        : resolveStandingTimeMeta(account, standingTimeMode);
  const showStandingAction =
    !isDirectoryFace &&
    !isResolvingViewerRelationship &&
    Boolean(canUpdateStanding && onUpdateStanding);
  const showStandingAsideShimmer =
    !isDirectoryFace && isResolvingViewerRelationship;
  const showRelationshipSignals =
    ledger &&
    (sharedSolidarity ||
      theyStandWithViewer ||
      showEndorsedYou ||
      showEndorsedThem);
  const moodId = account.moodId ?? 'protocol';
  const targetHref = isDaoTarget
    ? daoPath(account.accountId)
    : portfolioPath(account.accountId);
  const targetAriaLabel = isDaoTarget
    ? `View ${accountLabel(account)} DAO`
    : `View ${accountLabel(account)}'s profile`;
  const directoryActions = directoryLine
    ? discoverDirectoryActionVisibility(account, directoryLine)
    : null;
  const showDirectoryActions = Boolean(
    directoryActions && (directoryActions.offers || directoryActions.hiring)
  );

  const rowHit = (
    <Link
      href={targetHref}
      className="standing-row-hit"
      scroll={false}
      aria-label={targetAriaLabel}
      onPointerDown={peekPress.onPointerDown}
      onPointerMove={peekPress.onPointerMove}
      onPointerUp={peekPress.onPointerUp}
      onPointerCancel={peekPress.onPointerCancel}
      onClick={peekPress.onClick}
      onContextMenu={peekPress.onContextMenu}
    />
  );

  return (
    <div
      className={`standing-row${isDaoTarget ? ' standing-row--dao' : ''}${
        ledger ? ' standing-row--ledger' : ''
      }`}
    >
      {ledger ? rowHit : null}
      <div className="standing-row-main">
        {!ledger ? rowHit : null}
        <StandingIdentity
          accountId={account.accountId}
          profileName={account.name}
          avatarUrl={account.avatarUrl}
          kind={account.kind}
          isDao={isDaoTarget}
          avatarClassName="standing-row-avatar-slot"
          priority={avatarPriority}
          copyLeading={
            showRelationshipSignals ? (
              <div className="standing-row-signals">
                {sharedSolidarity ? (
                  <StandingRelationshipSignal
                    label="Solidarity"
                    tone="solidarity"
                    title="You both stand with each other"
                  />
                ) : theyStandWithViewer ? (
                  <StandingRelationshipSignal
                    label="Stands with you"
                    tone="standing"
                    title="This account stands with you"
                  />
                ) : null}
                {showEndorsedYou ? (
                  <StandingRelationshipSignal
                    label="Endorsed you"
                    tone="endorse"
                    title="This account has endorsed you"
                  />
                ) : null}
                {showEndorsedThem ? (
                  <StandingRelationshipSignal
                    label="Endorsed"
                    tone="endorse"
                    title="You endorsed this account"
                  />
                ) : null}
              </div>
            ) : null
          }
          nameTrailing={
            <ProtocolNameTrailing
              accountId={account.accountId}
              isDao={isDaoTarget}
              moodId={moodId}
            />
          }
        />
      </div>

      <div
        className={`standing-row-aside${
          !timeMeta &&
          !showStandingAction &&
          !showStandingAsideShimmer &&
          !showDirectoryActions
            ? ' is-empty'
            : ''
        }`}
      >
        {showDirectoryActions && directoryLine ? (
          <DiscoverDirectoryActions account={account} face={directoryLine} />
        ) : null}
        {timeMeta ? (
          <span className="standing-row-time" aria-label={timeMeta.description}>
            {timeMeta.label}
          </span>
        ) : null}
        {showStandingAsideShimmer ? (
          <span
            className="standing-row-shimmer standing-row-shimmer-pill"
            aria-hidden
          />
        ) : showStandingAction && onUpdateStanding ? (
          <button
            type="button"
            className={`standing-action os-disabled-ink group${standButton.standButtonClassSuffix}`}
            disabled={isPending}
            onClick={standButton.onClick}
            onBlur={standButton.onBlur}
            aria-label={standButton.standAriaLabel}
          >
            <StandingToggle
              active={viewerStandsWithAccount}
              pending={isPending}
              armedStepBack={standButton.armedStepBack}
            />
          </button>
        ) : null}
      </div>

      {ledger ? (
        <div className="standing-row-ledger">
          {directoryLine ? (
            directoryFaceLine || directoryFallback ? (
              <span className="standing-row-bio">
                {directoryFaceLine || directoryFallback}
              </span>
            ) : null
          ) : (
            <>
              {bio ? (
                <span className="standing-row-bio">
                  <PostRichText
                    text={bio}
                    emptyFallback=""
                    showLinkIcon
                    inlineMarks
                  />
                </span>
              ) : null}
              {offerHint ? (
                <span className="standing-row-bio standing-row-offer">
                  {offerHint}
                </span>
              ) : null}
              {hiringHint ? (
                <span className="standing-row-bio standing-row-hiring">
                  {hiringHint}
                </span>
              ) : null}
            </>
          )}
          <ProfileRowMetrics account={account} isDao={isDaoTarget} />
        </div>
      ) : null}
    </div>
  );
}

export function ProfileSocialListSkeleton({
  count = 6,
  variant = 'full',
  rowVariant = 'standing',
}: {
  count?: number;
  variant?: 'full' | 'append';
  rowVariant?: ProfileSocialListSkeletonRowVariant;
}) {
  const isLeaderboard = rowVariant === 'leaderboard';

  return (
    <div
      className={`standing-list${isLeaderboard ? ' leaderboard-list' : ''} standing-list-skeleton${
        variant === 'append' ? ' standing-list-skeleton--append' : ''
      }`}
      aria-hidden
    >
      {Array.from({ length: count }, (_, index) => (
        <div key={index}>
          {!isLeaderboard && (index > 0 || variant === 'append') ? (
            <Divider variant="item" />
          ) : null}
          <ProfileSocialListSkeletonRow rowVariant={rowVariant} />
        </div>
      ))}
    </div>
  );
}
