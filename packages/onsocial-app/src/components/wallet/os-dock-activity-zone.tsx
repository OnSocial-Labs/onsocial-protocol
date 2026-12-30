'use client';

import { usePathname, useRouter } from 'next/navigation';
import {
  Divider,
  NotificationBellFillIcon,
  NotificationBellPendingFillIcon,
} from '@onsocial/ui';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { useNotificationsUnreadCount } from '@/components/providers/notifications-host';
import { useKnownWalletAccount } from '@/hooks/use-wallet-storage-hint';
import {
  APP_NOTIFICATIONS_PATH,
  notificationsPath,
} from '@/lib/app-routes';

/**
 * Dock Activity — same section cell + icon box as compose (centered).
 * Idle: solid bell. Unread: the same bell with a mood-colored corner dot.
 */
export function OsDockActivityZone() {
  const { accountId, isConnected, isLoading } = useAppWallet();
  const knownAccount = useKnownWalletAccount();
  const unread = useNotificationsUnreadCount();
  const pathname = usePathname();
  const router = useRouter();
  const viewer =
    !isLoading && isConnected && accountId ? accountId : knownAccount;

  // Keep the Activity seat while the wallet is still settling so the dock
  // does not widen after first paint. A signed-out settle drops the seat.
  if (!viewer) {
    if (!isLoading) return null;
    return (
      <>
        <span className="portfolio-summon-activity" aria-hidden>
          <NotificationBellFillIcon
            className="portfolio-summon-compose-icon"
            aria-hidden
          />
        </span>
        <Divider
          orientation="vertical"
          variant="detail"
          className="portfolio-summon-divider"
        />
      </>
    );
  }

  const hasUnread = unread > 0;
  const onActivity = pathname === APP_NOTIFICATIONS_PATH;
  const countLabel = unread > 9 ? '9+' : String(unread);
  const label = hasUnread ? `Activity, ${countLabel} unread` : 'Activity';
  const iconClass = 'portfolio-summon-compose-icon';

  return (
    <>
      <button
        type="button"
        className={`portfolio-summon-activity${hasUnread ? ' has-unread' : ''}${
          onActivity ? ' is-current' : ''
        }`}
        aria-label={label}
        aria-current={onActivity ? 'page' : undefined}
        title={label}
        onClick={() => router.push(notificationsPath())}
      >
        {hasUnread ? (
          <NotificationBellPendingFillIcon
            className={iconClass}
            badgeFill="var(--mood-accent-chrome, var(--mood-preset-accent, var(--protocol-blue)))"
            aria-hidden
          />
        ) : (
          <NotificationBellFillIcon className={iconClass} aria-hidden />
        )}
      </button>
      <Divider
        orientation="vertical"
        variant="detail"
        className="portfolio-summon-divider"
      />
    </>
  );
}
