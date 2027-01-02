import { expect, test, type Page } from '@playwright/test';
import {
  setE2eGraphArticles,
  setE2eGraphWriting,
  setE2eGraphWritingGone,
} from './helpers/e2e-graph';
import {
  dismissNextDevOverlay,
  e2ePortfolioAccountId,
  gotoApp,
  typeDiscoverPeopleSearch,
  waitForPortfolioClientReady,
} from './helpers';
import {
  seedE2eMockSigner,
  stubE2eComposePrepare,
  stubNearRpcTxFinal,
} from './helpers/e2e-mock-signer';

const ACCOUNT = e2ePortfolioAccountId();
const writingPath = `/@${ACCOUNT}/writing`;

async function still(page: Page, name: string) {
  const dir = process.env.E2E_WALKTHROUGH_DIR;
  if (!dir) return;
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(450);
  await page.screenshot({ path: `${dir}/${name}.png` });
}

async function openAuthorWriting(page: Page) {
  await seedE2eMockSigner(page, ACCOUNT, { succeed: true });
  await setE2eGraphWriting(page, 'shelf');
  await stubE2eComposePrepare(page);
  await stubNearRpcTxFinal(page);
  await gotoApp(page, writingPath);
  await waitForPortfolioClientReady(page);
  await dismissNextDevOverlay(page);
  await expect(page.getByRole('link', { name: 'Quiet print' })).toBeVisible({
    timeout: 30_000,
  });
}

async function openMenuDelete(page: Page) {
  await page.getByRole('button', { name: 'More' }).last().click();
  await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeVisible({
    timeout: 15_000,
  });
}

async function expectDeletedPlaceholderClearOfBack(
  page: Page,
  backName: string
) {
  const placeholder = page.getByText('This article was deleted');
  await expect(placeholder).toBeVisible({ timeout: 20_000 });
  const back = page
    .getByRole('button', { name: backName })
    .or(page.getByRole('link', { name: backName }));
  await expect(back).toBeVisible();
  const placeholderBox = await placeholder.boundingBox();
  const backBox = await back.boundingBox();
  expect(placeholderBox).not.toBeNull();
  expect(backBox).not.toBeNull();
  const overlap =
    placeholderBox!.x < backBox!.x + backBox!.width &&
    placeholderBox!.x + placeholderBox!.width > backBox!.x &&
    placeholderBox!.y < backBox!.y + backBox!.height &&
    placeholderBox!.y + placeholderBox!.height > backBox!.y;
  expect(overlap).toBe(false);
}

