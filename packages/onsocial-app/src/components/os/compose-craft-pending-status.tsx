'use client';

import {
  writeDockCraftPendingLive,
  type WriteDockCraftMode,
} from '@/lib/os-write-dock-tighten';

/** Visible + polite status while a craft pass is running. */
export function ComposeCraftPendingStatus({
  mode,
  className = 'compose-craft-pending-status',
}: {
  mode: WriteDockCraftMode | null;
  className?: string;
}) {
  if (!mode) {
    return <span className="sr-only" aria-live="polite" />;
  }
  return (
    <p className={className} role="status" aria-live="polite">
      {writeDockCraftPendingLive(mode)}
    </p>
  );
}
