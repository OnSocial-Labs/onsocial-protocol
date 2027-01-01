'use client';

import { AppSocialBalanceProvider } from '@/contexts/app-social-balance-context';
import { AppRewardsProvider } from '@/contexts/app-rewards-context';
import { Suspense, useEffect } from 'react';
import {
  AppAccountSheetHost,
  AppAccountSheetProvider,
  WalletSheetDeepLink,
} from '@/contexts/app-account-sheet-context';
import { CollectiblesNowPlayingProvider } from '@/contexts/collectibles-now-playing-context';
import { AppTransactionFeedbackProvider } from '@/contexts/app-transaction-feedback-context';
import { AppWalletProvider, useAppWallet } from '@/contexts/app-wallet-context';
import { SeasonParticipationProvider } from '@/contexts/season-participation-context';
import {
  RallySheetDeepLink,
  RallySheetProvider,
} from '@/features/rally/rally-sheet-host';
import { PostThreadLayerProvider } from '@/features/home/post-thread-layer';
import { HeldPostcardReturnCover } from '@/features/scarces/use-held-postcard-return';
import {
  BoostSheetDeepLink,
  BoostSheetProvider,
} from '@/features/boost/boost-sheet-host';
import { ComposeLauncherProvider } from '@/contexts/compose-launcher-context';
import { DockChromeProvider } from '@/contexts/dock-chrome-context';
import {
  OsPortalHostProvider,
  useOsPortalHost,
} from '@/contexts/os-portal-host-context';
import { PortfolioCustomizeProvider } from '@/contexts/portfolio-customize-context';
import { PortfolioProfileSaveCommitProvider } from '@/contexts/portfolio-profile-save-commit-context';
import { ViewerProfileShellProvider } from '@/contexts/viewer-profile-shell-context';
import { ViewerWalletMoodProvider } from '@/contexts/viewer-wallet-mood-context';
import { DropComposeHost } from '@/features/scarces/drop-compose-host';
import { useResetScarceEmbedOverrides } from '@/features/scarces/scarce-embed-account';
import { ViewerMuteBlockHost } from '@/components/providers/viewer-mute-block-host';
import { OsFaceLeaveProvider } from '@/components/providers/os-face-leave-provider';
import { DmArrivalHost } from '@/components/providers/dm-arrival-host';
import { DmProfileMessageProvider } from '@/features/messages/dm-profile-message';
import { NotificationsHost } from '@/components/providers/notifications-host';
import { AppSmoothScrollProvider } from '@/components/providers/app-smooth-scroll-provider';
import { NetworkStandingHandoffHost } from '@/components/panels/network-standing-handoff-host';
import { FeedSessionHost } from '@/components/providers/feed-session-host';
import { PersonPeekHost } from '@/components/profile/person-peek-host';
import { probeOsCardHost } from '@/lib/os-card-host';
import { PwaProvider } from '@/components/providers/pwa-provider';
import type { RallyRegistrySnapshot } from '@/lib/rally-season';
import { markAppHydrated } from '@/lib/e2e-portfolio-ready';
import { WebPushProvider } from '@/components/providers/web-push-provider';
import { GlassSheetPortalProvider } from '@onsocial/ui';
import { AppPasskeyLockGate } from '@/components/app-passkey-lock-gate';
import { IntentPrefetchHost } from '@/components/providers/intent-prefetch-host';
import { OsPageEnterHost } from '@/components/app/os-page-enter';
import { WalletAccountHintProvider } from '@/hooks/use-wallet-storage-hint';
import { ProfilePlaceHost } from '@/components/portfolio/profile-place-host';
import { SingleMediaPlaybackHost } from '@/components/providers/single-media-playback-host';

/** Optimistic scarce CTAs belong to the viewer who signed them. */
function ScarceEmbedOverrideReset() {
  const { accountId } = useAppWallet();
  useResetScarceEmbedOverrides(accountId);
  return null;
}

/** Join/claim ledger resets inside the provider so an open post stays mounted. */
function SeasonParticipationGate({ children }: { children: React.ReactNode }) {
  return <SeasonParticipationProvider>{children}</SeasonParticipationProvider>;
}

