'use client';

import { OsAppScreen } from '@/components/app/os-app-screen';
import { OsHeaderBack } from '@/components/app/os-header-back';
import { CollectionPageSkeleton } from '@/features/scarces/collection-page-skeleton';
import { APP_HOME_PATH } from '@/lib/app-routes';

/**
 * Soft Drop sheet while the CollectionPagePanel chunk is still loading.
 * Same jacket as a cold catalog miss — not a second design.
 * Header ‹ owns leave; no dock pill (product place).
 */
export function DropLayerPanelPending({ onClose }: { onClose: () => void }) {
  return (
    <OsAppScreen
      title="Drop"
      embedded
      immersiveHeader
      dockBack={false}
      launcher={false}
      backFallbackHref={APP_HOME_PATH}
      leading={
        <OsHeaderBack fallbackHref={APP_HOME_PATH} onBack={onClose} />
      }
    >
      <div className="collection-drop-settle">
        <CollectionPageSkeleton />
      </div>
    </OsAppScreen>
  );
}
