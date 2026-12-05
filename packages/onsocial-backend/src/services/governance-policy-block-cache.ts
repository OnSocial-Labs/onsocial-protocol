import { isFleetRateLimitError } from './governance-dao-proposal-fleet-queue.js';
import type { GovernanceDaoPolicySnapshot } from './governance-proposal-policy-snapshot.js';

const policyByBlockCache = new Map<string, GovernanceDaoPolicySnapshot>();
const inFlightFetches = new Map<
  string,
  Promise<GovernanceDaoPolicySnapshot | null>
>();

function cacheKey(daoAccountId: string, blockHeight: number): string {
  return `${daoAccountId}:${blockHeight}`;
}

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * A 429 throws so the fleet backoff can retry it. Other failures return null,
 * which is indistinguishable from a policy that is not there. `strict`
 * (the fill path) throws those too, so a null is only a successful empty view.
 */
export async function fetchWithRetry<T>(
  fetch: () => Promise<T>,
  attempts = 4,
  opts?: { strict?: boolean }
): Promise<T | null> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return (await fetch()) ?? null;
    } catch (error) {
      if (isFleetRateLimitError(error)) {
        throw error;
      }
      if (attempt === attempts - 1) {
        if (opts?.strict) throw error;
        return null;
      }
      await sleep(120 * (attempt + 1));
    }
  }

  return null;
}

/** Immutable historical policy — cache only successful lookups. */
export async function getDaoPolicyAtBlockCached(
  daoAccountId: string,
  blockHeight: number,
  fetch: () => Promise<GovernanceDaoPolicySnapshot | null>
): Promise<GovernanceDaoPolicySnapshot | null> {
  const key = cacheKey(daoAccountId, blockHeight);
  const cached = policyByBlockCache.get(key);
  if (cached) {
    return cached;
  }

  const inFlight = inFlightFetches.get(key);
  if (inFlight) {
    return inFlight;
  }

  const promise = fetch()
    .then((policy) => {
      if (policy) {
        policyByBlockCache.set(key, policy);
      }
      return policy;
    })
    .finally(() => {
      inFlightFetches.delete(key);
    });

  inFlightFetches.set(key, promise);
  return promise;
}
