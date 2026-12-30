import { OnSocialError, type DmMailboxMessage } from '@onsocial/sdk';
import { shouldRefreshWhileVisible } from '@/lib/visible-poll';

/** Open Messages checks again this soon when the live wait is not available. */
export const DM_THREAD_REFRESH_MS = 1_000;

export function newestDmMailboxId(
  messages: readonly Pick<DmMailboxMessage, 'id' | 'createdAt'>[]
): string | null {
  let newest: Pick<DmMailboxMessage, 'id' | 'createdAt'> | null = null;
  for (const message of messages) {
    if (
      !newest ||
      message.createdAt > newest.createdAt ||
      (message.createdAt === newest.createdAt && message.id > newest.id)
    ) {
      newest = message;
    }
  }
  return newest?.id ?? null;
}

function waitIsMissing(error: unknown): boolean {
  return (
    error instanceof OnSocialError &&
    (error.status === 404 || error.status === 405)
  );
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = window.setTimeout(resolve, ms);
    signal.addEventListener(
      'abort',
      () => {
        window.clearTimeout(timer);
        resolve();
      },
      { once: true }
    );
  });
}

/**
 * Hold a mailbox wait while the tab is visible. A gateway that does not
 * offer the wait falls back to the refresh interval.
 */
export function runDmMailboxWatch(input: {
  signal: AbortSignal;
  latestId: () => string | null;
  wait: (after: string | null) => Promise<{ changed: boolean }>;
  refresh: () => Promise<void>;
  fallbackMs: number;
}): void {
  void (async () => {
    let canWait = true;
    while (!input.signal.aborted) {
      if (!shouldRefreshWhileVisible(document.hidden)) {
        await sleep(input.fallbackMs, input.signal);
        continue;
      }
      if (canWait) {
        try {
          const started = Date.now();
          const result = await input.wait(input.latestId());
          if (input.signal.aborted) return;
          if (result.changed) {
            try {
              await input.refresh();
            } catch {
              // A failed refresh still waits before the next poll.
            }
          }
          if (result.changed || Date.now() - started < 250) {
            await sleep(input.fallbackMs, input.signal);
          }
          continue;
        } catch (error) {
          if (input.signal.aborted) return;
          if (waitIsMissing(error)) canWait = false;
        }
        if (!canWait) {
          // Fall through to the refresh interval.
        } else {
          await sleep(input.fallbackMs, input.signal);
          if (
            !input.signal.aborted &&
            shouldRefreshWhileVisible(document.hidden)
          ) {
            await input.refresh();
          }
          continue;
        }
      }
      await sleep(input.fallbackMs, input.signal);
      if (!input.signal.aborted && shouldRefreshWhileVisible(document.hidden)) {
        await input.refresh();
      }
    }
  })();
}
