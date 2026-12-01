import { expect, test, type Page } from '@playwright/test';
import {
  dismissNextDevOverlay,
  e2ePortfolioAccountId,
  expectPortfolioIdentityOrSkip,
  gotoApp,
  waitForPortfolioClientReady,
} from './helpers';

const GOVERNANCE = process.env.E2E_DAO_ACCOUNT ?? 'governance.onsocial.testnet';
const TREASURY =
  process.env.E2E_TREASURY_DAO_ACCOUNT ?? 'treasury.onsocial.testnet';

/** These faces can fit the phone. A spacer makes the scroll position real. */
async function parkFaceScroll(
  page: Page,
  pageId: string,
  top: number
): Promise<number> {
  return page
    .locator(`#${pageId} .portfolio-page`)
    .evaluate((node, nextTop) => {
      let spacer = node.querySelector<HTMLElement>('[data-e2e-spacer]');
      if (!spacer) {
        spacer = document.createElement('div');
        spacer.dataset.e2eSpacer = '1';
        spacer.style.height = '900px';
        spacer.style.flex = '0 0 auto';
        node.appendChild(spacer);
      }
      node.scrollTop = nextTop;
      return Math.round(node.scrollTop);
    }, top);
}

/**
 * Soft-slide the pair pager. Kind switch lives in the scrolled identity line,
 * so while a face is parked the pager — not an off-screen tab — changes faces.
 */
async function slideProtocolFace(
  page: Page,
  kind: 'governance' | 'treasury'
): Promise<void> {
  const index = kind === 'governance' ? 0 : 1;
  const account = kind === 'governance' ? GOVERNANCE : TREASURY;
  await page.locator('.protocol-face-pager').evaluate((node, i) => {
    (node as HTMLElement).style.scrollSnapType = 'none';
    node.scrollLeft = i * node.clientWidth;
  }, index);
  await expect(page.getByRole('main')).toHaveAttribute(
    'data-page-account',
    account,
    { timeout: 30_000 }
  );
}

function faceSwitch(page: Page, face: 'governance' | 'treasury') {
  return page.locator(`#protocol-face-${face} .protocol-face-pair-switch`);
}

