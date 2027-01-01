'use client';

import { useMemo, useRef, type RefObject } from 'react';
import type { ComponentType, ReactNode } from 'react';
import {
  Divider,
  FireBFillIcon,
  FireFillIcon,
  GiftFillIcon,
  HeartFillIcon,
  HomeFillIcon,
  InformationCircleFillIcon,
  MessageFillIcon,
  NoteTextFillIcon,
  RepeatIcon,
  ShopFillIcon,
  StarMovingFillIcon,
  StarsCFillIcon,
  UserFillIcon,
  UsersFillIcon,
  standingIdentityLabel,
  profileAvatarPriorityForIndex,
} from '@onsocial/ui';
import { StandingIdentity } from '@/components/profile/standing-identity';
import type { Notification } from '@onsocial/sdk';
import type { PostAuthorProfile } from '@/hooks/use-post-author-profiles';
import {
  formatNotificationTime,
  isSystemNotification,
  notificationActivityBadgeKind,
  notificationLeadAccountId,
  notificationDetail,
  notificationSnippetKey,
  notificationSnippetPostRef,
  notificationSystemChrome,
  type NotificationActivityBadgeKind,
  type NotificationSystemFamily,
} from '@/lib/notification-display';
import { guildDisplayName } from '@/features/guilds/guild-card-display';
import { PostRichText } from '@/features/home/post-rich-text';
import { ProtocolNameTrailing } from '@/features/protocol/protocol-name-trailing';
import {
  activityGroupVerb,
  groupActivityNotifications,
} from '@/lib/activity-notification-groups';
import { onPressIntent } from '@/lib/press-intent';
import { prefetchProfilePlace } from '@/lib/profile-place-prefetch';
import { seedPublicProfileFace } from '@/lib/public-profile-face-seed';
import {
  buildNotificationDayRows,
  notificationRowKey,
} from '@/lib/notification-day-rows';
import { useFeedWindow } from '@/features/home/use-feed-window';
import { NOTIFICATION_ANCHOR_QUERY } from '@/features/home/home-feed-scroll-anchor';
import { useListScrollRestore } from '@/hooks/use-list-scroll-restore';
import type { ListScrollMemory } from '@/lib/list-scroll-restore';
import { displayName } from '@/lib/profile-display';
import './notification-activity-badges.css';

const ACTIVITY_BADGE_INK: Record<NotificationActivityBadgeKind, string> = {
  like: 'var(--protocol-red, #f25c5c)',
  mention: 'var(--signal-standing, #5ecf9a)',
  reply: 'var(--signal-standing, #5ecf9a)',
  quote: 'var(--signal-reputation, var(--protocol-green, #00ec97))',
  repost: 'var(--signal-reputation, var(--protocol-green, #00ec97))',
  stand: 'var(--signal-standing, #5ecf9a)',
  endorse: 'var(--signal-endorse, #dab872)',
  anniversary: 'var(--signal-endorse, #dab872)',
  support: 'var(--signal-reputation, var(--protocol-green, #00ec97))',
  invite: 'var(--signal-standing, #5ecf9a)',
  proposal: '#64748b',
  sale: 'var(--signal-reputation, var(--protocol-green, #00ec97))',
  boost: 'var(--protocol-amber, #f5a524)',
};

type FillIcon = ComponentType<{ className?: string; 'aria-hidden'?: boolean }>;

const SYSTEM_FAMILY_ICON: Record<NotificationSystemFamily, FillIcon> = {
  boost: FireFillIcon,
  collect: GiftFillIcon,
  dao: HomeFillIcon,
  scarces: ShopFillIcon,
  guild: UsersFillIcon,
  app: InformationCircleFillIcon,
  onsocial: StarsCFillIcon,
  activity: InformationCircleFillIcon,
};

