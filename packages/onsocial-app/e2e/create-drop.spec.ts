import { expect, test, type Page } from '@playwright/test';
import {
  E2E_CHROME_TIMEOUT_MS,
  expectConnectVoice,
  gotoApp,
  setLookPreviewFile,
} from './helpers';

/**
 * New drop maker chrome. Does not submit a drop (no wallet).
 */
const COVER_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

async function clickKindTab(page: Page, name: string): Promise<void> {
  await page.evaluate((label) => {
    const tab = [...document.querySelectorAll('[role="tab"]')].find(
      (el) => el.textContent?.trim() === label
    );
    if (!(tab instanceof HTMLElement)) {
      throw new Error(`Missing kind tab ${label}`);
    }
    tab.click();
  }, name);
}

async function openCreateDrop(
  page: Page,
  path = '/drops/create'
): Promise<void> {
  await gotoApp(page, path);
  await expect(page.locator('form#drop-create-form')).toHaveAttribute(
    'data-drop-create-ready',
    '',
    { timeout: E2E_CHROME_TIMEOUT_MS }
  );
}

/** Ready create forms in the streamed document (not busy stubs). */
function readyDropCreateForms(html: string): string[] {
  const tags = html.match(/<[^/!][^>]*>/g) ?? [];
  return tags.filter(
    (tag) =>
      tag.startsWith('<form') &&
      tag.includes('id="drop-create-form"') &&
      tag.includes('drop-create-form')
  );
}

function busyDropCreateShells(html: string): number {
  const tags = html.match(/<div\b[^>]*>/g) ?? [];
  return tags.filter(
    (tag) =>
      tag.includes('drop-create-form') && tag.includes('aria-busy="true"')
  ).length;
}

