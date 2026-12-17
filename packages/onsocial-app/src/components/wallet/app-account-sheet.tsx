'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';
import {
  GlassSheet,
  OsSurfaceRow,
  osHugSheetBodyClassName,
  replaceSheet,
  useScrollLock,
} from '@onsocial/ui';
import { AccountWalletZone } from '@/components/wallet/account-card-parts';
import { AppAccountMenuSheet } from '@/components/wallet/app-account-menu-sheet';
import { AccountDrawerChrome } from '@/components/wallet/account-drawer-chrome';
import { AppAccessSheet } from '@/components/wallet/app-access-sheet';
import { AppProfileEditorSheet } from '@/components/wallet/app-profile-editor-sheet';
import type { ProfileEditorSaveResult } from '@/hooks/use-app-profile-editor';
import { AppSocialSwapSheet } from '@/components/wallet/app-social-swap-sheet';
import { AppStorageSheet } from '@/components/wallet/app-storage-sheet';
import { MuteBlockListsSheet } from '@/components/wallet/mute-block-lists-sheet';
import { AppTokensSheet } from '@/features/tokens/app-tokens-sheet';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { usePortfolioDockRevealAfterSheetClosed } from '@/hooks/use-portfolio-dock-reveal-after-sheet';
import { appAccessAttentionNeeded } from '@/lib/app-access-copy';
import {
  getAppSocialSessionLifecycle,
  type AppSocialSessionLifecycle,
} from '@/lib/app-social-session';
import { isWalletUserCancellation } from '@/lib/wallet-errors';
import { usePlatformStorageSummary } from '@/hooks/use-platform-storage-summary';
import { usePortfolioCustomize } from '@/contexts/portfolio-customize-context';
import {
  usePortfolioProfileSeed,
  usePortfolioProfileSeedPatch,
} from '@/contexts/portfolio-profile-seed-context';
import { useViewerProfileShellContext } from '@/contexts/viewer-profile-shell-context';
import { useViewerWalletMoodVars } from '@/hooks/use-viewer-wallet-mood-vars';
import { useViewerSafeMode } from '@/hooks/use-viewer-safe-mode';
import { ACCOUNT_SHEET_PEEK_RATIO } from '@/lib/account-sheet-config';
import { accountSheetPageMoodPanel } from '@/lib/account-sheet-page-mood';
import { accountIdsEqual } from '@/lib/account-match';
import { accountIdFromPath } from '@/lib/overlay-routes';
import { usePortfolioProfileSaveCommit } from '@/contexts/portfolio-profile-save-commit-context';
import {
  accountDrawerPrimaryLabel,
  customDisplayName,
} from '@/lib/profile-display';
import { SHEET_Z } from '@/lib/sheet-z';

interface AppAccountSheetProps {
  open: boolean;
  onClose: () => void;
  pageAccountId?: string;
  /** Increments when the portfolio face opens Edit profile directly. */
  editorRequest?: number;
  /** Increments when a surface opens App access directly. */
  accessRequest?: number;
}

interface IdentityOverride {
  displayName: string;
  avatarUrl: string | null;
}

/**
 * OS account drawer — identity-first glass sheet.
 * Differs from Portal dropdown: no title bar, content-sized panel, labeled rows.
 */