const SOCIAL_BADGE_ICON: Record<NotificationActivityBadgeKind, FillIcon> = {
  like: HeartFillIcon,
  mention: MessageFillIcon,
  reply: MessageFillIcon,
  quote: NoteTextFillIcon,
  repost: RepeatIcon,
  stand: UserFillIcon,
  endorse: StarMovingFillIcon,
  anniversary: StarsCFillIcon,
  support: GiftFillIcon,
  invite: UsersFillIcon,
  proposal: HomeFillIcon,
  sale: ShopFillIcon,
  boost: FireBFillIcon,
};

function NotificationActivitySkeletonRow() {
  return (
    <div
      className="standing-row standing-row--skeleton notifications-activity-row--skeleton"
      aria-hidden
    >
      <div className="standing-row-main">
        <div className="standing-row-avatar standing-row-shimmer" />
        <div className="standing-row-copy">
          <div className="standing-row-name-row">
            <div className="standing-row-shimmer standing-row-shimmer-line" />
          </div>
          <div className="standing-row-shimmer standing-row-shimmer-line-sm" />
        </div>
      </div>
      <div className="standing-row-aside">
        <div className="standing-row-shimmer standing-row-shimmer-time" />
      </div>
    </div>
  );
}

/** Standing-style shimmer while the inbox loads. */
export function NotificationActivitySkeleton({
  count = 6,
}: {
  count?: number;
}) {
  return (
    <div
      className="standing-list notifications-activity-list standing-list-skeleton"
      aria-busy="true"
      aria-label="Loading activity"
    >
      {Array.from({ length: count }, (_, index) => (
        <div key={index}>
          {index > 0 ? <Divider variant="item" /> : null}
          <NotificationActivitySkeletonRow />
        </div>
      ))}
    </div>
  );
}

function SystemMark({ family }: { family: NotificationSystemFamily }) {
  const Icon = SYSTEM_FAMILY_ICON[family];
  return (
    <span
      className={`notifications-activity-mark notifications-activity-mark--${family}`}
      aria-hidden
    >
      <Icon className="notifications-activity-mark-icon" />
    </span>
  );
}

function ActivityTypeBadge({ kind }: { kind: NotificationActivityBadgeKind }) {
  const Icon = SOCIAL_BADGE_ICON[kind];
  return (
    <span
      className={`notifications-activity-badge notifications-activity-badge--${kind}`}
      data-activity-badge={kind}
      style={{
        backgroundColor: 'var(--bg, rgb(var(--bg-rgb) / 1))',
        color: ACTIVITY_BADGE_INK[kind],
      }}
    >
      <Icon className="notifications-activity-badge-icon" />
    </span>
  );
}

function ActivityVerb({ verb }: { verb: string }) {
  return <span className="notifications-activity-verb">{verb}</span>;
}

function ActivityFeedIdentity({
  accountId,
  profileName,
}: {
  accountId: string;
  profileName?: string | null;
}) {
  const { name, handle } = standingIdentityLabel(accountId, profileName);
  return (
    <>
      <ProtocolNameTrailing accountId={accountId} />
      {name ? (
        <span className="post-identity-handle" title={`@${handle}`}>
          @{handle}
        </span>
      ) : null}
    </>
  );
}

function ActivityHint({
  place,
  snippet,
}: {
  place?: string | null;
  snippet?: string | null;
}) {
  if (!place && !snippet) return null;
  return (
    <span className="standing-row-bio notifications-activity-snippet">
      {place ? (
        <span className="notifications-activity-place">{place}</span>
      ) : null}
      {place && snippet ? (
        <span className="standing-row-sep" aria-hidden>
          ·
        </span>
      ) : null}
      {snippet ? (
        <PostRichText text={snippet} interactive={false} emptyFallback="" />
      ) : null}
    </span>
  );
}

/**
 * Hybrid Activity rows:
 * - Social / DAO identity → standing lead + verb
 * - System → Mage family mark + family title + action
 * Time + unread pip as one aside cluster. No explorer on the list.
 */
