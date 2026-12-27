'use client';

import { useState, type CSSProperties } from 'react';
import { OsHugSheet } from '@onsocial/ui';
import {
  AccountActionList,
  AccountShortcutDock,
} from '@/components/wallet/account-card-parts';
import { AccountDelegatesSheet } from '@/components/wallet/account-delegates-sheet';
import { DmDevicesSheet } from '@/features/messages/dm-devices-sheet';
import { usePortfolioDockRevealAfterSheetClosed } from '@/hooks/use-portfolio-dock-reveal-after-sheet';
import { SHEET_Z } from '@/lib/sheet-z';

interface AppAccountMenuSheetProps {
  open: boolean;
  onClose: () => void;
  accountId: string;
  pageMoodId?: string | null;
  panelStyle?: CSSProperties;
  isOwnerOnPage: boolean;
  onWalletClose: () => void;
  onEditProfile: () => void;
  onCustomize?: () => void;
  onMutedBlocked: () => void;
  onOpenTokens: () => void;
  safeMode?: boolean;
  onToggleSafeMode?: () => void;
  accessNeeded?: boolean;
  onOpenAccess: () => void;
  onSwitchWallet: () => void;
  onDisconnect: () => void | Promise<void>;
}

/** Profile, device, and log out. Sits above the wallet sheet. */
export function AppAccountMenuSheet({
  open,
  onClose,
  accountId,
  pageMoodId = null,
  panelStyle,
  isOwnerOnPage,
  onWalletClose,
  onEditProfile,
  onCustomize,
  onMutedBlocked,
  onOpenTokens,
  safeMode,
  onToggleSafeMode,
  accessNeeded = false,
  onOpenAccess,
  onSwitchWallet,
  onDisconnect,
}: AppAccountMenuSheetProps) {
  const [devicesOpen, setDevicesOpen] = useState(false);
  const [delegatesOpen, setDelegatesOpen] = useState(false);
  const revealDockAfterSheet = usePortfolioDockRevealAfterSheetClosed();

  return (
    <>
      <OsHugSheet
        open={open}
        onClose={onClose}
        onClosed={revealDockAfterSheet}
        label="Account"
        zIndex={SHEET_Z.facts}
        moodId={pageMoodId ?? undefined}
        panelStyle={panelStyle}
        panelClassName="account-drawer-panel account-menu-sheet os-sheet-cap-standard"
        chrome="plain"
      >
        <div className="account-card">
          <AccountActionList
            isOwnerOnPage={isOwnerOnPage}
            onClose={onWalletClose}
            onEditProfile={onEditProfile}
            onCustomize={onCustomize}
            onMutedBlocked={onMutedBlocked}
            onOpenTokens={onOpenTokens}
            safeMode={safeMode}
            onToggleSafeMode={onToggleSafeMode}
          />

          <AccountShortcutDock
            accountId={accountId}
            onClose={onWalletClose}
            onOpenAccess={onOpenAccess}
            onOpenDevices={() => setDevicesOpen(true)}
            onOpenDelegates={() => setDelegatesOpen(true)}
            accessNeeded={accessNeeded}
            onSwitchWallet={onSwitchWallet}
            onDisconnect={onDisconnect}
          />
        </div>
      </OsHugSheet>

      <DmDevicesSheet
        open={devicesOpen && open}
        onClose={() => setDevicesOpen(false)}
      />

      <AccountDelegatesSheet
        open={delegatesOpen && open}
        onClose={() => setDelegatesOpen(false)}
        accountId={accountId}
      />
    </>
  );
}
