/**
 * Face marks (Gift · Boost) live under identity gestures; claim confirm and
 * DaoBoostSheet stay in DAO org chrome. These events bridge the two without
 * stuffing openers into the mood-preview context.
 */

export const DAO_OPEN_CLAIM_CONFIRM_EVENT = 'onsocial:dao-open-claim-confirm';
export const DAO_OPEN_BOOST_EVENT = 'onsocial:dao-open-boost';
/** Gift mark + chrome pot — refetch after leave Proposals / claim execute. */
export const DAO_CLAIMABLE_SUPPORT_INVALIDATE_EVENT =
  'onsocial:dao-claimable-support-invalidate';

export type DaoOpenClaimConfirmDetail = {
  daoAccountId: string;
  /** Live pot when known (Gift mark / Treasury). Omit to force a fresh refetch. */
  amountYocto?: string;
};

export type DaoOpenBoostDetail = {
  daoAccountId: string;
};

export type DaoClaimableSupportInvalidateDetail = {
  daoAccountId: string;
};

export function requestDaoClaimConfirm(
  daoAccountId: string,
  amountYocto?: bigint
): void {
  if (typeof window === 'undefined') return;
  const id = daoAccountId.trim();
  if (!id) return;
  const detail: DaoOpenClaimConfirmDetail = { daoAccountId: id };
  if (amountYocto != null && amountYocto > 0n) {
    detail.amountYocto = amountYocto.toString();
  }
  window.dispatchEvent(
    new CustomEvent<DaoOpenClaimConfirmDetail>(DAO_OPEN_CLAIM_CONFIRM_EVENT, {
      detail,
    })
  );
}

export function requestDaoBoostOpen(daoAccountId: string): void {
  if (typeof window === 'undefined') return;
  const id = daoAccountId.trim();
  if (!id) return;
  window.dispatchEvent(
    new CustomEvent<DaoOpenBoostDetail>(DAO_OPEN_BOOST_EVENT, {
      detail: { daoAccountId: id },
    })
  );
}

/**
 * Face Gift mark keeps its own pot state — chrome refresh alone will not
 * clear it after approve+execute. Dispatch when leaving Proposals (and any
 * other path that must take chain truth for Support).
 */
export function invalidateDaoClaimableSupportReads(daoAccountId: string): void {
  if (typeof window === 'undefined') return;
  const id = daoAccountId.trim();
  if (!id) return;
  window.dispatchEvent(
    new CustomEvent<DaoClaimableSupportInvalidateDetail>(
      DAO_CLAIMABLE_SUPPORT_INVALIDATE_EVENT,
      { detail: { daoAccountId: id } }
    )
  );
}