export function NotificationActivityRows({
  items,
  profiles,
  guildNames,
  collectionNames,
  postSnippets,
  onOpen,
  refreshing = false,
  scrollRootRef,
  scrollMemoryRef,
  scrollRevision,
}: {
  items: Notification[];
  profiles: Record<string, PostAuthorProfile>;
  guildNames?: Record<string, string>;
  collectionNames?: Record<string, string>;
  postSnippets?: Record<string, string>;
  onOpen: (items: Notification[]) => void;
  refreshing?: boolean;
  scrollRootRef: RefObject<HTMLElement | null>;
  scrollMemoryRef: RefObject<ListScrollMemory>;
  scrollRevision: string;
}) {
  // Restore before the window records a line. The rows are children of the
  // panel, and a parent layout effect runs after this list has already
  // captured the pre-restore scroll.
  useListScrollRestore(scrollRootRef, scrollMemoryRef, scrollRevision);

  const rows = useMemo(
    () =>
      buildNotificationDayRows(
        groupActivityNotifications(items).map((group) => ({
          ...group[0],
          group,
        }))
      ),
    [items]
  );

  /*
   * List windowing — same core as the feed and thread panels: past the row
   * threshold, far rows collapse into spacers so a long inbox stops paying
   * DOM cost for offscreen history. Rows are short (~76px estimate vs the
   * feed's 320); the measured cache corrects it after first paint.
   */
  const rowKeys = useMemo(() => rows.map(notificationRowKey), [rows]);
  const listRef = useRef<HTMLDivElement | null>(null);
  const { windowed, start, end, topSpacer, bottomSpacer, registerRow } =
    useFeedWindow({
      keys: rowKeys,
      hostRef: listRef,
      anchorQuery: NOTIFICATION_ANCHOR_QUERY,
      estimate: 76,
    });

  return (
    <div
      className={`standing-list notifications-activity-list${
        refreshing ? ' notifications-activity-list--refreshing' : ''
      }`}
      role="list"
      aria-busy={refreshing || undefined}
      ref={listRef}
    >
      {windowed && topSpacer > 0 ? (
        <div
          style={{ height: topSpacer }}
          aria-hidden="true"
          data-feed-window-spacer="top"
        />
      ) : null}
      {rows.slice(start, end).map((row, sliceIndex) => {
        const index = start + sliceIndex;
        if (row.kind === 'day') {
          return (
            <div
              key={row.key}
              ref={registerRow(row.key)}
              data-notification-key={row.key}
              className="notifications-activity-day"
              aria-label={row.label}
            >
              <span>{row.label}</span>
            </div>
          );
        }

        const item = row.item;
        const group = item.group;
        const previous = index > 0 ? rows[index - 1] : null;
        const leadAccount = notificationLeadAccountId(item);
        const system = !leadAccount && isSystemNotification(item);
        const when = formatNotificationTime(item.createdAt);
        const unread = group.some((member) => !member.read);
        const verb = activityGroupVerb(group);
        const {
          placeAccountId,
          placeGroupId,
          placeCollectionId,
          snippet: contextSnippet,
        } = notificationDetail(item);
        const snippetRef = notificationSnippetPostRef(item);
        const snippet =
          contextSnippet ??
          (snippetRef
            ? postSnippets?.[
                notificationSnippetKey(snippetRef.author, snippetRef.postId)
              ]
            : null);
        const placeProfile = placeAccountId
          ? profiles[placeAccountId]
          : undefined;
        const placeName = placeAccountId
          ? displayName(placeAccountId, placeProfile?.displayName)
          : placeGroupId
            ? guildNames?.[placeGroupId] || guildDisplayName(null, placeGroupId)
            : placeCollectionId
              ? collectionNames?.[placeCollectionId] || placeCollectionId
              : null;

        let ariaLead: string;
        let body: ReactNode;

        const badgeKind = notificationActivityBadgeKind(item);

        if (system) {
          const chrome = notificationSystemChrome(item);
          ariaLead = `${chrome.familyLabel}, ${chrome.action}`;
          body = (
            <>
              <SystemMark family={chrome.family} />
              <div className="standing-row-copy notifications-activity-system">
                <span className="standing-row-name-row">
                  <span className="standing-row-name">
                    {chrome.familyLabel}
                  </span>
                </span>
                <ActivityVerb verb={chrome.action} />
                <ActivityHint place={placeName} snippet={snippet} />
              </div>
            </>
          );
        } else {
          const profile = leadAccount ? profiles[leadAccount] : undefined;
          const name = leadAccount
            ? displayName(leadAccount, profile?.displayName)
            : 'OnSocial';
          const identityLabel = leadAccount
            ? standingIdentityLabel(leadAccount, profile?.displayName).label
            : name;
          ariaLead = [identityLabel, verb, placeName]
            .filter(Boolean)
            .join(', ');
          body = leadAccount ? (
            <StandingIdentity
              accountId={leadAccount}
              profileName={profile?.displayName}
              avatarUrl={profile?.avatarUrl}
              showHandle={false}
              priority={profileAvatarPriorityForIndex(index)}
              avatarBadge={
                badgeKind ? <ActivityTypeBadge kind={badgeKind} /> : null
              }
              nameTrailing={
                <ActivityFeedIdentity
                  accountId={leadAccount}
                  profileName={profile?.displayName}
                />
              }
            >
              <ActivityVerb verb={verb} />
              <ActivityHint place={placeName} snippet={snippet} />
            </StandingIdentity>
          ) : (
            <>
              <SystemMark family="activity" />
              <div className="standing-row-copy notifications-activity-system">
                <span className="standing-row-name-row">
                  <span className="standing-row-name">{identityLabel}</span>
                </span>
                <ActivityVerb verb={verb} />
                <ActivityHint place={placeName} snippet={snippet} />
              </div>
            </>
          );
        }

        const aria = [unread ? 'Unread' : null, ariaLead, when.label || null]
          .filter(Boolean)
          .join(', ');

        const warmActivityActor = () => {
          if (!leadAccount) return;
          const profile = profiles[leadAccount];
          if (profile) {
            seedPublicProfileFace({
              accountId: leadAccount,
              displayName: profile.displayName ?? null,
              avatarUrl: profile.avatarUrl ?? null,
              bio: profile.bio ?? null,
              kind: profile.kind ?? null,
              industry: profile.industry ?? null,
            });
          }
          void prefetchProfilePlace(leadAccount);
        };

        return (
          <div
            key={item.id}
            ref={registerRow(item.id)}
            data-notification-key={item.id}
            role="listitem"
          >
            {previous?.kind === 'item' ? <Divider variant="item" /> : null}
            <div className="standing-row notifications-activity-row">
              <div className="standing-row-main">
                <button
                  type="button"
                  className="standing-row-hit"
                  aria-label={aria}
                  onPointerEnter={leadAccount ? warmActivityActor : undefined}
                  onFocus={leadAccount ? warmActivityActor : undefined}
                  onPointerDown={
                    leadAccount
                      ? (event) => {
                          onPressIntent(event.nativeEvent, warmActivityActor);
                        }
                      : undefined
                  }
                  onClick={() => onOpen(group)}
                />
                {body}
              </div>
              <div className="standing-row-aside">
                <span className="notifications-activity-meta">
                  {when.label ? (
                    <span
                      className="standing-row-time"
                      title={when.title || undefined}
                    >
                      {when.label}
                    </span>
                  ) : null}
                  {unread ? (
                    <span className="notifications-activity-pip" aria-hidden />
                  ) : null}
                </span>
              </div>
            </div>
          </div>
        );
      })}
      {windowed && bottomSpacer > 0 ? (
        <div
          style={{ height: bottomSpacer }}
          aria-hidden="true"
          data-feed-window-spacer="bottom"
        />
      ) : null}
    </div>
  );
}
