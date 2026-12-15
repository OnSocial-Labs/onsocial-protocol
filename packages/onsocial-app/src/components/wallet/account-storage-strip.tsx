'use client';

import { OsSurfaceRow } from '@onsocial/ui';
import {
  formatPlatformStorageStatusLine,
  PLATFORM_STORAGE_MENU_LABEL,
  type PlatformStorageSummary,
} from '@/lib/platform-storage-display';

interface AccountStorageStripProps {
  loading: boolean;
  error: string | null;
  summary: PlatformStorageSummary | null;
  manageHighlighted?: boolean;
  onOpenManage: () => void;
}

/** Full-width storage row — the whole row opens manage. */
export function AccountStorageStrip({
  loading,
  error,
  summary,
  manageHighlighted = false,
  onOpenManage,
}: AccountStorageStripProps) {
  const attention =
    manageHighlighted || (summary != null && summary.availableBytes === 0);

  const description = formatPlatformStorageStatusLine({
    loading,
    error,
    summary,
  });

  return (
    <OsSurfaceRow
      label={PLATFORM_STORAGE_MENU_LABEL}
      description={description}
      onClick={onOpenManage}
      disabled={loading}
      className={`account-storage-row${attention ? ' is-attention' : ''}`}
    />
  );
}
