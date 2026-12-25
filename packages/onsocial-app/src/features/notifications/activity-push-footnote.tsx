'use client';

import { useWebPush } from '@/components/providers/web-push-provider';

/**
 * Asks for alerts where they matter, until the browser prompt is answered
 * and the device is on. Off after that lives in the account menu.
 */
export function ActivityPushFootnote() {
  const { configured, supported, permission, enabled, busy, failed, enable } =
    useWebPush();
  const asking =
    permission === 'default' || (failed && permission !== 'denied');
  if (!configured || !supported || enabled || !asking) {
    return null;
  }
  return (
    <p className="notifications-panel-footnote">
      {failed ? "Alerts didn't turn on. " : null}
      <button type="button" disabled={busy} onClick={() => void enable()}>
        {failed ? 'Try again' : 'Turn on alerts'}
      </button>
      {failed ? null : ' for this device.'}
    </p>
  );
}
