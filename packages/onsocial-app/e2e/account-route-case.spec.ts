import { expect, test } from '@playwright/test';
import {
  expectPortfolioIdentityOrSkip,
  gotoApp,
} from './helpers';

/**
 * Mixed-case `/@` links must 308 to the lowercase canonical path.
 * Hunter: `/@BerrySamba.testnet` 404'd while `/@berrysamba.testnet` worked.
 */
test.describe('account route case', () => {
  test('mixed-case @collectibles lands on lowercase URL with the profile', async ({
    page,
  }) => {
    await gotoApp(page, '/@GreenGhost.testnet/collectibles');

    await expect(page).toHaveURL(/\/@greenghost\.testnet\/collectibles\/?$/);
    await expectPortfolioIdentityOrSkip(page, 'greenghost.testnet');
    // Same empty visitor vault as collectibles-shell — proves the profile painted.
    await expect(page.getByText('Nothing held yet.')).toBeVisible({
      timeout: 30_000,
    });
  });
});

