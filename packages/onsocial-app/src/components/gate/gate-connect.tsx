'use client';

import { useLayoutEffect } from 'react';
import { useRouter } from 'next/navigation';
import { osDockPillClassName, PulsingDots } from '@onsocial/ui';
import { GatePwaInstall } from '@/components/gate/gate-pwa-install';
import { useAppWallet } from '@/contexts/app-wallet-context';
import type { GateInstallPlatform } from '@/lib/gate-install-platform';
import { gateContinuePath } from '@/lib/overlay-routes';

export function GateConnect({ platform }: { platform: GateInstallPlatform }) {
  const router = useRouter();
  const { accountId, isConnected, isLoading, isConnecting, connect } =
    useAppWallet();

  useLayoutEffect(() => {
    if (!isLoading && isConnected && accountId) {
      router.replace(gateContinuePath(accountId, window.location.search));
    }
  }, [accountId, isConnected, isLoading, router]);

  const ready = !isLoading;
  const booting = ready && isConnected && Boolean(accountId);

  return (
    <div className="gate-connect">
      {booting ? (
        <span className="gate-connect-booting">Opening your page…</span>
      ) : (
        <>
          <button
            className={`${osDockPillClassName} gate-connect-button`}
            type="button"
            onClick={() => {
              if (!ready || isConnecting) return;
              void connect();
            }}
            aria-hidden={ready ? undefined : true}
            tabIndex={ready ? undefined : -1}
            aria-busy={isConnecting || undefined}
            disabled={isConnecting}
          >
            <span className="gate-connect-face">
              <span
                className={`gate-connect-label${isConnecting ? ' is-hidden' : ''}`}
                aria-hidden={isConnecting || undefined}
              >
                Let’s connect
              </span>
              {isConnecting ? (
                <span className="gate-connect-pending">
                  <PulsingDots size="sm" label="Let’s connect" />
                </span>
              ) : null}
            </span>
          </button>
          <GatePwaInstall platform={platform} />
        </>
      )}
    </div>
  );
}