export function AppAccountSheet({
  open,
  onClose,
  pageAccountId,
  editorRequest = 0,
  accessRequest = 0,
}: AppAccountSheetProps) {
  const {
    accountId,
    hasSocialSession,
    isBootstrappingSession,
    resumeSocialSession,
    switchWallet,
    disconnect,
  } = useAppWallet();
  const customize = usePortfolioCustomize();
  const profileSeed = usePortfolioProfileSeed(accountId ?? '');
  const pathname = usePathname();
  const router = useRouter();
  const patchProfileSeed = usePortfolioProfileSeedPatch();
  const { commit: commitPortfolioProfileSave } = usePortfolioProfileSaveCommit();
  const viewerShell = useViewerProfileShellContext();
  const { safeMode, toggleSafeMode } = useViewerSafeMode();
  const [closing, setClosing] = useState(false);
  const [editorOpen, setEditorOpen] = useState(false);
  const [storageOpen, setStorageOpen] = useState(false);
  const [swapOpen, setSwapOpen] = useState(false);
  const [tokensOpen, setTokensOpen] = useState(false);
  const [muteBlockOpen, setMuteBlockOpen] = useState(false);
  const [accessOpen, setAccessOpen] = useState(false);
  const [accessLifecycle, setAccessLifecycle] =
    useState<AppSocialSessionLifecycle | null>(null);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [storageRefreshKey, setStorageRefreshKey] = useState(0);
  const [editorSession, setEditorSession] = useState(0);
  const [identityOverrides, setIdentityOverrides] = useState<
    Record<string, IdentityOverride>
  >({});
  const autoResumeAttemptedRef = useRef<string | null>(null);
  const editorOpenRef = useRef(false);
  const bodyRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    editorOpenRef.current = editorOpen;
  }, [editorOpen]);

  const sheetOpen = open && !closing;

  // Re-attempt session restore when the drawer opens (same as page-load bootstrap).
  useEffect(() => {
    if (
      !sheetOpen ||
      !accountId ||
      hasSocialSession ||
      isBootstrappingSession
    ) {
      return;
    }
    if (autoResumeAttemptedRef.current === accountId) return;
    autoResumeAttemptedRef.current = accountId;
    void resumeSocialSession({
      renewIfExpired: false,
      bootstrapIfMissing: false,
    });
  }, [
    sheetOpen,
    accountId,
    hasSocialSession,
    isBootstrappingSession,
    resumeSocialSession,
  ]);

  useEffect(() => {
    if (!accountId) autoResumeAttemptedRef.current = null;
  }, [accountId]);

  useEffect(() => {
    if (!sheetOpen || !accountId) {
      setAccessLifecycle(null);
      return;
    }
    let cancelled = false;
    void getAppSocialSessionLifecycle(accountId).then(
      (lifecycle) => {
        if (!cancelled) setAccessLifecycle(lifecycle);
      },
      () => {
        if (!cancelled) setAccessLifecycle(null);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [accountId, sheetOpen]);

  const accessNeeded = appAccessAttentionNeeded(
    hasSocialSession,
    accessLifecycle
  );
  /*
   * Edit profile is a page sheet over the open wallet. The Account menu stays
   * mounted (and open when the user came from Account or face Edit profile)
   * so Back / discard lands on Account, not a bare wallet sheet.
   */
  const editorSheetOpen = editorOpen;
  const storageSheetOpen = storageOpen && open;
  const swapSheetOpen = swapOpen && open;
  const tokensSheetOpen = tokensOpen && open;
  const platformStorage = usePlatformStorageSummary(
    accountId,
    sheetOpen,
    storageRefreshKey
  );
  const isOwnerOnPage =
    Boolean(pageAccountId) &&
    Boolean(accountId) &&
    accountIdsEqual(accountId!, pageAccountId!);
  const { moodId: pageMoodId, style: pageMoodStyle } = useViewerWalletMoodVars(
    accountId ?? '',
    pageAccountId,
    Boolean(accountId)
  );
  const {
    panelClassSuffix: pageMoodPanelClass,
    panelStyle: accountPanelStyle,
  } = accountSheetPageMoodPanel(pageMoodId, pageMoodStyle);

  useScrollLock(open || closing);

  const revealDockAfterSheet = usePortfolioDockRevealAfterSheetClosed();

  const requestClose = useCallback(() => {
    setClosing(true);
  }, []);

  const handleSheetClosed = useCallback(() => {
    setClosing(false);
    // Editor exit keeps the wallet mounted; do not dismiss until the editor
    // has closed.
    if (editorOpenRef.current) {
      return;
    }
    setStorageOpen(false);
    setSwapOpen(false);
    setTokensOpen(false);
    setMuteBlockOpen(false);
    setAccessOpen(false);
    setAccountMenuOpen(false);
    onClose();
    revealDockAfterSheet();
  }, [onClose, revealDockAfterSheet]);

  const handleDisconnect = useCallback(async () => {
    await disconnect();
    requestClose();
  }, [disconnect, requestClose]);

  const handleSwitchWallet = useCallback(async () => {
    requestClose();
    try {
      await switchWallet();
    } catch (error) {
      if (isWalletUserCancellation(error)) return;
      throw error;
    }
  }, [requestClose, switchWallet]);

  const handleCustomize = useCallback(() => {
    replaceSheet();
    setAccountMenuOpen(false);
    customize?.openCustomize();
  }, [customize]);

  const [appliedEditorRequest, setAppliedEditorRequest] = useState(0);
  if (editorRequest !== appliedEditorRequest) {
    setAppliedEditorRequest(editorRequest);
    if (editorRequest > 0) {
      setEditorSession((current) => current + 1);
      setAccountMenuOpen(true);
      setEditorOpen(true);
    }
  }

  const [appliedAccessRequest, setAppliedAccessRequest] = useState(0);
  if (accessRequest !== appliedAccessRequest) {
    setAppliedAccessRequest(accessRequest);
    if (accessRequest > 0) {
      setAccessOpen(true);
    }
  }

  const handleEditProfile = useCallback(() => {
    setEditorSession((current) => current + 1);
    setEditorOpen(true);
  }, []);

  const handleMutedBlocked = useCallback(() => {
    setMuteBlockOpen(true);
  }, []);

  const handleEditorBack = useCallback(() => {
    setEditorOpen(false);
  }, []);

  const handleEditorClose = useCallback(() => {
    setEditorOpen(false);
  }, []);

  const handleOpenStorage = useCallback(() => {
    setStorageOpen(true);
  }, []);

  const handleOpenSwap = useCallback(() => {
    setSwapOpen(true);
  }, []);

  const handleOpenTokens = useCallback(() => {
    setTokensOpen(true);
  }, []);

  const handleTokensBack = useCallback(() => {
    setTokensOpen(false);
  }, []);

  const handleStorageBack = useCallback(() => {
    setStorageOpen(false);
  }, []);

  const handleSwapBack = useCallback(() => {
    setSwapOpen(false);
  }, []);

  const handleStorageChanged = useCallback(() => {
    setStorageRefreshKey((current) => current + 1);
  }, []);

  const handleProfileSaved = useCallback(
    (result: ProfileEditorSaveResult) => {
      if (!accountId) {
        return;
      }

      commitPortfolioProfileSave(accountId, result);
      setIdentityOverrides((current) => ({
        ...current,
        [accountId]: {
          displayName: result.name,
          avatarUrl: result.avatarUrl,
        },
      }));
      patchProfileSeed(accountId, {
        displayName: result.name,
        avatarUrl: result.avatarUrl,
      });
      viewerShell?.patchShell({
        displayName: result.name,
        avatarUrl: result.avatarUrl,
        kind: result.kind,
      });
      setStorageRefreshKey((current) => current + 1);
      const routePageAccountId = accountIdFromPath(pathname);
      const ownerPortfolioPage =
        (pageAccountId && accountIdsEqual(accountId, pageAccountId)) ||
        (routePageAccountId &&
          accountIdsEqual(accountId, routePageAccountId));
      if (ownerPortfolioPage) {
        router.refresh();
      }
    },
    [
      accountId,
      commitPortfolioProfileSave,
      pageAccountId,
      pathname,
      patchProfileSeed,
      router,
      viewerShell,
    ]
  );

  if (!accountId) {
    return null;
  }

  const identityOverride = identityOverrides[accountId];
  const seededName =
    profileSeed && accountIdsEqual(profileSeed.accountId, accountId)
      ? profileSeed.displayName
      : undefined;
  const seededAvatar =
    profileSeed && accountIdsEqual(profileSeed.accountId, accountId)
      ? profileSeed.avatarUrl
      : null;
  const profileName =
    customDisplayName(accountId, identityOverride?.displayName) ||
    customDisplayName(accountId, seededName) ||
    customDisplayName(accountId, viewerShell?.displayName) ||
    undefined;
  const avatarUrl =
    identityOverride?.avatarUrl ??
    seededAvatar ??
    viewerShell?.avatarUrl ??
    null;
  const srTitle = accountDrawerPrimaryLabel(accountId, profileName);

  return (
    <>
      <GlassSheet
        open={sheetOpen}
        onClose={requestClose}
        onClosed={handleSheetClosed}
        tone="os"
        sizing="hug"
        initialDetent="full"
        peekRatio={ACCOUNT_SHEET_PEEK_RATIO}
        zIndex={SHEET_Z.account}
        ariaLabelledBy="account-sheet-title"
        backdropLabel="Close"
        panelClassName={`account-drawer-panel os-sheet-cap-standard${pageMoodPanelClass}`}
        panelStyle={accountPanelStyle}
        moodId={pageMoodId ?? undefined}
        bodyClassName={osHugSheetBodyClassName}
        bodyRef={bodyRef}
        header={
          <>
            <AccountDrawerChrome
              titleId="account-sheet-title"
              srTitle={srTitle}
              onClose={requestClose}
              accountId={accountId}
              profileName={profileName}
              avatarUrl={avatarUrl}
              kind={viewerShell?.kind}
            />
          </>
        }
      >
        <div className="account-card">
          <AccountWalletZone
            enabled={sheetOpen}
            onOpenStorage={handleOpenStorage}
            onOpenSwap={handleOpenSwap}
            platformStorageLoading={platformStorage.loading}
            platformStorageError={platformStorage.error}
            platformStorageSummary={platformStorage.summary}
          />

          <OsSurfaceRow
            label="Account"
            description="Profile, alerts, log out"
            onClick={() => setAccountMenuOpen(true)}
            className="account-menu-row"
          />
        </div>
      </GlassSheet>

      <AppAccountMenuSheet
        open={accountMenuOpen && open}
        onClose={() => setAccountMenuOpen(false)}
        accountId={accountId}
        pageMoodId={pageMoodId}
        panelStyle={accountPanelStyle}
        isOwnerOnPage={isOwnerOnPage}
        onWalletClose={requestClose}
        onEditProfile={handleEditProfile}
        onCustomize={isOwnerOnPage ? handleCustomize : undefined}
        onMutedBlocked={handleMutedBlocked}
        onOpenTokens={handleOpenTokens}
        safeMode={safeMode}
        onToggleSafeMode={toggleSafeMode}
        accessNeeded={accessNeeded}
        onOpenAccess={() => setAccessOpen(true)}
        onSwitchWallet={() => void handleSwitchWallet()}
        onDisconnect={handleDisconnect}
      />

      <AppProfileEditorSheet
        open={editorSheetOpen}
        sessionKey={editorSession}
        accountId={accountId}
        pageAccountId={pageAccountId}
        onBack={handleEditorBack}
        onClose={handleEditorClose}
        onSaved={handleProfileSaved}
      />

      <AppStorageSheet
        open={storageSheetOpen}
        accountId={accountId}
        pageMoodId={pageMoodId}
        panelStyle={accountPanelStyle}
        refreshKey={storageRefreshKey}
        onClose={handleStorageBack}
        onStorageChanged={handleStorageChanged}
      />

      <AppSocialSwapSheet
        open={swapSheetOpen}
        pageMoodId={pageMoodId}
        panelStyle={accountPanelStyle}
        onClose={handleSwapBack}
      />

      <AppTokensSheet
        open={tokensSheetOpen}
        accountId={accountId}
        pageMoodId={pageMoodId}
        panelStyle={accountPanelStyle}
        onClose={handleTokensBack}
      />

      <MuteBlockListsSheet
        open={muteBlockOpen && open}
        pageMoodId={pageMoodId}
        panelStyle={accountPanelStyle}
        onClose={() => setMuteBlockOpen(false)}
      />

      <AppAccessSheet
        open={accessOpen && open}
        accountId={accountId}
        pageMoodId={pageMoodId}
        panelStyle={accountPanelStyle}
        onAccessStatusChange={setAccessLifecycle}
        onClose={() => setAccessOpen(false)}
      />
    </>
  );
}
