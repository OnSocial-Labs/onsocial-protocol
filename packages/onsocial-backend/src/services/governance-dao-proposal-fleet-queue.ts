/**
 * One process-wide queue for DAO proposal backfill and reconcile.
 * Concurrency 2 matches the fleet throttle. Callers share this instance
 * so a catalog pass cannot run beside the protocol-DAO boot sync.
 */

export type FleetQueue = {
  run<T>(task: () => Promise<T>): Promise<T>;
  active: () => number;
};

export function createFleetQueue(concurrency: number): FleetQueue {
  const limit = Math.max(1, concurrency);
  let active = 0;
  const waiters: Array<() => void> = [];

  return {
    active: () => active,
    async run<T>(task: () => Promise<T>): Promise<T> {
      while (active >= limit) {
        await new Promise<void>((resolve) => {
          waiters.push(resolve);
        });
      }
      active += 1;
      try {
        return await task();
      } finally {
        active -= 1;
        const wake = waiters.shift();
        wake?.();
      }
    },
  };
}

export const DAO_PROPOSAL_FLEET_CONCURRENCY = 2;

export const daoProposalFleetQueue = createFleetQueue(
  DAO_PROPOSAL_FLEET_CONCURRENCY
);

const BACKOFF_CAP_MS = 60_000;

/**
 * Pause after a 429. The RPC client already opens its circuit and fails over.
 * This extra wait keeps the fleet from immediately refilling that fallback.
 * retry-after wins when the provider sent one. Otherwise 1s, 2s, 4s… capped at 60s.
 */
export function fleetBackoffDelayMs(
  attempt: number,
  retryAfterSeconds?: number | null
): number {
  if (
    retryAfterSeconds != null &&
    Number.isFinite(retryAfterSeconds) &&
    retryAfterSeconds > 0
  ) {
    return Math.min(
      BACKOFF_CAP_MS,
      Math.max(1000, Math.round(retryAfterSeconds * 1000))
    );
  }
  const step = Math.max(0, Math.floor(attempt));
  const exp = 1000 * 2 ** step;
  return Math.min(BACKOFF_CAP_MS, exp);
}

export function isFleetRateLimitError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  return /HTTP 429|RPC rate limit|rate_limited|Too Many Requests/i.test(msg);
}

/**
 * Fleet JSON-RPC work may run on our private node and/or keyed FastNear.
 * The FastNear *transactions* API (Removed vote rebuild) still needs the key
 * on its own path; this gate only covers get_proposal / get_policy traffic.
 */
export function fleetApiKeyPresent(): boolean {
  return Boolean(
    process.env.NEAR_RPC_URL?.trim() || process.env.FASTNEAR_API_KEY?.trim()
  );
}

export function fleetBackfillEnabled(): boolean {
  return process.env.DAO_PROPOSAL_FLEET_BACKFILL === '1';
}
