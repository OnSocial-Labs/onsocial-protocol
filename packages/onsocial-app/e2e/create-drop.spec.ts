import { expect, test, type Page } from '@playwright/test';
import {
  E2E_CHROME_TIMEOUT_MS,
  expectConnectVoice,
  gotoApp,
  setLookPreviewFile,
} from './helpers';
import { seedE2eWallet } from './helpers/collection-page';

/**
 * New drop maker chrome. Does not submit a drop (no wallet).
 */
const COVER_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64'
);

/** The single cover / artwork picker, not the set or audio inputs. */
const COVER_INPUT =
  'input.scarce-cover-file-input[accept="image/jpeg,image/png,image/webp"]:not([multiple])';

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

/** A saved Tickets draft in the shape `drop-form-draft.ts` stores. */
function ticketDraft(
  accountId: string,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  return {
    accountId,
    savedAt: Date.now(),
    templateId: 'ticket',
    title: 'Neartopia Night',
    idSuffix: 'ab12',
    description: '',
    seriesName: '',
    supplyInput: '200',
    priceInput: '1',
    startTime: '',
    endTime: '',
    eventStarts: '',
    eventEnds: '',
    placeDraft: '',
    accessEnds: '',
    maxPerWallet: '',
    royaltyBps: 1000,
    isCustomRoyalty: false,
    customRoyaltyInput: '',
    royaltyShares: [],
    transferable: true,
    burnable: false,
    uncancellable: false,
    renewable: true,
    maxRedeemsInput: '1',
    draftAllowlist: [],
    artMode: 'single',
    musicFormat: 'single',
    writingFormat: 'issue',
    facets: [],
    variationSource: 'upload',
    variationsCid: '',
    variationsExt: 'png',
    coverSeatInput: '1',
    traitsCid: '',
    randomAssign: true,
    showAdvanced: false,
    ...overrides,
  };
}

