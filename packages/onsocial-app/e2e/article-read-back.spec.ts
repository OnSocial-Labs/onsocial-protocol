import { expect, test } from '@playwright/test';
import { setE2eGraphWriting } from './helpers/e2e-graph';
import {
  dismissNextDevOverlay,
  e2ePortfolioAccountId,
  gotoApp,
  settledNode,
  waitForPortfolioClientReady,
} from './helpers';

const ACCOUNT = e2ePortfolioAccountId();
const writingPath = `/@${ACCOUNT}/writing`;

/**
 * Writing shelf Read is a place screen (same stack as feed Read).
 * More by stays in that frame; Back walks the in-reader trail, then
 * closes onto the covered list behind it.
 */
test.describe('article reader back', () => {
  test('keeps the reader size and steps back to the list', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphWriting(page, 'shelf');
    await gotoApp(page, writingPath);
    await waitForPortfolioClientReady(page);
    await dismissNextDevOverlay(page);

    await page.getByRole('link', { name: 'Night drive' }).click();
    const night = page.getByRole('dialog', { name: 'Night drive' });
    await expect(night).toBeVisible();
    await expect(
      page.locator('main.os-app-screen-body[data-feed-session="covered"]')
    ).toHaveCount(1);
    const opened = await night.boundingBox();
    expect(opened).not.toBeNull();

    const nextCard = night.getByRole('link', { name: 'Quiet print' });
    await expect(nextCard).toBeVisible();
    await expect(night).toHaveCSS('opacity', '1');
    let previousY = -1;
    await expect
      .poll(async () => {
        const y = (await nextCard.boundingBox())?.y ?? -1;
        const settled = previousY >= 0 && Math.abs(y - previousY) < 0.5;
        previousY = y;
        return settled;
      })
      .toBe(true);
    const cardBefore = await nextCard.boundingBox();
    expect(cardBefore).not.toBeNull();
    await page.mouse.move(
      cardBefore!.x + cardBefore!.width / 2,
      cardBefore!.y + cardBefore!.height / 2
    );
    await page.mouse.down();
    const pressed = await nextCard.evaluate((el) => {
      const style = getComputedStyle(el);
      const box = el.getBoundingClientRect();
      return {
        transform: style.transform,
        background: style.backgroundColor,
        width: box.width,
        height: box.height,
      };
    });
    expect(['none', 'matrix(1, 0, 0, 1, 0, 0)']).toContain(pressed.transform);
    expect(pressed.width).toBe(cardBefore!.width);
    expect(pressed.height).toBe(cardBefore!.height);
    expect(pressed.background).not.toBe('rgba(0, 0, 0, 0)');
    await page.mouse.up();

    const quiet = page.getByRole('dialog', { name: 'Quiet print' });
    await expect(quiet).toBeVisible();
    const flipped = await quiet.boundingBox();
    expect(flipped?.width).toBe(opened?.width);
    expect(flipped?.height).toBe(opened?.height);
    await expect(page).toHaveURL(new RegExp(`${writingPath}/?$`));

    await page.getByRole('button', { name: 'Back from article' }).click();
    await expect(
      page.getByRole('dialog', { name: 'Night drive' })
    ).toBeVisible();

    await page.getByRole('button', { name: 'Back from article' }).click();
    await expect(page.getByRole('dialog', { name: 'Night drive' })).toHaveCount(
      0
    );
    await expect(page.getByRole('link', { name: 'Night drive' })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${writingPath}/?$`));
  });

  test('browser back closes the reader onto the writing list', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphWriting(page, 'shelf');
    await gotoApp(page, writingPath);
    await waitForPortfolioClientReady(page);
    await dismissNextDevOverlay(page);

    await page.getByRole('link', { name: 'Night drive' }).click();
    const night = page.getByRole('dialog', { name: 'Night drive' });
    await expect(night).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${writingPath}/?$`));

    await page.goBack();
    await expect(night).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Night drive' })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${writingPath}/?$`));
    await expect(
      page.locator('main.os-app-screen-body[data-feed-session="covered"]')
    ).toHaveCount(0);
  });

  test('escape and byline Writing close onto the shelf', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphWriting(page, 'shelf');
    await gotoApp(page, writingPath);
    await waitForPortfolioClientReady(page);
    await dismissNextDevOverlay(page);

    await page.getByRole('link', { name: 'Night drive' }).click();
    const night = page.getByRole('dialog', { name: 'Night drive' });
    await expect(night).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(night).toHaveCount(0);
    await expect(page).toHaveURL(new RegExp(`${writingPath}/?$`));

    await page.getByRole('link', { name: 'Night drive' }).click();
    await expect(night).toBeVisible();
    await night.getByRole('link', { name: 'Writing', exact: true }).click();
    await expect(night).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Night drive' })).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${writingPath}/?$`));
    // Byline close must not leave a duplicate Writing entry — next Back leaves.
    await page.goBack();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).not.toHaveURL(new RegExp(`${writingPath}/?$`));
  });

  test('shows the dock again after the reader closes', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphWriting(page, 'shelf');
    await gotoApp(page, writingPath);
    await waitForPortfolioClientReady(page);
    await dismissNextDevOverlay(page);

    await page.getByRole('link', { name: 'Night drive' }).click();
    const night = page.getByRole('dialog', { name: 'Night drive' });
    await expect(night).toBeVisible();
    const dock = settledNode(page, '.portfolio-summon-dock');
    await expect(dock).not.toHaveClass(/is-scroll-hidden/);

    await night.locator('main.os-app-screen-body').evaluate((node) => {
      if (!(node instanceof HTMLElement)) return;
      const filler = document.createElement('div');
      filler.style.height = '2000px';
      filler.style.flexShrink = '0';
      node.appendChild(filler);
      const fire = (top: number) => {
        node.scrollTop = top;
        node.dispatchEvent(new Event('scroll'));
      };
      fire(80);
      fire(240);
    });
    await expect(dock).toHaveClass(/is-scroll-hidden/);

    await page.getByRole('button', { name: 'Back from article' }).click();
    await expect(night).toHaveCount(0);
    await expect(dock).not.toHaveClass(/is-scroll-hidden/);
  });

  test('Writing shelf Reply opens the thread drawer', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphWriting(page, 'shelf');
    await gotoApp(page, writingPath);
    await waitForPortfolioClientReady(page);
    await dismissNextDevOverlay(page);

    await page.getByRole('link', { name: 'Night drive' }).click();
    const night = page.getByRole('dialog', { name: 'Night drive' });
    await expect(night).toBeVisible();
    await expect(night).toHaveClass(/is-wake-footer/);
    await night.getByRole('button', { name: 'Reply', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Post' })).toBeVisible();
    await expect(night.locator('.feed-face-thread-pane')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${writingPath}/?$`));
    await expect(page.getByRole('dialog', { name: 'Night drive' })).toBeVisible();
  });

  test('Open post then Read more returns to the parked reader', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphWriting(page, 'shelf');
    await gotoApp(page, writingPath);
    await waitForPortfolioClientReady(page);
    await dismissNextDevOverlay(page);

    await page.getByRole('link', { name: 'Night drive' }).click();
    const night = page.getByRole('dialog', { name: 'Night drive' });
    await expect(night).toBeVisible();
    await night.getByRole('button', { name: 'More' }).click();
    await page.getByRole('menuitem', { name: 'Open post' }).click();
    const post = page.locator('.post-thread-sheet-panel');
    await expect(post).toBeVisible({ timeout: 15_000 });
    await post.getByRole('button', { name: 'Read more' }).click();
    await expect(page.locator('.post-thread-sheet-panel')).toHaveCount(0);
    await expect(night).toBeVisible();
    await expect(night).toHaveClass(/is-wake-footer/);
    await expect(page).toHaveURL(new RegExp(`${writingPath}/?$`));
  });

  test('Read more in the reply drawer reveals the open reader', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphWriting(page, 'shelf');
    await gotoApp(page, writingPath);
    await waitForPortfolioClientReady(page);
    await dismissNextDevOverlay(page);

    await page.getByRole('link', { name: 'Night drive' }).click();
    const night = page.getByRole('dialog', { name: 'Night drive' });
    await expect(night).toBeVisible();
    await night.getByRole('button', { name: 'Reply', exact: true }).click();
    const thread = page.getByRole('dialog', { name: 'Post' });
    await expect(thread).toBeVisible();
    await thread.getByRole('button', { name: 'Read more' }).click();
    await expect(thread).toHaveCount(0);
    await expect(night.locator('.feed-face-thread-pane')).toHaveCount(0);
    await expect(night).toBeVisible();
    await expect(night).toHaveClass(/is-wake-footer/);
    await expect(page).toHaveURL(new RegExp(`${writingPath}/?$`));
  });

  test('permalink Reply opens the thread drawer', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphWriting(page, 'reader');
    await gotoApp(page, `${writingPath}/night`);
    await dismissNextDevOverlay(page);

    const screen = page.locator('.portfolio-writing-article-screen');
    await expect(screen).toBeVisible();
    await expect(screen).toHaveClass(/is-wake-footer/);
    await screen.getByRole('button', { name: 'Reply', exact: true }).click();
    await expect(page.getByRole('dialog', { name: 'Post' })).toBeVisible();
    await expect(screen.locator('.feed-face-thread-pane')).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${writingPath}/night/?$`));
  });

  test('post Read more keeps the reader footer', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphWriting(page, 'shelf');
    await gotoApp(page, `/@${ACCOUNT}/posts/night`);
    await dismissNextDevOverlay(page);

    // Post permalink — not a portfolio face; wait for the detail card.
    const post = page.locator('.post-card--detail').first();
    await expect(post).toBeVisible({ timeout: 20_000 });
    await post.getByRole('button', { name: 'Read more' }).click();
    const reader = page.getByRole('dialog', { name: 'Night drive' });
    await expect(reader).toBeVisible();
    await expect(reader).toHaveClass(/is-wake-footer/);
    await expect(
      reader.getByRole('button', { name: /Reply/ }).first()
    ).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`/@${ACCOUNT}/posts/night/?$`));
  });

  test('keeps the essay place and reveals more in the reader', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphWriting(page, 'reader');
    await gotoApp(page, `${writingPath}/night`);
    await dismissNextDevOverlay(page);

    const night = page.locator('.portfolio-writing-article-title', {
      hasText: 'Night drive',
    });
    await expect(night).toBeVisible();
    const scroller = page.locator('main.os-app-screen-body');
    const place = await scroller.evaluate((node) => {
      node.scrollTop = node.scrollHeight;
      return node.scrollTop;
    });
    expect(place).toBeGreaterThan(200);

    await page.getByRole('link', { name: 'Quiet print' }).click();
    await expect(
      page.locator('.portfolio-writing-article-title', {
        hasText: 'Quiet print',
      })
    ).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${writingPath}/night/?$`));
    await expect
      .poll(() => scroller.evaluate((node) => node.scrollTop))
      .toBeLessThan(8);

    await page.getByRole('link', { name: 'Back' }).click();
    await expect(night).toBeVisible();
    await expect
      .poll(() => scroller.evaluate((node) => node.scrollTop))
      .toBeGreaterThan(place - 8);

    await expect(page.getByRole('link', { name: 'Paper boats' })).toHaveCount(
      0
    );
    await page.getByRole('button', { name: 'More by Alice' }).click();
    await expect(page.getByRole('link', { name: 'Paper boats' })).toBeVisible();
    await expect(night).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`${writingPath}/night/?$`));

    await page.getByRole('link', { name: 'Paper boats' }).click();
    await expect(
      page.locator('.portfolio-writing-article-title', {
        hasText: 'Paper boats',
      })
    ).toBeVisible();
    await page.getByRole('link', { name: 'Back' }).click();
    await expect(night).toBeVisible();
    await expect
      .poll(() => scroller.evaluate((node) => node.scrollTop))
      .toBeGreaterThan(place - 8);
  });
});
