'use client';

import Link from 'next/link';
import type { PostRow } from '@onsocial/sdk';
import {
  Divider,
  RepeatIcon,
  standingIdentityLabel,
  type ProfileAvatarPriority,
} from '@onsocial/ui';
import { StandingIdentity } from '@/components/profile/standing-identity';
import { usePersonPeekPress } from '@/components/profile/person-peek-host';
import {
  peekPostAuthorBio,
  peekPostAuthorKind,
} from '@/hooks/use-post-author-profiles';
import type { MouseEvent, ReactNode } from 'react';
import {
  isUnmodifiedPrimaryClick,
  usePostThreadLayer,
} from '@/features/home/post-thread-layer';
import { collectionCreatorFaceSeed } from '@/features/scarces/collection-creator-face';
import { DropPlaceLink } from '@/features/scarces/drop-place-open';
import type { CollectionView } from '@/features/scarces/collections-data';
import { parseInAppDropLayerHref } from '@/lib/app-routes';
import {
  isAppPostSheetHref,
  parseGuildPostLayerHref,
  parseInAppPostLayerHref,
} from '@/lib/post-routes';
import { warmGuildChannelTitles } from '@/lib/guild-channel-titles';
import { onPressIntent } from '@/lib/press-intent';
import { threadContentPath, warmThreadOpen } from '@/lib/thread-first-page';
import { ProtocolNameTrailing } from '@/features/protocol/protocol-name-trailing';
import type { PostRelationContext } from '@/lib/post-relation';
import {
  formatLauncherRelationTarget,
  launcherRelationLead,
} from '@/lib/launcher-post-peek';

function warmPeekThread(href: string) {
  const personal = parseInAppPostLayerHref(href);
  if (personal) {
    void warmThreadOpen(threadContentPath(personal), 'personal');
    return;
  }
  const guild = parseGuildPostLayerHref(href);
  if (!guild) return;
  void warmThreadOpen(threadContentPath(guild), 'guild');
  warmGuildChannelTitles(guild.groupId);
}

function LauncherPeekRelation({
  relation,
  targetProfileName,
}: {
  relation: PostRelationContext;
  targetProfileName?: string | null;
}) {
  if (relation.kind === 'repost') {
    return (
      <span className="launcher-home-peek-relation">
        <RepeatIcon className="launcher-home-peek-relation-icon" aria-hidden />
        {relation.label}
      </span>
    );
  }

  const target = formatLauncherRelationTarget(
    relation.handle,
    targetProfileName
  );

  return (
    <span className="launcher-home-peek-relation">
      {relation.verb}{' '}
      {target.name ? (
        <span className="launcher-home-peek-relation-name">{target.name}</span>
      ) : (
        <span className="launcher-home-peek-relation-handle">
          @{target.handle}
        </span>
      )}
    </span>
  );
}

function LauncherSocialPeekSkeletonRow({
  variant = 'post',
}: {
  variant?: 'post' | 'face';
}) {
  return (
    <div
      className="standing-row standing-row--skeleton launcher-home-peek-row"
      aria-hidden
    >
      <div className="standing-row-main">
        <div className="standing-row-avatar standing-row-shimmer" />
        <div className="standing-row-copy">
          <div className="standing-row-shimmer standing-row-shimmer-line" />
          {variant === 'post' ? (
            <>
              <div className="standing-row-shimmer standing-row-shimmer-line-sm" />
              <div className="standing-row-shimmer standing-row-shimmer-line-bio" />
            </>
          ) : null}
        </div>
      </div>
      <div className="standing-row-aside">
        <div className="standing-row-shimmer standing-row-shimmer-time" />
      </div>
    </div>
  );
}

/** Layout-accurate shimmer while launcher social peeks load. */
export function LauncherSocialPeekSkeleton({
  count = 5,
  variant = 'post',
}: {
  count?: number;
  /** `face` = identity + time only (Moving Active). */
  variant?: 'post' | 'face';
}) {
  return (
    <div
      className="standing-list launcher-home-peeks standing-list-skeleton"
      aria-busy="true"
      aria-label="Loading latest"
    >
      {Array.from({ length: count }, (_, index) => (
        <div key={index}>
          {index > 0 ? <Divider variant="item" /> : null}
          <LauncherSocialPeekSkeletonRow variant={variant} />
        </div>
      ))}
    </div>
  );
}

export function LauncherSocialPeekList({
  children,
  'aria-label': ariaLabel,
  footer,
}: {
  children: ReactNode;
  'aria-label': string;
  footer?: ReactNode;
}) {
  return (
    <div className="standing-list launcher-home-peeks" aria-label={ariaLabel}>
      {children}
      {footer}
    </div>
  );
}

