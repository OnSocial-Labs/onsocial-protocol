/** Keys page the billing screen opens after a successful checkout return. */
export const BILLING_CHECKOUT_SUCCESS_PATH = '/onapi/keys?checkout=success';

/**
 * Internal path for a checkout return. Null when this visit is not the
 * success bounce, so the billing screen stays put.
 */
export function billingCheckoutSuccessPath(
  checkout: string | null
): string | null {
  if (checkout !== 'success') return null;
  return BILLING_CHECKOUT_SUCCESS_PATH;
}
