'use client';

import { OsAppScreen } from '@/components/app/os-app-screen';
import { HubPageSkeleton } from '@/features/scarces/hub-page-skeleton';
import { useOsDockBack } from '@/components/providers/os-face-leave-provider';
import { APP_APPS_PATH } from '@/lib/app-routes';

/** Route skeleton. Back pops the catalog that opened this hub. */
export function HubLoadingScreen() {
  const onDockBack = useOsDockBack(APP_APPS_PATH);
  return (
    <OsAppScreen
      title="Hub"
      dockBack
      onDockBack={onDockBack}
      backFallbackHref={APP_APPS_PATH}
      immersiveHeader
    >
      <HubPageSkeleton />
    </OsAppScreen>
  );
}
