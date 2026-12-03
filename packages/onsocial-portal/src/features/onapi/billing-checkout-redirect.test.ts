import { describe, expect, it } from 'vitest';

import {
  BILLING_CHECKOUT_SUCCESS_PATH,
  billingCheckoutSuccessPath,
} from '@/features/onapi/billing-checkout-redirect';

describe('billingCheckoutSuccessPath', () => {
  it('continues a successful checkout on the keys page', () => {
    expect(billingCheckoutSuccessPath('success')).toBe(
      BILLING_CHECKOUT_SUCCESS_PATH
    );
    expect(BILLING_CHECKOUT_SUCCESS_PATH).toBe('/onapi/keys?checkout=success');
  });

  it('leaves other billing visits on the billing page', () => {
    expect(billingCheckoutSuccessPath(null)).toBeNull();
    expect(billingCheckoutSuccessPath('cancel')).toBeNull();
    expect(billingCheckoutSuccessPath('')).toBeNull();
  });
});
