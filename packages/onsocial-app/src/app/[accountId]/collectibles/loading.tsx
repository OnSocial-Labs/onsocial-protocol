import { cookies, headers } from 'next/headers';
import { CollectiblesLoadingScreen } from '@/features/collectibles/collectibles-loading-screen';
import {
  APP_WALLET_ACCOUNT_HINT_COOKIE,
  walletAccountHintFromCookie,
} from '@/lib/wallet-account-hint';
import {
  COLLECTIBLES_ACCOUNT_HEADER,
  COLLECTIBLES_HELD_KINDS_HEADER,
  COLLECTIBLES_SEARCH_HEADER,
} from '@/lib/collectibles-held-kinds';
import {
  parseCollectiblesPageQueryFromSearch,
  resolveCollectiblesVaultHeldChrome,
} from '@/lib/load-collectibles-page';

/** First entry from another route. Kind / search replaces must not remount the panel. */
export default async function CollectiblesLoading() {
  const h = await headers();
  const walletHintAccountId = walletAccountHintFromCookie(
    (await cookies()).get(APP_WALLET_ACCOUNT_HINT_COOKIE)?.value
  );
  const search = h.get(COLLECTIBLES_SEARCH_HEADER);
  const account = h.get(COLLECTIBLES_ACCOUNT_HEADER)?.trim() || '';
  const query =
    search === null ? undefined : parseCollectiblesPageQueryFromSearch(search);
  const chrome = account
    ? await resolveCollectiblesVaultHeldChrome(
        account,
        h.get(COLLECTIBLES_HELD_KINDS_HEADER)
      )
    : null;

  return (
    <CollectiblesLoadingScreen
      query={query}
      pageAccountId={account || undefined}
      heldKinds={chrome?.heldKinds ?? undefined}
      creatorCount={chrome?.creatorCount ?? undefined}
      walletHintAccountId={walletHintAccountId}
    />
  );
}
