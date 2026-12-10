'use client';

import { indexerTimestampMs } from '@onsocial/sdk';
import Link from 'next/link';
import { useCallback, useState } from 'react';
import {
  Divider,
  OsHugSheet,
  ProtocolMotionArrow,
  normalizeSocialTimestamp,
  useScrollLock,
} from '@onsocial/ui';
import { SheetFactCopy, SheetFactRow, SheetFactSection } from '@onsocial/ui';
import {
  guildModeDescription,
  guildModeLabel,
} from '@/features/guilds/guild-card-display';
import { guildMemberTimeMeta } from '@/features/guilds/guild-member-time-meta';
import { usePostAuthorProfiles } from '@/hooks/use-post-author-profiles';
import { portfolioPath } from '@/lib/overlay-routes';
import {
  formatCompactCount,
  formatPageDrawerJoinedFullLabel,
} from '@/lib/page-drawer-meta';
import { displayName, fallbackLabel } from '@/lib/profile-display';
import { SHEET_Z } from '@/lib/sheet-z';
import { topicLabel } from '@/lib/topic-slug';

interface GuildFactsSheetProps {
  open: boolean;
  onClose: () => void;
  groupId: string;
  guildName: string;
  accessGated: boolean;
  memberDriven: boolean;
  memberCount: number;
  isMember: boolean;
  isOwner: boolean;
  isAdmin: boolean;
  canModerate: boolean;
  joinPending: boolean;
  ownerId?: string | null;
  memberJoinedAt?: string | number | null;
  createdAt?: number | null;
  postCount?: number | null;
  roomCount?: number | null;
  topics?: string[];
  onOpenMembers: () => void;
  /** Open members without playing this sheet's close slide. */
  onHandoffMembers?: () => void;
}

function viewerStatusLabel(input: {
  isMember: boolean;
  isOwner: boolean;
  isAdmin: boolean;
  canModerate: boolean;
  joinPending: boolean;
  memberDriven: boolean;
}): string {
  if (input.joinPending) {
    return input.memberDriven ? 'Proposal pending' : 'Request pending';
  }
  if (!input.isMember) return 'Not a member';
  if (input.isOwner) return 'Owner';
  if (input.isAdmin) return 'Admin';
  if (input.canModerate) return 'Moderator';
  return 'Member';
}

function sameCalendarDay(
  left: string | number | null | undefined,
  right: string | number | null | undefined
): boolean {
  const a = normalizeSocialTimestamp(indexerTimestampMs(left));
  const b = normalizeSocialTimestamp(indexerTimestampMs(right));
  if (a == null || b == null) return false;
  const da = new Date(a);
  const db = new Date(b);
  return (
    da.getFullYear() === db.getFullYear() &&
    da.getMonth() === db.getMonth() &&
    da.getDate() === db.getDate()
  );
}

/**
 * Guild twin of account Joined facts — mode, membership, roster entry.
 * Opened from the hero meta info control (not the Joined action).
 */
