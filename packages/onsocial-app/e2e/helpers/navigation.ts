import { expect, test, type Locator, type Page } from '@playwright/test';

/** Default visibility timeout for app chrome smokes. */
export const E2E_CHROME_TIMEOUT_MS = 30_000;

type NextDebugRouter = {
  push: (href: string) => void;
};

declare global {
  interface Window {
    next?: { router?: NextDebugRouter };
    __onsocialE2ePush?: (href: string) => void;
  }
}

/**
 * Navigate to an app path with a consistent wait strategy.
 * Prefer `domcontentloaded` — `networkidle` hangs under parallel e2e.
 * Then wait for the AppProviders hydration marker: SSR chrome is visible
 * before React attaches, and clicks that land pre-hydration are lost
 * (dev compiles make the window wide). Keep in sync with
 * `markAppHydrated` in src/lib/e2e-portfolio-ready.ts.
 */
export async function gotoApp(
  page: Page,
  path: string,
  opts?: { waitUntil?: 'domcontentloaded' | 'load' | 'networkidle' }
): Promise<void> {
  await page.goto(path, {
    waitUntil: opts?.waitUntil ?? 'domcontentloaded',
  });
  await page.waitForFunction(
    () => document.body.dataset.appHydrated === 'true',
    undefined,
    { timeout: E2E_CHROME_TIMEOUT_MS }
  );
}

async function waitForPortfolioReadyFlag(
  page: Page,
  timeout: number
): Promise<'ready' | 'missing'> {
  const outcome = await page.waitForFunction(
    () => {
      const ready = document.body.dataset.portfolioClientReady === 'true';
      const identity = Boolean(document.querySelector('.portfolio-identity'));
      const missing = Boolean(document.querySelector('.not-found-title'));
      if (ready) return 'ready';
      if (missing && !identity) return 'missing';
      return false;
    },
    undefined,
    { timeout }
  );
  return (await outcome.jsonValue()) as 'ready' | 'missing';
}

/**
 * Portfolio soft-nav is SSR'd as plain anchors until hydration marks ready.
 * Wait for the client flag (refcount survives remount). Reload once if the
 * account route never hydrates. Missing faces settle without skipping —
 * callers use `expectPortfolioIdentityOrSkip`.
 */
export async function waitForPortfolioClientReady(page: Page): Promise<void> {
  await dismissNextDevOverlay(page);
  try {
    await waitForPortfolioReadyFlag(page, 15_000);
    return;
  } catch {
    await dismissNextDevOverlay(page);
    await page.reload({ waitUntil: 'domcontentloaded' });
    await dismissNextDevOverlay(page);
    await waitForPortfolioReadyFlag(page, E2E_CHROME_TIMEOUT_MS);
  }
}

/**
 * Wait for portfolio identity or skip when the e2e account is missing.
 */
export async function expectPortfolioIdentityOrSkip(
  page: Page,
  accountId: string
): Promise<void> {
  const missing = page.getByRole('heading', { name: 'Account not found' });
  // Soft-nav remounts can briefly leave two identity nodes — prefer main.
  const identity = page
    .getByRole('main')
    .locator('.portfolio-identity')
    .first();
  await Promise.race([
    identity.waitFor({ state: 'visible', timeout: E2E_CHROME_TIMEOUT_MS }),
    missing.waitFor({ state: 'visible', timeout: E2E_CHROME_TIMEOUT_MS }),
  ]).catch(() => null);
  if (await missing.isVisible()) {
    test.skip(true, `Portfolio account ${accountId} not found on this network`);
  }
  await expect(identity).toBeVisible({ timeout: 5_000 });
}

/**
 * Soft-nav streaming keeps a second copy under a Suspense boundary
 * (`[id^="S:"]`). CSS locators are strict and match that copy too.
 * Scope to the committed node — the same reason portfolio identity
 * prefers `main`.
 */
export function settledNode(page: Page, selector: string): Locator {
  return page.locator(`${selector}:not([id^="S:"] ${selector})`);
}

/** Visible glass sheet (soft intercept), via UI `GlassSheet` class contract. */
export function glassSheetVisible(page: Page): Locator {
  return page.locator('.glass-sheet-root.is-visible');
}

export async function expectGlassSheetVisible(
  page: Page,
  opts?: { timeout?: number }
): Promise<void> {
  await expect(glassSheetVisible(page)).toBeVisible({
    timeout: opts?.timeout ?? 10_000,
  });
}

export async function expectGlassSheetHidden(page: Page): Promise<void> {
  await expect(glassSheetVisible(page)).toHaveCount(0);
}

/**
 * Protocol face sheets portal into the horizontal face pager. Playwright's
 * locator.click() scrolls the control into view, which can snap Governance →
 * Treasury and detach the button mid-click (`<div>` intercepts / not stable).
 * Wait for a stable box, then mouse-click without scrolling the pager.
 */
