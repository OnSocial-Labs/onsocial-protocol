import Link from 'next/link';
import { portfolioPath } from '@/lib/overlay-routes';

/** Quiet permalink credit. The `@actor` link is never nested in another anchor. */
export function PostActorAttribution({
  actorId,
  className,
}: {
  actorId: string;
  className: string;
}) {
  return (
    <p className={className}>
      Signed by{' '}
      <Link href={portfolioPath(actorId)} scroll={false} prefetch={false}>
        @{actorId}
      </Link>
    </p>
  );
}