export function GuildFactsSheet({
  open,
  onClose,
  groupId,
  guildName,
  accessGated,
  memberDriven,
  memberCount,
  isMember,
  isOwner,
  isAdmin,
  canModerate,
  joinPending,
  ownerId = null,
  memberJoinedAt,
  createdAt,
  postCount,
  roomCount,
  topics = [],
  onOpenMembers,
  onHandoffMembers,
}: GuildFactsSheetProps) {
  const topicList = topics;
  const [closing, setClosing] = useState(false);
  const [wasOpen, setWasOpen] = useState(open);
  const sheetOpen = open && !closing;
  useScrollLock(open || closing);
  const ownerProfiles = usePostAuthorProfiles(ownerId ? [ownerId] : []);
  const ownerProfile = ownerId ? ownerProfiles[ownerId] : null;
  const ownerLabel = ownerId
    ? (ownerProfile?.displayName ?? displayName(ownerId))
    : null;
  const ownerHandle = ownerId ? fallbackLabel(ownerId) : null;

  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setClosing(false);
  }

  const requestClose = useCallback(() => {
    if (closing) return;
    setClosing(true);
  }, [closing]);

  const handleClosed = useCallback(() => {
    setClosing(false);
    onClose();
  }, [onClose]);

  const mode = guildModeLabel({ accessGated, memberDriven });
  const modeCopy = guildModeDescription({ accessGated, memberDriven });
  const status = viewerStatusLabel({
    isMember,
    isOwner,
    isAdmin,
    canModerate,
    joinPending,
    memberDriven,
  });
  const joinedMeta =
    isMember && memberJoinedAt
      ? guildMemberTimeMeta(memberJoinedAt, { isOwner })
      : null;
  // Owner founding day is already covered by Created — don't repeat it under You.
  const showJoinedMeta =
    joinedMeta != null &&
    !(isOwner && sameCalendarDay(memberJoinedAt, createdAt));
  const createdLabel = createdAt
    ? formatPageDrawerJoinedFullLabel(createdAt)
    : null;
  const tagLine =
    topicList.length > 0
      ? topicList.map((tag) => topicLabel(tag) ?? tag).join(' · ')
      : null;

  return (
    <OsHugSheet
      open={sheetOpen}
      onClose={requestClose}
      onClosed={handleClosed}
      chrome="facts"
      label="Guild"
      copy={guildName}
      closeAriaLabel="Close guild facts"
      backdropLabel="Close guild facts"
      zIndex={SHEET_Z.facts}
      panelClassName="guild-facts-sheet-panel os-sheet-cap-standard"
      bodyClassName="guild-facts-sheet-body"
    >
      <div className="guild-facts">
        <SheetFactSection title="Access">
          <SheetFactRow label="Mode" value={mode} />
          <SheetFactCopy>{modeCopy}</SheetFactCopy>
        </SheetFactSection>

        <Divider variant="detail" />

        <SheetFactSection title="Details">
          <SheetFactRow
            label="Members"
            value={
              <button
                type="button"
                className="guild-facts-link group"
                onClick={() => {
                  if (onHandoffMembers) {
                    onHandoffMembers();
                    return;
                  }
                  onOpenMembers();
                  requestClose();
                }}
              >
                <span className="os-sheet-facts-count-value">
                  <span className="os-sheet-facts-count">
                    {formatCompactCount(memberCount)}
                  </span>
                  <span className="os-sheet-facts-unit">
                    {' '}
                    {memberCount === 1 ? 'member' : 'members'}
                  </span>
                </span>
                <ProtocolMotionArrow className="guild-facts-link-arrow" />
              </button>
            }
          />
          {ownerId && ownerLabel ? (
            <SheetFactRow
              label="Owner"
              value={
                <Link
                  href={portfolioPath(ownerId)}
                  className="guild-facts-link group"
                  scroll={false}
                  title={ownerHandle ?? ownerId}
                  onClick={requestClose}
                >
                  <span className="guild-facts-link-label">{ownerLabel}</span>
                  <ProtocolMotionArrow className="guild-facts-link-arrow" />
                </Link>
              }
            />
          ) : null}
          {postCount != null ? (
            <SheetFactRow
              label="Posts"
              value={
                <span className="os-sheet-facts-count-value">
                  <span className="os-sheet-facts-count">
                    {formatCompactCount(postCount)}
                  </span>
                  <span className="os-sheet-facts-unit">
                    {' '}
                    {postCount === 1 ? 'post' : 'posts'}
                  </span>
                </span>
              }
            />
          ) : null}
          {roomCount != null ? (
            <SheetFactRow
              label="Rooms"
              value={
                <span className="os-sheet-facts-count-value">
                  <span className="os-sheet-facts-count">
                    {formatCompactCount(roomCount)}
                  </span>
                  <span className="os-sheet-facts-unit">
                    {' '}
                    {roomCount === 1 ? 'room' : 'rooms'}
                  </span>
                </span>
              }
            />
          ) : null}
          {createdLabel ? (
            <SheetFactRow label="Created" value={createdLabel} />
          ) : null}
          {tagLine ? <SheetFactRow label="Topics" value={tagLine} /> : null}
          <SheetFactRow
            label="ID"
            value={<span className="guild-facts-id">{groupId}</span>}
          />
        </SheetFactSection>

        <Divider variant="detail" />

        <SheetFactSection title="You">
          <SheetFactRow label="Status" value={status} />
          {showJoinedMeta && joinedMeta ? (
            <SheetFactRow label={joinedMeta.prefix} value={joinedMeta.label} />
          ) : null}
        </SheetFactSection>
      </div>
    </OsHugSheet>
  );
}
