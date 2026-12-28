import { emptyCopyWhenOffline } from '@/lib/empty-copy';

/** Toast line for a caught failure. Never the raw error text. */
export function plainCaughtFailure(fallback: string): string {
  return emptyCopyWhenOffline(fallback);
}
