import { expect, test, type Page } from '@playwright/test';
import { ENDORSE_E2E_ACCOUNT } from './helpers/endorse-compose-voice';
import { seedE2eMockSigner } from './helpers/e2e-mock-signer';
import {
  dismissNextDevOverlay,
  expectPortfolioIdentityOrSkip,
  gotoApp,
  softOpenPortfolioOverlay,
  waitForPortfolioClientReady,
} from './helpers/navigation';

function svgAvatar(color: string): string {
  return `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="32" fill="${color}"/></svg>`
  )}`;
}

const SEARCHED_ORBIT = {
  accountId: ENDORSE_E2E_ACCOUNT,
  viewerAccountId: null,
  counts: { incoming: 2, outgoing: 2, mutual: 1 },
  accounts: [
    {
      accountId: 'bob.testnet',
      name: 'Bob',
      avatarUrl: svgAvatar('#4f7cff'),
      kind: 'mutual',
    },
    {
      accountId: 'carol.testnet',
      name: 'Carol',
      avatarUrl: svgAvatar('#34d399'),
      kind: 'incoming',
    },
    {
      accountId: 'dave.testnet',
      name: 'Dave',
      avatarUrl: svgAvatar('#f472b6'),
      kind: 'outgoing',
    },
  ],
  search: { query: 'bo', matchTotal: 5, filter: 'all' },
};

/** Client search fetches hit the app API — stub it; initial paint is server-loaded. */
async function stubNetworkOrbitSearch(page: Page): Promise<void> {
  await page.route('**/api/profile/network**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(SEARCHED_ORBIT),
    });
  });
}

/** Orbit controls are SSR'd — wait for provider hydration before typing. */
async function waitForNetworkOrbitReady(page: Page): Promise<void> {
  await page.waitForFunction(
    () => document.body.dataset.networkOrbitReady === 'true',
    undefined,
    { timeout: 15_000 }
  );
}

const VIEWER_ACCOUNT = 'visitor.testnet';

/** Personalized payload returned only to viewer-aware client fetches. */
const PERSONALIZED_ORBIT = {
  accountId: ENDORSE_E2E_ACCOUNT,
  viewerAccountId: VIEWER_ACCOUNT,
  counts: { incoming: 30, outgoing: 20, mutual: 5 },
  accounts: [
    {
      accountId: 'bob.testnet',
      name: 'Bob',
      avatarUrl: svgAvatar('#4f7cff'),
      kind: 'mutual',
    },
    {
      accountId: 'carol.testnet',
      name: 'Carol',
      avatarUrl: svgAvatar('#34d399'),
      kind: 'incoming',
      endorsed: true,
    },
    {
      accountId: 'dave.testnet',
      name: 'Dave',
      avatarUrl: svgAvatar('#f472b6'),
      kind: 'outgoing',
    },
  ],
  viewerKnownCount: 1,
  subjectEndorsedCount: 1,
};

const ANONYMOUS_ORBIT = {
  accountId: ENDORSE_E2E_ACCOUNT,
  viewerAccountId: null,
  counts: { incoming: 30, outgoing: 20, mutual: 5 },
  accounts: [],
};

/** SSR stays anonymous (wallet is client-side); the ranked payload only answers viewer-aware fetches. */
async function stubPersonalizedNetworkOrbit(page: Page): Promise<void> {
  await page.route('**/api/profile/network**', async (route) => {
    const url = new URL(route.request().url());
    const personalized =
      url.searchParams.get('viewerAccountId') === VIEWER_ACCOUNT;
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(personalized ? PERSONALIZED_ORBIT : ANONYMOUS_ORBIT),
    });
  });
}

async function openStandingSheet(page: Page): Promise<void> {
  const standingHref = `/@${ENDORSE_E2E_ACCOUNT}/standing/incoming`;
  const faceLink = page.locator(`a[href="${standingHref}"]`).first();
  if (await faceLink.isVisible().catch(() => false)) {
    await faceLink.click();
    return;
  }
  // Dormant faces hide the signals row — soft-open via the hydrated App Router.
  await softOpenPortfolioOverlay(page, standingHref);
}

test.describe('network orbit', () => {
  test('hard load renders the full-page orbit chrome', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, `/@${ENDORSE_E2E_ACCOUNT}/network`);
    await dismissNextDevOverlay(page);

    await expect(
      page.getByRole('button', { name: 'Open network menu' })
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByRole('textbox', { name: 'Search network' })
    ).toBeVisible();
    // The account link, not the loading shell that shares the center class.
    // A hard load can paint that link twice for a frame; wait until one remains.
    const center = page.locator('a.network-orbit-center');
    await expect(center).toHaveCount(1, { timeout: 15_000 });
    await expect(center).toBeVisible();
  });

  test('search maps mocked standings and nodes swap the orbit subject', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    // Idle drift keeps nodes perpetually "unstable" for actionability checks.
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await stubNetworkOrbitSearch(page);
    await gotoApp(page, `/@${ENDORSE_E2E_ACCOUNT}/network`);
    await dismissNextDevOverlay(page);

    const search = page.getByRole('textbox', { name: 'Search network' });
    await expect(search).toBeVisible({ timeout: 15_000 });
    await waitForNetworkOrbitReady(page);
    await search.fill('bo');

    await expect(page.locator('.network-orbit-node')).toHaveCount(3, {
      timeout: 10_000,
    });
    const bob = page.getByRole('link', { name: "Open Bob's network" });
    await expect(bob).toBeVisible();
    await expect(bob.locator('.network-orbit-node-label')).toHaveCSS(
      'opacity',
      '0'
    );
    await bob.hover();
    await expect(bob.locator('.network-orbit-node-label')).toHaveCSS(
      'opacity',
      '1'
    );
    await expect(page.getByText('Map shows 3 of 5 matches')).toBeVisible();

    await bob.click();
    await expect(page).toHaveURL(/\/@bob\.testnet\/network/, {
      timeout: 10_000,
    });
    await expect(
      page.getByRole('heading', { name: "Bob's network" })
    ).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('.network-orbit-center')).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(
      new RegExp(`/@${ENDORSE_E2E_ACCOUNT}/network$`)
    );
    await expect(
      page.getByRole('heading', { name: "Bob's network" })
    ).toHaveCount(0);
    await expect(page.locator('.network-orbit-center')).toHaveCount(1);
  });

  test('connected viewer revalidates into a viewer-known ranking', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await seedE2eMockSigner(page, VIEWER_ACCOUNT);
    await stubPersonalizedNetworkOrbit(page);
    await gotoApp(page, `/@${ENDORSE_E2E_ACCOUNT}/network`);
    await dismissNextDevOverlay(page);
    await waitForNetworkOrbitReady(page);

    // The anonymous SSR sample is empty; the viewer-aware refetch ranks and
    // fills the map, then the caption discloses the ranking tiers.
    await expect(page.locator('.network-orbit-node')).toHaveCount(3, {
      timeout: 10_000,
    });
    await expect(
      page.getByText('Map shows 3 of 45 · people you know + endorsed first')
    ).toBeVisible();
    // The subject's endorsed connection carries the gold vouch pip.
    await expect(page.locator('.network-orbit-node-endorsed')).toHaveCount(1);
    await expect(
      page.getByRole('link', {
        name: /Open Carol's network\. Long press for profile, endorsed by /,
      })
    ).toBeVisible();
  });

  test('standing globe opens the full-screen map and view-all returns', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await stubNetworkOrbitSearch(page);
    await gotoApp(page, `/@${ENDORSE_E2E_ACCOUNT}`);
    await waitForPortfolioClientReady(page);
    await expectPortfolioIdentityOrSkip(page, ENDORSE_E2E_ACCOUNT);
    // Soft-nav can leave a loading-shell identity under [id="S:0"] for a beat.
    await expect(
      page.getByRole('main').locator('.portfolio-identity')
    ).toHaveCount(1, { timeout: 15_000 });
    await dismissNextDevOverlay(page);

    await openStandingSheet(page);
    await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeVisible({
      timeout: 15_000,
    });

    await page.getByRole('link', { name: 'Open network map' }).click();
    await expect(page).toHaveURL(
      new RegExp(`/@${ENDORSE_E2E_ACCOUNT}/network`)
    );
    await expect(
      page.getByRole('button', { name: 'Open network menu' })
    ).toBeVisible({ timeout: 15_000 });
    await expect(
      page.getByRole('button', { name: 'Close Network' })
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: /^Stand with / })
    ).toBeVisible();
    await expect(page.locator('.os-app-screen')).toBeVisible();

    await page.goBack();
    await expect(page).toHaveURL(/\/standing\/incoming$/);
    await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeVisible({
      timeout: 15_000,
    });

    await page.getByRole('link', { name: 'Open network map' }).click();
    await expect(
      page.getByRole('button', { name: 'Open network menu' })
    ).toBeVisible({ timeout: 15_000 });
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(/\/standing\/incoming$/);
    await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeVisible({
      timeout: 15_000,
    });

    await page.getByRole('link', { name: 'Open network map' }).click();
    await expect(
      page.getByRole('button', { name: 'Open network menu' })
    ).toBeVisible({ timeout: 15_000 });

    const search = page.getByRole('textbox', { name: 'Search network' });
    await waitForNetworkOrbitReady(page);
    await search.fill('bo');
    await expect(page.locator('.network-orbit-node')).toHaveCount(3, {
      timeout: 10_000,
    });

    const viewAll = page.getByRole('link', { name: 'View all' });
    await Promise.all([
      page.waitForURL(
        new RegExp(`/@${ENDORSE_E2E_ACCOUNT}/standing/incoming\\?q=bo`)
      ),
      viewAll.click(),
    ]);
    await expect(page.getByRole('button', { name: 'Back', exact: true })).toBeVisible({
      timeout: 15_000,
    });
    await expect(
      page.getByRole('textbox', { name: 'Search standing' })
    ).toHaveValue('bo');
  });
});