export function LauncherSocialPeekRow({
  href,
  accountId,
  profileName,
  avatarUrl,
  contextLabel,
  timeLabel,
  timeTitle,
  timeDateTime,
  reserveTime = false,
  excerpt,
  relation,
  repostAttribution,
  relationTargetProfileName,
  overlayRoot = null,
  seedReplies = null,
  dropInitial = null,
  showDivider = false,
  priority = 'lazy',
}: {
  href: string;
  accountId: string;
  profileName?: string | null;
  avatarUrl?: string | null;
  contextLabel?: string | null;
  timeLabel: string | null;
  timeTitle?: string | null;
  /** ISO instant for `<time dateTime>` when the stamp is a real moment. */
  timeDateTime?: string | null;
  /** Keep the aside seat when the stamp is missing (Moving peeks). */
  reserveTime?: boolean;
  excerpt?: string | null;
  relation?: PostRelationContext | null;
  repostAttribution?: string | null;
  relationTargetProfileName?: string | null;
  /** Seed the overlay thread when this row is the post being opened. */
  overlayRoot?: PostRow | null;
  /** Seed replies for parent+focus opens (Talked about / Guilds Latest). */
  seedReplies?: PostRow[] | null;
  /** Seed the drop place when this row opens a collection. */
  dropInitial?: CollectionView | null;
  showDivider?: boolean;
  priority?: ProfileAvatarPriority;
}) {
  const dropCreator = collectionCreatorFaceSeed({
    displayName: profileName,
    avatarUrl,
  });
  const { openPostThread } = usePostThreadLayer();
  const dropHref = parseInAppDropLayerHref(href) ? href : null;
  const personPeekable = !dropHref && !isAppPostSheetHref(href);
  const peekPress = usePersonPeekPress(
    personPeekable
      ? {
          accountId,
          name: profileName,
          avatarUrl,
          kind: peekPostAuthorKind(accountId) ?? null,
          bio: peekPostAuthorBio(accountId) ?? null,
        }
      : null,
    () => {
      /* Tap keeps Link navigation for portfolio faces. */
    }
  );
  const { label } = standingIdentityLabel(accountId, profileName);
  const relationLead = launcherRelationLead({
    relation,
    repostAttribution,
    relationTargetProfileName,
  });
  const why = contextLabel?.trim() || '';
  const line = excerpt?.trim() || '';
  const ariaLabel = [relationLead, label, why || null, line || null, timeLabel]
    .filter(Boolean)
    .join(' · ');

  return (
    <>
      {showDivider ? <Divider variant="item" /> : null}
      <div className="standing-row launcher-home-peek-row">
        <div className="standing-row-main">
          {dropHref ? (
            <DropPlaceLink
              href={dropHref}
              initial={dropInitial}
              initialCreator={dropCreator}
              className="standing-row-hit"
              aria-label={ariaLabel}
            />
          ) : personPeekable ? (
            <Link
              href={href}
              className="standing-row-hit"
              scroll={false}
              aria-label={ariaLabel}
              onPointerDown={peekPress.onPointerDown}
              onPointerMove={peekPress.onPointerMove}
              onPointerUp={peekPress.onPointerUp}
              onPointerCancel={peekPress.onPointerCancel}
              onClick={peekPress.onClick}
              onContextMenu={peekPress.onContextMenu}
            />
          ) : (
            <Link
              href={href}
              className="standing-row-hit"
              scroll={false}
              prefetch={false}
              aria-label={ariaLabel}
              onPointerDown={(event) => {
                if (!event.isPrimary || event.button !== 0) return;
                onPressIntent(event, () => warmPeekThread(href));
              }}
              onClick={(event: MouseEvent<HTMLAnchorElement>) => {
                if (!isUnmodifiedPrimaryClick(event)) return;
                if (!isAppPostSheetHref(href)) return;
                event.preventDefault();
                event.stopPropagation();
                openPostThread({
                  href,
                  root: overlayRoot,
                  seedReplies,
                });
              }}
              onNavigate={(event) => {
                if (!isAppPostSheetHref(href)) return;
                event.preventDefault();
                openPostThread({
                  href,
                  root: overlayRoot,
                  seedReplies,
                });
              }}
            />
          )}
          <StandingIdentity
            accountId={accountId}
            profileName={profileName}
            avatarUrl={avatarUrl}
            size="sm"
            showHandle={false}
            priority={priority}
            nameTrailing={<ProtocolNameTrailing accountId={accountId} />}
            copyLeading={
              repostAttribution ? (
                <span className="launcher-home-peek-relation">
                  <RepeatIcon
                    className="launcher-home-peek-relation-icon"
                    aria-hidden
                  />
                  {repostAttribution}
                </span>
              ) : relation ? (
                <LauncherPeekRelation
                  relation={relation}
                  targetProfileName={relationTargetProfileName}
                />
              ) : null
            }
          >
            {why ? (
              <span className="launcher-home-peek-context">{why}</span>
            ) : null}
            {line ? (
              <span className="launcher-home-peek-excerpt">{line}</span>
            ) : null}
          </StandingIdentity>
        </div>
        {timeLabel || reserveTime ? (
          <div className="standing-row-aside">
            {timeLabel && timeDateTime ? (
              <time
                className="standing-row-time"
                dateTime={timeDateTime}
                title={timeTitle ?? undefined}
              >
                {timeLabel}
              </time>
            ) : timeLabel ? (
              <span
                className="standing-row-time"
                title={timeTitle ?? undefined}
              >
                {timeLabel}
              </span>
            ) : (
              <span className="standing-row-time" aria-hidden>
                {'\u00a0'}
              </span>
            )}
          </div>
        ) : null}
      </div>
    </>
  );
}
