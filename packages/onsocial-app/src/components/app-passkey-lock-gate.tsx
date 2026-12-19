'use client';

import { useLayoutEffect, useState, useSyncExternalStore } from 'react';
import { OsSheetAction, OsSheetActions } from '@onsocial/ui';
import {
  appPasskeyLockActive,
  subscribeAppPasskeyLock,
  syncAppPasskeyLockDocument,
} from '@/lib/app-passkey-lock';
import { unlockAppWithPasskey } from '@/hooks/use-app-passkey-lock';

function useAppPasskeyLockActive() {
  return useSyncExternalStore(
    subscribeAppPasskeyLock,
    appPasskeyLockActive,
    () => false
  );
}

function AppPasskeyLockScreen({ active }: { active: boolean }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const unlock = async () => {
    setPending(true);
    setError(null);
    try {
      await unlockAppWithPasskey();
    } catch (caught) {
      setError(
        caught instanceof Error
          ? caught.message
          : 'That passkey did not unlock the app.'
      );
    } finally {
      setPending(false);
    }
  };

  return (
    <div
      className="app-passkey-lock-screen"
      hidden={!active}
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-passkey-lock-title"
    >
      <div className="app-passkey-lock-card">
        <h1 id="app-passkey-lock-title" className="app-passkey-lock-title">
          Passkey lock
        </h1>
        <p className="app-passkey-lock-copy">
          Unlock with the backup passkey for this device.
        </p>
        {error ? (
          <p className="app-passkey-lock-error" role="alert">
            {error}
          </p>
        ) : null}
        <OsSheetActions layout="stack" tone="frosted-primary" borderless>
          <OsSheetAction
            type="button"
            variant="primary"
            ready
            pending={pending}
            pendingLabel="Unlocking passkey"
            onClick={() => void unlock()}
          >
            Unlock passkey
          </OsSheetAction>
        </OsSheetActions>
      </div>
    </div>
  );
}

/** Covers the app after it was closed while Passkey lock is on. */
export function AppPasskeyLockGate({
  children,
}: {
  children: React.ReactNode;
}) {
  const active = useAppPasskeyLockActive();

  useLayoutEffect(() => {
    syncAppPasskeyLockDocument();
  }, [active]);

  return (
    <>
      <AppPasskeyLockScreen active={active} />
      <div className="app-passkey-lock-app" hidden={active} inert={active}>
        {active ? null : children}
      </div>
    </>
  );
}
