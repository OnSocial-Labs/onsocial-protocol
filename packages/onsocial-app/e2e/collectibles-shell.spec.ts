import { expect, test, type Page } from '@playwright/test';
import { setE2eGraphVault } from './helpers/e2e-graph';
import {
  COLLECTIBLES_VAULT_OWNER,
  expectCollectiblesChrome,
  openCollectiblesFilter,
  stubCollectiblesVaultGraph,
  stubCollectiblesVaultManyCreators,
} from './helpers/collectibles-vault';
import {
  expectOsEmptyAction,
  expectSearchHidden,
  expectSearchVisible,
  expectTabSelected,
  gotoApp,
  searchField,
} from './helpers';
import { marketFilterTrigger } from './helpers/market';

const KIND_RAIL = 'Collectible kind';

async function expectEmptySitsUnderChrome(page: Page) {
  const empty = page.locator('.collectibles-page .market-page-empty');
  await expect(empty).toBeVisible();
  const box = await empty.boundingBox();
  expect(box).toBeTruthy();
  // Shared Market empty is 40vh (~337px on 844). Vault copy sits under chrome.
  expect(box!.height).toBeLessThan(200);
}

test.describe('collectibles shell', () => {
  test('hides discovery chrome on the disconnected OS vault', async ({
    page,
  }) => {
    await gotoApp(page, '/collectibles');

    await expect(
      page.getByText('Connect to open Collectibles.', { exact: true })
    ).toBeVisible();
    await expect(page.getByText('Connect wallet')).toHaveCount(0);
    await expect(page.locator('.portfolio-summon-hint--connect')).toHaveCount(
      0
    );
    await expect(
      page
        .getByRole('main')
        .getByRole('button', { name: 'Connect', exact: true })
    ).toBeVisible();
    await expectOsEmptyAction(
      page.getByRole('main').getByRole('link', { name: 'Browse Market' })
    );
    await expect(page.getByRole('link', { name: 'Browse Market' })).toHaveCount(
      1
    );
    await expectEmptySitsUnderChrome(page);
    await expectSearchHidden(page, 'Search collectibles');
    await expect(page.getByRole('tablist', { name: KIND_RAIL })).toHaveCount(0);
    await expect(page.locator('[data-collectibles-ready]')).toHaveCount(0);
    await expect(page.locator('[data-collectibles-loading]')).toHaveCount(0);
  });

  test('hides discovery chrome on an empty visitor vault', async ({ page }) => {
    await setE2eGraphVault(page, 'empty');
    await gotoApp(page, '/@greenghost.testnet/collectibles');

    await expect(
      page.getByRole('heading', { name: 'Collectibles' })
    ).toBeVisible();
    await expectSearchHidden(page, 'Search collectibles');
    await expect(page.getByRole('tablist', { name: KIND_RAIL })).toHaveCount(0);
    await expect(page.getByText('Nothing held yet.')).toBeVisible({
      timeout: 30_000,
    });
    await expectOsEmptyAction(
      page.getByRole('main').getByRole('link', { name: 'Browse Market' })
    );
    await expect(page.getByRole('link', { name: 'Browse Market' })).toHaveCount(
      1
    );
    await expectEmptySitsUnderChrome(page);
    await expectSearchHidden(page, 'Search collectibles');
    await expect(page.getByRole('tablist', { name: KIND_RAIL })).toHaveCount(0);
    await expect(page.locator('[data-collectibles-ready]')).toHaveCount(0);
    await expect(page.locator('[data-collectibles-loading]')).toHaveCount(0);
  });

  test('populated vault shows a held-kinds rail and persists search', async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphVault(page, 'default');
    await stubCollectiblesVaultGraph(page);
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}/collectibles`);

    await expect(page.getByText('Night Drive').first()).toBeVisible({
      timeout: 30_000,
    });
    await expectCollectiblesChrome(page);
    await expect(
      page.getByRole('button', { name: 'Show more', exact: true })
    ).toHaveCount(0);

    const kindRail = page.getByRole('tablist', { name: KIND_RAIL });
    await expect(kindRail.getByRole('tab', { name: 'Audio' })).toBeVisible();
    await expect(kindRail.getByRole('tab', { name: 'Writing' })).toBeVisible();
    await expect(kindRail.getByRole('tab', { name: 'Tickets' })).toBeVisible();
    await expect(
      kindRail.getByRole('tab', { name: 'Memberships' })
    ).toHaveCount(0);
    const allBox = await kindRail
      .getByRole('tab', { name: 'All' })
      .boundingBox();
    const ticketsBox = await kindRail
      .getByRole('tab', { name: 'Tickets' })
      .boundingBox();
    expect(allBox).toBeTruthy();
    expect(ticketsBox).toBeTruthy();
    expect(Math.abs(ticketsBox!.y - allBox!.y)).toBeLessThan(8);
    await expect(
      page
        .locator('.collectibles-filter-toolbar')
        .getByRole('button', { name: /Open filter menu/ })
    ).toBeVisible();
    await expect(
      page
        .locator('.os-app-screen-actions')
        .getByRole('button', { name: /Open filter menu/ })
    ).toHaveCount(0);

    const nightRow = page.locator('.collectibles-holding-row').filter({
      hasText: 'Night Drive',
    });
    await expect(nightRow).toContainText('Audio');
    await expect(nightRow).toContainText('×2');
    await expect(nightRow).toContainText('1 listed');
    await expect(nightRow).not.toContainText('NEAR each');
    await expect(nightRow).not.toContainText('night-drive:');
    await nightRow
      .getByRole('button', { name: 'Choose an edition of Night Drive' })
      .click();
    const editions = page.getByRole('dialog', { name: 'Editions' });
    await expect(editions.getByText('#1', { exact: true })).toBeVisible();
    await expect(editions.getByText('#3', { exact: true })).toBeVisible();
    const covers = editions.locator('img.held-edition-cover');
    await expect(covers).toHaveCount(2);
    await expect(covers.nth(0)).toHaveAttribute('src', /111/);
    await expect(covers.nth(1)).toHaveAttribute('src', /333/);
    await expect(
      editions.getByRole('button', { name: 'Open drop for #1' })
    ).toBeVisible();
    await expect(
      editions.getByRole('button', {
        name: 'Open drop for #3, listed at 2 NEAR',
      })
    ).toBeVisible();
    // Vault multi-copy shares listing stamp clocks (Minted …).
    await expect(editions.locator('time')).toHaveCount(2);
    await expect(editions.getByText(/night-drive:/)).toHaveCount(0);
    const editionThree = editions.getByRole('button', {
      name: 'Open drop for #3, listed at 2 NEAR',
    });
    await expect
      .poll(async () => {
        const first = await editions.boundingBox();
        await page.waitForTimeout(80);
        const second = await editions.boundingBox();
        return (
          first != null &&
          second != null &&
          Math.abs(first.y - second.y) < 0.5 &&
          second.y + second.height <= 846
        );
      })
      .toBe(true);
    const dock = page.locator('.portfolio-summon-dock').first();
    const editionBox = await editionThree.boundingBox();
    const dockBox = await dock.boundingBox();
    expect(editionBox).toBeTruthy();
    expect(dockBox).toBeTruthy();
    expect(editionBox!.y + editionBox!.height).toBeLessThanOrEqual(
      dockBox!.y + 1
    );
    await editions.getByRole('button', { name: 'More for #1' }).click();
    const actions = page
      .getByRole('dialog', { name: 'Edition #1' })
      .filter({ has: page.getByRole('menu') });
    await expect
      .poll(async () => {
        const first = await actions.boundingBox();
        await page.waitForTimeout(80);
        const second = await actions.boundingBox();
        return (
          first != null &&
          second != null &&
          Math.abs(first.y - second.y) < 0.5 &&
          second.y + second.height <= 846
        );
      })
      .toBe(true);
    const history = actions.getByRole('menuitem', { name: 'History' });
    const factsItem = actions.getByRole('menuitem', { name: 'Facts' });
    await expect(
      actions.getByRole('menuitem', { name: 'Share' })
    ).toBeVisible();
    await expect(history).toBeVisible();
    await expect(factsItem).toBeVisible();
    await expect(
      actions.getByRole('menuitem', { name: 'Transfer' })
    ).toHaveCount(0);
    const factsBox = await factsItem.boundingBox();
    const menuBox = await actions.boundingBox();
    const menuDock = await page
      .locator('.portfolio-summon-dock')
      .first()
      .boundingBox();
    expect(factsBox).toBeTruthy();
    expect(menuBox).toBeTruthy();
    expect(menuDock).toBeTruthy();
    expect(factsBox!.y + factsBox!.height).toBeLessThanOrEqual(menuDock!.y + 1);
    expect(menuBox!.height).toBeLessThan(320);
    await factsItem.click();
    await expect(actions).toBeHidden();
    const facts = page
      .getByRole('dialog', { name: 'Edition #1' })
      .filter({ hasText: 'night-drive:1' });
    await expect(facts).toHaveAttribute('data-presentation', 'enter');
    await expect(facts).toHaveAttribute('data-stack-op', 'replace');
    await expect(facts.getByText('night-drive:1')).toBeVisible();
    await expect(facts.getByText('Minted')).toBeVisible();
    await expect(facts.getByText('Listed')).toHaveCount(0);
    await facts.getByRole('button', { name: 'Close facts' }).click();
    await expect(facts).toBeHidden();
    await expect(editions).toBeVisible();
    await expect(editions.getByText(/night-drive:/)).toHaveCount(0);
    await page
      .context()
      .grantPermissions(['clipboard-read', 'clipboard-write']);
    await editions.getByRole('button', { name: 'More for #1' }).click();
    const shareMenu = page.getByRole('dialog', { name: 'Edition #1' });
    await shareMenu.getByRole('menuitem', { name: 'Share' }).click();
    await expect(shareMenu).toBeHidden();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain('t=night-drive');
    await expect(editions).toBeVisible();
    await editions.getByRole('button', { name: 'Close editions' }).click();
    await expect(editions).toBeHidden();
    await expect(nightRow).not.toContainText('@alice.near');
    await nightRow.getByRole('button', { name: 'Play Night Drive' }).click();
    await expect(page.getByRole('dialog', { name: 'Editions' })).toBeVisible();
    await page
      .getByRole('dialog', { name: 'Editions' })
      .getByRole('button', { name: 'Close editions' })
      .click();
    await expect(page.getByRole('dialog', { name: 'Editions' })).toBeHidden();

    const chapterRow = page.locator('.collectibles-holding-row').filter({
      hasText: 'Chapter One',
    });
    await expect(chapterRow).toContainText('Writing');
    await expect(chapterRow).not.toContainText('No.');
    await expect(chapterRow).not.toContainText('@alice.near');
    await expect(
      chapterRow.getByRole('button', { name: /Read Chapter One/ })
    ).toBeVisible();
    await chapterRow.getByRole('button', { name: /Read Chapter One/ }).click();
    const bookShare = page.getByRole('button', { name: 'Share this article' });
    await expect(bookShare).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Share this book' })
    ).toHaveCount(0);
    await expect(page).toHaveURL(/\/collectibles\/?(\?|$)|\/@.+\/collectibles/);
    await expect(
      page.locator('main.os-app-screen-body[data-feed-session="covered"]')
    ).toHaveCount(1);
    await bookShare.click();
    await expect
      .poll(() => page.evaluate(() => navigator.clipboard.readText()))
      .toContain('t=chapter-one');
    await page.getByRole('button', { name: 'Back from article' }).click();
    await expect(bookShare).toBeHidden();
    await expect(page).toHaveURL(/\/collectibles\/?(\?|$)|\/@.+\/collectibles/);
    await expect(
      page.locator('main.os-app-screen-body[data-feed-session="covered"]')
    ).toHaveCount(0);
    const aliceHeading = page.locator('#collectibles-from-alice-near');
    const bobHeading = page.locator('#collectibles-from-bob-near');
    await expect(aliceHeading).toBeVisible();
    await expect(aliceHeading).toContainText('Alice');
    await expect(aliceHeading).toContainText('3');
    await expect(bobHeading).toBeVisible();
    await expect(bobHeading).toContainText('1');
    await expect(aliceHeading).toHaveAttribute('aria-pressed', 'false');
    const seriesLink = page.getByRole('link', { name: /Night Roads/ });
    await expect(seriesLink).toBeVisible();
    await expect(seriesLink).toHaveAttribute(
      'href',
      `/series/${encodeURIComponent('alice.near')}/night-roads`
    );
    await expect(
      page.locator('.collectibles-holding-row').filter({ hasText: 'Dusk Run' })
    ).toBeVisible();
    const gateRow = page
      .locator('.collectibles-holding-row')
      .filter({ hasText: 'Gate Pass' });
    await expect(gateRow).toContainText('Ticket');
    await expect(
      gateRow.getByRole('button', { name: 'Show pass Gate Pass' })
    ).toBeVisible();
    await expect(
      gateRow.getByRole('link', { name: 'Open drop for Gate Pass' })
    ).toHaveAttribute('href', '/collection/gate-pass');
    await expect(
      page.getByRole('region', { name: 'Collectibles' })
    ).toBeVisible();

    await page.screenshot({
      path: `${testInfo.outputDir}/collectibles-populated-mobile.png`,
      fullPage: true,
    });

    await searchField(page, 'Search collectibles').fill('chapter');
    await page.waitForURL(/[?&]q=chapter/);
    await expect(page.locator('[data-collectibles-ready]')).toHaveCount(1);
    await expect(page.locator('[data-collectibles-loading]')).toHaveCount(0);
    await expect(page.locator('.market-listing-list--skeleton')).toHaveCount(0);
    await expect(nightRow).toHaveCount(0);
    await expect(chapterRow).toBeVisible();

    await searchField(page, 'Search collectibles').fill('zzznone');
    await page.waitForURL(/[?&]q=zzznone/);
    await expect(page.locator('.market-listing-list--skeleton')).toHaveCount(0);
    await expect(page.getByText('No matches.')).toBeVisible();
    const clearSearch = page
      .locator('.standing-panel-empty-actions')
      .getByRole('button', { name: 'Clear search' });
    await expectOsEmptyAction(clearSearch);
    await page.screenshot({
      path: `${testInfo.outputDir}/collectibles-empty-search.png`,
      fullPage: true,
    });
    await clearSearch.click();
    await page.waitForURL((url) => !url.searchParams.has('q'));
    await expect(nightRow).toBeVisible();
    await expectCollectiblesChrome(page);

    await gotoApp(
      page,
      `/@${COLLECTIBLES_VAULT_OWNER}/collectibles?kind=membership`
    );
    await expect(page.getByText('Night Drive')).toHaveCount(0);
    await expect(page.locator('[data-collectibles-ready]')).toHaveCount(1);
    await expect(page.locator('[data-collectibles-loading]')).toHaveCount(0);
    await expect(page.getByText('No memberships held.')).toBeVisible();
    const showAll = page.getByRole('button', { name: 'Show all' });
    await expectOsEmptyAction(showAll);
    await expectEmptySitsUnderChrome(page);
    await page.screenshot({
      path: `${testInfo.outputDir}/collectibles-empty-filter.png`,
      fullPage: true,
    });
    await showAll.click();
    await page.waitForURL((url) => !url.searchParams.has('kind'));
    await expect(nightRow).toBeVisible();
    await expect(chapterRow).toBeVisible();
    await expectCollectiblesChrome(page);

    await searchField(page, 'Search collectibles').fill('night roads');
    await page.waitForURL(/[?&]q=night(\+|%20)roads/);
    await expect(nightRow).toBeVisible();
    await expect(
      page.locator('.collectibles-holding-row').filter({ hasText: 'Dusk Run' })
    ).toBeVisible();
    await expect(chapterRow).toHaveCount(0);
    await expect(
      page.locator('.collectibles-holding-row').filter({ hasText: 'Gate Pass' })
    ).toHaveCount(0);
    await page.getByRole('button', { name: 'Clear search' }).click();
    await page.waitForURL((url) => !url.searchParams.has('q'));

    await bobHeading.click();
    await page.waitForURL(/[?&]creator=bob\.near/);
    await expect(
      page.locator('.collectibles-holding-row').filter({ hasText: 'Gate Pass' })
    ).toBeVisible();
    await expect(nightRow).toHaveCount(0);
    await expect(bobHeading).toHaveAttribute('aria-pressed', 'true');
    await openCollectiblesFilter(page);
    await expect(page.getByRole('listbox', { name: 'Medium' })).toHaveCount(0);
    await page.getByRole('option', { name: 'A–Z' }).click();
    await page.getByRole('button', { name: 'Done' }).click();
    await page.waitForURL(/[?&]sort=name/);
    await expect(page.getByRole('button', { name: /A–Z/ })).toBeVisible();
    await openCollectiblesFilter(page);
    await page.getByRole('button', { name: 'Clear' }).click();
    await page.getByRole('button', { name: 'Done' }).click();
    await page.waitForURL(
      (url) => !url.searchParams.has('creator') && !url.searchParams.has('sort')
    );
    await expect(nightRow).toBeVisible();
    await expectCollectiblesChrome(page);
  });

  test('opening a filtered vault paints a library skeleton and query chrome', async ({
    page,
  }) => {
    // Without a vault cookie the server paints the owner's live chain vault.
    await setE2eGraphVault(page, 'unseeded');
    await page.route('**/api/onapi/graph/query', async (route) => {
      await new Promise((resolve) => {
        setTimeout(resolve, 45_000);
      });
      await route.abort();
    });
    await gotoApp(
      page,
      `/@${COLLECTIBLES_VAULT_OWNER}/collectibles?kind=audio&sort=name&q=night`
    );

    const skeleton = page.locator('[data-collectibles-library-skeleton]');
    await expect(skeleton).toBeVisible({ timeout: 15_000 });
    await expect(
      page.locator('.collectibles-library-heading--skeleton')
    ).toHaveCount(2);
    await expect(
      page.locator('.collectibles-library-series-heading--skeleton')
    ).toHaveCount(1);
    await expect(page.locator('.market-listing-row--skeleton')).toHaveCount(6);
    await expectSearchVisible(page, 'Search collectibles');
    await expect(searchField(page, 'Search collectibles')).toHaveValue('night');
    await expectTabSelected(page, KIND_RAIL, 'Audio');
    await expect(
      page.getByRole('tablist', { name: KIND_RAIL }).getByRole('tab', {
        name: 'Memberships',
      })
    ).toHaveCount(0);
    await expect(page.locator('.market-listing-shimmer-time')).toHaveCount(6);
    await expect(
      page.locator('.collectibles-holding-shimmer-menu')
    ).toHaveCount(0);
    await expect(page.getByRole('button', { name: /A–Z/ })).toBeVisible();
    await expect(page.locator('[data-collectibles-back]')).toHaveAttribute(
      'data-collectibles-back',
      `/@${COLLECTIBLES_VAULT_OWNER}?tab=collection`
    );
    await page.unroute('**/api/onapi/graph/query');
  });

  test('hard refresh of a filtered vault keeps held-kinds chrome', async ({
    page,
  }, testInfo) => {
    // Without a vault cookie the server paints the owner's live chain vault.
    await setE2eGraphVault(page, 'default');
    await stubCollectiblesVaultGraph(page);
    await gotoApp(
      page,
      `/@${COLLECTIBLES_VAULT_OWNER}/collectibles?kind=audio`
    );
    await expect(page.getByText('Night Drive').first()).toBeVisible({
      timeout: 30_000,
    });
    await expectTabSelected(page, KIND_RAIL, 'Audio');
    const readyRail = page.getByRole('tablist', { name: KIND_RAIL });
    await expect(readyRail.getByRole('tab', { name: 'Writing' })).toBeVisible();
    await expect(readyRail.getByRole('tab', { name: 'Tickets' })).toBeVisible();

    const heldCookie = (await page.context().cookies()).find(
      (cookie) => cookie.name === 'onsocial-collectibles-held'
    );
    expect(heldCookie?.value).toBeTruthy();
    expect(decodeURIComponent(heldCookie!.value)).toMatch(/writing/);
    expect(decodeURIComponent(heldCookie!.value)).toMatch(/audio/);
    expect(decodeURIComponent(heldCookie!.value)).toMatch(/ticket/);

    await page.unroute('**/api/onapi/graph/query');
    await page.route('**/api/onapi/graph/query', async (route) => {
      await new Promise((resolve) => {
        setTimeout(resolve, 45_000);
      });
      await route.abort();
    });
    // The refresh misses the server seed, so the client paints the skeleton.
    await setE2eGraphVault(page, 'unseeded');

    await page.reload({ waitUntil: 'domcontentloaded' });

    const skeleton = page.locator('[data-collectibles-library-skeleton]');
    await expect(skeleton).toBeVisible({ timeout: 15_000 });
    await expectTabSelected(page, KIND_RAIL, 'Audio');
    const loadingRail = page.getByRole('tablist', { name: KIND_RAIL });
    await expect(
      loadingRail.getByRole('tab', { name: 'Writing' })
    ).toBeVisible();
    await expect(loadingRail.getByRole('tab', { name: 'Audio' })).toBeVisible();
    await expect(
      loadingRail.getByRole('tab', { name: 'Tickets' })
    ).toBeVisible();
    await expect(
      loadingRail.getByRole('tab', { name: 'Memberships' })
    ).toHaveCount(0);
    await expect(marketFilterTrigger(page)).toBeVisible();
    await page.screenshot({
      path: `${testInfo.outputDir}/collectibles-hard-refresh-held-kinds.png`,
      fullPage: true,
    });
    await page.unroute('**/api/onapi/graph/query');
  });

  test('deep-links kind from the URL without stacking loading chrome', async ({
    page,
  }) => {
    await setE2eGraphVault(page, 'default');
    await stubCollectiblesVaultGraph(page);
    await gotoApp(
      page,
      `/@${COLLECTIBLES_VAULT_OWNER}/collectibles?kind=audio`
    );

    await expect(page.getByText('Night Drive').first()).toBeVisible({
      timeout: 30_000,
    });
    await expectCollectiblesChrome(page);
    await expectTabSelected(page, KIND_RAIL, 'Audio');
    await expectSearchVisible(page, 'Search collectibles');
    await expect(
      page
        .locator('.collectibles-holding-row')
        .filter({ hasText: 'Chapter One' })
    ).toHaveCount(0);
  });

  test('shows a jump rail once six creators are on the shelf', async ({
    page,
  }) => {
    await setE2eGraphVault(page, 'many-creators');
    await stubCollectiblesVaultManyCreators(page);
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}/collectibles`);

    await expect(page.getByText('Drop 1').first()).toBeVisible({
      timeout: 30_000,
    });
    const jump = page.getByRole('listbox', { name: 'Jump to creator' });
    await expect(jump.first()).toBeVisible();
    await expect(
      jump.first().getByRole('option', { name: 'Finn' })
    ).toBeVisible();

    await page.setViewportSize({ width: 390, height: 844 });
    await page.locator('.os-app-screen-body').evaluate((body) => {
      body.scrollTop = 24;
    });
    await expect
      .poll(async () =>
        page.locator('.collectibles-library-jump').evaluate((rail) => {
          const box = rail.getBoundingClientRect();
          const toolbar = document
            .querySelector('.collectibles-filter-toolbar')
            ?.getBoundingClientRect();
          return {
            clear: rail
              .closest('.collectibles-page')
              ?.hasAttribute('data-jump-clear'),
            belowRail: toolbar ? box.top >= toolbar.bottom - 1 : false,
            z: getComputedStyle(rail).zIndex,
          };
        })
      )
      .toEqual({ clear: true, belowRail: true, z: '6' });
    await expect(
      jump.first().getByRole('option', { name: 'Finn' })
    ).toBeVisible();

    await page.locator('.os-app-screen-body').evaluate((body) => {
      body.scrollTop = 0;
    });
    await jump.first().getByRole('option', { name: 'Finn' }).click();
    await expect(page.locator('#collectibles-from-finn-near')).toBeInViewport();
  });

  test('Show pass opens on the vault and close stays there', async ({
    page,
  }) => {
    await setE2eGraphVault(page, 'default');
    await stubCollectiblesVaultGraph(page);
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}/collectibles`);

    const gateRow = page
      .locator('.collectibles-holding-row')
      .filter({ hasText: 'Gate Pass' });
    await expect(gateRow).toBeVisible({ timeout: 30_000 });
    await gateRow.getByRole('button', { name: 'Show pass Gate Pass' }).click();

    const pass = page.locator('.ticket-show-pass');
    await expect(pass).toBeVisible();
    await expect(page).toHaveURL(/\/collectibles\/?(\?|$)/);
    await expect(page).not.toHaveURL(/\/collection\//);
    await expect
      .poll(() =>
        page.evaluate(() => {
          const dock = document.querySelector('.portfolio-summon-dock');
          if (!(dock instanceof HTMLElement)) return null;
          return getComputedStyle(dock).opacity;
        })
      )
      .toBe('0');

    await page.getByRole('button', { name: 'Back from pass' }).click();
    await expect(pass).toHaveCount(0);
    await expect(gateRow).toBeVisible();
    await expect(page).toHaveURL(/\/collectibles/);

    await gateRow
      .getByRole('link', { name: 'Open drop for Gate Pass' })
      .click({ position: { x: 16, y: 16 } });
    await expect(page).toHaveURL(/\/collection\/gate-pass/);
  });

  test('keeps header and rail frost on while the vault scrolls', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    // The default vault fits one screen; the shelf has to scroll.
    await setE2eGraphVault(page, 'many-creators');
    await stubCollectiblesVaultManyCreators(page);
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}/collectibles`);
    await expect(page.getByText('Drop 1').first()).toBeVisible({
      timeout: 30_000,
    });

    const frost = async () =>
      page.locator('.collectibles-chrome-glass').evaluate((glass) => {
        const sheet = getComputedStyle(glass, '::before');
        const header = glass
          .closest('.os-app-screen')
          ?.querySelector(
            ':scope > .os-app-screen-column > .os-app-screen-header'
          );
        return {
          opacity: sheet.opacity,
          blur:
            sheet.backdropFilter ||
            sheet.getPropertyValue('-webkit-backdrop-filter'),
          headerOpacity: header
            ? getComputedStyle(header, '::before').opacity
            : null,
          elevated: header?.classList.contains('is-elevated') ?? null,
        };
      });

    const rest = await frost();
    expect(rest.elevated).toBe(false);
    expect(rest.opacity).toBe('1');
    expect(rest.blur).toContain('blur(20px)');
    expect(rest.headerOpacity).toBe('0');

    await page.locator('.os-app-screen-body').evaluate((body) => {
      body.scrollTop = 48;
    });
    const rail = page.locator('.collectibles-filter-toolbar');
    await expect
      .poll(async () => {
        const box = await rail.boundingBox();
        if (!box) return 'missing';
        return page.evaluate(
          ({ x, y }) =>
            document
              .elementFromPoint(x, y)
              ?.closest('.collectibles-library-jump')
              ? 'jump'
              : 'clear',
          { x: box.x + 24, y: box.y + box.height / 2 }
        );
      })
      .toBe('clear');

    await page.locator('.os-app-screen-body').evaluate((body) => {
      body.scrollTop = 240;
    });
    await expect.poll(async () => (await frost()).elevated).toBe(true);
    const scrolled = await frost();
    expect(scrolled.opacity).toBe('1');
    expect(scrolled.blur).toContain('blur(20px)');
  });
});