export async function clickPortaledSheetControl(
  page: Page,
  control: Locator
): Promise<void> {
  await expect(control).toBeVisible();
  const hit: {
    box: { x: number; y: number; width: number; height: number } | null;
  } = { box: null };
  let previous = '';
  await expect
    .poll(async () => {
      const next = await control.boundingBox();
      if (!next) {
        previous = '';
        return false;
      }
      const key = `${Math.round(next.x)}:${Math.round(next.y)}`;
      const same = key === previous;
      previous = key;
      if (same) hit.box = next;
      return same;
    })
    .toBe(true);
  const box = hit.box;
  if (!box) throw new Error('Portaled sheet control is not on screen');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

/** Logged-out chrome: at least one Connect, never “Connect wallet”. */
export async function expectConnectVoice(page: Page): Promise<void> {
  await expect(page.getByText('Connect wallet')).toHaveCount(0);
  await expect(
    page.getByRole('button', { name: 'Connect', exact: true }).first()
  ).toBeVisible();
}

/** Next.js dev overlay intercepts clicks during compile. */
export async function dismissNextDevOverlay(page: Page): Promise<void> {
  await page.evaluate(() => {
    document.querySelectorAll('nextjs-portal').forEach((node) => node.remove());
  });
}

type LookPreviewFile = {
  name: string;
  mimeType: string;
  buffer: Buffer;
};

/**
 * Hidden look-file inputs miss `change` while Next is compiling other routes.
 * Dismiss the overlay and retry once if the confirm control never appears.
 */
export async function setLookPreviewFile(
  page: Page,
  input: Locator | string,
  file: LookPreviewFile,
  confirm: Locator
): Promise<void> {
  const fileInput = typeof input === 'string' ? page.locator(input) : input;
  await expect(fileInput).toBeAttached();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    await dismissNextDevOverlay(page);
    await fileInput.setInputFiles(file);
    try {
      await expect(confirm).toBeVisible({ timeout: 8_000 });
      return;
    } catch (error) {
      if (attempt === 1) {
        throw error;
      }
    }
  }
}

/**
 * Soft-open a face overlay. App Router has no `window.next.router` on
 * `next start` — use the e2e push installed when the portfolio hydrates.
 */
export async function softOpenPortfolioOverlay(
  page: Page,
  href: string
): Promise<void> {
  await page.waitForFunction(
    () => typeof window.__onsocialE2ePush === 'function',
    undefined,
    { timeout: 15_000 }
  );
  const softNav = page
    .waitForResponse(
      (resp) =>
        resp.request().method() === 'GET' &&
        (resp.url().includes('_rsc') ||
          resp.headers()['content-type']?.includes('text/x-component') ===
            true),
      { timeout: 15_000 }
    )
    .catch(() => null);

  await page.evaluate((nextHref) => {
    const push = window.__onsocialE2ePush;
    if (!push) {
      throw new Error('E2E router missing — portfolio client is not ready');
    }
    push(nextHref);
  }, href);
  // Soft nav can leave the RSC flight open. Prefer the address bar over an
  // early unrelated `_rsc` response — panel chrome paints from the URL.
  await page
    .waitForURL(
      (url) => {
        try {
          const target = new URL(href, url.origin);
          return (
            url.pathname === target.pathname ||
            url.pathname.startsWith(`${target.pathname}/`)
          );
        } catch {
          return url.href.includes(href);
        }
      },
      { timeout: 15_000 }
    )
    .catch(async () => {
      await softNav;
    });
  // Product soft-open must mount glass in the same turn as the URL. Waiting
  // only on `_rsc` left endorse specs racing an empty @overlay slot.
  await glassSheetVisible(page).waitFor({
    state: 'visible',
    timeout: 15_000,
  });
}

/**
 * Soft-open standing from the portfolio face.
 * Zero-signal faces hide the standing metric — open the overlay the same way
 * Link does when the row is absent.
 */
export async function openStandingFromProfile(
  page: Page,
  accountId: string
): Promise<void> {
  await waitForPortfolioClientReady(page);

  const standingHref = `/@${encodeURIComponent(accountId)}/standing/incoming`;
  const standingLink = page.locator(`a[href*="/standing/incoming"]`).first();
  const softNav = page
    .waitForResponse(
      (resp) =>
        resp.request().method() === 'GET' &&
        (resp.url().includes('_rsc') ||
          resp.headers()['content-type']?.includes('text/x-component') ===
            true),
      { timeout: 15_000 }
    )
    .catch(() => null);

  if (await standingLink.isVisible().catch(() => false)) {
    await standingLink.click();
    await softNav;
  } else {
    await softOpenPortfolioOverlay(page, standingHref);
  }
  await page.waitForURL(new RegExp(`/standing/incoming`));
}

export async function closeStandingDrawer(page: Page): Promise<void> {
  await page
    .getByRole('button', { name: 'Close Standing', exact: true })
    .click();
}

export async function openDiscoverFromStandingDrawer(
  page: Page
): Promise<void> {
  await page
    .getByRole('link', { name: 'Discover profiles to stand with' })
    .click();
  await page.waitForURL(new RegExp(`/discover`));
}

export async function switchStandingView(
  page: Page,
  label: string
): Promise<void> {
  // The list swap (skeleton → rows or the rate-limit error) remounts the
  // portaled menu. Open it only after that swap has finished.
  await page
    .locator(
      '.standing-row:not(.standing-row--skeleton), .standing-panel-empty-state, .standing-panel-error'
    )
    .first()
    .waitFor({ state: 'visible', timeout: 20_000 });

  const option = page.getByRole('option', { name: label });
  const openMenu = page.getByRole('button', { name: 'Open standing menu' });

  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (
      (await option.count()) === 0 &&
      (await openMenu.isVisible().catch(() => false))
    ) {
      await openMenu.click();
    }
    try {
      await option.click({ timeout: 10_000 });
      return;
    } catch (error) {
      if (attempt === 1) throw error;
    }
  }
}
