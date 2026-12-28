import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const notificationsSrc = dirname(fileURLToPath(import.meta.url));

describe('notifications loading contract', () => {
  it('derives cold, refresh, append, and error presentation from the shared contract', () => {
    const source = readFileSync(
      join(notificationsSrc, 'notifications-panel.tsx'),
      'utf8'
    );

    expect(source).toContain('resolveAppLoadingPresentation');
    expect(source).toContain('authPending');
    expect(source).toContain('loadingInitial');
    expect(source).toContain('loadingPresentation');
    expect(source).toContain('showActivitySkeleton');
    expect(source).toContain('showActivityRefreshing');
    expect(source).toContain('showAppendPending');
    expect(source).toContain("loadingPresentation === 'append-pending'");
    expect(source).toContain('PulsingDots');
    expect(source).toContain('APP_ACCESS_COPY.missing');
    expect(source).toContain('APP_ACCESS_COPY.allowAccessLabel');
    expect(source).not.toContain('Connect your session to load activity.');
    expect(source).toContain('showRestoredInbox');
    expect(source).toContain('Connect to see your activity.');
    expect(source).toMatch(/onClick=\{\(\) => void connect\(\)\}>Connect</);
    expect(source).not.toContain(
      'Stands, mentions, sales, and more — connect to see activity.'
    );
    expect(source).toMatch(
      /if \(!isConnected \|\| !accountId \|\| !hasSocialSession\) \{\s*fetchKeyRef\.current = null;\s*accountGenRef\.current \+= 1;[\s\S]*?setItems\(null\);/
    );
    expect(source).toContain('peekActivityInboxSession');
    expect(source).toContain('readActivityInboxSession');
    expect(source).toMatch(
      /accountChanged[\s\S]*readActivityInboxSession\(accountId\)/
    );
    expect(source).toContain('errorPresentation');
    expect(source).not.toContain('showAppendSkeleton');
    expect(source).not.toContain('NotificationActivityAppendSkeleton');
  });

  it('preserves painted activity on refresh and appends footer pending dots', () => {
    const source = readFileSync(
      join(notificationsSrc, 'notifications-panel.tsx'),
      'utf8'
    );
    const rowsSource = readFileSync(
      join(notificationsSrc, 'notification-activity-rows.tsx'),
      'utf8'
    );

    expect(source).toContain('setItems((current) => current ?? [])');
    expect(source).toContain('setItems(null)');
    expect(source).toContain("errorSourceRef.current === 'initial'");
    expect(source).toContain('refreshing={showActivityRefreshing}');
    expect(rowsSource).toContain('useListScrollRestore(');
    expect(rowsSource.indexOf('useListScrollRestore(')).toBeLessThan(
      rowsSource.indexOf('useFeedWindow({')
    );
    expect(source).toContain('list-append-pending');
    expect(source).toContain('errorSource');
    expect(rowsSource).not.toContain('data-notifications-append-skeleton');
    expect(rowsSource).toContain('notifications-activity-row--skeleton');
  });

  it('reads through the viewer client and never shows a raw error', () => {
    const source = readFileSync(
      join(notificationsSrc, 'notifications-panel.tsx'),
      'utf8'
    );

    // Passive reads never boot the wallet or open a signing prompt.
    expect(source).toContain('getViewerClient');
    expect(source).not.toContain('getClient()');
    expect(source).not.toContain('allowWalletFallback');
    expect(source).not.toContain('cause.message');
    expect(source).toContain('<ListLoadError message={error}');
    // Mark all read: chip dots while working, red toast on failure.
    expect(source).toContain('<OsChipAction');
    expect(source).toContain("setTxResult({ type: 'error'");
    expect(source).not.toContain('Marking…');
  });
});
