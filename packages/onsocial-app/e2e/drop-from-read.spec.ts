import { expect, test, type Locator, type Page } from '@playwright/test';
import { setE2eGraphVault, setE2eGraphWriting } from './helpers/e2e-graph';
import {
  COLLECTION_E2E_VIEWER,
  seedE2eWallet,
} from './helpers/collection-page';
import {
  dismissNextDevOverlay,
  E2E_CHROME_TIMEOUT_MS,
  e2ePaintAccountId,
  e2ePortfolioAccountId,
  expectCollectiblesChrome,
  gotoApp,
  settledNode,
  waitForPortfolioClientReady,
} from './helpers';

/**
 * A drop opened while a Read is the top stays on that Read.
 * History: shelf, then the Read, then the drop. One Back returns to the
 * Read. The header chevron closes the Read. The next Back leaves the shelf.
 * Dock Back, Esc, and browser Back take the same one-step walk.
 */

test.describe.configure({ retries: 0 });

const ACCOUNT = e2ePortfolioAccountId();
const writingPath = `/@${ACCOUNT}/writing`;

async function placeDepth(page: Page): Promise<number> {
  return page.evaluate(() => {
    const state = history.state as { onsocialPostLayerDepth?: unknown } | null;
    const depth = state?.onsocialPostLayerDepth;
    return typeof depth === 'number' ? depth : 0;
  });
}

async function readerScroll(reader: Locator): Promise<number> {
  return reader
    .locator('main.os-app-screen-body')
    .evaluate((node) => node.scrollTop);
}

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

/** Finite entrance motion on the vault column has finished. */
function vaultEntranceSettled(): boolean {
  const root = document.querySelector('main.os-app-screen-body');
  if (!(root instanceof HTMLElement)) return false;
  const pending = root.getAnimations({ subtree: true }).some((anim) => {
    if (anim.playState !== 'running') return false;
    const iterations = anim.effect?.getComputedTiming().iterations;
    return iterations !== Infinity;
  });
  return !pending;
}

/** Evidence only. Same opt-in as the other walkthrough stills. */
async function still(page: Page, name: string) {
  const dir = process.env.E2E_WALKTHROUGH_DIR;
  if (!dir) return;
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      })
  );
  await page.screenshot({
    path: `${dir}/${name}.png`,
    animations: 'disabled',
  });
}

async function openShelfRead(page: Page) {
  await setE2eGraphWriting(page, 'reader');
  await gotoApp(page, '/discover');
  await gotoApp(page, writingPath);
  await waitForPortfolioClientReady(page);
  await dismissNextDevOverlay(page);

  await page.getByRole('link', { name: 'Night drive' }).click();
  const reader = page.locator('[data-os-slide-over="true"].feed-article-slide');
  await expect(reader).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
  await expect(page).toHaveURL(new RegExp(`${writingPath}/?$`));
  const scroller = reader.locator('main.os-app-screen-body');
  const scrolled = await scroller.evaluate((node) => {
    node.scrollTop = node.scrollHeight;
    return node.scrollTop;
  });
  expect(scrolled).toBeGreaterThan(200);
  await expect(
    reader.getByRole('link', { name: 'Drop', exact: true })
  ).toBeVisible();
  return { reader, scrolled };
}

async function openDropOnRead(page: Page) {
  const { reader, scrolled } = await openShelfRead(page);
  await reader.getByRole('link', { name: 'Drop', exact: true }).click();
  const drop = page.locator('[data-drop-layer-sheet]');
  await expect(drop).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
  await expect(drop.locator('.collection-title')).toHaveText('Night drive');
  await expect(page).toHaveURL(/\/collection\/night-essay\/?$/);
  await expect(reader).toHaveClass(/is-yielded/);
  await expect(reader).toHaveAttribute('aria-hidden', 'true');
  await expect(page.locator('[data-drop-layer-sheet]')).toHaveCount(1);
  await expect(
    page.locator('[data-os-slide-over="true"].feed-article-slide')
  ).toHaveCount(1);
  expect(await placeDepth(page)).toBe(2);
  expect(await readerScroll(reader)).toBe(scrolled);
  await expect(
    page.getByRole('button', { name: 'Back from article' })
  ).toHaveCount(0);
  const dock = settledNode(page, '.portfolio-summon-dock');
  await expect
    .poll(async () => dock.evaluate((el) => getComputedStyle(el).opacity))
    .toBe('1');
  await expect.poll(() => dockBackHit(dock)).toBe('back');
  await expect(
    dock.getByRole('button', { name: 'Back', exact: true })
  ).toBeVisible();
  await expect(
    dock.getByRole('button', { name: 'Mint', exact: true })
  ).toBeVisible();
  return { reader, drop, dock, scrolled };
}