/** True when the page asks before a refresh or tab close. */
async function unloadBlocked(page: Page): Promise<boolean> {
  return page.evaluate(() => {
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    return event.defaultPrevented;
  });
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
      for (const key of Object.keys(window.localStorage)) {
        if (key.startsWith('onsocial.drop-form-draft.')) {
          window.localStorage.removeItem(key);
        }
      }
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

  test('hard load paints the saved draft for the hinted account', async ({
    request,
  }) => {
    const accountId = 'painter.testnet';
    const draft = ticketDraft(accountId);
    const cookie = (hint: string) =>
      `os-wallet-account=${hint}; os-drop-form-draft=${encodeURIComponent(
        JSON.stringify(draft)
      )}`;

    const own = await request.get('/drops/create', {
      headers: { cookie: cookie(accountId) },
    });
    expect(own.ok()).toBe(true);
    const ownHtml = await own.text();
    expect(ownHtml).toContain('value="Neartopia Night"');
    expect(ownHtml).toContain('Event entry for your show.');

    const other = await request.get('/drops/create', {
      headers: { cookie: cookie('someone-else.testnet') },
    });
    expect(await other.text()).not.toContain('Neartopia Night');
  });

  test('a link to another kind paints that kind and offers the draft', async ({
    request,
  }) => {
    const accountId = 'painter.testnet';
    const response = await request.get('/drops/create?template=membership', {
      headers: {
        cookie: `os-wallet-account=${accountId}; os-drop-form-draft=${encodeURIComponent(
          JSON.stringify(ticketDraft(accountId))
        )}`,
      },
    });
    expect(response.ok()).toBe(true);
    const html = await response.text();
    expect(html).not.toContain('value="Neartopia Night"');
    expect(html).toContain('You have an unfinished ticket drop.');
  });

  test('saved work of another kind waits behind Resume until new work', async ({
    page,
  }) => {
    const accountId = 'creator.testnet';
    const key = `onsocial.drop-form-draft.v2:${accountId}`;
    await seedE2eWallet(page, accountId);
    await page.addInitScript(
      ([k, value]) => window.localStorage.setItem(k, value),
      [key, JSON.stringify(ticketDraft(accountId))] as const
    );
    const storedTitle = () =>
      page.evaluate((k) => {
        const raw = window.localStorage.getItem(k);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as {
          title?: string;
          draft?: { title?: string };
        };
        return parsed.draft?.title ?? parsed.title ?? null;
      }, key);

    await openCreateDrop(page, '/drops/create?template=membership');
    const lede = page.locator('.drop-kind-lede');
    await expect(
      page.getByRole('tab', { name: 'Memberships', selected: true })
    ).toBeVisible();
    await expect(lede).toContainText('You have an unfinished ticket drop.');
    await expect(page.locator('#drop-create-title')).toHaveValue('');

    await clickKindTab(page, 'Coupons');
    await expect(lede).toContainText('You have an unfinished ticket drop.');
    await page.waitForTimeout(600);
    expect(await storedTitle()).toBe('Neartopia Night');

    await lede.getByRole('button', { name: 'Resume' }).click();
    await expect(
      page.getByRole('tab', { name: 'Tickets', selected: true })
    ).toBeVisible();
    await expect(page.locator('#drop-create-title')).toHaveValue(
      'Neartopia Night'
    );
    await expect(lede).not.toContainText('unfinished');
  });

  test('typing on a linked kind replaces the held draft', async ({ page }) => {
    const accountId = 'creator.testnet';
    const key = `onsocial.drop-form-draft.v2:${accountId}`;
    await seedE2eWallet(page, accountId);
    await page.addInitScript(
      ([k, value]) => window.localStorage.setItem(k, value),
      [key, JSON.stringify(ticketDraft(accountId))] as const
    );
    await openCreateDrop(page, '/drops/create?template=membership');
    const lede = page.locator('.drop-kind-lede');
    await expect(lede).toContainText('You have an unfinished ticket drop.');
    await page.locator('#drop-create-title').fill('Season Two Pass');
    await expect(lede).toHaveText('Passes that stay with the member.');
    await expect
      .poll(() =>
        page.evaluate((k) => {
          const raw = window.localStorage.getItem(k);
          const parsed = raw
            ? (JSON.parse(raw) as {
                templateId?: string;
                draft?: { templateId?: string };
              })
            : null;
          return parsed?.draft?.templateId ?? parsed?.templateId ?? null;
        }, key)
      )
      .toBe('membership');
  });

  test('Review names the event and place the way the ticket page does', async ({
    page,
  }) => {
    const accountId = 'creator.testnet';
    const pad = (n: number) => String(n).padStart(2, '0');
    const day = new Date(Date.now() + 3 * 86_400_000);
    const date = `${day.getFullYear()}-${pad(day.getMonth() + 1)}-${pad(day.getDate())}`;
    await seedE2eWallet(page, accountId);
    await page.addInitScript(
      ([key, value]) => window.localStorage.setItem(key, value),
      [
        `onsocial.drop-form-draft.v2:${accountId}`,
        JSON.stringify(
          ticketDraft(accountId, {
            eventStarts: `${date}T19:00`,
            eventEnds: `${date}T23:00`,
            placeDraft: 'Neartopia Hall',
          })
        ),
      ] as const
    );
    await openCreateDrop(page);
    await expect(page.locator('#drop-create-title')).toHaveValue(
      'Neartopia Night'
    );
    await setLookPreviewFile(
      page,
      COVER_INPUT,
      { name: 'cover.png', mimeType: 'image/png', buffer: COVER_PNG },
      page.getByRole('button', { name: 'Cover preview' })
    );
    await page.getByRole('button', { name: 'Review', exact: true }).click();
    const summary = page.getByRole('dialog', { name: 'Drop summary' });
    await expect(summary).toBeVisible();
    await expect(
      summary.getByText(
        /^[A-Z][a-z]{2}, [A-Z][a-z]{2} \d{1,2} · 7:00\sPM – 11:00\sPM$/
      )
    ).toBeVisible();
    await expect(summary).not.toContainText('→');
    await expect(
      summary.getByText('Neartopia Hall', { exact: true })
    ).toBeVisible();
    await expect(
      summary.getByText('Neartopia hall', { exact: true })
    ).toHaveCount(0);
    await expect(
      summary.getByText('0.05 NEAR · unused stays as credit', { exact: true })
    ).toBeVisible();
    await expect(summary.getByText('unused comes back')).toHaveCount(0);
  });

  test('Cancel upload stops the pin and returns to the summary', async ({
    page,
  }) => {
    await seedE2eWallet(page, 'creator.testnet');
    let uploads = 0;
    // Held open so the sheet stays in its uploading phase.
    await page.route('**/api/onapi/storage/upload', () => {
      uploads += 1;
    });
    await openCreateDrop(page);
    await setLookPreviewFile(
      page,
      COVER_INPUT,
      { name: 'art.png', mimeType: 'image/png', buffer: COVER_PNG },
      page.locator('.drop-create-piece.has-media')
    );
    await page.locator('input.drop-clip-file-input').setInputFiles({
      name: 'clip.mp3',
      mimeType: 'audio/mpeg',
      buffer: Buffer.from('ID3'),
    });
    await page.locator('#drop-create-title').fill('Night Clip');
    await page.getByRole('textbox', { name: 'Total supply' }).fill('5');
    await page
      .getByRole('textbox', { name: 'Price per edition in NEAR' })
      .fill('1');
    await page.getByRole('button', { name: 'Review', exact: true }).click();
    await page
      .getByRole('dialog', { name: 'Drop summary' })
      .getByRole('button', { name: 'Publish', exact: true })
      .click();

    const uploading = page.getByRole('dialog', { name: 'Uploading' });
    await expect(uploading).toBeVisible();
    await expect.poll(() => uploads).toBeGreaterThan(0);
    await uploading.getByRole('button', { name: 'Cancel upload' }).click();

    const summary = page.getByRole('dialog', { name: 'Drop summary' });
    await expect(summary).toBeVisible();
    await expect(
      summary.getByRole('button', { name: 'Publish', exact: true })
    ).toBeEnabled();
    await expect(page.getByText('Could not upload your files.')).toHaveCount(0);
  });

  test('a hub that has not let this creator in says so on open', async ({
    page,
  }) => {
    await seedE2eWallet(page, 'creator.testnet');
    await page.route('**/api/near/rpc', async (route) => {
      const body = route.request().postDataJSON() as {
        params?: { request_type?: string; method_name?: string };
      };
      if (
        body.params?.request_type !== 'call_function' ||
        body.params.method_name !== 'get_app_pool'
      ) {
        await route.fallback();
        return;
      }
      const pool = {
        owner_id: 'curator.testnet',
        creator_access: 'invite_only',
        approved_creators: [],
        moderators: [],
      };
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 'onsocial-bff',
          result: {
            result: Array.from(Buffer.from(JSON.stringify(pool), 'utf8')),
          },
        }),
      });
    });
    await openCreateDrop(page, '/drops/create?app=closed-hub');
    const refusal = page.locator('.drop-kind-lede.is-blocked');
    await expect(refusal).toHaveText(
      'This hub takes drops from approved creators only.'
    );
    await setLookPreviewFile(
      page,
      COVER_INPUT,
      { name: 'art.png', mimeType: 'image/png', buffer: COVER_PNG },
      page.locator('.drop-create-piece.has-media')
    );
    await page.locator('#drop-create-title').fill('Hub Piece');
    await page.getByRole('textbox', { name: 'Total supply' }).fill('5');
    await page
      .getByRole('textbox', { name: 'Price per edition in NEAR' })
      .fill('1');
    await page.getByRole('button', { name: 'Review', exact: true }).click();

    await expect(refusal).toBeFocused();
    await expect(page.locator('.app-tx-toast-row')).toHaveCount(0);
    await expect(
      page.getByRole('dialog', { name: 'Drop summary' })
    ).toHaveCount(0);
  });

  test('signed in, asks before a refresh only once files are picked', async ({
    page,
  }) => {
    await seedE2eWallet(page, 'creator.testnet');
    await openCreateDrop(page);
    await page.locator('#drop-create-title').fill('Builders');
    expect(await unloadBlocked(page)).toBe(false);
    await setLookPreviewFile(
      page,
      COVER_INPUT,
      { name: 'art.png', mimeType: 'image/png', buffer: COVER_PNG },
      page.locator('.drop-create-piece.has-media')
    );
    await expect.poll(() => unloadBlocked(page)).toBe(true);
  });

  test('signed out, asks before a refresh once anything is typed', async ({
    page,
  }) => {
    await openCreateDrop(page);
    await expect(
      page.locator('.portfolio-summon-account[aria-label="Connect"]').first()
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    expect(await unloadBlocked(page)).toBe(false);
    await page.locator('#drop-create-title').fill('Builders');
    await expect.poll(() => unloadBlocked(page)).toBe(true);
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

  test('the kind tabs label the form as their panel', async ({ page }) => {
    await openCreateDrop(page);
    const art = page.getByRole('tab', { name: 'Art', exact: true });
    await expect(art).toHaveAttribute('aria-controls', 'drop-create-form');
    await expect(
      page.getByRole('tabpanel', { name: 'Art', exact: true })
    ).toBeVisible();
    await clickKindTab(page, 'Tickets');
    await expect(
      page.getByRole('tabpanel', { name: 'Tickets', exact: true })
    ).toBeVisible();
  });

  test('closing a settings drawer keeps the pick; a Set picker cancels', async ({
    page,
  }) => {
    await openCreateDrop(page);
    await page.getByRole('button', { name: 'Transferable: Yes' }).click();
    const transferable = page.getByRole('dialog', { name: 'Transferable' });
    await transferable.getByRole('radio', { name: 'No' }).click();
    await transferable.getByRole('button', { name: 'Close' }).click();
    await expect(transferable).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Transferable: No' })
    ).toBeVisible();

    await page.getByRole('button', { name: /^Sale:/ }).click();
    const sale = page.getByRole('dialog', { name: 'Sale' });
    await sale.getByRole('button', { name: /^Opens/ }).click();
    const opens = page.getByRole('dialog', { name: 'Opens' });
    const openDay = opens.locator(
      '.drop-cal-day:not(.is-disabled):not(.is-today):not(.is-outside)'
    );
    if ((await openDay.count()) === 0) {
      await opens.getByRole('button', { name: 'Next month' }).click();
    }
    await openDay.first().click();
    await opens.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(opens).toHaveCount(0);
    await expect(sale.getByRole('button', { name: 'Opens Now' })).toBeVisible();
  });

  test('signed in, Back keeps the draft unless Discard', async ({ page }) => {
    const accountId = 'creator.testnet';
    const key = `onsocial.drop-form-draft.v2:${accountId}`;
    const storedTitle = () =>
      page.evaluate((k) => {
        const raw = window.localStorage.getItem(k);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as {
          title?: string;
          draft?: { title?: string };
        };
        return parsed.draft?.title ?? parsed.title ?? null;
      }, key);
    await seedE2eWallet(page, accountId);
    await openCreateDrop(page);
    await page.locator('#drop-create-title').fill('Builders');
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    const keep = page.getByRole('dialog', { name: 'Keep this draft?' });
    await expect(keep).toBeVisible();
    await expect(
      keep.getByText('Pick up where you left off next time.')
    ).toBeVisible();
    await expect(
      page.getByRole('dialog', { name: 'Discard draft?' })
    ).toHaveCount(0);

    await keep.getByRole('button', { name: 'Keep editing' }).first().click();
    await expect(keep).toHaveCount(0);
    await expect(page).toHaveURL(/\/drops\/create\/?$/);

    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await keep
      .locator('.os-sheet-action--primary')
      .filter({ hasText: 'Keep draft' })
      .click();
    await page.waitForURL(/\/drops(?:\?|$)/, { timeout: 15_000 });
    expect(await storedTitle()).toBe('Builders');

    await page.goBack();
    await expect(page.locator('#drop-create-title')).toHaveValue('Builders');
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await keep
      .locator('.os-sheet-action--danger')
      .filter({ hasText: 'Discard' })
      .click();
    await page.waitForURL(/\/drops(?:\?|$)/, { timeout: 15_000 });
    await expect.poll(storedTitle).toBeNull();
  });

  test('signed in, Back names picked files that will not keep', async ({
    page,
  }) => {
    await seedE2eWallet(page, 'creator.testnet');
    await openCreateDrop(page);
    await page.locator(COVER_INPUT).setInputFiles({
      name: 'cover.png',
      mimeType: 'image/png',
      buffer: COVER_PNG,
    });
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(
      page
        .getByRole('dialog', { name: 'Keep this draft?' })
        .getByText(
          'Text and settings stay. Picked files don’t — add them again next time.'
        )
    ).toBeVisible();
  });

  test('signed out, dirty Back asks to discard', async ({ page }) => {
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

  test('signed out, dirty browser Back asks to discard', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await gotoApp(page, '/home');
    await openCreateDrop(page);
    await expect(
      page.getByRole('heading', { level: 1, name: 'New drop' })
    ).toBeVisible();
    await page.locator('#drop-create-title').fill('Builders');
    await page.goBack();
    const discard = page.getByRole('dialog', { name: 'Discard draft?' });
    await expect(discard).toBeVisible();
    await expect(page).toHaveURL(/\/drops\/create\/?$/);
    await discard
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

  test('every kind can set a place, tickets name it Location', async ({
    page,
  }) => {
    for (const kind of ['Art', 'Postcard', 'Writing', 'Audio', 'Memberships']) {
      await openCreateDrop(page);
      await clickKindTab(page, kind);
      await page.getByRole('button', { name: 'More', exact: true }).click();
      await expect(
        page.getByRole('button', { name: 'Place: None' })
      ).toBeVisible();
    }

    await openCreateDrop(page, '/drops/create?template=coupon');
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('button', { name: 'Place: None' }).click();
    const place = page.getByRole('dialog', { name: 'Place' });
    await expect(place.getByText('Where to redeem.')).toBeVisible();
    await place.getByRole('textbox', { name: 'Place' }).fill('Brooklyn Studio');
    await place.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Place: Brooklyn Studio' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Location:', exact: false })
    ).toHaveCount(0);

    // A kind switch closes More; the place it holds carries over.
    await clickKindTab(page, 'Custom');
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Place: Brooklyn Studio' })
    ).toBeVisible();
    await clickKindTab(page, 'Postcard');
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Place: Brooklyn Studio' })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Place: Brooklyn Studio' }).click();
    await expect(
      page.getByRole('dialog', { name: 'Place' }).getByText("Where it's from.")
    ).toBeVisible();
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
    await supply.fill('25');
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
    await expect(page.locator('#drop-create-description')).not.toHaveAttribute(
      'placeholder'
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

  test('keeps the postcard well 3:2 and frames the picked photo', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openCreateDrop(page, '/drops/create?template=postcard');
    const empty = page.locator('.drop-create-piece.is-postcard');
    await expect(empty).toBeVisible();
    const emptyBox = await empty.boundingBox();
    expect(emptyBox).toBeTruthy();
    expect(emptyBox!.width / emptyBox!.height).toBeCloseTo(1.5, 1);

    await setLookPreviewFile(
      page,
      'input.scarce-cover-file-input',
      {
        name: 'postcard.png',
        mimeType: 'image/png',
        buffer: COVER_PNG,
      },
      page.locator('.drop-create-piece.is-postcard.has-media')
    );
    const filled = page.locator('.drop-create-piece.is-postcard.has-media');
    const filledBox = await filled.boundingBox();
    expect(filledBox).toBeTruthy();
    expect(filledBox!.width / filledBox!.height).toBeCloseTo(1.5, 1);
    expect(filledBox!.width).toBeCloseTo(emptyBox!.width, 1);
    const frame = filled.getByRole('button', {
      name: 'Artwork preview · drag to frame',
    });
    await expect(frame).toBeVisible();

    await frame.focus();
    await page.keyboard.press('ArrowDown');
    await expect
      .poll(() =>
        frame
          .locator('img')
          .evaluate((img) => getComputedStyle(img).objectPosition)
      )
      .not.toBe('50% 50%');

    await page.keyboard.press('Enter');
    await expect(page.locator('.drop-art-page-sheet-panel')).toBeVisible();
  });

  test('a rejected artwork file says why under the artwork', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openCreateDrop(page);
    const work = page.locator('[data-drop-create-section="work"]');
    await expect(work.locator('.drop-create-piece')).toBeVisible();

    await page.locator('input.scarce-cover-file-input').setInputFiles({
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('not an image'),
    });

    const alert = work.locator('[data-drop-create-error]');
    await expect(alert).toHaveText('Use a JPG, PNG, or WebP image.');
    await expect(alert).toHaveAttribute('role', 'alert');
    await expect(alert).toBeInViewport();
    await expect(page.locator('[data-drop-create-error]')).toHaveCount(1);
    await expect(page.locator('.guild-form-error')).toHaveCount(0);
    await expect(page.locator('.drop-create-piece.has-media')).toHaveCount(0);
  });

  test('a picker opened from the Sale sheet hands focus back', async ({
    page,
  }) => {
    await openCreateDrop(page);
    const saleRow = page.getByRole('button', { name: /^Sale:/ });
    await saleRow.focus();
    await page.keyboard.press('Enter');
    const sale = page.getByRole('dialog', { name: 'Sale' });
    const opens = sale.getByRole('button', { name: /^Opens/ });
    await opens.focus();
    await page.keyboard.press('Enter');
    const picker = page.getByRole('dialog', { name: 'Opens' });
    await expect(picker).toBeVisible();

    await page.keyboard.press('Escape');
    await expect(picker).toBeHidden();
    await expect(opens).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(sale).toBeHidden();
    await expect(saleRow).toBeFocused();
  });

  test('a tap that does not focus still hands focus back to its own cell', async ({
    page,
  }) => {
    await openCreateDrop(page);
    // Safari taps do not focus buttons; a dispatched click behaves the same.
    await page.getByRole('button', { name: /^Sale:/ }).dispatchEvent('click');
    const sale = page.getByRole('dialog', { name: 'Sale' });
    const opens = sale.getByRole('button', { name: /^Opens/ });
    const closes = sale.getByRole('button', { name: /^Closes/ });

    await opens.dispatchEvent('click');
    const opensPicker = page.getByRole('dialog', { name: 'Opens' });
    await expect(opensPicker).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(opensPicker).toBeHidden();
    await expect(opens).toBeFocused();

    await closes.dispatchEvent('click');
    const closesPicker = page.getByRole('dialog', { name: 'Closes' });
    await expect(closesPicker).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(closesPicker).toBeHidden();
    await expect(closes).toBeFocused();
  });

  test('turning resale off keeps focus on Transferable', async ({ page }) => {
    await openCreateDrop(page);
    const transferable = page.getByRole('button', { name: /^Transferable:/ });
    await transferable.click();
    const sheet = page.getByRole('dialog', { name: 'Transferable' });
    await sheet.getByRole('radio', { name: 'No' }).click();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(page.getByRole('button', { name: /^Royalty:/ })).toHaveCount(
      0
    );
    await expect(
      page.getByRole('button', { name: /^Transferable: No/ })
    ).toBeFocused();
  });

  test('the layer studio takes focus, caps pieces, and Escape returns', async ({
    page,
  }) => {
    await openCreateDrop(page);
    await page.getByRole('radio', { name: 'Set of variations' }).click();
    await page.getByRole('radio', { name: 'Generate layers' }).click();
    const launch = page.getByRole('button', { name: /^Design your set/ });
    await launch.click();

    const studio = page.getByRole('region', { name: 'Layer studio' });
    await expect(studio).toBeFocused();
    const pieces = studio.getByRole('textbox', { name: 'Pieces to generate' });
    await pieces.fill('99999');
    await expect(pieces).toHaveValue('10000');

    await page.keyboard.press('Escape');
    await expect(studio).toBeHidden();
    await expect(launch).toBeFocused();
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

  test('lyrics stay on their track and mark timed LRC', async ({ page }) => {
    await openCreateDrop(page);
    await page.getByRole('tab', { name: 'Audio', exact: true }).click();
    await page.getByRole('radio', { name: 'Album' }).click();
    await page
      .locator('[data-drop-create-attach="audio"] input[type="file"]')
      .setInputFiles(
        ['first', 'second', 'third'].map((name) => ({
          name: `${name}.mp3`,
          mimeType: 'audio/mpeg',
          buffer: Buffer.from('ID3'),
        }))
      );
    await expect(
      page.getByRole('group', { name: 'Track actions' })
    ).toBeVisible();

    const row = (title: string) =>
      page
        .locator('.drop-track-list-row')
        .filter({ has: page.getByRole('button', { name: `Remove ${title}` }) });
    await row('second').getByRole('button', { name: 'Add lyrics' }).click();
    const editor = page.getByRole('textbox', { name: 'Lyrics for second' });
    await expect(editor).toHaveAttribute(
      'placeholder',
      'Lyrics, or timed: [00:12] First line'
    );
    await editor.fill('[00:01.00]hello\n[00:04.00]again');
    await expect(row('second').locator('.drop-track-lyrics-meta')).toHaveText(
      'Timed · 31 / 8,000'
    );

    await page.getByRole('button', { name: 'Remove first' }).click();
    await expect(
      page.getByRole('textbox', { name: 'Lyrics for second' })
    ).toHaveValue('[00:01.00]hello\n[00:04.00]again');
    await expect(
      page.getByRole('textbox', { name: 'Lyrics for third' })
    ).toHaveCount(0);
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
    ).toHaveText('Markdown, text, or PDF.');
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

  test('Description takes focus once its fold has opened', async ({ page }) => {
    await openCreateDrop(page);
    await page
      .getByRole('button', { name: 'Description', exact: true })
      .click();
    await expect(
      page.getByRole('textbox', { name: 'Description', exact: true })
    ).toBeFocused();
  });

  test('a tap anywhere on the supply · price line types', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openCreateDrop(page);
    await page.getByText('editions', { exact: true }).click();
    await expect(
      page.getByRole('textbox', { name: 'Total supply' })
    ).toBeFocused();
    const line = await page.locator('.drop-create-deal-line').boundingBox();
    await page.mouse.click(
      line!.x + line!.width - 4,
      line!.y + line!.height / 2
    );
    await expect(
      page.getByRole('textbox', { name: 'Price per edition in NEAR' })
    ).toBeFocused();
  });

  test('a deep-linked kind past the rail edge scrolls into view', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await openCreateDrop(page, '/drops/create?template=membership');
    const tab = page.getByRole('tab', { name: 'Memberships', exact: true });
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect
      .poll(() =>
        tab.evaluate((el) => {
          const scroller = el.parentElement!.getBoundingClientRect();
          const chip = el.getBoundingClientRect();
          return (
            chip.left >= scroller.left - 1 && chip.right <= scroller.right + 1
          );
        })
      )
      .toBe(true);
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
    // The action names itself. The size limit shows in the error when broken.
    await expect(clip.locator('.drop-create-attach-hint')).toHaveCount(0);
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
      // Sets belong on Art and Custom only.
      await expect(
        page.getByRole('radiogroup', { name: 'Artwork mode' })
      ).toHaveCount(kind === 'Custom' ? 1 : 0);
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
      page.getByRole('button', { name: 'Cancellable: Yes' })
    ).toBeVisible();
    await expect(page.getByRole('group', { name: 'Access ends' })).toHaveCount(
      0
    );
    await expect(page.getByRole('button', { name: /^Renewable/ })).toHaveCount(
      0
    );
    await expect(page.getByRole('button', { name: /^Check-ins/ })).toHaveCount(
      0
    );
    await expect(
      page.getByRole('button', { name: 'Place: None' })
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

  test('the allowlist names what it skipped and Clear can be undone', async ({
    page,
  }) => {
    await seedE2eWallet(page, 'creator.testnet');
    await openCreateDrop(page);
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('button', { name: 'Allowlist: None' }).click();
    const sheet = page.getByRole('dialog', { name: 'Allowlist' });
    await sheet.getByRole('button', { name: 'Add many' }).click();
    const box = sheet.getByRole('textbox', { name: 'Accounts to add' });
    await box.fill('nope!! 5');
    await box.blur();
    await expect(sheet.getByRole('alert')).toHaveText(
      'Skipped “nope!!” — not a NEAR account. Skipped “5” — a cap goes after an account.'
    );

    await box.fill(`${'ab'.repeat(32)} `);
    await expect(sheet.getByText('Selected · 1')).toBeVisible();
    await sheet.getByRole('button', { name: 'Clear', exact: true }).click();
    await expect(sheet.getByText('Selected · 1')).toHaveCount(0);
    await expect(sheet.getByRole('alert')).toContainText('Cleared 1 account.');
    await sheet.getByRole('button', { name: 'Undo', exact: true }).click();
    await expect(sheet.getByText('Selected · 1')).toBeVisible();
    await expect(sheet.getByText('Cleared 1 account.')).toHaveCount(0);
  });

  test('allowlist text with no accounts says so at the paste field', async ({
    page,
  }) => {
    await seedE2eWallet(page, 'creator.testnet');
    await openCreateDrop(page);
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('button', { name: 'Allowlist: None' }).click();
    const sheet = page.getByRole('dialog', { name: 'Allowlist' });
    await sheet.getByRole('button', { name: 'Add many' }).click();
    const box = sheet.getByRole('textbox', { name: 'Accounts to add' });
    await box.evaluate((node) => {
      const data = new DataTransfer();
      data.setData('text/plain', ', ,');
      node.dispatchEvent(
        new ClipboardEvent('paste', {
          bubbles: true,
          cancelable: true,
          clipboardData: data,
        })
      );
    });
    await expect(
      sheet.locator('.collection-allowlist-field').getByRole('alert')
    ).toHaveText('No accounts in that text.');
  });

  test('Sale sheet is the window, not per wallet or transferable', async ({
    page,
  }) => {
    await openCreateDrop(page);
    await page.getByRole('button', { name: 'More', exact: true }).click();

    await page.getByRole('button', { name: 'Sale: Now · No end' }).click();
    const sale = page.getByRole('dialog', { name: 'Sale' });
    await expect(sale.getByText('When collectors can mint.')).toHaveCount(0);
    await expect(sale.getByText('Opens', { exact: true })).toBeVisible();
    await expect(sale.getByText('Closes', { exact: true })).toBeVisible();
    await expect(sale.getByText('Max per wallet', { exact: true })).toHaveCount(
      0
    );
    await expect(
      sale.getByRole('radiogroup', { name: 'Transferable' })
    ).toHaveCount(0);
    await sale.getByRole('button', { name: 'Opens Now' }).click();
    const opens = page.getByRole('dialog', { name: 'Opens' });
    await expect(
      opens.getByRole('button', { name: 'Now', exact: true })
    ).toBeVisible();
    await expect(
      opens.getByRole('button', { name: 'Clear', exact: true })
    ).toHaveCount(0);
    await opens.getByRole('button', { name: 'Now', exact: true }).click();
    await expect(opens).toHaveCount(0);
    await sale.getByRole('button', { name: 'Done', exact: true }).click();

    await page.getByRole('button', { name: 'Per wallet: No limit' }).click();
    const perWallet = page.getByRole('dialog', { name: 'Per wallet' });
    await expect(perWallet.getByText('Up to the edition count.')).toHaveCount(
      0
    );
    await expect(
      perWallet.getByText('Max per wallet', { exact: true })
    ).toHaveCount(0);
    await expect(perWallet.getByLabel('Max editions per wallet')).toBeVisible();
    await expect(perWallet.getByLabel('Max editions per wallet')).toBeFocused();
    await expect(perWallet.getByText('Opens', { exact: true })).toHaveCount(0);
    await perWallet.getByRole('button', { name: 'Done', exact: true }).click();

    await page.getByRole('button', { name: 'Transferable: Yes' }).click();
    const transferable = page.getByRole('dialog', { name: 'Transferable' });
    await expect(
      transferable.getByText('No turns off resale and royalty.')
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
      destroy.getByText('Holders can destroy theirs, with no refund.')
    ).toBeVisible();
    await expect(
      destroy.getByRole('radiogroup', { name: 'Burnable' })
    ).toBeVisible();
    await expect(
      destroy.getByRole('radio', { name: 'No', exact: true })
    ).toBeChecked();
    await destroy.getByRole('radio', { name: 'Yes', exact: true }).click();
    // Arrow keys move the choice like a native radio group.
    await destroy.getByRole('radio', { name: 'Yes', exact: true }).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(
      destroy.getByRole('radio', { name: 'No', exact: true })
    ).toBeChecked();
    await page.keyboard.press('ArrowRight');
    await expect(
      destroy.getByRole('radio', { name: 'Yes', exact: true })
    ).toBeFocused();
    await destroy.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Burnable: Yes' })
    ).toBeVisible();
  });

  test('Cancellable defaults to Yes and can be turned off', async ({
    page,
  }) => {
    await openCreateDrop(page);
    await page.getByRole('button', { name: 'More', exact: true }).click();

    await expect(
      page.getByRole('button', { name: 'Cancellable: Yes' })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Cancellable: Yes' }).click();
    const lock = page.getByRole('dialog', { name: 'Cancellable' });
    await expect(
      lock.getByText('No locks cancel. Refunds never open.')
    ).toBeVisible();
    await expect(
      lock.getByRole('radiogroup', { name: 'Cancellable' })
    ).toBeVisible();
    await expect(
      lock.getByRole('radio', { name: 'Yes', exact: true })
    ).toBeChecked();
    await lock.getByRole('radio', { name: 'No', exact: true }).click();
    await lock.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Cancellable: No' })
    ).toBeVisible();
  });

  test('tickets show Event, Postponeable, and check-ins on the page', async ({
    page,
  }) => {
    await openCreateDrop(page);
    await page.getByRole('tab', { name: 'Tickets', exact: true }).click();
    await expect(page.locator('.drop-kind-lede')).toHaveText(
      'Event entry for your show.'
    );
    await expect(
      page.getByRole('button', { name: 'More', exact: true })
    ).toBeVisible();
    await expect(page.getByRole('group', { name: 'Event' })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Postponeable: Yes' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Check-ins: 1 check-in' })
    ).toBeVisible();
    await expect(
      page.getByText('Yes lets you move the event end to a later time.')
    ).toHaveCount(0);
    await expect(page.getByText('At least 1.', { exact: true })).toHaveCount(0);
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
    await page.getByRole('button', { name: 'Check-ins: 1 check-in' }).click();
    const checksSheet = page.getByRole('dialog', { name: 'Check-ins' });
    const checks = checksSheet.getByRole('textbox', { name: 'Check-ins' });
    await expect(checks).toHaveValue('1');
    await expect(
      checksSheet.getByText('At least 1.', { exact: true })
    ).toBeVisible();
    await expect(checksSheet.getByText('per ticket')).toBeVisible();
    await expect(checksSheet.getByPlaceholder('No limit')).toHaveCount(0);
    await checksSheet
      .getByRole('button', { name: 'Done', exact: true })
      .click();
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Postponeable: Yes' })
    ).toHaveCount(1);
    await expect(
      page.getByRole('button', { name: 'Check-ins: 1 check-in' })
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
      access.getByText('Access and sales end on this date.')
    ).toBeVisible();
    await expect(access.getByText('Required', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Renewable: Yes', exact: true })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Check-ins: 1 check-in' })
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
      renewable.getByText('Yes lets you move the access end later.')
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
    await expect(page.getByRole('button', { name: /^Royalty/ })).toHaveCount(0);
    const membershipAccess = page.getByRole('group', { name: 'Access ends' });
    await expect(membershipAccess).toBeVisible();
    await expect(
      membershipAccess.getByText('No end', { exact: true })
    ).toBeVisible();
    await expect(
      membershipAccess.getByText('Access and sales end on this date.')
    ).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Renewable/ })).toHaveCount(
      0
    );
    await expect(
      page.getByRole('button', { name: 'Check-ins: 1 check-in' })
    ).toBeVisible();
    await expect(page.getByText('At least 1.', { exact: true })).toHaveCount(0);
    await membershipAccess.getByRole('button', { name: /^Ends/ }).click();
    const membershipEnds = page.getByRole('dialog', { name: 'Access ends' });
    await membershipEnds
      .getByRole('button', { name: '30 days', exact: true })
      .click();
    await expect(membershipEnds).toHaveCount(0);
    await expect(
      membershipAccess.getByText('Access and sales end on this date.')
    ).toBeVisible();
    await page.getByRole('button', { name: 'Renewable: Yes' }).click();
    const membership = page.getByRole('dialog', { name: 'Renewable' });
    await expect(
      membership.getByRole('textbox', { name: 'Check-ins' })
    ).toHaveCount(0);
    await expect(
      membership.getByText('Access ends', { exact: true })
    ).toHaveCount(0);
    // No keeps the end date; it only stops it moving later.
    await membership.getByRole('radio', { name: 'No', exact: true }).click();
    await membership.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Renewable: No' })
    ).toBeVisible();
    await expect(
      membershipAccess.getByText('No end', { exact: true })
    ).toHaveCount(0);
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Tier: None' })
    ).toBeVisible();
    await expect(page.getByRole('button', { name: /^Renewable/ })).toHaveCount(
      1
    );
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
      page.getByRole('button', { name: 'Check-ins: 1 check-in' })
    ).toBeVisible();
    await expect(page.getByPlaceholder('No limit')).toHaveCount(0);
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await page.getByRole('button', { name: 'Per wallet: No limit' }).click();
    const ticketWallet = page.getByRole('dialog', { name: 'Per wallet' });
    await expect(ticketWallet.getByText('Up to the ticket count.')).toHaveCount(
      0
    );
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
      page.getByRole('button', { name: 'Check-ins: 1 check-in' })
    ).toBeVisible();

    await openCreateDrop(page, '/drops/create?template=membership');
    await expect(
      page.getByRole('tab', { name: 'Memberships', exact: true })
    ).toHaveAttribute('aria-selected', 'true');
    await expect(
      page.getByRole('group', { name: 'Access ends' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Check-ins: 1 check-in' })
    ).toBeVisible();
  });

  test('pass check-ins cannot stay blank or zero, and a re-tap restores 1', async ({
    page,
  }) => {
    await openCreateDrop(page, '/drops/create?template=ticket');
    await page.getByRole('button', { name: 'Check-ins: 1 check-in' }).click();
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
      page.getByRole('button', { name: 'Check-ins: 4 check-ins' })
    ).toBeVisible();
    await page.getByRole('textbox', { name: 'Title' }).fill('Night');
    // Filling Title scrolls the form and tucks the kind rail. A real click
    // then lands on the header; the same helper the other kind taps use
    // still re-selects Tickets.
    await clickKindTab(page, 'Tickets');
    await expect(
      page.getByRole('button', { name: 'Check-ins: 1 check-in' })
    ).toBeVisible();
    await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue(
      'Night'
    );

    await clickKindTab(page, 'Coupons');
    await expect(
      page.getByRole('button', { name: 'Check-ins: 1 check-in' })
    ).toBeVisible();
    await clickKindTab(page, 'Memberships');
    await expect(
      page.getByRole('button', { name: 'Check-ins: 1 check-in' })
    ).toBeVisible();
  });

  test('only pass kinds scan, and only timed kinds end', async ({ page }) => {
    for (const kind of ['Art', 'Postcard', 'Writing', 'Audio']) {
      await openCreateDrop(page);
      await clickKindTab(page, kind);
      await page.getByRole('button', { name: 'More', exact: true }).click();
      await expect(
        page.getByRole('button', { name: /^Check-ins/ })
      ).toHaveCount(0);
      await expect(
        page.getByRole('group', { name: 'Access ends' })
      ).toHaveCount(0);
      await expect(
        page.getByRole('button', { name: /^Renewable/ })
      ).toHaveCount(0);
    }
  });

  test('a royalty row only shows while the drop can resell', async ({
    page,
  }) => {
    await openCreateDrop(page);
    await expect(
      page.getByRole('button', { name: 'Royalty: 10%' })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Transferable: Yes' }).click();
    const transfer = page.getByRole('dialog', { name: 'Transferable' });
    await expect(
      transfer.getByText('No turns off resale and royalty.')
    ).toBeVisible();
    await transfer.getByRole('radio', { name: 'No', exact: true }).click();
    await transfer.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(page.getByRole('button', { name: /^Royalty/ })).toHaveCount(0);
  });

  test('switching from tickets to custom does not keep the scan count', async ({
    page,
  }) => {
    await openCreateDrop(page, '/drops/create?template=ticket');
    await page.getByRole('button', { name: 'Check-ins: 1 check-in' }).click();
    const checksSheet = page.getByRole('dialog', { name: 'Check-ins' });
    const checks = checksSheet.getByRole('textbox', { name: 'Check-ins' });
    await checks.fill('4');
    await checks.blur();
    await checksSheet
      .getByRole('button', { name: 'Done', exact: true })
      .click();
    await expect(
      page.getByRole('button', { name: 'Check-ins: 4 check-ins' })
    ).toBeVisible();
    await page.getByRole('textbox', { name: 'Title' }).fill('Studio');
    await clickKindTab(page, 'Custom');
    await expect(
      page.getByRole('button', { name: 'Transferable: Yes' })
    ).toBeVisible();
    await page.getByRole('button', { name: 'More', exact: true }).click();
    await expect(page.getByRole('button', { name: /^Check-ins/ })).toHaveCount(
      0
    );
    const access = page.getByRole('group', { name: 'Access ends' });
    await expect(access.getByText('No end', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Renewable/ })).toHaveCount(
      0
    );
    await access.getByRole('button', { name: /^Ends/ }).click();
    const accessEnds = page.getByRole('dialog', { name: 'Access ends' });
    await accessEnds
      .getByRole('button', { name: '30 days', exact: true })
      .click();
    await expect(accessEnds).toHaveCount(0);
    await page.getByRole('button', { name: /^Renewable/ }).click();
    const renewable = page.getByRole('dialog', { name: 'Renewable' });
    await expect(
      renewable.getByText('Yes lets you move the access end later.')
    ).toBeVisible();
    await renewable.getByRole('button', { name: 'Done', exact: true }).click();
    await access.getByRole('button', { name: 'Clear access end' }).click();
    await expect(page.getByRole('button', { name: /^Renewable/ })).toHaveCount(
      0
    );
    await expect(page.getByRole('textbox', { name: 'Title' })).toHaveValue(
      'Studio'
    );
    await clickKindTab(page, 'Tickets');
    await expect(
      page.getByRole('button', { name: 'Check-ins: 1 check-in' })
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
    await expect(style.getByText('Pick up to 3.')).toBeVisible();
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
      royalty.getByText('You earn 10% on resales after the 2% fee.')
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
      ends.getByRole('button', { name: '24h', exact: true })
    ).toBeVisible();
    await expect(
      ends.getByRole('button', { name: 'Clear', exact: true })
    ).toHaveCount(0);
    await expect(
      ends.getByRole('button', { name: 'No end', exact: true })
    ).toHaveCount(0);
    await ends.getByRole('button', { name: 'Close', exact: true }).click();
    await expect(ends).toBeHidden();

    await page.getByRole('button', { name: 'Sale: Now · Event end' }).click();
    const sale = page.getByRole('dialog', { name: 'Sale' });
    await expect(sale.getByText('When collectors can mint.')).toHaveCount(0);
    await expect(sale.getByText(/^Opens now\./)).toHaveCount(0);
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

  test('an earlier ticket close says postponing will not move it', async ({
    page,
  }) => {
    const hint = "Selling stops here; postponing won't move it.";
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
    await sale.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(sale).toBeHidden();
    await expect(page.getByText(hint)).toHaveCount(0);
  });

  test('a coupon sale with no close is the access end', async ({ page }) => {
    await openCreateDrop(page);
    await clickKindTab(page, 'Coupons');
    await expect(
      page.getByRole('button', { name: 'Sale: Now · Access end' })
    ).toBeVisible();

    await page.getByRole('button', { name: 'Sale: Now · Access end' }).click();
    const sale = page.getByRole('dialog', { name: 'Sale' });
    await expect(sale.getByText('When collectors can mint.')).toHaveCount(0);
    await expect(sale.getByText(/^Opens now\./)).toHaveCount(0);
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
      accessEnds.getByRole('button', { name: '30 days', exact: true })
    ).toBeVisible();
    await expect(
      accessEnds.getByRole('button', { name: 'Clear', exact: true })
    ).toHaveCount(0);
    await expect(
      accessEnds.getByRole('button', { name: 'No end', exact: true })
    ).toHaveCount(0);
    const todayLabel = await page.evaluate(() =>
      new Date().toLocaleDateString(undefined, {
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      })
    );
    await expect(
      accessEnds.getByRole('gridcell', { name: todayLabel, exact: true })
    ).toHaveAttribute('aria-current', 'date');
    await expect(
      accessEnds.getByRole('button', { name: 'Previous month' })
    ).toBeDisabled();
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
    const hint = 'Selling stops here; sold coupons last until access ends.';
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
    await sale.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(sale).toBeHidden();
    await expect(page.getByText(hint)).toHaveCount(0);
  });

  test('a membership sale stays open until an access end is set', async ({
    page,
  }) => {
    const hint = 'Selling stops here; sold passes last until access ends.';
    await openCreateDrop(page);
    await clickKindTab(page, 'Memberships');
    await expect(
      page.getByRole('button', { name: 'Sale: Now · No end' })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Sale: Now · No end' }).click();
    const sale = page.getByRole('dialog', { name: 'Sale' });
    await expect(sale.getByText('When collectors can mint.')).toHaveCount(0);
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

    await page
      .getByRole('group', { name: 'Access ends' })
      .getByRole('button', { name: /^Ends/ })
      .click();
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

    await page.getByRole('button', { name: /^Sale:/ }).click();
    const anchored = page.getByRole('dialog', { name: 'Sale' });
    await expect(anchored.getByText('When collectors can mint.')).toHaveCount(
      0
    );
    await expect(anchored.getByText(/^Opens now\./)).toHaveCount(0);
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
    await anchored.getByRole('button', { name: 'Done', exact: true }).click();
    await expect(anchored).toBeHidden();
    await expect(page.getByText(hint)).toHaveCount(0);
  });
});
