'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { AppAccountSheet } from '@/components/wallet/app-account-sheet';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { APP_SHEET_PARAM, parseAppWalletSheetParam } from '@/lib/app-routes';
import { buildPathWithQuery } from '@/lib/sync-browser-url-query';
import { accountIdFromPath } from '@/lib/overlay-routes';
import { accountIdsEqual } from '@/lib/account-match';

interface AppAccountSheetContextValue {
  open: boolean;
  pageAccountId?: string;
  /** Bumps when the face asks to open Edit profile directly. */
  editorRequest: number;
  /** Bumps when a surface asks to open App access directly. */
  accessRequest: number;
  openAccountSheet: (options?: { pageAccountId?: string }) => void;
  openProfileEditor: (options?: { pageAccountId?: string }) => void;
  openAppAccess: (options?: { pageAccountId?: string }) => void;
  closeAccountSheet: () => void;
}

const AppAccountSheetContext = createContext<AppAccountSheetContextValue>({
  open: false,
  pageAccountId: undefined,
  editorRequest: 0,
  accessRequest: 0,
  openAccountSheet: () => {},
  openProfileEditor: () => {},
  openAppAccess: () => {},
  closeAccountSheet: () => {},
});

export function useAppAccountSheet() {
  return useContext(AppAccountSheetContext);
}

/** Mount inside AppRewardsProvider + ViewerProfileShellProvider (see app-providers). */
/** Open the dock wallet from `?sheet=wallet` (Collect push / share). */
export function WalletSheetDeepLink() {
  const { open, openAccountSheet } = useAppAccountSheet();
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();
  const wanted =
    parseAppWalletSheetParam(searchParams.get(APP_SHEET_PARAM)) === 'wallet';
  const openedFromUrlRef = useRef(false);

  useEffect(() => {
    if (!wanted) return;
    queueMicrotask(() => openAccountSheet());
  }, [openAccountSheet, wanted]);

  useEffect(() => {
    if (wanted && open) openedFromUrlRef.current = true;
  }, [open, wanted]);

  useEffect(() => {
    if (open || !openedFromUrlRef.current) return;
    openedFromUrlRef.current = false;
    const next = new URLSearchParams(searchParams.toString());
    if (parseAppWalletSheetParam(next.get(APP_SHEET_PARAM)) !== 'wallet') {
      return;
    }
    next.delete(APP_SHEET_PARAM);
    router.replace(buildPathWithQuery(pathname, next), { scroll: false });
  }, [open, pathname, router, searchParams]);

  return null;
}

export function AppAccountSheetHost() {
  const { accountId } = useAppWallet();
  const { open, pageAccountId, editorRequest, accessRequest, closeAccountSheet } =
    useAppAccountSheet();

  if (!accountId) {
    return null;
  }

  return (
    <AppAccountSheet
      open={open}
      onClose={closeAccountSheet}
      pageAccountId={pageAccountId}
      editorRequest={editorRequest}
      accessRequest={accessRequest}
    />
  );
}

export function AppAccountSheetProvider({ children }: { children: ReactNode }) {
  const { accountId } = useAppWallet();
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [pageAccountId, setPageAccountId] = useState<string | undefined>();
  const [editorRequest, setEditorRequest] = useState(0);
  const [accessRequest, setAccessRequest] = useState(0);

  const resolvePageAccountId = useCallback(
    (explicit?: string) => {
      if (explicit) {
        return explicit;
      }
      if (!accountId) {
        return undefined;
      }
      const routeAccountId = accountIdFromPath(pathname);
      if (
        routeAccountId &&
        accountIdsEqual(routeAccountId, accountId)
      ) {
        return routeAccountId;
      }
      return undefined;
    },
    [accountId, pathname]
  );

  const openAccountSheet = useCallback(
    (options?: { pageAccountId?: string }) => {
      setPageAccountId(resolvePageAccountId(options?.pageAccountId));
      setOpen(true);
    },
    [resolvePageAccountId]
  );

  const openProfileEditor = useCallback(
    (options?: { pageAccountId?: string }) => {
      setPageAccountId(resolvePageAccountId(options?.pageAccountId));
      setEditorRequest((current) => current + 1);
      setOpen(true);
    },
    [resolvePageAccountId]
  );

  const openAppAccess = useCallback(
    (options?: { pageAccountId?: string }) => {
      setPageAccountId(resolvePageAccountId(options?.pageAccountId));
      setAccessRequest((current) => current + 1);
      setOpen(true);
    },
    [resolvePageAccountId]
  );

  const closeAccountSheet = useCallback(() => {
    setOpen(false);
  }, []);

  return (
    <AppAccountSheetContext.Provider
      value={{
        open,
        pageAccountId,
        editorRequest,
        accessRequest,
        openAccountSheet,
        openProfileEditor,
        openAppAccess,
        closeAccountSheet,
      }}
    >
      {children}
    </AppAccountSheetContext.Provider>
  );
}
