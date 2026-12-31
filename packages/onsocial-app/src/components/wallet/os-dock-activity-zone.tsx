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

  // A known wallet paints Activity on the first frame. No hint means signed
  // out: keep an Activity-sized seat that only the own-page owner mark shows,
  // so the dock does not widen when Activity arrives after the wallet hint.
  if (!viewer) {
    return (
      <>
        <span className="portfolio-summon-activity-seat" aria-hidden />
        <Divider
          orientation="vertical"
          variant="detail"
          className="portfolio-summon-divider portfolio-summon-activity-seat-divider"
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
