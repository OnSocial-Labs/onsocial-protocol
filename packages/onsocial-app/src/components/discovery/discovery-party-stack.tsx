'use client';

import Link from 'next/link';
import { AccountAvatar } from '@/components/profile/account-avatar';
import { collectionCreatorNameLine } from '@/features/scarces/collection-creator-face';
import {
  arePostAuthorProfilesResolved,
  usePostAuthorProfiles,
} from '@/hooks/use-post-author-profiles';
import { portfolioPath } from '@/lib/overlay-routes';
import { fallbackLabel } from '@/lib/profile-display';

/**
 * Creator party chrome for Market / Drops catalog rows —
 * avatar beside the name, @handle under it.
 * Quiet lead (“Album by” / “Listed by”) sits above the face, under the title.
 * Use `link={false}` when nested inside a row that is already a link.
 *
 * `avatarUrl === undefined` → cool grey shell until profiles resolve (same as
 * facepile / drop face). `null` means resolved miss — letter fallback.
 */
export function DiscoveryPartyStack({
  accountId,
  displayName: profileDisplayName,
  avatarUrl,
  lead = 'by',
  link = true,
  handle: showHandle = true,
  priority = 'eager',
}: {
  accountId: string;
  displayName?: string | null;
  avatarUrl?: string | null;
  /** Quiet line above the face. `false` leaves the name alone. */
  lead?: string | false;
  /** Portfolio link. Off when the row itself is the only hit target. */
  link?: boolean;
  /** Full id under the name. Off for a one-line signature. */
  handle?: boolean;
  priority?: 'eager' | 'lazy';
}) {
  const needsFaceFetch = avatarUrl === undefined;
  const profiles = usePostAuthorProfiles(needsFaceFetch ? [accountId] : []);
  const profile = profiles[accountId];
  const src =
    avatarUrl !== undefined ? avatarUrl : (profile?.avatarUrl ?? null);
  const faceResolved =
    avatarUrl !== undefined || arePostAuthorProfilesResolved([accountId]);
  const href = portfolioPath(accountId);
  const handle = fallbackLabel(accountId);
  const name = collectionCreatorNameLine(
    accountId,
    profileDisplayName ?? profile?.displayName
  );
  const leadText = lead || null;
  const className = `drops-discovery-party${leadText ? ' drops-discovery-party--lead' : ''}${showHandle ? '' : ' drops-discovery-party--name'}`;
  const spoken = `${name} @${handle}`;
  const face = (
    <>
      <AccountAvatar
        accountId={accountId}
        kind={profile?.kind}
        src={src}
        size="sm"
        priority={priority}
        shellLoading={!src && !faceResolved}
        fallbackInitial={faceResolved ? name.slice(0, 1) : undefined}
        className="drops-discovery-party-avatar"
      />
      <span className="drops-discovery-party-stack">
        {leadText ? (
          <span className="drops-discovery-lead">{leadText}</span>
        ) : null}
        <span className="drops-discovery-by">{name}</span>
        {showHandle ? (
          <span className="drops-discovery-sub">@{handle}</span>
        ) : null}
      </span>
    </>
  );

  if (!link) {
    return (
      <span className={className} aria-label={showHandle ? undefined : spoken}>
        {face}
      </span>
    );
  }

  return (
    <Link
      href={href}
      scroll={false}
      className={className}
      aria-label={showHandle ? undefined : spoken}
    >
      {face}
    </Link>
  );
}