test.describe('create drop', () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      window.localStorage.removeItem('onsocial.drop-form-draft.v1');
      window.localStorage.removeItem('onsocial.drop-pin-draft.v2');
      window.localStorage.removeItem('onsocial.drop-pin-draft.v1');
    });
  });

  test('hard load streams the ready form without a busy stub', async ({
    page,
    request,
  }) => {
    const response = await request.get('/drops/create');
    expect(response.ok()).toBe(true);
    const html = await response.text();
    expect(readyDropCreateForms(html)).toHaveLength(1);
    expect(busyDropCreateShells(html)).toBe(0);

    await gotoApp(page, '/drops/create');
    await expect(page.locator('.drop-create-form')).toHaveCount(1);
    await expect(
      page.locator('.drop-create-form[aria-busy="true"]')
    ).toHaveCount(0);
    await expect(page.locator('form#drop-create-form')).toHaveAttribute(
      'data-drop-create-ready',
      ''
    );
  });

  /**
   * Stall JS so the create page cannot hydrate.
   * Turbopack serves CSS from `/_next/static/chunks` too. A stalled stylesheet
   * blocks the next parser script, so the body never reaches DOMContentLoaded.
   */
  async function holdJsChunks(page: Page): Promise<() => void> {
    let release = () => {};
    const opened = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route('**/_next/static/chunks/**', async (route) => {
      const url = route.request().url();
      if (
        route.request().resourceType() === 'stylesheet' ||
        url.endsWith('.css')
      ) {
        await route.continue();
        return;
      }
      await opened;
      await route.continue().catch(() => undefined);
    });
    return release;
  }

  test('hard load paints the SSR form before hydration', async ({ page }) => {
    const release = await holdJsChunks(page);
    try {
      await page.goto('/drops/create', { waitUntil: 'domcontentloaded' });
      await expect(page.locator('form#drop-create-form')).toHaveCount(1);
      await expect(
        page.locator('.drop-create-form[aria-busy="true"]')
      ).toHaveCount(0);
      await expect(
        page.getByRole('heading', { level: 1, name: 'New drop' })
      ).toBeVisible();
    } finally {
      release();
    }
  });

  test('client nav keeps one new-drop form', async ({ page }) => {
    // The router leaves Drops up until the create module arrives, then paints
    // one form. Holding that module never reveals a second shell.
    await page.addInitScript(() => {
      const note = () => {
        const count = document.querySelectorAll('.drop-create-form').length;
        const record = window as unknown as { __dropFormOverlap?: boolean };
        if (count > 1) record.__dropFormOverlap = true;
      };
      new MutationObserver(note).observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
      });
    });
    await gotoApp(page, '/drops');
    await page.locator('a[href="/drops/create"]').first().click();
    await expect(
      page.getByRole('heading', { level: 1, name: 'New drop' })
    ).toBeVisible();
    await expect(page.locator('.drop-create-form')).toHaveCount(1);
    const overlap = await page.evaluate(() =>
      Boolean(
        (window as unknown as { __dropFormOverlap?: boolean }).__dropFormOverlap
      )
    );
    expect(overlap).toBe(false);
  });

  test('titles New drop and leaves to Drops', async ({ page }) => {
    await gotoApp(page, '/home');
    await gotoApp(page, '/drops/create');

    await expect(
      page.getByRole('heading', { level: 1, name: 'New drop' })
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(page).toHaveTitle(/New drop • OnSocial/);
    await expect(page.locator('form#drop-create-form')).toHaveAttribute(
      'data-drop-create-back',
      '/drops'
    );
    await expect(page.locator('.drop-kind-rail')).toBeVisible();
    await expect(page.locator('.market-listing-filters')).toHaveCount(0);
    await expect(page.locator('.os-app-screen')).toHaveAttribute(
      'data-header-owns-connect',
      ''
    );
    await expect(page.locator('.portfolio-summon-hint--connect')).toHaveCount(
      0
    );
    await expectConnectVoice(page);
    await expect(
      page.getByRole('button', { name: 'Review', exact: true })
    ).toHaveCount(0);

    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(/\/drops(?:\?|$)/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'New drop' })
    ).toHaveCount(0);
  });

  test('dirty header Back asks before leaving', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, '/home');
    await openCreateDrop(page);
    await expect(
      page.getByRole('heading', { level: 1, name: 'New drop' })
    ).toBeVisible();
    await page.locator('#drop-create-title').fill('Builders');
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    const discard = page.getByRole('dialog', { name: 'Discard draft?' });
    await expect(discard).toBeVisible();
    await discard
      .locator('.os-sheet-action--primary')
      .filter({ hasText: 'Keep editing' })
      .click();
    await expect(discard).toHaveCount(0);
    await expect(page).toHaveURL(/\/drops\/create\/?$/);
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(
      page.getByRole('dialog', { name: 'Discard draft?' })
    ).toBeVisible();
    await page
      .locator('.os-sheet-action--danger')
      .filter({ hasText: 'Discard draft' })
      .click();
    await page.waitForURL(/\/drops(?:\?|$)/, { timeout: 15_000 });
    await expect(
      page.getByRole('heading', { level: 1, name: 'New drop' })
    ).toHaveCount(0);
  });

  test('discarding a ticket-link draft returns to Tickets', async ({
    page,
  }) => {
    await openCreateDrop(
      page,
      '/drops/create?template=ticket&series=Night+Roads'
    );
    await expect(
      page.getByRole('tab', { name: 'Tickets', exact: true })
    ).toHaveAttribute('aria-selected', 'true');
    await page.locator('#drop-create-title').fill('Night show');
    await page.evaluate(() => {
      const state = window as Window & { __dropDiscardSawArt?: boolean };
      state.__dropDiscardSawArt = false;
      const observer = new MutationObserver(() => {
        const heading = document.querySelector('h1');
        if (heading?.textContent?.trim() !== 'New drop') return;
        const selected = document.querySelector(
          '[role="tab"][aria-selected="true"]'
        );
        if (selected?.textContent?.trim() === 'Art') {
          state.__dropDiscardSawArt = true;
        }
      });
      observer.observe(document.body, {
        subtree: true,
        attributes: true,
        attributeFilter: ['aria-selected'],
        childList: true,
      });
    });
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    const discard = page.getByRole('dialog', { name: 'Discard draft?' });
    await expect(discard).toBeVisible();
    await discard
      .locator('.os-sheet-action--danger')
      .filter({ hasText: 'Discard draft' })
      .click();
    await page.waitForURL(/\/drops(?:\?|$)/, { timeout: 15_000 });
    expect(
      await page.evaluate(
        () =>
          (window as Window & { __dropDiscardSawArt?: boolean })
            .__dropDiscardSawArt === true
      )
    ).toBe(false);
  });

  test('a series link leaves without asking when nothing else changed', async ({
    page,
  }) => {
    await openCreateDrop(page, '/drops/create?series=Audit+Series');
    await expect(page.locator('form#drop-create-form')).toHaveAttribute(
      'data-drop-create-series',
      'Audit Series'
    );
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(
      page.getByRole('dialog', { name: 'Discard draft?' })
    ).toHaveCount(0);
    await page.waitForURL(/\/drops(?:\?|$)/, { timeout: 15_000 });
  });

  test('art drop sets optional place from More', async ({ page }) => {
    await openCreateDrop(page, '/drops/create?template=art');
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('button', { name: 'Place: None' }).click();
    const place = page.getByRole('dialog', { name: 'Place' });
    await place.getByRole('textbox', { name: 'Place' }).fill('Brooklyn Studio');
    await place.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Place: Brooklyn Studio' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Location:', exact: false })
    ).toHaveCount(0);
  });

  test('a ticket location asks before leaving', async ({ page }) => {
    await openCreateDrop(page, '/drops/create?template=ticket');
    await page.getByRole('button', { name: 'Location: Required' }).click();
    const place = page.getByRole('dialog', { name: 'Location' });
    await place.getByRole('textbox', { name: 'Location' }).fill('Lisbon');
    await place.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Location: Lisbon' })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(
      page.getByRole('dialog', { name: 'Discard draft?' })
    ).toBeVisible();
  });

  test('legacy /market/create redirects to /drops/create', async ({ page }) => {
    await gotoApp(page, '/market/create?series=Night+Roads');
    await page.waitForURL(/\/drops\/create/, {
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect(page).toHaveURL(/\/drops\/create\?series=Night(\+|%20)Roads/);
    await expect(
      page.getByRole('heading', { level: 1, name: 'New drop' })
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
  });

  test('orders work, title, deal, then description', async ({ page }) => {
    await openCreateDrop(page);

    const order = await page
      .locator('[data-drop-create-section]')
      .evaluateAll((nodes) =>
        nodes.map((node) => node.getAttribute('data-drop-create-section'))
      );
    expect(order).toEqual(['work', 'title', 'deal', 'description']);

    await expect(
      page
        .locator('[data-drop-create-section="work"]')
        .getByRole('radiogroup', { name: 'Artwork mode' })
    ).toBeVisible();
    await expect(
      page
        .locator('[data-drop-create-section="work"]')
        .getByText('Artwork', { exact: true })
    ).toHaveCount(0);
    await expect(page.locator('.drop-kind-lede')).toHaveText(
      'Limited editions fans collect until they sell out.'
    );
    await expect(
      page.locator('[data-drop-create-section="title"] #drop-create-title')
    ).toBeVisible();
    await expect(page.locator('.drop-create-deal-line')).toBeVisible();
    await expect(
      page
        .locator('[data-drop-create-section="deal"]')
        .getByLabel('Total supply')
    ).toBeVisible();
    await expect(
      page
        .locator('[data-drop-create-section="deal"]')
        .getByLabel('Price per edition in NEAR')
    ).toBeVisible();
    await expect(page.locator('.drop-create-deal-sep')).toHaveText('·');
    const numberGap = await page
      .locator('.drop-create-deal-line')
      .evaluate((line) => {
        const input = line.querySelector('input');
        const unit = line.querySelector('.suffix-field-unit');
        if (!input || !unit) return 0;
        const inputBox = input.getBoundingClientRect();
        const unitBox = unit.getBoundingClientRect();
        return unitBox.left - inputBox.right;
      });
    expect(numberGap).toBeGreaterThan(4);
    const supply = page.getByLabel('Total supply');
    const twoDigits = await supply.boundingBox();
    await supply.fill('10000');
    const fiveDigits = await supply.boundingBox();
    expect(fiveDigits!.width).toBeGreaterThan(twoDigits!.width + 8);
    const supplyFits = await supply.evaluate(
      (el) => el.scrollWidth <= el.clientWidth + 1
    );
    expect(supplyFits).toBe(true);
    await supply.fill('25');
    await expect(page.getByRole('group', { name: 'Quick prices' })).toHaveCount(
      0
    );
    await expect(page.getByRole('group', { name: 'Total supply' })).toHaveCount(
      0
    );

    const descriptionToggle = page.locator('.drop-create-description-toggle');
    await expect(descriptionToggle).toHaveText('Description');
    await expect(
      descriptionToggle.locator('.create-disclosure-chevron')
    ).toBeVisible();
    const descriptionDecoration = await descriptionToggle.evaluate(
      (el) => getComputedStyle(el).textDecorationLine
    );
    expect(descriptionDecoration).not.toContain('underline');
    await expect(
      page.locator('.drop-create-description-reveal')
    ).not.toHaveClass(/\bis-open\b/);
    await page
      .getByRole('button', { name: 'Description', exact: true })
      .click();
    await expect(page.locator('.drop-create-description-reveal')).toHaveClass(
      /\bis-open\b/
    );
    await expect(page.locator('#drop-create-description')).toBeVisible();
    await expect(page.locator('#drop-create-description')).toHaveAttribute(
      'placeholder',
      'Shown on the drop page.'
    );
    await expect(
      page.getByRole('button', { name: 'About Description' })
    ).toHaveCount(0);
    await page.locator('#drop-create-description').fill('Short public line.');
    await page
      .getByRole('button', { name: 'Description', exact: true })
      .click();
    await expect(
      page.locator('.drop-create-description-reveal')
    ).not.toHaveClass(/\bis-open\b/);
    await expect(page.locator('.drop-create-description-toggle')).toHaveText(
      'Description'
    );
    await expect
      .poll(async () =>
        page
          .locator('.drop-create-description-reveal .os-reveal-clip')
          .evaluate((el) => el.getBoundingClientRect().height)
      )
      .toBeLessThan(2);
  });

  test('keeps the artwork well square when a photo is picked', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openCreateDrop(page);
    await expect(page.locator('.drop-create-piece')).toBeVisible();
    const phoneBox = await page.locator('.drop-create-piece').boundingBox();
    expect(phoneBox).toBeTruthy();
    expect(phoneBox!.width / phoneBox!.height).toBeCloseTo(1, 1);
    expect(phoneBox!.width).toBeLessThan(320);

    await page.setViewportSize({ width: 1280, height: 800 });
    const wideBox = await page.locator('.drop-create-piece').boundingBox();
    const titleBox = await page.locator('.drop-create-title').boundingBox();
    expect(wideBox).toBeTruthy();
    expect(titleBox).toBeTruthy();
    expect(wideBox!.width / wideBox!.height).toBeCloseTo(1, 1);
    expect(wideBox!.width).toBeGreaterThan(phoneBox!.width);
    expect(wideBox!.width).toBeLessThan(titleBox!.width);

    await setLookPreviewFile(
      page,
      'input.scarce-cover-file-input',
      {
        name: 'art.png',
        mimeType: 'image/png',
        buffer: COVER_PNG,
      },
      page.locator('.drop-create-piece.has-media')
    );
    const filledBox = await page
      .locator('.drop-create-piece.has-media')
      .boundingBox();
    expect(filledBox).toBeTruthy();
    expect(filledBox!.width / filledBox!.height).toBeCloseTo(1, 1);
    expect(filledBox!.width).toBeCloseTo(wideBox!.width, 1);
    await expect(page.locator('.drop-cover-seat-grid')).toHaveCount(0);
  });

  test('taps artwork to open the OsPageSheet overlay', async ({ page }) => {
    await openCreateDrop(page);
    await setLookPreviewFile(
      page,
      'input.scarce-cover-file-input',
      {
        name: 'art.png',
        mimeType: 'image/png',
        buffer: COVER_PNG,
      },
      page.locator('.drop-create-piece.has-media')
    );

    await page.getByRole('button', { name: 'Artwork preview' }).click();
    const overlay = page.getByRole('dialog', { name: 'Artwork preview' });
    await expect(overlay).toBeVisible();
    const panel = page.locator('.drop-art-page-sheet-panel');
    await expect(panel).toBeVisible();

    // Glass / Carbon set --mood-bg: transparent on the OS frame. Page surface
    // used to inherit that with no frost — the New drop form showed through.
    await page.locator('.os-app-screen').evaluate((el) => {
      el.style.setProperty('--mood-bg', 'transparent');
    });
    await expect
      .poll(async () => panel.evaluate((el) => getComputedStyle(el).opacity))
      .toBe('1');
    const fill = await panel.evaluate((el) => {
      const style = getComputedStyle(el);
      return {
        backgroundColor: style.backgroundColor,
        opacity: style.opacity,
      };
    });
    expect(fill.opacity).toBe('1');
    expect(fill.backgroundColor).not.toMatch(
      /^(transparent|rgba\(\s*0,\s*0,\s*0,\s*0\s*\))$/i
    );

    await page.getByRole('button', { name: 'Close preview' }).click();
    await expect(overlay).toHaveCount(0);
  });

  test('names Audio and Writing attach on the piece', async ({ page }) => {
    await openCreateDrop(page);

    await page.getByRole('tab', { name: 'Audio', exact: true }).click();
    await expect(
      page.locator('[data-drop-create-attach="audio"]')
    ).toBeVisible();
    await expect(
      page.locator(
        '[data-drop-create-attach="audio"] .drop-create-attach-action'
      )
    ).toHaveText('Add track');
    await expect(
      page.locator('[data-drop-create-attach="audio"] .drop-create-attach-hint')
    ).toHaveText('MP3, M4A, WAV, or similar · ≤20 MB');
    await expect(
      page
        .locator('[data-drop-create-section="work"]')
        .getByText('Track', { exact: true })
    ).toHaveCount(0);
    await expect(
      page.getByRole('group', { name: 'Track actions' })
    ).toHaveCount(0);
    await page.getByRole('radio', { name: 'Album' }).click();
    await expect(
      page.locator(
        '[data-drop-create-attach="audio"] .drop-create-attach-action'
      )
    ).toHaveText('Add tracks');
    await expect(
      page.locator('[data-drop-create-attach="audio"] .drop-create-attach-hint')
    ).toHaveText('2–30 tracks · MP3, M4A, WAV, or similar · ≤20 MB each');

    await page.getByRole('tab', { name: 'Writing', exact: true }).click();
    await expect(
      page.locator('[data-drop-create-attach="writing"]')
    ).toBeVisible();
    await expect(
      page.locator(
        '[data-drop-create-attach="writing"] .drop-create-attach-action'
      )
    ).toHaveText('Add file');
    await expect(
      page.locator(
        '[data-drop-create-attach="writing"] .drop-create-attach-hint'
      )
    ).toHaveText('.md for the reader · PDF ok · ≤500 KB text / 20 MB PDF');
    await expect(
      page.getByRole('group', { name: 'Issue file actions' })
    ).toHaveCount(0);

    await page.getByRole('radio', { name: 'Book' }).click();
    await expect(
      page.locator(
        '[data-drop-create-attach="writing"] .drop-create-attach-action'
      )
    ).toHaveText('Add files');
    await expect(
      page.locator(
        '[data-drop-create-attach="writing"] .drop-create-attach-hint'
      )
    ).toHaveText('2–100 chapters · .md for reading · ≤500 KB each');
    await expect(
      page.locator(
        '.drop-create-advanced-reveal.is-open [data-drop-create-attach="book-pdf"]'
      )
    ).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Add PDF', exact: true })
    ).toHaveCount(0);

    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(
      page.locator('[data-drop-create-attach="book-pdf"]')
    ).toBeVisible();
    await expect(
      page.locator(
        '[data-drop-create-attach="book-pdf"] .drop-create-attach-action'
      )
    ).toHaveText('Add PDF');
    await expect(page.getByText('Book PDF', { exact: true })).toHaveCount(0);
    await expect(
      page.getByRole('group', { name: 'Book PDF actions' })
    ).toHaveCount(0);
  });

  test('postcard and art offer one optional audio clip', async ({ page }) => {
    await openCreateDrop(page, '/drops/create?template=postcard');
    await expect(
      page.getByRole('tab', { name: 'Postcard', selected: true })
    ).toBeVisible();
    await expect(
      page.getByText('A collectible card — picture first, voice note optional.')
    ).toBeVisible();
    await expect(
      page.getByRole('radiogroup', { name: 'Release format' })
    ).toHaveCount(0);
    await expect(
      page.getByRole('radiogroup', { name: 'Artwork mode' })
    ).toHaveCount(0);
    const clip = page.locator('[data-drop-create-attach="clip"]');
    await expect(clip).toBeVisible();
    await expect(clip.locator('.drop-create-attach-action')).toHaveText(
      'Add audio'
    );
    await expect(clip.locator('.drop-create-attach-hint')).toHaveText(
      'MP3, M4A, WAV, or similar · ≤20 MB'
    );
    await expect(page.locator('[data-drop-create-attach="audio"]')).toHaveCount(
      0
    );

    await page.getByRole('tab', { name: 'Art', exact: true }).click();
    await expect(
      page.locator('[data-drop-create-attach="clip"]')
    ).toBeVisible();
    await expect(
      page.getByRole('radiogroup', { name: 'Release format' })
    ).toHaveCount(0);
    await expect(
      page.getByRole('radiogroup', { name: 'Artwork mode' })
    ).toBeVisible();

    for (const kind of [
      'Tickets',
      'Coupons',
      'Memberships',
      'Writing',
      'Custom',
    ]) {
      await page.getByRole('tab', { name: kind, exact: true }).click();
      await expect(
        page.locator('[data-drop-create-attach="clip"]')
      ).toHaveCount(0);
      await expect(
        page.getByRole('radiogroup', { name: 'Release format' })
      ).toHaveCount(0);
    }
  });

  test('opens More extras in house-field sheets', async ({ page }) => {
    await openCreateDrop(page);
    await expect(
      page.getByRole('button', { name: 'Royalty: 10%' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Sale: Now · No end' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Transferable: Yes' })
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /^Drop ID:/ })).toHaveCount(
      0
    );
    await page.getByRole('button', { name: 'More', exact: true }).click();

    await expect(page.getByRole('button', { name: /^Drop ID:/ })).toHaveCount(
      0
    );
    await expect(page.locator('#drop-create-id')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Series: None' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Style: None' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Royalty: 10%' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Sale: Now · No end' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Per wallet: No limit' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Transferable: Yes' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Burnable: No' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Renewable: No' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Allowlist: Connect' })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Allowlist: Connect' }).click();
    const wallet = page.locator('.hot-connector-popup');
    await expect(wallet).toBeAttached();
    await expect(wallet).toContainText('Select wallet');
    await expect(page.getByRole('dialog', { name: 'Allowlist' })).toHaveCount(
      0
    );
    await wallet.evaluate((el) => el.remove());
    await expect(
      page.getByRole('button', { name: 'About Allowlist' })
    ).toHaveCount(0);
    await expect(
      page.locator('.drop-create-extra-list .divider-item')
    ).not.toHaveCount(0);
    await expect(page.locator('#drop-create-id')).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: 'Drop ID' })).toHaveCount(0);
  });

  test('Sale sheet is the window, not per wallet or transferable', async ({
    page,
  }) => {
    await openCreateDrop(page);
    await page.getByRole('button', { name: 'More', exact: true }).click();

    await page.getByRole('button', { name: 'Sale: Now · No end' }).click();
    const sale = page.getByRole('dialog', { name: 'Sale' });
    await expect(sale.getByText('When collectors can mint.')).toBeVisible();
    await expect(sale.getByText('Opens', { exact: true })).toBeVisible();
    await expect(sale.getByText('Closes', { exact: true })).toBeVisible();
    await expect(sale.getByText('Max per wallet', { exact: true })).toHaveCount(
      0
    );
    await expect(
      sale.getByRole('radiogroup', { name: 'Transferable' })
    ).toHaveCount(0);
    await sale.getByRole('button', { name: 'Done', exact: true }).click();

    await page.getByRole('button', { name: 'Per wallet: No limit' }).click();
    const perWallet = page.getByRole('dialog', { name: 'Per wallet' });
    await expect(perWallet.getByText('Up to the edition count.')).toBeVisible();
    await expect(
      perWallet.getByText('Max per wallet', { exact: true })
    ).toHaveCount(0);
    await expect(perWallet.getByLabel('Max editions per wallet')).toBeVisible();
    await expect(
      perWallet.getByLabel('Max editions per wallet')
    ).toBeFocused();
    await expect(perWallet.getByText('Opens', { exact: true })).toHaveCount(0);
    await perWallet.getByRole('button', { name: 'Done', exact: true }).click();

    await page.getByRole('button', { name: 'Transferable: Yes' }).click();
    const transferable = page.getByRole('dialog', { name: 'Transferable' });
    await expect(
      transferable.getByText(
        'Yes lets them transfer and resell. No keeps the edition with them.'
      )
    ).toBeVisible();
    await expect(
      transferable.getByRole('radiogroup', { name: 'Transferable' })
    ).toBeVisible();
    await expect(transferable.getByText('Opens', { exact: true })).toHaveCount(
      0
    );
    await transferable
      .getByRole('button', { name: 'Done', exact: true })
      .click();
    await expect(
      page.getByRole('button', { name: 'Transferable: Yes' })
    ).toBeVisible();
  });

  test('Burnable defaults to No and can be turned on', async ({ page }) => {
    await openCreateDrop(page);
    await page.getByRole('button', { name: 'More', exact: true }).click();

    await expect(
      page.getByRole('button', { name: 'Burnable: No' })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Burnable: No' }).click();
    const destroy = page.getByRole('dialog', { name: 'Burnable' });
    await expect(
      destroy.getByText(
        'Yes lets the holder destroy their edition. Gone for good, no refund.'
      )
    ).toBeVisible();
    await expect(
      destroy.getByRole('radiogroup', { name: 'Burnable' })
    ).toBeVisible();
    await expect(
      destroy.getByRole('radio', { name: 'No', exact: true })
    ).toBeChecked();
    await destroy.getByRole('radio', { name: 'Yes', exact: true }).click();
    await destroy.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Burnable: Yes' })
    ).toBeVisible();
  });

  test('tickets show Event, Postponeable, and check-ins on the page', async ({
    page,
  }) => {
    await openCreateDrop(page);
    await page.getByRole('tab', { name: 'Tickets', exact: true }).click();
    await expect(page.locator('.drop-kind-lede')).toHaveText(
      'Event entry — one redeem per ticket.'
    );
    await expect(
      page.getByRole('button', { name: 'More', exact: true })
    ).toBeVisible();
    await expect(page.getByRole('group', { name: 'Event' })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Postponeable: Yes' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Check-ins: 1 scan' })
    ).toBeVisible();
    await expect(
      page.getByText('Yes lets you move the event end to a later time.')
    ).toHaveCount(0);
    await expect(
      page.getByText('How many scans each one allows. At least 1.')
    ).toHaveCount(0);
    await page.getByRole('button', { name: 'Postponeable: Yes' }).click();
    const postpone = page.getByRole('dialog', { name: 'Postponeable' });
    await expect(
      postpone.getByText('Postponeable', { exact: true })
    ).toHaveCount(1);
    await expect(
      postpone.getByRole('radio', { name: 'Yes', exact: true })
    ).toBeChecked();
    await expect(
      postpone.getByText('Yes lets you move the event end to a later time.')
    ).toBeVisible();
    await expect(
      postpone.getByRole('textbox', { name: 'Check-ins' })
    ).toHaveCount(0);
    await expect(
      postpone.getByText('Access ends', { exact: true })
    ).toHaveCount(0);
    await postpone.getByRole('radio', { name: 'No', exact: true }).click();
    await postpone.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Postponeable: No' })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Postponeable: No' }).click();
    const postponeAgain = page.getByRole('dialog', { name: 'Postponeable' });
    await expect(postponeAgain).toBeVisible();
    await postponeAgain
      .getByRole('radio', { name: 'Yes', exact: true })
      .click();
    await postponeAgain
      .getByRole('button', { name: 'Done', exact: true })
      .click();
    await page.getByRole('button', { name: 'Check-ins: 1 scan' }).click();
    const checksSheet = page.getByRole('dialog', { name: 'Check-ins' });
    const checks = checksSheet.getByRole('textbox', { name: 'Check-ins' });
    await expect(checks).toHaveValue('1');
    await expect(
      checksSheet.getByText('How many scans each one allows. At least 1.')
    ).toBeVisible();
    await expect(checksSheet.getByPlaceholder('No limit')).toHaveCount(0);
    await checksSheet
      .getByRole('button', { name: 'Done', exact: true })
      .click();
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Postponeable: Yes' })
    ).toHaveCount(1);
    await expect(
      page.getByRole('button', { name: 'Check-ins: 1 scan' })
    ).toHaveCount(1);
    await expect(page.getByText('Starts', { exact: true })).toBeVisible();
    await expect(page.getByText('Ends', { exact: true })).toBeVisible();
    await expect(
      page.locator('.drop-create-terms .drop-create-extra-list')
    ).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'About Event' })).toHaveCount(
      0
    );
    await expect(
      page.getByText('When the show runs — not the sale.')
    ).toHaveCount(0);
    await expect(page.getByText('Event window', { exact: true })).toHaveCount(
      0
    );
    await expect(
      page.getByRole('button', { name: 'Location: Required' })
    ).toBeVisible();
    const eventBox = await page
      .getByRole('group', { name: 'Event' })
      .boundingBox();
    const placeBox = await page
      .getByRole('button', { name: 'Location: Required' })
      .boundingBox();
    const seriesBox = await page
      .getByRole('button', { name: 'Series: None' })
      .boundingBox();
    expect(eventBox!.y).toBeLessThan(placeBox!.y);
    expect(placeBox!.y).toBeLessThan(seriesBox!.y);
    await expect(page.getByRole('button', { name: /^Drop ID:/ })).toHaveCount(
      0
    );

    await page.getByRole('button', { name: 'Location: Required' }).click();
    const location = page.getByRole('dialog', { name: 'Location' });
    await expect(location.locator('#drop-create-place')).toBeFocused();
    await location.locator('#drop-create-place').fill('ETH Denver');
    await expect(location.locator('#drop-create-place')).toHaveValue(
      'ETH Denver'
    );
    await expect(location.locator('.guild-composer-place-hint')).toHaveCount(0);
    await expect(location.getByText('Eth denver')).toHaveCount(0);
    await location.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(location).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Location: ETH Denver' })
    ).toBeVisible();

    const cells = page.locator('.drop-create-extra-event .drop-schedule-cell');
    await page.setViewportSize({ width: 390, height: 844 });
    const startsPhone = await cells.nth(0).boundingBox();
    const endsPhone = await cells.nth(1).boundingBox();
    expect(endsPhone!.y).toBeGreaterThan(
      startsPhone!.y + startsPhone!.height - 4
    );
    await page.setViewportSize({ width: 1280, height: 800 });
    const startsWide = await cells.nth(0).boundingBox();
    const endsWide = await cells.nth(1).boundingBox();
    expect(Math.abs(startsWide!.y - endsWide!.y)).toBeLessThan(8);
    expect(endsWide!.x).toBeGreaterThan(startsWide!.x);
    await expect(
      page.getByRole('radio', { name: 'Flexible dates', exact: true })
    ).toHaveCount(0);
    await expect(
      page.getByRole('dialog', { name: 'Postponeable' })
    ).toHaveCount(0);
  });

  test('coupons and membership tell the truth on renewals', async ({
    page,
  }) => {
    await openCreateDrop(page);

    await clickKindTab(page, 'Coupons');
    const access = page.getByRole('group', { name: 'Access ends' });
    await expect(access).toBeVisible();
    await expect(
      access.getByText('When the offer ends — not the sale.')
    ).toBeVisible();
    await expect(access.getByText('Required', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Renewable: Yes', exact: true })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Check-ins: 1 scan' })
    ).toBeVisible();
    const accessBox = await access.boundingBox();
    const renewalsBox = await page
      .getByRole('button', { name: 'Renewable: Yes', exact: true })
      .boundingBox();
    expect(accessBox!.y).toBeLessThan(renewalsBox!.y);
    await page
      .getByRole('button', { name: 'Renewable: Yes', exact: true })
      .click();
    const renewable = page.getByRole('dialog', { name: 'Renewable' });
    await expect(
      renewable.getByRole('radio', { name: 'Yes', exact: true })
    ).toBeChecked();
    await expect(
      renewable.getByText('Yes lets you extend the end date.')
    ).toBeVisible();
    await expect(
      renewable.getByRole('textbox', { name: 'Check-ins' })
    ).toHaveCount(0);
    await expect(
      renewable.getByText('Access ends', { exact: true })
    ).toHaveCount(0);
    await renewable.getByRole('button', { name: 'Done', exact: true }).click();
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Renewable: Yes', exact: true })
    ).toHaveCount(1);
    await expect(
      page.getByRole('button', { name: 'Transferable: Yes' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Burnable: No' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Allowlist: Connect' })
    ).toBeVisible();

    await clickKindTab(page, 'Memberships');
    await expect(
      page.getByRole('button', { name: 'Transferable: No' })
    ).toBeVisible();
    await expect(page.getByRole('group', { name: 'Access ends' })).toHaveCount(
      0
    );
    await expect(
      page.getByRole('button', { name: 'Renewable: Yes' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Check-ins: 1 scan' })
    ).toBeVisible();
    await expect(
      page.getByText('How many scans each one allows. At least 1.')
    ).toHaveCount(0);
    await expect(page.getByText('Access ends', { exact: true })).toHaveCount(0);
    await page.getByRole('button', { name: 'Renewable: Yes' }).click();
    const membership = page.getByRole('dialog', { name: 'Renewable' });
    await expect(
      membership.getByRole('textbox', { name: 'Check-ins' })
    ).toHaveCount(0);
    await expect(
      membership.getByText('Access ends', { exact: true })
    ).toBeVisible();
    await expect(
      membership.getByText('When the offer ends — not the sale.')
    ).toBeVisible();
    await membership.getByRole('radio', { name: 'No', exact: true }).click();
    await expect(
      membership.getByText('Access ends', { exact: true })
    ).toHaveCount(0);
    await membership.getByRole('radio', { name: 'Yes', exact: true }).click();
    await expect(
      membership.getByText('Access ends', { exact: true })
    ).toBeVisible();
    await membership.getByRole('button', { name: 'Done', exact: true }).click();
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Tier: None' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Renewable: Yes' })
    ).toHaveCount(1);
  });

  test('a template link applies pass presets, including check-ins', async ({
    page,
  }) => {
    await openCreateDrop(page, '/drops/create?template=ticket');
    await expect(
      page.getByRole('tab', { name: 'Tickets', exact: true })
    ).toHaveAttribute('aria-selected', 'true');
    await expect(
      page.getByRole('button', { name: 'Postponeable: Yes' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Check-ins: 1 scan' })
    ).toBeVisible();
    await expect(page.getByPlaceholder('No limit')).toHaveCount(0);
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('button', { name: 'Per wallet: No limit' }).click();
    const ticketWallet = page.getByRole('dialog', { name: 'Per wallet' });
    await expect(
      ticketWallet.getByText('Up to the ticket count.')
    ).toBeVisible();
    await expect(
      ticketWallet.getByText('Max per wallet', { exact: true })
    ).toHaveCount(0);
    await expect(
      ticketWallet.getByLabel('Max tickets per wallet')
    ).toBeVisible();
    await ticketWallet
      .getByRole('button', { name: 'Done', exact: true })
      .click();

    await openCreateDrop(page, '/drops/create?template=coupon');
    await expect(
      page.getByRole('tab', { name: 'Coupons', exact: true })
    ).toHaveAttribute('aria-selected', 'true');
    await expect(
      page.getByRole('button', { name: 'Renewable: Yes', exact: true })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Check-ins: 1 scan' })
    ).toBeVisible();

    await openCreateDrop(page, '/drops/create?template=membership');
    await expect(
      page.getByRole('tab', { name: 'Memberships', exact: true })
    ).toHaveAttribute('aria-selected', 'true');
    await expect(
      page.getByRole('button', { name: 'Renewable: Yes' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Check-ins: 1 scan' })
    ).toBeVisible();
  });

  test('pass check-ins cannot stay blank or zero, and a re-tap restores 1', async ({
    page,
  }) => {
    await openCreateDrop(page, '/drops/create?template=ticket');
    await page.getByRole('button', { name: 'Check-ins: 1 scan' }).click();
    const checksSheet = page.getByRole('dialog', { name: 'Check-ins' });
    const checks = checksSheet.getByRole('textbox', { name: 'Check-ins' });
    await checks.fill('0');
    await checks.blur();
    await expect(checks).toHaveValue('1');
    await checks.fill('');
    await checks.blur();
    await expect(checks).toHaveValue('1');
    await checks.fill('4');
    await checks.blur();
    await expect(checks).toHaveValue('4');
    await checksSheet
      .getByRole('button', { name: 'Done', exact: true })
      .click();
    await expect(
      page.getByRole('button', { name: 'Check-ins: 4 scans' })
    ).toBeVisible();
    await page.getByRole('textbox', { name: 'Title' }).fill('Night');
    await page.getByRole('tab', { name: 'Tickets', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Check-ins: 1 scan' })
    ).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue(
      'Night'
    );

    await clickKindTab(page, 'Coupons');
    await expect(
      page.getByRole('button', { name: 'Check-ins: 1 scan' })
    ).toBeVisible();
    await clickKindTab(page, 'Memberships');
    await expect(
      page.getByRole('button', { name: 'Check-ins: 1 scan' })
    ).toBeVisible();
  });

  test('art keeps optional check-ins in the renewals sheet', async ({
    page,
  }) => {
    await openCreateDrop(page);
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('button', { name: 'Renewable: No' }).click();
    const renewals = page.getByRole('dialog', { name: 'Renewable' });
    await expect(
      renewals.getByText('Yes lets you extend the end date.')
    ).toBeVisible();
    const checks = renewals.getByRole('textbox', { name: 'Check-ins' });
    await expect(checks).toHaveValue('');
    await expect(
      renewals.getByText(
        'How many scans each one allows. Blank or 0 blocks every scan.'
      )
    ).toBeVisible();
    await expect(renewals.getByPlaceholder('No limit')).toHaveCount(0);
    await checks.fill('0');
    await checks.blur();
    await expect(checks).toHaveValue('');
    await checks.fill('3');
    await renewals.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Renewable: No · 3 scans' })
    ).toBeVisible();
  });

  test('switching from tickets to custom does not keep the scan count', async ({
    page,
  }) => {
    await openCreateDrop(page, '/drops/create?template=ticket');
    await page.getByRole('button', { name: 'Check-ins: 1 scan' }).click();
    const checksSheet = page.getByRole('dialog', { name: 'Check-ins' });
    const checks = checksSheet.getByRole('textbox', { name: 'Check-ins' });
    await checks.fill('4');
    await checks.blur();
    await checksSheet
      .getByRole('button', { name: 'Done', exact: true })
      .click();
    await expect(
      page.getByRole('button', { name: 'Check-ins: 4 scans' })
    ).toBeVisible();
    await page.getByRole('textbox', { name: 'Title' }).fill('Studio');
    await clickKindTab(page, 'Custom');
    await expect(
      page.getByRole('button', { name: 'Transferable: Yes' })
    ).toBeVisible();
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Renewable: No' })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Renewable: No' }).click();
    const renewals = page.getByRole('dialog', { name: 'Renewable' });
    const cleared = renewals.getByRole('textbox', { name: 'Check-ins' });
    await expect(cleared).toHaveValue('');
    await cleared.fill('2');
    await cleared.blur();
    await expect(cleared).toHaveValue('2');
    await renewals.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Renewable: No · 2 scans' })
    ).toBeVisible();
    await clickKindTab(page, 'Custom');
    await expect(
      page.getByRole('button', { name: 'Renewable: No · 2 scans' })
    ).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue(
      'Studio'
    );
    await clickKindTab(page, 'Tickets');
    await expect(
      page.getByRole('button', { name: 'Check-ins: 1 scan' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Postponeable: Yes' })
    ).toBeVisible();
  });

  test('hub bind leaves to that hub; series query still prefills', async ({
    page,
  }) => {
    await openCreateDrop(page, '/drops/create?app=e2e-hub&series=Audit+Series');
    await expect(
      page.getByRole('heading', { level: 1, name: 'New drop' })
    ).toBeVisible();
    await expect(page.locator('form#drop-create-form')).toHaveAttribute(
      'data-drop-create-back',
      '/apps/e2e-hub'
    );
    await expect(page.locator('form#drop-create-form')).toHaveAttribute(
      'data-drop-create-series',
      'Audit Series'
    );
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Series: Audit Series' })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Series: Audit Series' }).click();
    const series = page.getByRole('dialog', { name: 'Series' });
    await expect(series.locator('#drop-create-series')).toBeFocused();
    await expect(series.locator('#drop-create-series')).toHaveClass(
      /os-field-bordered/
    );
    await expect(series.locator('#drop-create-series')).toHaveValue(
      'Audit Series'
    );
    await expect(
      series.getByRole('button', { name: 'About Series' })
    ).toHaveCount(0);
    await expect(
      series.getByText('Group later drops under one name.')
    ).toBeVisible();
    await series.getByRole('button', { name: 'Done', exact: true }).click();
  });

  test('Art Advanced Style and Royalty stay their own sheets', async ({
    page,
  }) => {
    await openCreateDrop(page);
    await page.getByRole('button', { name: 'More', exact: true }).click();

    await page.getByRole('button', { name: 'Style: None' }).click();
    const style = page.getByRole('dialog', { name: 'Style' });
    await expect(style.locator('.drop-facets-chip-row')).toBeVisible();
    await expect(style.getByText('Style optional')).toHaveCount(0);
    await expect(style.getByText('Optional tags for discovery.')).toHaveCount(
      0
    );
    await expect(
      style.getByText('Up to 3 — helps people find this drop.')
    ).toBeVisible();
    await style
      .getByRole('button', { name: 'Generative', exact: true })
      .click();
    await style.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Style: Generative' })
    ).toBeVisible();

    await page.getByRole('button', { name: 'Royalty: 10%' }).click();
    const royalty = page.getByRole('dialog', { name: 'Royalty' });
    await expect(
      royalty.getByRole('group', { name: 'Resale royalty' })
    ).toBeVisible();
    await expect(
      royalty.getByText(
        'You keep first sales after the 2% marketplace fee. You earn 10% on resales.'
      )
    ).toBeVisible();
    await royalty.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Royalty: 10%' })
    ).toBeVisible();
  });

  test('a ticket sale with no close is the event end', async ({ page }) => {
    await openCreateDrop(page);
    await clickKindTab(page, 'Tickets');
    await page.getByRole('button', { name: 'More', exact: true }).click();

    const event = page.getByRole('group', { name: 'Event' });
    await event.getByRole('button', { name: /^Ends/ }).click();
    const ends = page.getByRole('dialog', { name: 'Event ends' });
    await expect(
      ends.getByRole('button', { name: 'Clear', exact: true })
    ).toBeVisible();
    await expect(
      ends.getByRole('button', { name: 'No end', exact: true })
    ).toHaveCount(0);
    await ends.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(ends).toBeHidden();

    await page.getByRole('button', { name: 'Sale: Now · Event end' }).click();
    const sale = page.getByRole('dialog', { name: 'Sale' });
    await expect(
      sale.getByText(
        'Opens now. Closes at the event end unless you set an earlier close.'
      )
    ).toBeVisible();
    await expect(sale.getByText('Event end', { exact: true })).toBeVisible();
    await expect(sale.getByText('No end', { exact: true })).toHaveCount(0);
    await sale.getByText('Event end', { exact: true }).click();
    const closes = page.getByRole('dialog', { name: 'Closes' });
    await expect(
      closes.getByRole('button', { name: 'Event end', exact: true })
    ).toBeVisible();
    await expect(
      closes.getByRole('button', { name: 'No end', exact: true })
    ).toHaveCount(0);
    await closes.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(closes).toBeHidden();
    await sale.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(sale).toBeHidden();
    await expect(
      page.getByRole('button', { name: 'Sale: Now · Event end' })
    ).toBeVisible();
  });

  test('an earlier ticket close stays if the event is postponed', async ({
    page,
  }) => {
    const hint =
      'This close stays if the event is postponed. Selling stops here.';
    await openCreateDrop(page);
    await clickKindTab(page, 'Tickets');
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(page.getByText(hint)).toHaveCount(0);

    await page
      .getByRole('group', { name: 'Event' })
      .getByRole('button', { name: /^Ends/ })
      .click();
    const eventEnds = page.getByRole('dialog', { name: 'Event ends' });
    await eventEnds
      .getByRole('button', { name: '7 days', exact: true })
      .click();
    await expect(eventEnds).toHaveCount(0);

    await page.getByRole('button', { name: /^Sale:/ }).click();
    const sale = page.getByRole('dialog', { name: 'Sale' });
    await expect(sale.getByText(hint)).toHaveCount(0);
    await sale.getByRole('button', { name: /^Closes/ }).click();
    const closes = page.getByRole('dialog', { name: 'Closes' });
    await closes.getByRole('button', { name: '24h', exact: true }).click();
    await expect(closes).toHaveCount(0);
    await expect(sale.getByText(hint)).toBeVisible();
    await expect(
      page.locator('.drop-create-sale-row').getByText(hint)
    ).toBeVisible();
    await sale.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(sale).toBeHidden();
    await expect(
      page.locator('.drop-create-sale-row').getByText(hint)
    ).toBeVisible();
  });

  test('a coupon sale with no close is the access end', async ({ page }) => {
    await openCreateDrop(page);
    await clickKindTab(page, 'Coupons');
    await expect(
      page.getByRole('button', { name: 'Sale: Now · Access end' })
    ).toBeVisible();

    await page.getByRole('button', { name: 'Sale: Now · Access end' }).click();
    const sale = page.getByRole('dialog', { name: 'Sale' });
    await expect(
      sale.getByText(
        'Opens now. Closes when access ends unless you set an earlier close.'
      )
    ).toBeVisible();
    await expect(sale.getByText('Access end', { exact: true })).toBeVisible();
    await expect(sale.getByText('No end', { exact: true })).toHaveCount(0);
    await sale.getByText('Access end', { exact: true }).click();
    const closes = page.getByRole('dialog', { name: 'Closes' });
    await expect(
      closes.getByRole('button', { name: 'Access end', exact: true })
    ).toBeVisible();
    await expect(
      closes.getByRole('button', { name: 'No end', exact: true })
    ).toHaveCount(0);
    await closes.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(closes).toBeHidden();
    await sale.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(sale).toBeHidden();

    await page
      .getByRole('group', { name: 'Access ends' })
      .getByText('Required', { exact: true })
      .click();
    const accessEnds = page.getByRole('dialog', { name: 'Access ends' });
    await expect(
      accessEnds.getByRole('button', { name: 'Clear', exact: true })
    ).toBeVisible();
    await expect(
      accessEnds.getByRole('button', { name: 'No end', exact: true })
    ).toHaveCount(0);
    await accessEnds
      .getByRole('button', { name: 'Close', exact: true })
      .click();
    await expect(accessEnds).toBeHidden();
    await expect(
      page.getByRole('button', { name: 'Sale: Now · Access end' })
    ).toBeVisible();
  });

  test('an earlier coupon close stops selling before access ends', async ({
    page,
  }) => {
    const hint =
      'Selling stops here. Coupons already sold stay valid until access ends.';
    await openCreateDrop(page);
    await clickKindTab(page, 'Coupons');
    await expect(page.getByText(hint)).toHaveCount(0);

    await page
      .getByRole('group', { name: 'Access ends' })
      .getByRole('button', { name: /^Ends/ })
      .click();
    const accessEnds = page.getByRole('dialog', { name: 'Access ends' });
    await accessEnds
      .getByRole('button', { name: '30 days', exact: true })
      .click();
    await expect(accessEnds).toHaveCount(0);

    await page.getByRole('button', { name: /^Sale:/ }).click();
    const sale = page.getByRole('dialog', { name: 'Sale' });
    await expect(sale.getByText(hint)).toHaveCount(0);
    await sale.getByRole('button', { name: /^Closes/ }).click();
    const closes = page.getByRole('dialog', { name: 'Closes' });
    await closes.getByRole('button', { name: '24h', exact: true }).click();
    await expect(closes).toHaveCount(0);
    await expect(sale.getByText(hint)).toBeVisible();
    await expect(
      page.locator('.drop-create-sale-row').getByText(hint)
    ).toBeVisible();
    await sale.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(sale).toBeHidden();
    await expect(
      page.locator('.drop-create-sale-row').getByText(hint)
    ).toBeVisible();
  });

  test('a membership sale stays open until an access end is set', async ({
    page,
  }) => {
    const hint =
      'Selling stops here. Passes already sold stay valid until access ends.';
    await openCreateDrop(page);
    await clickKindTab(page, 'Memberships');
    await expect(
      page.getByRole('button', { name: 'Sale: Now · No end' })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Sale: Now · No end' }).click();
    const sale = page.getByRole('dialog', { name: 'Sale' });
    await expect(sale.getByText('When collectors can mint.')).toBeVisible();
    await expect(sale.getByText('No end', { exact: true })).toBeVisible();
    await sale.getByText('No end', { exact: true }).click();
    const closes = page.getByRole('dialog', { name: 'Closes' });
    await expect(
      closes.getByRole('button', { name: 'No end', exact: true })
    ).toBeVisible();
    await closes.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(closes).toBeHidden();
    await sale.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(sale).toBeHidden();

    await page.getByRole('button', { name: 'Renewable: Yes' }).click();
    const renewable = page.getByRole('dialog', { name: 'Renewable' });
    await renewable.getByRole('button', { name: /^Access ends/ }).click();
    const accessEnds = page.getByRole('dialog', { name: 'Access ends' });
    await expect(
      accessEnds.getByRole('button', { name: 'No end', exact: true })
    ).toBeVisible();
    await expect(
      accessEnds.getByRole('button', { name: 'Clear', exact: true })
    ).toHaveCount(0);
    await accessEnds
      .getByRole('button', { name: '30 days', exact: true })
      .click();
    await expect(accessEnds).toHaveCount(0);
    await renewable.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(renewable).toBeHidden();

    await page.getByRole('button', { name: /^Sale:/ }).click();
    const anchored = page.getByRole('dialog', { name: 'Sale' });
    await expect(
      anchored.getByText(
        'Opens now. Closes when access ends unless you set an earlier close.'
      )
    ).toBeVisible();
    await expect(
      anchored.getByText('Access end', { exact: true })
    ).toBeVisible();
    await anchored.getByRole('button', { name: /^Closes/ }).click();
    const anchoredCloses = page.getByRole('dialog', { name: 'Closes' });
    await expect(
      anchoredCloses.getByRole('button', { name: 'Access end', exact: true })
    ).toBeVisible();
    await anchoredCloses
      .getByRole('button', { name: '24h', exact: true })
      .click();
    await expect(anchoredCloses).toHaveCount(0);
    await expect(anchored.getByText(hint)).toBeVisible();
    await expect(
      page.locator('.drop-create-sale-row').getByText(hint)
    ).toBeVisible();
    await anchored.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(anchored).toBeHidden();
    await expect(
      page.locator('.drop-create-sale-row').getByText(hint)
    ).toBeVisible();
  });
});
