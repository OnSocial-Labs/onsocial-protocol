'use client';

import { OsPageBodyAppear } from '@/components/app/os-page-body-appear';
import {
  LauncherMineCard,
  LauncherMineRail,
  LauncherMineRailSkeleton,
} from '@/components/launcher-home';
import { PageDrawerSectionEmpty } from '@/components/portfolio/page-drawer-section-empty';
import type { AppView } from '@/features/scarces/apps-data';
import { appPath } from '@/lib/app-routes';

/** Owned hubs shown in the page-drawer Hubs rail (newest first). */
export const PAGE_DRAWER_HUBS_PEEK = 24;

/**
 * Hubs tab — hubs this page account owns (`ownerId`).
 * Same mine cards as My hubs; discovery home for DAO (and person) owners.
 */
export function PageDrawerHubsPanel({ hubs }: { hubs: AppView[] }) {
  if (hubs.length === 0) {
    return <PageDrawerSectionEmpty primary="No hubs yet." />;
  }

  return (
    <section className="page-drawer-section is-vault" aria-label="Hubs">
      <OsPageBodyAppear>
        <LauncherMineRail>
          {hubs.slice(0, PAGE_DRAWER_HUBS_PEEK).map((app, index) => (
            <LauncherMineCard
              key={app.appId}
              href={appPath(app.appId)}
              seedId={app.appId}
              title={app.title}
              bannerUrl={app.bannerUrl}
              markUrl={app.mediaUrl}
              markVariant="logo"
              priority={index < 4 ? 'eager' : 'lazy'}
            />
          ))}
        </LauncherMineRail>
      </OsPageBodyAppear>
    </section>
  );
}

/** First paint while owned hubs are still loading for a deep-linked tab. */
export function PageDrawerHubsSkeleton() {
  return (
    <div className="page-drawer-section is-vault" aria-busy="true">
      <LauncherMineRailSkeleton count={3} />
    </div>
  );
}