test.describe('article delete', () => {
  test('deletes Quiet print from the shelf reader and drops it from the shelf', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openAuthorWriting(page);
    await page.getByRole('link', { name: 'Quiet print' }).click();
    const reader = page.getByRole('dialog', { name: 'Quiet print' });
    await expect(reader).toBeVisible();
    await openMenuDelete(page);
    await still(page, '390-overlay-menu-delete');
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await expect(page.getByText('Delete this article?')).toBeVisible();
    await expect(
      page.getByText(
        'This removes the article from your writing shelf, feeds and profile.'
      )
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();
    await still(page, '390-article-confirm');
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByText('Article deleted.')).toBeVisible({
      timeout: 20_000,
    });
    await expectDeletedPlaceholderClearOfBack(page, 'Back from article');
    await expect(page.getByText('Delete this article?')).toHaveCount(0);
    await still(page, '390-reader-placeholder');
    await page.getByRole('button', { name: 'Back from article' }).click();
    await expect(page.getByRole('link', { name: 'Quiet print' })).toHaveCount(
      0
    );
    await expect(page.getByRole('link', { name: 'Night drive' })).toBeVisible();
    await expect(page.locator('.portfolio-writing-chrome-kicker')).toHaveText(
      '2 articles'
    );
    await still(page, '390-shelf-2-articles');
  });

  test('deletes Quiet print from the permalink and reload shows the placeholder', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, ACCOUNT, { succeed: true });
    await setE2eGraphWriting(page, 'shelf');
    await stubE2eComposePrepare(page);
    await stubNearRpcTxFinal(page);
    await gotoApp(page, `/@${ACCOUNT}/writing/print`);
    await dismissNextDevOverlay(page);
    await expect(page.getByText('Walking the Tagus.')).toBeVisible({
      timeout: 30_000,
    });
    await openMenuDelete(page);
    await still(page, '390-permalink-menu-delete');
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByText('Article deleted.')).toBeVisible({
      timeout: 20_000,
    });
    await expectDeletedPlaceholderClearOfBack(page, 'Back');
    await setE2eGraphWritingGone(page, 'print');
    await gotoApp(page, writingPath);
    await waitForPortfolioClientReady(page);
    await expect(page.getByRole('link', { name: 'Quiet print' })).toHaveCount(
      0
    );
    await expect(page.locator('.portfolio-writing-chrome-kicker')).toHaveText(
      '2 articles'
    );
    await page.getByRole('link', { name: 'Night drive' }).click();
    const night = page.getByRole('dialog', { name: 'Night drive' });
    await expect(night).toBeVisible();
    await expect(night.getByRole('link', { name: 'Quiet print' })).toHaveCount(
      0
    );
    await gotoApp(page, `/@${ACCOUNT}/writing/print`);
    await dismissNextDevOverlay(page);
    await expectDeletedPlaceholderClearOfBack(page, 'Back');
    await expect(page.getByText('Walking the Tagus.')).toHaveCount(0);
    await still(page, '390-permalink-placeholder');
    await page.setViewportSize({ width: 1280, height: 800 });
    await expectDeletedPlaceholderClearOfBack(page, 'Back');
    await still(page, '1280-permalink-placeholder');
  });

  test('Night drive collection article offers no Delete', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openAuthorWriting(page);
    await page.getByRole('link', { name: 'Night drive' }).click();
    const reader = page.getByRole('dialog', { name: 'Night drive' });
    await expect(reader).toBeVisible();
    await expect(page.getByRole('link', { name: 'Drop' })).toBeVisible({
      timeout: 20_000,
    });
    await reader.locator('.post-card-menu-trigger').click();
    await expect(page.getByRole('menuitem', { name: 'Open post' })).toBeVisible(
      {
        timeout: 15_000,
      }
    );
    await expect(
      page.getByRole('menuitem', { name: 'Copy link' })
    ).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Delete' })).toHaveCount(0);
  });

  test('deletes Quiet print from Discover articles and Back drops the row', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, ACCOUNT, { succeed: true });
    await setE2eGraphWriting(page, 'shelf');
    await setE2eGraphArticles(page, 'list');
    await stubE2eComposePrepare(page);
    await stubNearRpcTxFinal(page);
    await gotoApp(page, '/discover');
    await dismissNextDevOverlay(page);
    await typeDiscoverPeopleSearch(page, 'print');
    await page.getByRole('button', { name: 'More articles' }).click();
    const list = page.getByRole('dialog', { name: 'Articles' });
    await expect(list).toBeVisible();
    const quiet = list.getByRole('link', { name: 'Quiet print' });
    await expect(quiet).toBeVisible({ timeout: 20_000 });
    await quiet.click();
    const reader = page.getByRole('dialog', { name: 'Quiet print' });
    await expect(reader).toBeVisible();
    await openMenuDelete(page);
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.getByText('Article deleted.')).toBeVisible({
      timeout: 20_000,
    });
    await expectDeletedPlaceholderClearOfBack(page, 'Back from article');
    await page.getByRole('button', { name: 'Back from article' }).click();
    await expect(page.getByRole('dialog', { name: 'Quiet print' })).toHaveCount(
      0
    );
    await expect(list.getByRole('link', { name: 'Quiet print' })).toHaveCount(
      0
    );
    await expect(list.getByRole('link', { name: 'Night drive' })).toBeVisible();
  });

  test('shows the article delete failure alert and keeps the shelf row', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, ACCOUNT);
    await setE2eGraphWriting(page, 'shelf');
    await stubE2eComposePrepare(page);
    await gotoApp(page, writingPath);
    await waitForPortfolioClientReady(page);
    await dismissNextDevOverlay(page);
    await page.getByRole('link', { name: 'Quiet print' }).click();
    await openMenuDelete(page);
    await page.getByRole('menuitem', { name: 'Delete' }).click();
    await page.getByRole('button', { name: 'Delete', exact: true }).click();
    const failureAlert = page.locator('p.post-card-delete-error[role="alert"]');
    await expect(failureAlert).toHaveText('Could not delete this article.', {
      timeout: 15_000,
    });
    await still(page, '390-article-delete-failure');
    await page.setViewportSize({ width: 1280, height: 800 });
    await expect(failureAlert).toBeVisible();
    await still(page, '1280-article-delete-failure');
    await expect(page.getByRole('button', { name: 'More' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    await page.getByRole('button', { name: 'Back from article' }).click();
    await expect(page.getByRole('link', { name: 'Quiet print' })).toBeVisible();
  });

  test('walkthrough stills at 390 and 1280', async ({ page }) => {
    test.skip(!process.env.E2E_WALKTHROUGH_DIR, 'opt-in stills only');
    test.setTimeout(120_000);
    for (const size of [
      { width: 390, height: 844, tag: '390' },
      { width: 1280, height: 800, tag: '1280' },
    ] as const) {
      await page.setViewportSize(size);
      await openAuthorWriting(page);

      await gotoApp(page, '/home');
      await dismissNextDevOverlay(page);
      await page.getByRole('tab', { name: 'Global' }).click();
      const feedCard = page
        .locator('.post-card')
        .filter({ hasText: 'Quiet print' });
      await expect(feedCard.first()).toBeVisible({ timeout: 30_000 });
      await feedCard.first().locator('.post-card-menu-trigger').click();
      await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeVisible({
        timeout: 15_000,
      });
      await still(page, `${size.tag}-feed-menu-delete`);
      await page.keyboard.press('Escape');

      await gotoApp(page, `/@${ACCOUNT}?tab=posts`);
      await waitForPortfolioClientReady(page);
      const profileCard = page
        .locator('.post-card')
        .filter({ hasText: 'Quiet print' });
      await expect(profileCard.first()).toBeVisible({ timeout: 20_000 });
      await profileCard.first().locator('.post-card-menu-trigger').click();
      await expect(page.getByRole('menuitem', { name: 'Delete' })).toBeVisible({
        timeout: 15_000,
      });
      await expect(
        page.getByRole('menuitem', { name: 'Copy link' })
      ).toBeVisible();
      await still(page, `${size.tag}-profile-menu-delete`);
      await page.keyboard.press('Escape');

      await gotoApp(page, writingPath);
      await waitForPortfolioClientReady(page);
      await page.getByRole('link', { name: 'Quiet print' }).click();
      await openMenuDelete(page);
      await still(page, `${size.tag}-overlay-menu-delete`);
      await page.getByRole('menuitem', { name: 'Delete' }).click();
      await expect(page.getByText('Delete this article?')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible();
      await still(page, `${size.tag}-article-confirm`);
      await page.getByRole('button', { name: 'Cancel' }).click();
      await expect(page.getByText('Delete this article?')).toHaveCount(0);
      await page.keyboard.press('Escape');
      await page.getByRole('button', { name: 'Back from article' }).click();

      await gotoApp(page, `/@${ACCOUNT}/writing/print`);
      await openMenuDelete(page);
      await still(page, `${size.tag}-permalink-menu-delete`);
    }
  });

  test('walkthrough shelf counts and empty owner state', async ({ page }) => {
    test.skip(!process.env.E2E_WALKTHROUGH_DIR, 'opt-in stills only');
    test.setTimeout(120_000);
    for (const size of [
      { width: 390, height: 844, tag: '390' },
      { width: 1280, height: 800, tag: '1280' },
    ] as const) {
      await page.setViewportSize(size);
      await openAuthorWriting(page);
      await page.getByRole('link', { name: 'Quiet print' }).click();
      await openMenuDelete(page);
      await page.getByRole('menuitem', { name: 'Delete' }).click();
      await page.getByRole('button', { name: 'Delete', exact: true }).click();
      await expectDeletedPlaceholderClearOfBack(page, 'Back from article');
      await expect(page.getByText('Delete this article?')).toHaveCount(0);
      await still(page, `${size.tag}-reader-placeholder`);
      await page.getByRole('button', { name: 'Back from article' }).click();
      await expect(
        page.getByRole('button', { name: 'Back from article' })
      ).toHaveCount(0);
      await expect(page.locator('.portfolio-writing-chrome-kicker')).toHaveText(
        '2 articles'
      );
      await still(page, `${size.tag}-shelf-2-articles`);

      await page.getByRole('link', { name: 'Tokyo lights' }).click();
      await expect(
        page.getByRole('dialog', { name: 'Tokyo lights' })
      ).toBeVisible({ timeout: 15_000 });
      await openMenuDelete(page);
      await page.getByRole('menuitem', { name: 'Delete' }).click();
      await page.getByRole('button', { name: 'Delete', exact: true }).click();
      await expectDeletedPlaceholderClearOfBack(page, 'Back from article');
      await page.getByRole('button', { name: 'Back from article' }).click();
      await expect(
        page.getByRole('button', { name: 'Back from article' })
      ).toHaveCount(0);
      await expect(page.locator('.portfolio-writing-chrome-kicker')).toHaveText(
        '1 article'
      );
      await expect(
        page.getByRole('link', { name: 'Night drive' })
      ).toBeVisible();
      await still(page, `${size.tag}-shelf-1-article`);

      await expect(
        page.getByRole('link', { name: 'Night drive' })
      ).toBeVisible();
      await expect(page.getByRole('link', { name: 'Quiet print' })).toHaveCount(
        0
      );
    }

    await seedE2eMockSigner(page, ACCOUNT, { succeed: true });
    await page.addInitScript((id) => {
      window.localStorage.setItem('onsocial.app.wallet.accountId', id);
    }, ACCOUNT);
    await setE2eGraphWriting(page, 'empty');
    for (const size of [
      { width: 390, height: 844, tag: '390' },
      { width: 1280, height: 800, tag: '1280' },
    ] as const) {
      await page.setViewportSize(size);
      await gotoApp(page, writingPath);
      await waitForPortfolioClientReady(page);
      if (!page.url().includes('/writing')) {
        await gotoApp(page, writingPath);
        await waitForPortfolioClientReady(page);
      }
      await expect(page.getByText('Longer pieces live here.')).toBeVisible({
        timeout: 30_000,
      });
      await still(page, `${size.tag}-shelf-empty-owner`);
    }
  });
});
