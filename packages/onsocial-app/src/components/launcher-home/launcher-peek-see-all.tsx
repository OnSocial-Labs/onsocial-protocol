'use client';

import Link from 'next/link';
import {
  launcherPeekSeeAllLabel,
  type LauncherPeekSeeAllDestination,
} from '@/components/launcher-home/launcher-home-copy';

/** Quiet Latest footer — same stamp see-all language as Discover Moving. */
export function LauncherPeekSeeAll({
  href,
  destination,
}: {
  href: string;
  destination: LauncherPeekSeeAllDestination;
}) {
  return (
    <p className="launcher-home-more">
      <Link href={href} className="launcher-home-see-all" scroll={false}>
        {launcherPeekSeeAllLabel(destination)}
      </Link>
    </p>
  );
}
