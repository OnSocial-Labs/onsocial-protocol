import { portfolioPath } from '@/lib/overlay-routes';

/** Collectibles drawer on this face. Cold-open vault leave lands here. */
export function portfolioCollectionDrawerPath(accountId: string): string {
  return `${portfolioPath(accountId)}?tab=collection`;
}
