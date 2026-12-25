import { expect, test } from '@playwright/test';
import { gotoApp } from './helpers';
import { setE2eGraphVault } from './helpers/e2e-graph';

/**
 * Mixed-case `/@` links must 308 to the lowercase canonical path.
 * Hunter: `/@BerrySamba.testnet` 404'd while `/@berrysamba.testnet` worked.
 *
 * Do not use `expectPortfolioIdentityOrSkip` here — that helper skips on the
 * hunter's "Account not found" heading, which would hide a lowercase URL that
 * still 404s. Fail hard on that heading; prove the vault like collectibles-shell.
 */
test.describe('account route case', () => {
  test('mixed-case @collectibles lands on lowercase URL with the profile', async ({
    page,
  }) => {
    // An unreachable chain read now shows an error, not a false empty vault.
    await setE2eGraphVault(page, 'empty');
    await gotoApp(page, '/@GreenGhost.testnet/collectibles');

    await expect(page).toHaveURL(/\/@greenghost\.testnet\/collectibles\/?$/);

    const missing = page.getByRole('heading', { name: 'Account not found' });
    const emptyVault = page.getByText('Nothing held yet.');
    await Promise.race([
      emptyVault.waitFor({ state: 'visible', timeout: 30_000 }),
      missing.waitFor({ state: 'visible', timeout: 30_000 }),
    ]);
    // Hard fail on the hunter 404 — never skip.
    await expect(missing).not.toBeVisible();
    await expect(emptyVault).toBeVisible();
  });
});