/** Body flag e2e waits on before interacting — clicks pre-hydration are lost. */
function AppHydratedMarker() {
  useEffect(() => {
    markAppHydrated();
  }, []);
  return null;
}

/** Clip GlassSheet frost to the live OS / portfolio card (same host as slide-overs). */
function OsGlassSheetPortalBridge({ children }: { children: React.ReactNode }) {
  const host = useOsPortalHost();
  return (
    <GlassSheetPortalProvider container={host} resolveHost={probeOsCardHost}>
      {children}
    </GlassSheetPortalProvider>
  );
}

export function AppProviders({
  children,
  initialRallyRegistry = null,
  initialWalletHintAccountId = null,
}: {
  children: React.ReactNode;
  initialRallyRegistry?: RallyRegistrySnapshot | null;
  initialWalletHintAccountId?: string | null;
}) {
  return (
    <PwaProvider>
      <AppHydratedMarker />
      <IntentPrefetchHost />
      <OsPageEnterHost />
      <SingleMediaPlaybackHost />
      <AppPasskeyLockGate>
        <AppSmoothScrollProvider>
          <WalletAccountHintProvider accountId={initialWalletHintAccountId}>
            <AppWalletProvider>
              <ScarceEmbedOverrideReset />
              <AppTransactionFeedbackProvider>
                <SeasonParticipationGate>
                  <AppSocialBalanceProvider>
                    <ViewerProfileShellProvider>
                      <ViewerWalletMoodProvider>
                        <PortfolioProfileSaveCommitProvider>
                          <AppAccountSheetProvider>
                            <AppRewardsProvider>
                              <PortfolioCustomizeProvider>
                                <ComposeLauncherProvider>
                                  <DockChromeProvider>
                                    <OsFaceLeaveProvider>
                                      <OsPortalHostProvider>
                                        <OsGlassSheetPortalBridge>
                                          <BoostSheetProvider>
                                            <RallySheetProvider
                                              initialRegistry={
                                                initialRallyRegistry
                                              }
                                            >
                                              {/* Now-playing must wrap the post/drop
                                            layer: DropLayerSheet mounts as a
                                            sibling of `children`, so nesting
                                            the host inside left the sheet
                                            without context → local <audio>
                                            that died when the drop closed. */}
                                              <CollectiblesNowPlayingProvider>
                                                <PostThreadLayerProvider>
                                                  <ProfilePlaceHost />
                                                  <HeldPostcardReturnCover />
                                                  <DmProfileMessageProvider>
                                                    <PersonPeekHost>
                                                      <NotificationsHost>
                                                        <DmArrivalHost />
                                                        <WebPushProvider>
                                                          <FeedSessionHost
                                                            page={children}
                                                          >
                                                            <NetworkStandingHandoffHost />
                                                          </FeedSessionHost>
                                                          <ViewerMuteBlockHost />
                                                          <DropComposeHost />
                                                          <Suspense
                                                            fallback={null}
                                                          >
                                                            <WalletSheetDeepLink />
                                                            <BoostSheetDeepLink />
                                                            <RallySheetDeepLink />
                                                          </Suspense>
                                                          <AppAccountSheetHost />
                                                        </WebPushProvider>
                                                      </NotificationsHost>
                                                    </PersonPeekHost>
                                                  </DmProfileMessageProvider>
                                                </PostThreadLayerProvider>
                                              </CollectiblesNowPlayingProvider>
                                            </RallySheetProvider>
                                          </BoostSheetProvider>
                                        </OsGlassSheetPortalBridge>
                                      </OsPortalHostProvider>
                                    </OsFaceLeaveProvider>
                                  </DockChromeProvider>
                                </ComposeLauncherProvider>
                              </PortfolioCustomizeProvider>
                            </AppRewardsProvider>
                          </AppAccountSheetProvider>
                        </PortfolioProfileSaveCommitProvider>
                      </ViewerWalletMoodProvider>
                    </ViewerProfileShellProvider>
                  </AppSocialBalanceProvider>
                </SeasonParticipationGate>
              </AppTransactionFeedbackProvider>
            </AppWalletProvider>
          </WalletAccountHintProvider>
        </AppSmoothScrollProvider>
      </AppPasskeyLockGate>
    </PwaProvider>
  );
}