test.describe('protocol face pair', () => {
  test('slides between Governance and Treasury on this page', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await gotoApp(page, `/@${GOVERNANCE}`);
    await expectPortfolioIdentityOrSkip(page, GOVERNANCE);
    await waitForPortfolioClientReady(page);

    const pair = page.locator('.protocol-face-pair');
    await expect(pair).toBeVisible();
    await expect(faceSwitch(page, 'governance')).toBeVisible();
    await expect(
      faceSwitch(page, 'governance').getByRole('tab', {
        name: 'Governance',
        exact: true,
      })
    ).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('main')).toHaveAttribute(
      'data-page-account',
      GOVERNANCE
    );
    await expect(
      page.getByRole('navigation', { name: 'DAO tools' })
    ).toHaveCount(1);

    const historyBefore = await page.evaluate(() => history.length);
    await pair.evaluate((node) => {
      node.dataset.e2eStay = '1';
    });

    // Tab click at rest — identity switch is on screen.
    await faceSwitch(page, 'governance')
      .getByRole('tab', { name: 'Treasury', exact: true })
      .click();
    await expect(page).toHaveURL(
      new RegExp(`/@${TREASURY.replaceAll('.', '\\.')}/?$`)
    );
    await expect(pair).toHaveAttribute('data-e2e-stay', '1');
    expect(await page.evaluate(() => history.length)).toBe(historyBefore);
    await expect(
      faceSwitch(page, 'treasury').getByRole('tab', {
        name: 'Treasury',
        exact: true,
      })
    ).toHaveAttribute('aria-selected', 'true');
    await expect(
      page.locator('#protocol-face-treasury .portfolio-name')
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByRole('main')).toHaveAttribute(
      'data-page-account',
      TREASURY
    );
    await expect(
      page.getByRole('navigation', { name: 'DAO tools' })
    ).toHaveCount(1);

    await faceSwitch(page, 'treasury')
      .getByRole('tab', { name: 'Governance', exact: true })
      .click();
    await expect(page).toHaveURL(
      new RegExp(`/@${GOVERNANCE.replaceAll('.', '\\.')}/?$`)
    );

    const governanceScroll = page.locator(
      '#protocol-face-governance .portfolio-page'
    );
    expect(
      await parkFaceScroll(page, 'protocol-face-governance', 200)
    ).toBeGreaterThan(40);

    // Parked identity is off-screen — pager swipe keeps face scroll.
    await slideProtocolFace(page, 'treasury');
    expect(
      await governanceScroll.evaluate((node) => Math.round(node.scrollTop))
    ).toBeGreaterThan(40);

    const treasuryScroll = page.locator(
      '#protocol-face-treasury .portfolio-page'
    );
    expect(
      await parkFaceScroll(page, 'protocol-face-treasury', 240)
    ).toBeGreaterThan(40);

    await slideProtocolFace(page, 'governance');
    await expect
      .poll(() =>
        governanceScroll.evaluate((node) => Math.round(node.scrollTop))
      )
      .toBeGreaterThan(40);
    await expect
      .poll(() => treasuryScroll.evaluate((node) => Math.round(node.scrollTop)))
      .toBeGreaterThan(40);

    const pager = page.locator('.protocol-face-pager');
    const midThumb = await pager.evaluate(async (node) => {
      (node as HTMLElement).style.scrollSnapType = 'none';
      node.scrollLeft = node.clientWidth / 2;
      await new Promise((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve(null)));
      });
      const track = document.querySelector(
        '#protocol-face-governance .protocol-face-pair-switch'
      );
      const thumb = track?.querySelector('.protocol-face-pair-thumb');
      const governance = track?.querySelector('[data-kind="governance"]');
      const treasury = track?.querySelector('[data-kind="treasury"]');
      const fill = thumb?.getBoundingClientRect();
      const from = governance?.getBoundingClientRect();
      const to = treasury?.getBoundingClientRect();
      return {
        progress: node.clientWidth > 0 ? node.scrollLeft / node.clientWidth : 0,
        thumb: fill?.left ?? null,
        thumbWidth: fill?.width ?? null,
        expectedLeft: from && to ? (from.left + to.left) / 2 : null,
        expectedWidth: from && to ? (from.width + to.width) / 2 : null,
      };
    });
    if (
      midThumb.thumb == null ||
      midThumb.thumbWidth == null ||
      midThumb.expectedLeft == null ||
      midThumb.expectedWidth == null
    ) {
      throw new Error('protocol face fill is not on screen');
    }
    expect(midThumb.progress).toBeCloseTo(0.5, 2);
    expect(Math.abs(midThumb.thumb - midThumb.expectedLeft)).toBeLessThan(6);
    expect(Math.abs(midThumb.thumbWidth - midThumb.expectedWidth)).toBeLessThan(
      6
    );

    await page.goBack();
    await expect(page).toHaveURL(/\/home\/?$/);
  });

  test('desktop slide stays inside the OS column', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await gotoApp(page, `/@${GOVERNANCE}`);
    await expectPortfolioIdentityOrSkip(page, GOVERNANCE);
    await waitForPortfolioClientReady(page);

    const pair = page.locator('.protocol-face-pair');
    await expect(pair).toBeVisible();
    const metrics = await pair.evaluate((node) => {
      const governance = document.getElementById('protocol-face-governance');
      const treasury = document.getElementById('protocol-face-treasury');
      const pairBox = node.getBoundingClientRect();
      const governanceBox = governance?.getBoundingClientRect();
      const treasuryBox = treasury?.getBoundingClientRect();
      return {
        viewport: window.innerWidth,
        pairWidth: pairBox.width,
        pairLeft: pairBox.left,
        pageWidth: governanceBox?.width ?? 0,
        treasuryLeft: treasuryBox?.left ?? 0,
      };
    });
    expect(metrics.pairWidth).toBeLessThan(metrics.viewport - 80);
    expect(metrics.pairLeft).toBeGreaterThan(40);
    expect(Math.abs(metrics.pageWidth - metrics.pairWidth)).toBeLessThan(2);
    expect(
      Math.abs(metrics.treasuryLeft - (metrics.pairLeft + metrics.pairWidth))
    ).toBeLessThan(2);
  });

  test('standing after a soft switch names the settled DAO', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, `/@${GOVERNANCE}`);
    await expectPortfolioIdentityOrSkip(page, GOVERNANCE);
    await waitForPortfolioClientReady(page);

    await faceSwitch(page, 'governance')
      .getByRole('tab', { name: 'Treasury', exact: true })
      .click();
    await expect(page).toHaveURL(
      new RegExp(`/@${TREASURY.replaceAll('.', '\\.')}/?$`)
    );

    const stand = page
      .locator('#protocol-face-treasury')
      .getByRole('link', { name: /stand with them/i });
    // A DAO face only offers Standing once someone stands with it, so a stubbed
    // CI graph with no incoming standing has nothing to open.
    const hasStanding = await stand
      .waitFor({ state: 'visible', timeout: 15_000 })
      .then(() => true)
      .catch(() => false);
    test.skip(!hasStanding, 'Treasury has no incoming standing in this graph');
    await stand.click();
    await expect(page).toHaveURL(
      new RegExp(`/@${TREASURY.replaceAll('.', '\\.')}/standing/incoming`)
    );
    const sheet = page.getByRole('dialog').or(page.locator('.standing-panel'));
    await expect(sheet.getByText(/OnSocial Treasury/i).first()).toBeVisible({
      timeout: 30_000,
    });
    await expect(sheet.getByText(/OnSocial Governance/i)).toHaveCount(0);
  });

  test('sliding away dismisses an open Members drawer', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, `/@${GOVERNANCE}`);
    await expectPortfolioIdentityOrSkip(page, GOVERNANCE);
    await waitForPortfolioClientReady(page);

    const tools = page.getByRole('navigation', { name: 'DAO tools' });
    await tools.getByRole('button', { name: 'Members' }).click();
    const members = page.getByRole('dialog', { name: 'Members' });
    await expect(members).toBeVisible({ timeout: 30_000 });
    await expect(members.getByText(/OnSocial Governance/i)).toBeVisible();

    await slideProtocolFace(page, 'treasury');
    await expect(members).toHaveCount(0, { timeout: 10_000 });
    await expect(page.getByRole('main')).toHaveAttribute(
      'data-page-account',
      TREASURY
    );
  });

  test('a shared Treasury link opens Treasury', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, `/@${TREASURY}`);
    await expectPortfolioIdentityOrSkip(page, TREASURY);
    await waitForPortfolioClientReady(page);

    const pair = page.locator('.protocol-face-pair');
    await expect(pair).toBeVisible();
    await expect(faceSwitch(page, 'treasury')).toBeVisible({ timeout: 30_000 });
    await expect(
      faceSwitch(page, 'treasury').getByRole('tab', {
        name: 'Treasury',
        exact: true,
      })
    ).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('main')).toHaveAttribute(
      'data-page-account',
      TREASURY
    );
    await expect(page.locator('#protocol-face-governance')).toHaveAttribute(
      'aria-hidden',
      'true'
    );
  });

  test('another account is not the pair', async ({ page }) => {
    const accountId = e2ePortfolioAccountId();
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, `/@${accountId}`);
    await expectPortfolioIdentityOrSkip(page, accountId);
    await waitForPortfolioClientReady(page);

    await expect(page.locator('.protocol-face-pair')).toHaveCount(0);
    await expect(page.getByRole('tab', { name: 'Governance' })).toHaveCount(0);
  });
});
