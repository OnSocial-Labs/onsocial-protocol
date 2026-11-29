import { expect, test, type Locator, type Page } from '@playwright/test';
import { setE2eGraphDrop, setE2eGraphVault } from './helpers/e2e-graph';
import {
  COLLECTIBLES_VAULT_OWNER,
  stubCollectiblesVaultGraph,
} from './helpers/collectibles-vault';
import {
  collectionPageRoot,
  expectCollectionPageSettled,
  stubCollectionPageGraph,
} from './helpers/collection-page';
import { dismissNextDevOverlay, gotoApp, settledNode } from './helpers';

/**
 * A Read on top tucks the summon dock. Header Back closes only the reader.
 * The next browser Back leaves the covered page.
 */

async function dockBackHit(dock: Locator): Promise<'back' | 'other'> {
  return dock.evaluate((el) => {
    const back = el.querySelector('.portfolio-summon-back');
    if (!(back instanceof HTMLElement)) return 'other';
    const rect = back.getBoundingClientRect();
    const top = document.elementFromPoint(
      rect.left + rect.width / 2,
      rect.top + rect.height / 2
    );
    if (!top) return 'other';
    return top === back || back.contains(top) ? 'back' : 'other';
  });
}

async function expectDockTucked(page: Page) {
  const dock = settledNode(page, '.portfolio-summon-dock');
  await expect
    .poll(async () =>
      dock.evaluate((el) => {
        const style = getComputedStyle(el);
        return style.opacity === '0' && style.pointerEvents === 'none';
      })
    )
    .toBe(true);
  expect(await dockBackHit(dock)).not.toBe('back');
}

test.describe('place read dock', () => {
  test('vault Read tucks the dock and header Back stays on Collectibles', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphVault(page, 'default');
    await stubCollectiblesVaultGraph(page);
    await gotoApp(page, '/discover');
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}/collectibles`);
    await dismissNextDevOverlay(page);

    const chapterRow = page.locator('.collectibles-holding-row').filter({
      hasText: 'Chapter One',
    });
    await chapterRow.getByRole('button', { name: /Read Chapter One/ }).click();
    const reader = page.getByRole('dialog', { name: 'Chapter One' });
    await expect(reader).toBeVisible();
    await expectDockTucked(page);

    await page.getByRole('button', { name: 'Back from article' }).click();
    await expect(reader).toHaveCount(0);
    await expect(page).toHaveURL(/\/collectibles\/?(\?|$)/);
    await expect(
      page.getByRole('heading', { name: 'Collectibles', exact: true })
    ).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(/\/discover\/?$/);
    await expect(reader).toHaveCount(0);
  });

  test('drop page Read tucks the dock and header Back stays on the drop', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphDrop(page, 'default');
    await stubCollectionPageGraph(page);
    await gotoApp(page, '/discover');
    await gotoApp(page, '/collection/chapter-one');
    await dismissNextDevOverlay(page);
    await expectCollectionPageSettled(page);

    const read = collectionPageRoot(page)
      .locator('.collection-use-actions')
      .getByRole('button', { name: 'Read', exact: true });
    await expect(read).toBeVisible();
    await read.click();
    const reader = page.getByRole('dialog', { name: 'Chapter One' });
    await expect(reader).toBeVisible();
    await expect(page).toHaveURL(/\/collection\/chapter-one\/?$/);
    await expectDockTucked(page);

    await page.getByRole('button', { name: 'Back from article' }).click();
    await expect(reader).toHaveCount(0);
    await expect(page).toHaveURL(/\/collection\/chapter-one\/?$/);
    await expect(page.locator('h1.collection-title')).toHaveText('Chapter One');

    await page.goBack();
    await expect(page).toHaveURL(/\/discover\/?$/);
    await expect(reader).toHaveCount(0);
    await expect(page.locator('h1.collection-title')).toHaveCount(0);
  });
});
