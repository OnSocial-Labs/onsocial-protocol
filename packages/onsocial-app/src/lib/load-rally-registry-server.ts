import { ACTIVE_BACKEND_URL } from '@/lib/app-config';
import type { RallyRegistrySnapshot } from '@/lib/rally-season';

/** Season registry for the first HTML of the app shell. */
export async function loadRallyRegistryServer(): Promise<RallyRegistrySnapshot | null> {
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