async function expectReadAgain(page: Page, reader: Locator, scrolled: number) {
  await expect(reader).toBeVisible();
  await expect(reader).not.toHaveClass(/is-yielded/);
  await expect(page.locator('[data-drop-layer-sheet]')).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`${writingPath}/?$`));
  expect(await placeDepth(page)).toBe(1);
  expect(await readerScroll(reader)).toBe(scrolled);
  await expect(
    page.getByRole('button', { name: 'Back from article' })
  ).toHaveCount(1);
  const dock = settledNode(page, '.portfolio-summon-dock');
  await expect
    .poll(async () =>
      dock.evaluate((el) => {
        const style = getComputedStyle(el);
        return style.opacity === '0' && style.pointerEvents === 'none';
      })
    )
    .toBe(true);
}

test.describe('drop opened over a Read', () => {
  test('one Back returns to the Read at the same scroll', async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 390, height: 844 });

    const dockClose = await openDropOnRead(page);
    await still(page, 'drop-on-read-390');
    await dockClose.dock
      .getByRole('button', { name: 'Back', exact: true })
      .click();
    await expectReadAgain(page, dockClose.reader, dockClose.scrolled);
    await still(page, 'read-after-back-390');

    await page.getByRole('button', { name: 'Back from article' }).click();
    await expect(dockClose.reader).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`${writingPath}/?$`));
    expect(await placeDepth(page)).toBe(0);
    await expect(page.getByRole('link', { name: 'Night drive' })).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(/\/discover\/?$/);
    await expect(page.locator('[data-os-slide-over="true"]')).toHaveCount(0);

    const escapeClose = await openDropOnRead(page);
    await page.keyboard.press('Escape');
    await expectReadAgain(page, escapeClose.reader, escapeClose.scrolled);
    await page.getByRole('button', { name: 'Back from article' }).click();
    await expect(escapeClose.reader).toHaveCount(0);

    const browserClose = await openDropOnRead(page);
    await page.goBack();
    await expectReadAgain(page, browserClose.reader, browserClose.scrolled);

    await page.setViewportSize({ width: 1280, height: 800 });
    const wide = await openDropOnRead(page);
    await still(page, 'drop-on-read-1280');
    await wide.dock.getByRole('button', { name: 'Back', exact: true }).click();
    await expectReadAgain(page, wide.reader, wide.scrolled);
    await still(page, 'read-after-back-1280');
  });

  test('Open Collectibles from a stacked drop parks Read and Drop', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const viewer = e2ePaintAccountId(COLLECTION_E2E_VIEWER);
    const vaultPath = `/@${viewer}/collectibles`;
    await setE2eGraphVault(page, 'default');
    await seedE2eWallet(page, viewer);

    const { drop } = await openDropOnRead(page);
    await expect(page.locator('[data-os-slide-over="true"]')).toHaveCount(1);
    await expect(page.locator('[data-drop-layer-sheet]')).toHaveCount(1);
    const openCollectibles = drop.getByRole('link', {
      name: 'Open Collectibles',
    });
    await expect(openCollectibles).toBeVisible();
    await expect(openCollectibles).toHaveAttribute('href', vaultPath);

    await openCollectibles.click();
    const vaultUrl = new RegExp(
      `${vaultPath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/?$`
    );
    await expect(page).toHaveURL(vaultUrl);
    const parkedRead = page.locator('[data-os-slide-over="true"]');
    const parkedDrop = page.locator('[data-drop-layer-sheet]');
    await expect(parkedRead).toHaveCount(1);
    await expect(parkedDrop).toHaveCount(1);
    await expect(parkedRead).not.toBeVisible();
    await expect(parkedDrop).not.toBeVisible();
    await expectCollectiblesChrome(page);

    await page.locator('button.portfolio-summon-back:visible').first().click();
    await expect(parkedDrop).toBeVisible();
    await expect(page).toHaveURL(/\/collection\/night-essay/);
    expect(page.url()).not.toContain('tab=collection');

    await page.locator('button.portfolio-summon-back:visible').first().click();
    await expect(page.locator('.feed-article-read')).toBeVisible();
    await expect(parkedDrop).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`${writingPath}/?$`));
    expect(page.url()).not.toContain('tab=collection');

    if (process.env.E2E_WALKTHROUGH_DIR) {
      await expect(page.locator('[data-collectibles-loading]')).toHaveCount(0);
      await expect.poll(() => page.evaluate(vaultEntranceSettled)).toBe(true);
      await still(page, 'collectibles-after-open-390');
      await page.setViewportSize({ width: 1280, height: 800 });
      await expectCollectiblesChrome(page);
      await expect.poll(() => page.evaluate(vaultEntranceSettled)).toBe(true);
      await still(page, 'collectibles-after-open-1280');
    }
  });
});
