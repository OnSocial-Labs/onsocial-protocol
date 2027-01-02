import { ACTIVE_BACKEND_URL } from '@/lib/app-config';
import type { RallyRegistrySnapshot } from '@/lib/rally-season';

const RALLY_REGISTRY_TTL_MS = 60_000;
let cachedRegistry: { value: RallyRegistrySnapshot | null; expiresAt: number } | null =
  null;
let inflightRegistry: Promise<RallyRegistrySnapshot | null> | null = null;

async function fetchRallyRegistryServer(): Promise<RallyRegistrySnapshot | null> {
  try {
    const base = ACTIVE_BACKEND_URL.replace(/\/$/, '');
    const response = await fetch(`${base}/v1/seasons/registry`, {
      cache: 'no-store',
      signal: AbortSignal.timeout(2_000),
    });
    if (!response.ok) return null;
    const data = (await response.json()) as RallyRegistrySnapshot & {
      success?: boolean;
    };
    if (!Array.isArray(data.seasons)) return null;
    return {
      live: data.live ?? null,
      upcoming: data.upcoming ?? null,
      claim: data.claim ?? null,
      seasons: data.seasons,
      resolvedActiveSeasonId:
        data.resolvedActiveSeasonId ?? data.live?.seasonId ?? null,
    };
  } catch {
    return null;
  }
}

/** Season registry for the first HTML of the app shell (60s server TTL). */
export async function loadRallyRegistryServer(): Promise<RallyRegistrySnapshot | null> {
  const now = Date.now();
  if (cachedRegistry && cachedRegistry.expiresAt > now) {
    return cachedRegistry.value;
  }
  if (!inflightRegistry) {
    inflightRegistry = fetchRallyRegistryServer()
      .then((value) => {
        cachedRegistry = {
          value,
          // Cache hits for 60s; retry failures sooner so a transient blip recovers quickly.
          expiresAt: Date.now() + (value ? RALLY_REGISTRY_TTL_MS : 10_000),
        };
        return value;
      })
      .finally(() => {
        inflightRegistry = null;
      });
  }
  return inflightRegistry;
}
