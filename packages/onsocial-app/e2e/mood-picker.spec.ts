import { expect, test, type Page, type Route } from '@playwright/test';
import { seedE2eWallet } from './helpers/collection-page';
import { COLLECTIBLES_VAULT_OWNER } from './helpers/collectibles-vault';
import {
  seedE2eMockSigner,
  stubE2eComposePrepare,
  stubNearRpcTxFinal,
} from './helpers/e2e-mock-signer';
import { e2eDropCollectionRow } from '../src/lib/e2e-graph-stubs';
import { setE2eGraphProfile } from './helpers/e2e-graph';
import {
  expectSignedVisitorGestures,
  openSignedVisitorProfile,
} from './helpers/signed-journey-chrome';
import {
  E2E_CHROME_TIMEOUT_MS,
  dismissNextDevOverlay,
  expectPortfolioIdentityOrSkip,
  gotoApp,
  openAccountMenu,
  openCustomizeFromMenu,
  openCustomizeSheet,
  openMoodSheetFromCustomize,
  openWalletFromDock,
  waitForPortfolioClientReady,
  walletPanelLocator,
} from './helpers';

async function clickVisibleClose(page: Page, name: string) {
  const button = page.getByRole('button', { name, exact: true }).last();
  if ((await button.count()) === 0 || !(await button.isVisible())) return;
  await button.click();
}

/** Close Moods, then Customize, with their close controls. */
async function closeMoodPickerSheets(page: Page) {
  const moods = page.getByRole('dialog', { name: /^Moods$/ });
  if (await moods.isVisible()) {
    await clickVisibleClose(page, 'Close moods');
    await expect(moods).toBeHidden({ timeout: E2E_CHROME_TIMEOUT_MS });
  }
  const customize = page.getByRole('dialog', { name: /^Customize$/ });
  if (await customize.isVisible()) {
    await clickVisibleClose(page, 'Close customize');
    await expect(customize).toBeHidden({ timeout: E2E_CHROME_TIMEOUT_MS });
  }
}

async function closeOpenWallet(page: Page) {
  const wallet = walletPanelLocator(page);
  if (!(await wallet.isVisible())) return;
  await wallet
    .getByRole('button', { name: 'Close', exact: true })
    .first()
    .click();
  await expect(wallet).toBeHidden({ timeout: E2E_CHROME_TIMEOUT_MS });
}

/** Reuse Customize only while its panel is open. A closing panel ignores clicks. */
async function customizeAfterSave(page: Page) {
  const customize = page.locator(
    '.glass-sheet-panel.customize-sheet-panel.is-open'
  );
  // A mood preview closes the wallet whenever it opens, so wait until save
  // has dismissed the preview bar.
  await expect(page.locator('.portfolio-mood-preview-bar')).toBeHidden({
    timeout: E2E_CHROME_TIMEOUT_MS,
  });
  if (await customize.isVisible()) return customize;
  const wallet = walletPanelLocator(page);
  if (await wallet.isVisible()) {
    await openAccountMenu(page);
    return openCustomizeFromMenu(page);
  }
  return openCustomizeSheet(page);
}

const GREENGHOST_SONG_ID = 'onsocial-music-album-1-2elrg0';
const GREENGHOST_SONG_TITLE = 'Onsocial music album';
const BERRY_SONG_ID = 'onsocial-music-album-1';
const BERRY_SONG_TITLE = 'Onsocial music album #1';
const DAO_ACCOUNT = 'governance.onsocial.testnet';

function nearViewResult(value: unknown) {
  const bytes = Array.from(Buffer.from(JSON.stringify(value), 'utf8'));
  return {
    jsonrpc: '2.0',
    id: 'onsocial-bff',
    result: { result: bytes },
  };
}

function pinAlbumRow(opts: {
  collectionId: string;
  title: string;
  creatorId: string;
}) {
  const base = e2eDropCollectionRow('night-drive');
  const template = JSON.parse(base.metadataTemplate) as { title?: string };
  template.title = opts.title;
  return {
    ...base,
    collectionId: opts.collectionId,
    title: opts.title,
    creatorId: opts.creatorId,
    metadataTemplate: JSON.stringify(template),
  };
}

/** Creator catalog + pin lookup so Customize can name a song without live Graph. */
async function stubPinCatalog(
  page: Page,
  opts: { creatorId: string; collectionId: string; title: string }
) {
  const row = pinAlbumRow(opts);
  await page.route('**/api/onapi/data/get-one**', async (route) => {
    const url = new URL(route.request().url());
    const accountId = url.searchParams.get('accountId');
    if (
      url.searchParams.get('key') !== 'page/main' ||
      (accountId && accountId !== opts.creatorId)
    ) {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        deleted: false,
        value: { face: { songId: opts.collectionId } },
      }),
    });
  });
  await page.route('**/api/onapi/graph/query', async (route) => {
    const raw = route.request().postData() ?? '';
    let query = '';
    let collectionId = '';
    let accountId = opts.creatorId;
    try {
      const body = JSON.parse(raw) as {
        query?: string;
        variables?: { collectionId?: string; accountId?: string };
      };
      query = String(body.query ?? '');
      collectionId = String(body.variables?.collectionId ?? '');
      accountId = String(body.variables?.accountId ?? opts.creatorId);
    } catch {
      query = raw;
    }
    if (query.includes('query PageConfig(')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            pagesCurrent: [
              {
                accountId,
                dataId: 'main',
                value: JSON.stringify({
                  face: { songId: opts.collectionId },
                }),
                blockHeight: 1,
                blockTimestamp: 1,
                operation: 'set',
              },
            ],
          },
        }),
      });
      return;
    }
    if (
      query.includes('ScarcesCollectionsCurrent') &&
      !query.includes('ScarcesCollectionsCurrentByIds')
    ) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: { scarcesCollectionsCurrent: [row] },
        }),
      });
      return;
    }
    if (
      query.includes('ScarcesCollectionCurrent') &&
      !query.includes('ScarcesCollectionsCurrent')
    ) {
      const match = [
        { ...row, collectionId: collectionId || opts.collectionId },
      ];
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: { scarcesCollectionsCurrent: match },
        }),
      });
      return;
    }
    if (query.includes('ScarcesOwnedBy')) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data: { scarcesTokenOwners: [] } }),
      });
      return;
    }
    await route.continue();
  });
}

async function stubDaoCouncilCall(page: Page) {
  await page.route('**/api/near/rpc', async (route: Route) => {
    let method = '';
    let accountId = '';
    try {
      const raw = route.request().postData() ?? '{}';
      const body = JSON.parse(raw) as {
        params?: { method_name?: string; account_id?: string };
      };
      method = body.params?.method_name ?? '';
      accountId = body.params?.account_id ?? '';
    } catch {
      await route.continue();
      return;
    }
    if (method === 'delegation_balance_of' && accountId === DAO_ACCOUNT) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(nearViewResult('0')),
      });
      return;
    }
    if (accountId === 'token.onsocial.testnet' && method === 'ft_balance_of') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(nearViewResult('0')),
      });
      return;
    }
    if (
      accountId === 'staking-governance.onsocial.testnet' &&
      (method === 'get_user' ||
        method === 'storage_balance_of' ||
        method === 'storage_balance_bounds')
    ) {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          nearViewResult({
            storage_used: 0,
            near_amount: '0',
            vote_amount: '0',
            next_action_timestamp: '0',
            delegated_amounts: [],
          })
        ),
      });
      return;
    }
    if (method === 'get_policy' && (!accountId || accountId === DAO_ACCOUNT)) {
      accountId = DAO_ACCOUNT;
    }
    if (accountId !== DAO_ACCOUNT) {
      await route.continue();
      return;
    }
    if (method === 'get_staking_contract') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          nearViewResult('staking-governance.onsocial.testnet')
        ),
      });
      return;
    }
    if (method === 'get_policy') {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify(
          nearViewResult({
            roles: [
              {
                name: 'council',
                kind: { Group: [COLLECTIBLES_VAULT_OWNER] },
                permissions: [
                  '*:VoteApprove',
                  '*:VoteReject',
                  '*:VoteRemove',
                  '*:AddProposal',
                ],
              },
            ],
          })
        ),
      });
      return;
    }
    await route.continue();
  });
}

/**
 * Pin `page/main.mood` the same way the Signature ink test and messages
 * peer-mood stub do: cookie fixture for SSR/graph, get-one for the client
 * soft-fill. `links` leaves mood unset so the sheet starts on Protocol.
 */
async function stubStartingMood(page: Page, moodId = 'protocol') {
  await setE2eGraphProfile(page, 'links');
  await page.route('**/api/onapi/data/get-one**', async (route) => {
    const url = new URL(route.request().url());
    if (url.searchParams.get('key') !== 'page/main') {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        deleted: false,
        value: { mood: { id: moodId, since: 1 } },
      }),
    });
  });
}

const BUILT_IN_ROWS = [
  'Protocol',
  'Lead',
  'Business',
  'Noir',
  'Creative',
  'Celebration',
  'Build',
  'Journal',
] as const;

const FINISH_MOOD_IDS = new Set([
  'summer',
  'autumn',
  'winter',
  'spring',
  'gold',
  'glass',
  'carbon',
  'holographic',
]);

type CssRgba = { r: number; g: number; b: number; a: number };

function parseCssColor(value: string): CssRgba {
  const hex = value.trim().match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const raw = Number.parseInt(hex[1], 16);
    return {
      r: (raw >> 16) & 255,
      g: (raw >> 8) & 255,
      b: raw & 255,
      a: 1,
    };
  }
  const rgb = value
    .trim()
    .match(
      /^rgba?\(\s*([\d.]+)(?:\s*,\s*|\s+)([\d.]+)(?:\s*,\s*|\s+)([\d.]+)(?:\s*[,/]\s*([\d.]+))?\s*\)$/i
    );
  if (rgb) {
    return {
      r: Number(rgb[1]),
      g: Number(rgb[2]),
      b: Number(rgb[3]),
      a: rgb[4] === undefined ? 1 : Number(rgb[4]),
    };
  }
  const srgb = value
    .trim()
    .match(
      /^color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+))?\s*\)$/i
    );
  if (!srgb) {
    throw new Error(`unparsed color: ${value}`);
  }
  return {
    r: Number(srgb[1]) * 255,
    g: Number(srgb[2]) * 255,
    b: Number(srgb[3]) * 255,
    a: srgb[4] === undefined ? 1 : Number(srgb[4]),
  };
}

function compositeCss(fg: CssRgba, bg: CssRgba): CssRgba {
  const a = fg.a + bg.a * (1 - fg.a);
  if (a === 0) return { r: 0, g: 0, b: 0, a: 0 };
  return {
    r: (fg.r * fg.a + bg.r * bg.a * (1 - fg.a)) / a,
    g: (fg.g * fg.a + bg.g * bg.a * (1 - fg.a)) / a,
    b: (fg.b * fg.a + bg.b * bg.a * (1 - fg.a)) / a,
    a,
  };
}

function cssLuminance(color: CssRgba): number {
  const channel = (value: number) => {
    const s = value / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return (
    0.2126 * channel(color.r) +
    0.7152 * channel(color.g) +
    0.0722 * channel(color.b)
  );
}

function cssContrast(a: CssRgba, b: CssRgba): number {
  const left = cssLuminance(a);
  const right = cssLuminance(b);
  return (Math.max(left, right) + 0.05) / (Math.min(left, right) + 0.05);
}

test.describe('mood picker', () => {
  test.beforeEach(async ({ page }) => {
    await stubStartingMood(page);
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}`);
    await expectPortfolioIdentityOrSkip(page, COLLECTIBLES_VAULT_OWNER);
    await dismissNextDevOverlay(page);
  });

  test('lists every built-in mood and the premium store sections', async ({
    page,
  }) => {
    const customizeSheet = await openCustomizeSheet(page);
    const moodSheet = await openMoodSheetFromCustomize(page, customizeSheet);

    for (const label of BUILT_IN_ROWS) {
      await expect(
        moodSheet.getByRole('button', { name: new RegExp(`^${label}`) })
      ).toBeVisible();
    }
    for (const title of [
      'Presence',
      'Expression',
      'Voice',
      'Finishes',
      'Voices',
    ]) {
      await expect(moodSheet.getByText(title, { exact: true })).toBeVisible();
    }
    await expect(
      moodSheet.getByRole('button', { name: /^Terminal/ })
    ).toBeVisible();
    await expect(
      moodSheet.getByRole('button', { name: /Close moods/i })
    ).toBeVisible();

    // Expired seasonal moods stay hidden.
    await expect(
      moodSheet.getByRole('button', { name: /^Summer/ })
    ).toHaveCount(0);
  });

  test('each row renders in its own mood with a readable accent', async ({
    page,
  }) => {
    const customizeSheet = await openCustomizeSheet(page);
    const moodSheet = await openMoodSheetFromCustomize(page, customizeSheet);
    const noirRow = moodSheet.getByRole('button', { name: /^Noir/ });
    const accent = await noirRow.evaluate((el) =>
      getComputedStyle(el).getPropertyValue('--mood-preset-accent').trim()
    );
    expect(accent).toBeTruthy();

    await page.emulateMedia({ colorScheme: 'light' });
    const accentLight = await noirRow.evaluate((el) =>
      getComputedStyle(el).getPropertyValue('--mood-preset-accent-light').trim()
    );
    expect(accentLight).toBeTruthy();
    expect(accentLight).not.toBe(accent);
  });

  test('tapping a mood opens live preview with cancel returning to the sheet', async ({
    page,
  }) => {
    const customizeSheet = await openCustomizeSheet(page);
    const moodSheet = await openMoodSheetFromCustomize(page, customizeSheet);
    await moodSheet.getByRole('button', { name: /^Noir/ }).click();

    const bar = page.locator('.portfolio-mood-preview-bar');
    await bar.waitFor({ state: 'visible', timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(bar.getByRole('button', { name: /Cancel/i })).toBeVisible();
    await expect(bar.getByRole('button', { name: /Save/i })).toBeVisible();
    await expect(walletPanelLocator(page)).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: /Customize/i })).toHaveCount(
      0
    );

    await bar.getByRole('button', { name: /Cancel/i }).click();
    await expect(
      page.getByRole('dialog', { name: /Customize/i })
    ).toBeVisible();
    await expect(walletPanelLocator(page)).toBeVisible();
  });

  test('layout choice opens the face preview bar', async ({ page }) => {
    const customizeSheet = await openCustomizeSheet(page);
    const card = customizeSheet.getByRole('button', {
      name: 'Card',
      exact: true,
    });
    const cover = customizeSheet.getByRole('button', {
      name: 'Cover',
      exact: true,
    });
    await expect(card).toBeVisible();
    await expect(cover).toBeVisible();
    await expect(
      customizeSheet.getByText('Save from the bar when it looks right.')
    ).toHaveCount(0);

    const cardPressed = await card.getAttribute('aria-pressed');
    if (cardPressed === 'true') {
      await cover.click();
    } else {
      await card.click();
    }

    const layoutBar = page.locator(
      '.portfolio-face-preview-bar:not(.portfolio-mood-preview-bar)'
    );
    await layoutBar.waitFor({
      state: 'visible',
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect(
      layoutBar.getByRole('button', { name: /Cancel/i })
    ).toBeVisible();
    await expect(
      layoutBar.getByRole('button', { name: /Save/i })
    ).toBeVisible();
    await expect(walletPanelLocator(page)).toHaveCount(0);
    await expect(page.getByRole('dialog', { name: /Customize/i })).toHaveCount(
      0
    );

    await layoutBar.getByRole('button', { name: /Cancel/i }).click();
    await expect(
      page.getByRole('dialog', { name: /Customize/i })
    ).toBeVisible();
    await expect(walletPanelLocator(page)).toBeVisible();
  });

  test('Customize names a saved pin and keeps the Account row unlabeled', async ({
    page,
  }) => {
    await stubPinCatalog(page, {
      creatorId: COLLECTIBLES_VAULT_OWNER,
      collectionId: GREENGHOST_SONG_ID,
      title: GREENGHOST_SONG_TITLE,
    });
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}`);
    await expectPortfolioIdentityOrSkip(page, COLLECTIBLES_VAULT_OWNER);
    await dismissNextDevOverlay(page);
    const customizeSheet = await openCustomizeSheet(page);
    await expect(
      customizeSheet.getByText('Saved', { exact: true })
    ).toHaveCount(0);
    await expect(
      customizeSheet.getByText('Change', { exact: true })
    ).toHaveCount(0);
    await expect(
      customizeSheet.getByText('Save from the bar when it looks right.')
    ).toHaveCount(0);

    const songRow = customizeSheet
      .locator('button.customize-pin-summary')
      .first();
    await expect(songRow).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(songRow).not.toHaveText(/Saved/);
    await expect
      .poll(async () =>
        (await songRow.innerText()).replace(/\u00a0/g, '').trim()
      )
      .toMatch(new RegExp(GREENGHOST_SONG_TITLE));

    await songRow.click();
    const songSheet = page.getByRole('dialog', { name: 'Song' });
    await expect(songSheet).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(
      songSheet.getByRole('button', { name: 'No song' })
    ).toBeVisible();
    await expect(
      songSheet.getByRole('button', { name: 'Save' })
    ).toBeDisabled();
    await songSheet.getByRole('button', { name: 'No song' }).click();
    await expect(songSheet.getByRole('button', { name: 'Save' })).toBeEnabled();
    await songSheet.getByRole('button', { name: /Close song/i }).click();
    await expect(songSheet).toBeHidden({ timeout: E2E_CHROME_TIMEOUT_MS });

    const bookLabel = customizeSheet.locator('.customize-sheet-label', {
      hasText: /^Book$/,
    });
    if ((await bookLabel.count()) > 0) {
      const bookRow = customizeSheet
        .locator('.customize-sheet-section')
        .filter({ has: bookLabel })
        .locator('button.customize-pin-summary');
      await expect(bookRow).toBeVisible();
      await expect(bookRow).not.toHaveText(/Saved/);
      await expect(bookRow).not.toHaveText(/^\s*$/);
    }

    await customizeSheet
      .getByRole('button', { name: /Close customize/i })
      .click();
    await expect(walletPanelLocator(page)).toBeVisible();
    await openAccountMenu(page);
    const accountMenu = page.getByRole('dialog', { name: 'Account' });
    await expect(
      accountMenu.getByRole('button', { name: /Customize page/i })
    ).toBeVisible();
    await expect(accountMenu.getByText('Mood, layout, song')).toHaveCount(0);
  });

  test('Berry locked Gold shows the price and Unlock on the preview bar', async ({
    page,
  }) => {
    await seedE2eWallet(page, 'berrysamba.testnet');
    await gotoApp(page, '/@berrysamba.testnet');
    await expectPortfolioIdentityOrSkip(page, 'berrysamba.testnet');
    await dismissNextDevOverlay(page);

    const customizeSheet = await openCustomizeSheet(page);
    const moodSheet = await openMoodSheetFromCustomize(page, customizeSheet);
    const goldRow = moodSheet.getByRole('button', { name: /^Gold/ });
    await expect(goldRow).toBeVisible();
    await expect(goldRow.getByText('250 SOCIAL')).toBeVisible();

    await goldRow.click();
    const bar = page.locator('.portfolio-mood-preview-bar');
    await bar.waitFor({ state: 'visible', timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(
      bar.getByRole('button', { name: 'Unlock · 250' })
    ).toBeVisible();
    await bar.getByRole('button', { name: /Cancel/i }).click();
    await expect(
      page.getByRole('dialog', { name: /Customize/i })
    ).toBeVisible();
  });

  test('Berry locked Holographic shows the price and Unlock on the preview bar', async ({
    page,
  }) => {
    await seedE2eWallet(page, 'berrysamba.testnet');
    await gotoApp(page, '/@berrysamba.testnet');
    await expectPortfolioIdentityOrSkip(page, 'berrysamba.testnet');
    await dismissNextDevOverlay(page);

    const customizeSheet = await openCustomizeSheet(page);
    const moodSheet = await openMoodSheetFromCustomize(page, customizeSheet);
    const holoRow = moodSheet.getByRole('button', { name: /^Holographic/ });
    await expect(holoRow).toBeVisible();
    await expect(holoRow.getByText('350 SOCIAL')).toBeVisible();

    await holoRow.click();
    const bar = page.locator('.portfolio-mood-preview-bar');
    await bar.waitFor({ state: 'visible', timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(
      bar.getByRole('button', { name: 'Unlock · 350' })
    ).toBeVisible();
    await bar.getByRole('button', { name: /Cancel/i }).click();
    await expect(
      page.getByRole('dialog', { name: /Customize/i })
    ).toBeVisible();
  });

  test('Holographic name stays foil letters in light theme and reduced motion', async ({
    page,
  }) => {
    const customizeSheet = await openCustomizeSheet(page);
    const moodSheet = await openMoodSheetFromCustomize(page, customizeSheet);
    await moodSheet.getByRole('button', { name: /^Holographic/ }).click();

    const bar = page.locator('.portfolio-mood-preview-bar');
    await bar.waitFor({ state: 'visible', timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(bar.getByText('Holographic')).toBeVisible();

    const name = page.locator('.portfolio-name');
    await expect(name).toBeVisible();
    await expect
      .poll(async () =>
        name.evaluate((el) => getComputedStyle(el).backgroundClip)
      )
      .toBe('text');
    await expect
      .poll(async () =>
        name.evaluate((el) => {
          const cs = getComputedStyle(el);
          return `${cs.animationName}|${cs.backgroundSize}`;
        })
      )
      .toBe('mood-finish-holo-name-glow|200% 100%');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect
      .poll(async () =>
        name.evaluate((el) => {
          const cs = getComputedStyle(el);
          return `${cs.backgroundClip}|${cs.animationName}`;
        })
      )
      .toBe('text|none');

    await page.evaluate(() => {
      document.documentElement.setAttribute('data-theme', 'light');
    });
    await expect
      .poll(async () =>
        name.evaluate((el) =>
          getComputedStyle(el).getPropertyValue('--holo-name-cyan').trim()
        )
      )
      .toMatch(/^(?:rgb\(0 92 128\)|#005c80)$/);
    await expect
      .poll(async () =>
        name.evaluate((el) => getComputedStyle(el).backgroundClip)
      )
      .toBe('text');

    await bar.getByRole('button', { name: /Cancel/i }).click();
    await expect(
      page.getByRole('dialog', { name: /Customize/i })
    ).toBeVisible();
  });

  test('DAO council Propose mood names treasury spend and Gold treasury gate', async ({
    page,
  }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await stubDaoCouncilCall(page);
    await gotoApp(page, '/@governance.onsocial.testnet');
    await expectPortfolioIdentityOrSkip(page, 'governance.onsocial.testnet');
    await waitForPortfolioClientReady(page);
    await dismissNextDevOverlay(page);

    const tools = page.getByRole('navigation', { name: 'DAO tools' });
    await tools.getByRole('button', { name: 'Manage' }).click();
    const manageDialog = page.getByRole('dialog', { name: 'Manage' });
    await expect(manageDialog).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const proposeMood = manageDialog.getByRole('menuitem', {
      name: /Propose mood/i,
    });
    await expect(proposeMood).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await proposeMood.click();

    const moodSheet = page.getByRole('dialog', { name: 'Propose mood' });
    await expect(moodSheet).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(
      moodSheet.getByText('Paid moods spend treasury SOCIAL.')
    ).toBeVisible();
    await expect(
      moodSheet.getByRole('button', { name: /Close propose mood/i })
    ).toBeVisible();

    const goldRow = moodSheet.getByRole('button', { name: /^Gold/ });
    await expect(goldRow).toBeVisible();
    await goldRow.click();
    const bar = page.locator('.portfolio-mood-preview-bar');
    await bar.waitFor({ state: 'visible', timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(
      bar.getByRole('button', {
        name: /Need 250 SOCIAL|Propose unlock · 250/,
      })
    ).toBeVisible();
    await bar.getByRole('button', { name: /Cancel/i }).click();
    await expect(moodSheet).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });

    const holoRow = moodSheet.getByRole('button', { name: /^Holographic/ });
    await expect(holoRow).toBeVisible();
    await expect(holoRow.getByText('350 SOCIAL')).toBeVisible();
    await holoRow.click();
    await bar.waitFor({ state: 'visible', timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(
      bar.getByRole('button', {
        name: /Need 350 SOCIAL|Propose unlock · 350/,
      })
    ).toBeVisible();
  });

  test('Berry song picker names the album', async ({ page }) => {
    await seedE2eWallet(page, 'berrysamba.testnet');
    await stubPinCatalog(page, {
      creatorId: 'berrysamba.testnet',
      collectionId: BERRY_SONG_ID,
      title: BERRY_SONG_TITLE,
    });
    await gotoApp(page, '/@berrysamba.testnet');
    await expectPortfolioIdentityOrSkip(page, 'berrysamba.testnet');
    await dismissNextDevOverlay(page);

    const customizeSheet = await openCustomizeSheet(page);
    const songRow = customizeSheet
      .locator('button.customize-pin-summary')
      .first();
    await expect(songRow).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(songRow).not.toHaveText(/Saved/);
    await songRow.click();

    const songSheet = page.getByRole('dialog', { name: 'Song' });
    await expect(songSheet).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(
      songSheet.getByRole('button', { name: /Onsocial music album #1/i })
    ).toBeVisible();
  });
});

test.describe('mood picker after save', () => {
  test.beforeEach(async ({ page }) => {
    await stubStartingMood(page);
  });

  test('Customize mood row stays compact, like Moods', async ({ page }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}`);
    await expectPortfolioIdentityOrSkip(page, COLLECTIBLES_VAULT_OWNER);
    await dismissNextDevOverlay(page);

    const customizeSheet = await openCustomizeSheet(page);
    const label = customizeSheet.locator(
      '.customize-mood-option .mood-sheet-item-label'
    );
    await expect(label).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const measured = await label.evaluate((el) => {
      const cs = getComputedStyle(el);
      const after = getComputedStyle(el, '::after');
      return {
        fontSize: Number.parseFloat(cs.fontSize),
        afterContent: after.content,
        afterDisplay: after.display,
      };
    });
    expect(measured.fontSize).toBeLessThanOrEqual(14);
    expect(
      measured.afterContent === 'none' || measured.afterDisplay === 'none'
    ).toBe(true);
  });

  test('Terminal preview keeps the prompt, ~/ handle, and compact picker row', async ({
    page,
  }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}`);
    await expectPortfolioIdentityOrSkip(page, COLLECTIBLES_VAULT_OWNER);
    await dismissNextDevOverlay(page);

    const customizeSheet = await openCustomizeSheet(page);
    const moodSheet = await openMoodSheetFromCustomize(page, customizeSheet);
    const terminalRow = moodSheet.locator(
      ".mood-sheet-item[data-mood='terminal']"
    );
    await expect(terminalRow).toBeVisible();
    const rowLabel = terminalRow.locator('.mood-sheet-item-label');
    const row = await rowLabel.evaluate((el) => ({
      fontSize: Number.parseFloat(getComputedStyle(el).fontSize),
      before: getComputedStyle(el, '::before').content,
    }));
    expect(row.fontSize).toBeLessThanOrEqual(14);
    expect(['none', 'normal', '""']).toContain(row.before);
    await expect(terminalRow).toContainText(
      'Phosphor session — prompt line and mono type.'
    );

    await terminalRow.click();
    const bar = page.locator('.portfolio-mood-preview-bar');
    await bar.waitFor({ state: 'visible', timeout: E2E_CHROME_TIMEOUT_MS });
    const frame = page.locator(".portfolio-frame[data-mood='terminal']");
    await expect(frame).toBeVisible();
    await expect(frame.locator('.portfolio-handle')).toHaveText(
      `~/${COLLECTIBLES_VAULT_OWNER}`
    );
    const prompt = await frame
      .locator('.portfolio-name')
      .evaluate((el) => getComputedStyle(el, '::before').content);
    expect(prompt).toContain('>');

    await bar.getByRole('button', { name: /Cancel/i }).click();
    await expect(
      page.getByRole('dialog', { name: /Customize/i })
    ).toBeVisible();
  });

  test('Lead Edit profile handle matches the face meta color and light signals stay readable', async ({
    page,
  }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}`);
    await expectPortfolioIdentityOrSkip(page, COLLECTIBLES_VAULT_OWNER);
    await dismissNextDevOverlay(page);

    const frame = page.locator('.portfolio-frame').first();
    await frame.evaluate((el) => el.setAttribute('data-mood', 'lead'));
    await page.evaluate(() =>
      document.documentElement.setAttribute('data-theme', 'light')
    );
    const signals = await frame.evaluate((el) => {
      const read = (name: string) =>
        getComputedStyle(el).getPropertyValue(name).trim();
      return {
        standing: read('--signal-standing'),
        source: read('--mood-signal-standing'),
        value: (() => {
          const value = el.querySelector(
            '.signal-group-standing .signal-value'
          );
          return value ? getComputedStyle(value).color : null;
        })(),
      };
    });
    expect(signals.standing).not.toBe(signals.source);
    expect(signals.standing).toContain('55%');
    if (signals.value) {
      expect(signals.value).not.toBe('rgba(149, 170, 184, 0.95)');
    }

    await openWalletFromDock(page);
    await openAccountMenu(page);
    const accountMenu = page.getByRole('dialog', { name: 'Account' });
    await accountMenu.getByRole('button', { name: /Edit profile/ }).click();
    const editor = page.getByRole('dialog', { name: 'Edit profile' });
    await expect(editor).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const slide = editor.locator('.profile-edit-slide');
    await slide.evaluate((el) => el.setAttribute('data-mood', 'lead'));
    const handle = editor.locator('.account-editor-handle');
    await expect(handle).toBeVisible();
    const colors = await handle.evaluate((el) => {
      el.style.transition = 'none';
      const probe = document.createElement('span');
      probe.style.color = 'var(--portfolio-meta-color)';
      el.appendChild(probe);
      const meta = getComputedStyle(probe).color;
      probe.remove();
      return {
        editor: getComputedStyle(el).color,
        meta,
      };
    });
    expect(colors.editor).toBe(colors.meta);
    expect(colors.editor).not.toBe('rgba(17, 19, 24, 0.42)');
  });

  test('Noir Edit profile handle matches the face meta color and light signals stay readable', async ({
    page,
  }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await setE2eGraphProfile(page, 'links');
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}`);
    await expectPortfolioIdentityOrSkip(page, COLLECTIBLES_VAULT_OWNER);
    await dismissNextDevOverlay(page);

    const frame = page.locator('.portfolio-frame').first();
    await frame.evaluate((el) => el.setAttribute('data-mood', 'noir'));
    await page.evaluate(() =>
      document.documentElement.setAttribute('data-theme', 'light')
    );
    const signals = await frame.evaluate((el) => {
      const read = (name: string) =>
        getComputedStyle(el).getPropertyValue(name).trim();
      return {
        standing: read('--signal-standing'),
        source: read('--mood-signal-standing'),
      };
    });
    expect(signals.standing).not.toBe(signals.source);
    expect(signals.standing).toContain('50%');

    const icon = frame
      .locator('.portfolio-link > .portfolio-link-icon')
      .first();
    if ((await icon.count()) > 0) {
      const iconColor = await icon.evaluate((el) => {
        el.style.transition = 'none';
        return getComputedStyle(el).color;
      });
      expect(iconColor).toBe('rgb(75, 85, 100)');
    }

    await expect(frame.locator('.portfolio-name').first()).toHaveCSS(
      'filter',
      'grayscale(1)'
    );

    const openPage = page.getByRole('button', { name: 'Open page' });
    await expect(openPage).toBeVisible();
    await openPage.click();
    const drawer = page.locator('.page-drawer-panel');
    await expect(drawer).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect
      .poll(async () =>
        drawer.locator('.page-drawer-name').evaluate((el) => {
          el.closest('.page-drawer-panel')?.setAttribute('data-mood', 'noir');
          return getComputedStyle(el).filter;
        })
      )
      .toBe('grayscale(1)');
    const joinedArrow = drawer.locator('.page-drawer-joined-arrow');
    await expect(joinedArrow).toBeVisible();
    await expect(joinedArrow).toHaveCSS('opacity', '0.4');
    const postName = drawer.locator('.post-identity-name').first();
    if ((await postName.count()) > 0) {
      await expect(postName).toHaveCSS('filter', 'grayscale(1)');
    }
    const postBody = drawer.locator('.post-card-body').first();
    if ((await postBody.count()) > 0) {
      await expect(postBody).toHaveCSS('filter', 'grayscale(1)');
    }
    const drawerMark = drawer.locator('.protocol-identity-mark').first();
    const faceMark = frame
      .locator(
        '.portfolio-identity .portfolio-handle-marks .protocol-identity-mark'
      )
      .first();
    if ((await drawerMark.count()) > 0 && (await faceMark.count()) > 0) {
      await expect
        .poll(async () =>
          drawerMark.evaluate((el) => {
            el.style.transition = 'none';
            return getComputedStyle(el).color;
          })
        )
        .toBe(
          await faceMark.evaluate((el) => {
            el.style.transition = 'none';
            return getComputedStyle(el).color;
          })
        );
    }
    await drawer.getByRole('button', { name: 'Close page' }).click();
    await expect(drawer).toBeHidden();

    await openWalletFromDock(page);
    await openAccountMenu(page);
    const accountMenu = page.getByRole('dialog', { name: 'Account' });
    await accountMenu.getByRole('button', { name: /Edit profile/ }).click();
    const editor = page.getByRole('dialog', { name: 'Edit profile' });
    await expect(editor).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const slide = editor.locator('.profile-edit-slide');
    await slide.evaluate((el) => el.setAttribute('data-mood', 'noir'));
    const handle = editor.locator('.account-editor-handle');
    await expect(handle).toBeVisible();
    const colors = await handle.evaluate((el) => {
      el.style.transition = 'none';
      const probe = document.createElement('span');
      probe.style.color = 'var(--portfolio-meta-color)';
      el.appendChild(probe);
      const meta = getComputedStyle(probe).color;
      probe.remove();
      return {
        editor: getComputedStyle(el).color,
        meta,
      };
    });
    expect(colors.editor).toBe(colors.meta);
    expect(colors.editor).not.toBe('rgba(17, 19, 24, 0.42)');

    const person = editor.getByRole('radio', { name: 'Person' });
    if ((await person.count()) > 0 && (await person.isChecked())) {
      const chipColor = await person.evaluate(
        (el) => getComputedStyle(el).color
      );
      expect(chipColor).not.toBe('rgba(131, 221, 191, 0.95)');
    }
  });

  test('Creative Edit profile handle matches the face meta color and light signals stay readable', async ({
    page,
  }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await setE2eGraphProfile(page, 'links');
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}`);
    await expectPortfolioIdentityOrSkip(page, COLLECTIBLES_VAULT_OWNER);
    await dismissNextDevOverlay(page);

    const frame = page.locator('.portfolio-frame').first();
    await frame.evaluate((el) => el.setAttribute('data-mood', 'creative'));
    await page.evaluate(() =>
      document.documentElement.setAttribute('data-theme', 'light')
    );
    const signals = await frame.evaluate((el) => {
      const read = (name: string) =>
        getComputedStyle(el).getPropertyValue(name).trim();
      return {
        standing: read('--signal-standing'),
        source: read('--mood-signal-standing'),
      };
    });
    expect(signals.standing).not.toBe(signals.source);
    expect(signals.standing).toContain('50%');

    const arrow = frame
      .locator('.portfolio-signals .signal-metric-arrow')
      .first();
    if ((await arrow.count()) > 0) {
      await expect(arrow).toHaveCSS('opacity', '1');
    }

    const roleIcon = frame
      .locator(
        '.portfolio-identity .portfolio-handle-marks .protocol-identity-mark'
      )
      .first();
    if ((await roleIcon.count()) > 0) {
      const roleColor = await roleIcon.evaluate((el) => {
        el.style.transition = 'none';
        return getComputedStyle(el).color;
      });
      expect(roleColor).toMatch(/0\.5\)/);
    }

    const openPage = page.getByRole('button', { name: 'Open page' });
    if ((await openPage.count()) > 0) {
      await openPage.click();
      const drawer = page.locator('.page-drawer-panel');
      await expect(drawer).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
      await drawer.evaluate((el) => el.setAttribute('data-mood', 'creative'));
      const handle = drawer.locator('.post-identity-handle').first();
      if ((await handle.count()) > 0) {
        await expect
          .poll(async () =>
            handle.evaluate((el) => el.scrollWidth - el.clientWidth)
          )
          .toBeLessThanOrEqual(1);
        const handleColor = await handle.evaluate((el) => {
          el.style.transition = 'none';
          return getComputedStyle(el).color;
        });
        expect(handleColor).toMatch(/0\.68\)/);
      }
      const image = drawer.locator('img').first();
      if ((await image.count()) > 0) {
        const filter = await image.evaluate(
          (el) => getComputedStyle(el).filter
        );
        expect(filter).not.toContain('grayscale');
      }
      await drawer.getByRole('button', { name: 'Close page' }).click();
      await expect(drawer).toBeHidden();
    }

    await openWalletFromDock(page);
    await openAccountMenu(page);
    const accountMenu = page.getByRole('dialog', { name: 'Account' });
    await accountMenu.getByRole('button', { name: /Edit profile/ }).click();
    const editor = page.getByRole('dialog', { name: 'Edit profile' });
    await expect(editor).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const slide = editor.locator('.profile-edit-slide');
    await slide.evaluate((el) => el.setAttribute('data-mood', 'creative'));
    const editorHandle = editor.locator('.account-editor-handle');
    await expect(editorHandle).toBeVisible();
    const colors = await editorHandle.evaluate((el) => {
      el.style.transition = 'none';
      const probe = document.createElement('span');
      probe.style.color = 'var(--portfolio-meta-color)';
      el.appendChild(probe);
      const meta = getComputedStyle(probe).color;
      probe.remove();
      return {
        editor: getComputedStyle(el).color,
        meta,
      };
    });
    expect(colors.editor).toBe(colors.meta);
    expect(colors.editor).not.toBe('rgba(17, 19, 24, 0.42)');

    const basedIn = editor
      .locator('.account-editor-org-meta-placeholder')
      .first();
    if ((await basedIn.count()) > 0) {
      const placeholderColor = await basedIn.evaluate((el) => {
        el.style.transition = 'none';
        return getComputedStyle(el).color;
      });
      expect(placeholderColor).toMatch(/0\.68\)/);
    }
  });

  test('Celebration Edit profile handle matches the face meta color and light signals stay readable', async ({
    page,
  }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await setE2eGraphProfile(page, 'links');
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}`);
    await expectPortfolioIdentityOrSkip(page, COLLECTIBLES_VAULT_OWNER);
    await dismissNextDevOverlay(page);

    const frame = page.locator('.portfolio-frame').first();
    await frame.evaluate((el) => el.setAttribute('data-mood', 'celebration'));
    await page.evaluate(() =>
      document.documentElement.setAttribute('data-theme', 'light')
    );
    const signals = await frame.evaluate((el) => {
      const read = (name: string) =>
        getComputedStyle(el).getPropertyValue(name).trim();
      return {
        standing: read('--signal-standing'),
        source: read('--mood-signal-standing'),
      };
    });
    expect(signals.standing).not.toBe(signals.source);
    expect(signals.standing).toContain('50%');

    const arrow = frame
      .locator('.portfolio-signals .signal-metric-arrow')
      .first();
    if ((await arrow.count()) > 0) {
      await expect(arrow).toHaveCSS('opacity', '1');
    }

    const roleIcon = frame
      .locator(
        '.portfolio-identity .portfolio-handle-marks .protocol-identity-mark'
      )
      .first();
    if ((await roleIcon.count()) > 0) {
      const roleColor = await roleIcon.evaluate((el) => {
        el.style.transition = 'none';
        return getComputedStyle(el).color;
      });
      expect(roleColor).toMatch(/0\.5\)/);
    }

    const openPage = page.getByRole('button', { name: 'Open page' });
    if ((await openPage.count()) > 0) {
      await openPage.click();
      const drawer = page.locator('.page-drawer-panel');
      await expect(drawer).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
      await drawer.evaluate((el) =>
        el.setAttribute('data-mood', 'celebration')
      );
      const handle = drawer.locator('.post-identity-handle').first();
      if ((await handle.count()) > 0) {
        await expect
          .poll(async () =>
            handle.evaluate((el) => el.scrollWidth - el.clientWidth)
          )
          .toBeLessThanOrEqual(1);
        const handleColor = await handle.evaluate((el) => {
          el.style.transition = 'none';
          return getComputedStyle(el).color;
        });
        expect(handleColor).toMatch(/0\.68\)/);
      }
      const poll = drawer.locator('.post-poll-footer').first();
      if ((await poll.count()) > 0) {
        const pollColor = await poll.evaluate((el) => {
          el.style.transition = 'none';
          return getComputedStyle(el).color;
        });
        expect(pollColor).toMatch(/0\.68\)/);
      }
      const image = drawer.locator('img').first();
      if ((await image.count()) > 0) {
        const filter = await image.evaluate(
          (el) => getComputedStyle(el).filter
        );
        expect(filter).not.toContain('grayscale');
      }
      await drawer.getByRole('button', { name: 'Close page' }).click();
      await expect(drawer).toBeHidden();
    }

    await openWalletFromDock(page);
    await openAccountMenu(page);
    const accountMenu = page.getByRole('dialog', { name: 'Account' });
    await accountMenu.getByRole('button', { name: /Edit profile/ }).click();
    const editor = page.getByRole('dialog', { name: 'Edit profile' });
    await expect(editor).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const slide = editor.locator('.profile-edit-slide');
    await slide.evaluate((el) => el.setAttribute('data-mood', 'celebration'));
    const editorHandle = editor.locator('.account-editor-handle');
    await expect(editorHandle).toBeVisible();
    const colors = await editorHandle.evaluate((el) => {
      el.style.transition = 'none';
      const probe = document.createElement('span');
      probe.style.color = 'var(--portfolio-meta-color)';
      el.appendChild(probe);
      const meta = getComputedStyle(probe).color;
      probe.remove();
      return {
        editor: getComputedStyle(el).color,
        meta,
      };
    });
    expect(colors.editor).toBe(colors.meta);
    expect(colors.editor).not.toBe('rgba(17, 19, 24, 0.42)');

    const basedIn = editor
      .locator('.account-editor-org-meta-placeholder')
      .first();
    if ((await basedIn.count()) > 0) {
      const placeholderColor = await basedIn.evaluate((el) => {
        el.style.transition = 'none';
        return getComputedStyle(el).color;
      });
      expect(placeholderColor).toMatch(/0\.68\)/);
    }
  });

  test('Build Edit profile handle matches the face meta color and light signals stay readable', async ({
    page,
  }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await setE2eGraphProfile(page, 'links');
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}`);
    await expectPortfolioIdentityOrSkip(page, COLLECTIBLES_VAULT_OWNER);
    await dismissNextDevOverlay(page);

    const frame = page.locator('.portfolio-frame').first();
    await frame.evaluate((el) => el.setAttribute('data-mood', 'build'));
    await page.evaluate(() =>
      document.documentElement.setAttribute('data-theme', 'light')
    );
    const signals = await frame.evaluate((el) => {
      const read = (name: string) =>
        getComputedStyle(el).getPropertyValue(name).trim();
      return {
        standing: read('--signal-standing'),
        source: read('--mood-signal-standing'),
      };
    });
    expect(signals.standing).not.toBe(signals.source);
    expect(signals.standing).toContain('50%');

    const arrow = frame
      .locator('.portfolio-signals .signal-metric-arrow')
      .first();
    if ((await arrow.count()) > 0) {
      await expect(arrow).toHaveCSS('opacity', '1');
    }

    const roleIcon = frame
      .locator(
        '.portfolio-identity .portfolio-handle-marks .protocol-identity-mark'
      )
      .first();
    if ((await roleIcon.count()) > 0) {
      const roleColor = await roleIcon.evaluate((el) => {
        el.style.transition = 'none';
        return getComputedStyle(el).color;
      });
      expect(roleColor).toMatch(/0\.5\)/);
    }

    const linkIcon = frame
      .locator('.portfolio-link > .portfolio-link-icon')
      .first();
    if ((await linkIcon.count()) > 0) {
      const linkColors = await linkIcon.evaluate((el) => {
        el.style.transition = 'none';
        const probe = document.createElement('span');
        probe.style.color = 'var(--mood-preset-accent-light, rgb(0 124 79))';
        el.appendChild(probe);
        const accent = getComputedStyle(probe).color;
        probe.remove();
        return { icon: getComputedStyle(el).color, accent };
      });
      expect(linkColors.icon).toBe(linkColors.accent);
    }

    const openPage = page.getByRole('button', { name: 'Open page' });
    if ((await openPage.count()) > 0) {
      await openPage.click();
      const drawer = page.locator('.page-drawer-panel');
      await expect(drawer).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
      await drawer.evaluate((el) => el.setAttribute('data-mood', 'build'));
      const handle = drawer.locator('.post-identity-handle').first();
      if ((await handle.count()) > 0) {
        await expect
          .poll(async () =>
            handle.evaluate((el) => el.scrollWidth - el.clientWidth)
          )
          .toBeLessThanOrEqual(1);
        const handleColor = await handle.evaluate((el) => {
          el.style.transition = 'none';
          return getComputedStyle(el).color;
        });
        expect(handleColor).toMatch(/0\.68\)/);
      }
      const poll = drawer.locator('.post-poll-footer').first();
      if ((await poll.count()) > 0) {
        const pollColor = await poll.evaluate((el) => {
          el.style.transition = 'none';
          return getComputedStyle(el).color;
        });
        expect(pollColor).toMatch(/0\.68\)/);
      }
      const image = drawer.locator('img').first();
      if ((await image.count()) > 0) {
        const filter = await image.evaluate(
          (el) => getComputedStyle(el).filter
        );
        expect(filter).not.toContain('grayscale');
      }
      await drawer.getByRole('button', { name: 'Close page' }).click();
      await expect(drawer).toBeHidden();
    }

    await openWalletFromDock(page);
    await openAccountMenu(page);
    const accountMenu = page.getByRole('dialog', { name: 'Account' });
    await accountMenu.getByRole('button', { name: /Edit profile/ }).click();
    const editor = page.getByRole('dialog', { name: 'Edit profile' });
    await expect(editor).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const slide = editor.locator('.profile-edit-slide');
    await slide.evaluate((el) => el.setAttribute('data-mood', 'build'));
    const editorHandle = editor.locator('.account-editor-handle');
    await expect(editorHandle).toBeVisible();
    const colors = await editorHandle.evaluate((el) => {
      el.style.transition = 'none';
      const probe = document.createElement('span');
      probe.style.color = 'var(--portfolio-meta-color)';
      el.appendChild(probe);
      const meta = getComputedStyle(probe).color;
      probe.remove();
      return {
        editor: getComputedStyle(el).color,
        meta,
      };
    });
    expect(colors.editor).toBe(colors.meta);
    expect(colors.editor).not.toBe('rgba(17, 19, 24, 0.42)');

    const basedIn = editor
      .locator('.account-editor-org-meta-placeholder')
      .first();
    if ((await basedIn.count()) > 0) {
      const placeholderColor = await basedIn.evaluate((el) => {
        el.style.transition = 'none';
        return getComputedStyle(el).color;
      });
      expect(placeholderColor).toMatch(/0\.68\)/);
    }
  });

  test('Journal Edit profile handle matches the face meta color and light signals stay readable', async ({
    page,
  }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await setE2eGraphProfile(page, 'links');
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}`);
    await expectPortfolioIdentityOrSkip(page, COLLECTIBLES_VAULT_OWNER);
    await dismissNextDevOverlay(page);

    const frame = page.locator('.portfolio-frame').first();
    await frame.evaluate((el) => el.setAttribute('data-mood', 'journal'));
    await page.evaluate(() =>
      document.documentElement.setAttribute('data-theme', 'light')
    );
    const signals = await frame.evaluate((el) => {
      const read = (name: string) =>
        getComputedStyle(el).getPropertyValue(name).trim();
      return {
        standing: read('--signal-standing'),
        source: read('--mood-signal-standing'),
      };
    });
    expect(signals.standing).not.toBe(signals.source);
    expect(signals.standing).toContain('50%');

    const arrow = frame
      .locator('.portfolio-signals .signal-metric-arrow')
      .first();
    if ((await arrow.count()) > 0) {
      await expect(arrow).toHaveCSS('opacity', '1');
    }

    const roleIcon = frame
      .locator(
        '.portfolio-identity .portfolio-handle-marks .protocol-identity-mark'
      )
      .first();
    if ((await roleIcon.count()) > 0) {
      const roleColor = await roleIcon.evaluate((el) => {
        el.style.transition = 'none';
        return getComputedStyle(el).color;
      });
      expect(roleColor).toMatch(/0\.5\)/);
    }

    const openPage = page.getByRole('button', { name: 'Open page' });
    if ((await openPage.count()) > 0) {
      await openPage.click();
      const drawer = page.locator('.page-drawer-panel');
      await expect(drawer).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
      await drawer.evaluate((el) => el.setAttribute('data-mood', 'journal'));
      const handle = drawer.locator('.post-identity-handle').first();
      if ((await handle.count()) > 0) {
        await expect
          .poll(async () =>
            handle.evaluate((el) => el.scrollWidth - el.clientWidth)
          )
          .toBeLessThanOrEqual(1);
        const handleColor = await handle.evaluate((el) => {
          el.style.transition = 'none';
          return getComputedStyle(el).color;
        });
        expect(handleColor).toMatch(/0\.68\)/);
      }
      const poll = drawer.locator('.post-poll-footer').first();
      if ((await poll.count()) > 0) {
        const pollColor = await poll.evaluate((el) => {
          el.style.transition = 'none';
          return getComputedStyle(el).color;
        });
        expect(pollColor).toMatch(/0\.68\)/);
      }
      const image = drawer.locator('img').first();
      if ((await image.count()) > 0) {
        const filter = await image.evaluate(
          (el) => getComputedStyle(el).filter
        );
        expect(filter).not.toContain('grayscale');
      }
      await drawer.getByRole('button', { name: 'Close page' }).click();
      await expect(drawer).toBeHidden();
    }

    await openWalletFromDock(page);
    await openAccountMenu(page);
    const accountMenu = page.getByRole('dialog', { name: 'Account' });
    await accountMenu.getByRole('button', { name: /Edit profile/ }).click();
    const editor = page.getByRole('dialog', { name: 'Edit profile' });
    await expect(editor).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const slide = editor.locator('.profile-edit-slide');
    await slide.evaluate((el) => el.setAttribute('data-mood', 'journal'));
    const editorHandle = editor.locator('.account-editor-handle');
    await expect(editorHandle).toBeVisible();
    const colors = await editorHandle.evaluate((el) => {
      el.style.transition = 'none';
      const probe = document.createElement('span');
      probe.style.color = 'var(--portfolio-meta-color)';
      el.appendChild(probe);
      const meta = getComputedStyle(probe).color;
      probe.remove();
      return {
        editor: getComputedStyle(el).color,
        meta,
      };
    });
    expect(colors.editor).toBe(colors.meta);
    expect(colors.editor).not.toBe('rgba(17, 19, 24, 0.42)');

    const basedIn = editor
      .locator('.account-editor-org-meta-placeholder')
      .first();
    if ((await basedIn.count()) > 0) {
      const placeholderColor = await basedIn.evaluate((el) => {
        el.style.transition = 'none';
        return getComputedStyle(el).color;
      });
      expect(placeholderColor).toMatch(/0\.68\)/);
    }
  });

  test('Business Edit profile handle matches the face meta color and light signals stay readable', async ({
    page,
  }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}`);
    await expectPortfolioIdentityOrSkip(page, COLLECTIBLES_VAULT_OWNER);
    await dismissNextDevOverlay(page);

    const frame = page.locator('.portfolio-frame').first();
    await frame.evaluate((el) => el.setAttribute('data-mood', 'business'));
    await page.evaluate(() =>
      document.documentElement.setAttribute('data-theme', 'light')
    );
    const signals = await frame.evaluate((el) => {
      const read = (name: string) =>
        getComputedStyle(el).getPropertyValue(name).trim();
      return {
        standing: read('--signal-standing'),
        source: read('--mood-signal-standing'),
        value: (() => {
          const value = el.querySelector(
            '.signal-group-standing .signal-value'
          );
          return value ? getComputedStyle(value).color : null;
        })(),
      };
    });
    expect(signals.standing).not.toBe(signals.source);
    if (signals.value) {
      expect(signals.value).not.toBe('rgba(106, 170, 252, 0.95)');
    }

    await openWalletFromDock(page);
    await openAccountMenu(page);
    const accountMenu = page.getByRole('dialog', { name: 'Account' });
    await accountMenu.getByRole('button', { name: /Edit profile/ }).click();
    const editor = page.getByRole('dialog', { name: 'Edit profile' });
    await expect(editor).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const slide = editor.locator('.profile-edit-slide');
    await slide.evaluate((el) => el.setAttribute('data-mood', 'business'));
    const handle = editor.locator('.account-editor-handle');
    await expect(handle).toBeVisible();
    const colors = await handle.evaluate((el) => {
      el.style.transition = 'none';
      const probe = document.createElement('span');
      probe.style.color = 'var(--portfolio-meta-color)';
      el.appendChild(probe);
      const meta = getComputedStyle(probe).color;
      probe.remove();
      return {
        editor: getComputedStyle(el).color,
        meta,
      };
    });
    expect(colors.editor).toBe(colors.meta);
    expect(colors.editor).not.toBe('rgba(255, 255, 255, 0.42)');
  });

  test('Glass Edit profile handle matches the face meta color and light link icons match the link', async ({
    page,
  }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await setE2eGraphProfile(page, 'links');
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}`);
    await expectPortfolioIdentityOrSkip(page, COLLECTIBLES_VAULT_OWNER);
    await dismissNextDevOverlay(page);

    const customizeSheet = await openCustomizeSheet(page);
    const moodSheet = await openMoodSheetFromCustomize(page, customizeSheet);
    const glassRow = moodSheet.locator(".mood-sheet-item[data-mood='glass']");
    await expect(glassRow).toBeVisible();
    const rowSize = await glassRow
      .locator('.mood-sheet-item-label')
      .evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
    expect(rowSize).toBeLessThanOrEqual(14);
    await closeMoodPickerSheets(page);
    await closeOpenWallet(page);

    const frame = page.locator('.portfolio-frame').first();
    await frame.evaluate((el) => el.setAttribute('data-mood', 'glass'));
    await page.evaluate(() =>
      document.documentElement.setAttribute('data-theme', 'light')
    );
    const icon = frame
      .locator('.portfolio-link > .portfolio-link-icon')
      .first();
    await expect(icon).toBeVisible();
    const iconColor = await icon.evaluate((el) => {
      el.style.transition = 'none';
      return getComputedStyle(el).color;
    });
    const linkColor = await frame
      .locator('.portfolio-link')
      .first()
      .evaluate((el) => {
        el.style.transition = 'none';
        return getComputedStyle(el).color;
      });
    expect(iconColor).toBe('rgb(75, 85, 100)');
    expect(iconColor).toBe(linkColor);

    await openWalletFromDock(page);
    await openAccountMenu(page);
    const accountMenu = page.getByRole('dialog', { name: 'Account' });
    await accountMenu.getByRole('button', { name: /Edit profile/ }).click();
    const editor = page.getByRole('dialog', { name: 'Edit profile' });
    await expect(editor).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const slide = editor.locator('.profile-edit-slide');
    await slide.evaluate((el) => el.setAttribute('data-mood', 'glass'));
    const handle = editor.locator('.account-editor-handle');
    await expect(handle).toBeVisible();
    const colors = await handle.evaluate((el) => {
      el.style.transition = 'none';
      const probe = document.createElement('span');
      probe.style.color = 'var(--portfolio-meta-color)';
      el.appendChild(probe);
      const meta = getComputedStyle(probe).color;
      probe.remove();
      return {
        editor: getComputedStyle(el).color,
        meta,
        declared: getComputedStyle(el)
          .getPropertyValue('--portfolio-meta-color')
          .trim(),
      };
    });
    expect(colors.declared.length).toBeGreaterThan(0);
    expect(colors.editor).toBe(colors.meta);
    expect(colors.editor).not.toBe('rgba(255, 255, 255, 0.42)');
  });

  test('Carbon Edit profile handle matches the face meta color and picker stays compact', async ({
    page,
  }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}`);
    await expectPortfolioIdentityOrSkip(page, COLLECTIBLES_VAULT_OWNER);
    await dismissNextDevOverlay(page);

    const customizeSheet = await openCustomizeSheet(page);
    const moodSheet = await openMoodSheetFromCustomize(page, customizeSheet);
    const carbonRow = moodSheet.locator(".mood-sheet-item[data-mood='carbon']");
    await expect(carbonRow).toBeVisible();
    const rowSize = await carbonRow
      .locator('.mood-sheet-item-label')
      .evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
    expect(rowSize).toBeLessThanOrEqual(14);
    await closeMoodPickerSheets(page);

    await openAccountMenu(page);
    const accountMenu = page.getByRole('dialog', { name: 'Account' });
    await accountMenu.getByRole('button', { name: /Edit profile/ }).click();
    const editor = page.getByRole('dialog', { name: 'Edit profile' });
    await expect(editor).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const slide = editor.locator('.profile-edit-slide');
    await slide.evaluate((el) => el.setAttribute('data-mood', 'carbon'));
    const handle = editor.locator('.account-editor-handle');
    await expect(handle).toBeVisible();
    const colors = await handle.evaluate((el) => {
      el.style.transition = 'none';
      const probe = document.createElement('span');
      probe.style.color = 'var(--portfolio-meta-color)';
      el.appendChild(probe);
      const meta = getComputedStyle(probe).color;
      probe.remove();
      return {
        editor: getComputedStyle(el).color,
        meta,
        declared: getComputedStyle(el)
          .getPropertyValue('--portfolio-meta-color')
          .trim(),
      };
    });
    expect(colors.declared.length).toBeGreaterThan(0);
    expect(colors.editor).toBe(colors.meta);
    expect(colors.editor).not.toBe('rgba(255, 255, 255, 0.42)');
  });

  test('Broadsheet Edit profile handle matches the face handle color and picker stays compact', async ({
    page,
  }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}`);
    await expectPortfolioIdentityOrSkip(page, COLLECTIBLES_VAULT_OWNER);
    await dismissNextDevOverlay(page);

    const customizeSheet = await openCustomizeSheet(page);
    const moodSheet = await openMoodSheetFromCustomize(page, customizeSheet);
    const broadsheetRow = moodSheet.locator(
      ".mood-sheet-item[data-mood='broadsheet']"
    );
    await expect(broadsheetRow).toBeVisible();
    const rowSize = await broadsheetRow
      .locator('.mood-sheet-item-label')
      .evaluate((el) => Number.parseFloat(getComputedStyle(el).fontSize));
    expect(rowSize).toBeLessThanOrEqual(14);
    await closeMoodPickerSheets(page);

    await openAccountMenu(page);
    const accountMenu = page.getByRole('dialog', { name: 'Account' });
    await accountMenu.getByRole('button', { name: /Edit profile/ }).click();
    const editor = page.getByRole('dialog', { name: 'Edit profile' });
    await expect(editor).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const slide = editor.locator('.profile-edit-slide');
    await slide.evaluate((el) => el.setAttribute('data-mood', 'broadsheet'));
    const handle = editor.locator('.account-editor-handle');
    await expect(handle).toBeVisible();
    const colors = await handle.evaluate((el) => {
      el.style.transition = 'none';
      const probe = document.createElement('span');
      probe.style.color = 'var(--portfolio-meta-color)';
      el.appendChild(probe);
      const meta = getComputedStyle(probe).color;
      probe.remove();
      return {
        editor: getComputedStyle(el).color,
        meta,
        declared: getComputedStyle(el)
          .getPropertyValue('--portfolio-meta-color')
          .trim(),
        transform: getComputedStyle(el).textTransform,
      };
    });
    expect(colors.transform).toBe('uppercase');
    expect(colors.declared.length).toBeGreaterThan(0);
    expect(colors.editor).toBe(colors.meta);
    expect(colors.editor).not.toBe('rgba(255, 255, 255, 0.42)');
  });

  test('Terminal Edit profile keeps the prompt beside a visible name', async ({
    page,
  }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}`);
    await expectPortfolioIdentityOrSkip(page, COLLECTIBLES_VAULT_OWNER);
    await dismissNextDevOverlay(page);

    await openWalletFromDock(page);
    await openAccountMenu(page);
    const accountMenu = page.getByRole('dialog', { name: 'Account' });
    await accountMenu.getByRole('button', { name: /Edit profile/ }).click();
    const editor = page.getByRole('dialog', { name: 'Edit profile' });
    await expect(editor).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const slide = editor.locator('.profile-edit-slide');
    await slide.evaluate((el) => el.setAttribute('data-mood', 'terminal'));
    const name = editor.locator('#profile-editor-name');
    await expect(name).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const measured = await name.evaluate((el) => {
      const input = el.getBoundingClientRect();
      const wrap = el.closest('.account-editor-name-wrap');
      return {
        width: input.width,
        left: input.left,
        wrapLeft: wrap?.getBoundingClientRect().left ?? 0,
        wrapWidth: wrap?.getBoundingClientRect().width ?? 0,
        prompt: wrap ? getComputedStyle(wrap, '::before').content : 'none',
      };
    });
    expect(measured.width).toBeGreaterThan(40);
    expect(measured.prompt).toContain('>');
    expect(measured.left - measured.wrapLeft).toBeLessThan(40);

    await page.emulateMedia({ colorScheme: 'light' });
    await page.evaluate(() =>
      document.documentElement.setAttribute('data-theme', 'light')
    );
    const shadow = await name.evaluate((el) => getComputedStyle(el).textShadow);
    expect(shadow).toBe('none');
  });

  test('Signature Edit profile keeps the display name visible', async ({
    page,
  }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}`);
    await expectPortfolioIdentityOrSkip(page, COLLECTIBLES_VAULT_OWNER);
    await dismissNextDevOverlay(page);

    await openWalletFromDock(page);
    await openAccountMenu(page);
    const accountMenu = page.getByRole('dialog', { name: 'Account' });
    await accountMenu.getByRole('button', { name: /Edit profile/ }).click();
    const editor = page.getByRole('dialog', { name: 'Edit profile' });
    await expect(editor).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const slide = editor.locator('.profile-edit-slide');
    await slide.evaluate((el) => el.setAttribute('data-mood', 'signature'));
    await expect(slide).toHaveAttribute('data-mood', 'signature');
    const name = editor.locator('#profile-editor-name');
    await expect(name).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const width = await name.evaluate((el) => el.getBoundingClientRect().width);
    expect(width).toBeGreaterThan(40);
  });

  test('Signature ink color previews from the keyboard without degree copy', async ({
    page,
  }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await setE2eGraphProfile(page, 'signature');
    await page.route('**/api/onapi/data/get-one**', async (route) => {
      const url = new URL(route.request().url());
      if (url.searchParams.get('key') !== 'page/main') {
        await route.continue();
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          deleted: false,
          value: {
            mood: { id: 'signature', since: 1 },
            moodUnlocks: { signature: { since: 1 } },
          },
        }),
      });
    });
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}`);
    await expectPortfolioIdentityOrSkip(page, COLLECTIBLES_VAULT_OWNER);
    await waitForPortfolioClientReady(page);
    await dismissNextDevOverlay(page);

    const customizeSheet = await openCustomizeSheet(page);
    await expect(
      customizeSheet.getByText('Ink color', { exact: true })
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(
      customizeSheet.locator(".customize-mood-option[data-mood='signature']")
    ).toBeVisible();

    await expect(customizeSheet.getByText('Ink hue')).toHaveCount(0);
    await expect(customizeSheet.locator('.customize-hue-value')).toHaveCount(0);
    const slider = customizeSheet.locator('.customize-hue-slider');
    await slider.focus();
    await slider.press('ArrowRight');

    const bar = page.locator('.portfolio-mood-preview-bar');
    await bar.waitFor({ state: 'visible', timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(bar.getByText('Ink', { exact: true })).toBeVisible();
    await expect(bar.getByText(/Ink ·/)).toHaveCount(0);
    await bar.getByRole('button', { name: /Cancel/i }).click();
    await expect(
      page.getByRole('dialog', { name: /Customize/i })
    ).toBeVisible();
  });

  test('Customize finish row keeps the swatch above the name', async ({
    page,
  }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}`);
    await expectPortfolioIdentityOrSkip(page, COLLECTIBLES_VAULT_OWNER);
    await dismissNextDevOverlay(page);

    const customizeSheet = await openCustomizeSheet(page);
    const row = customizeSheet.locator('.customize-mood-option');
    await expect(row).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const moodId = await row.getAttribute('data-mood');
    if (!moodId || !FINISH_MOOD_IDS.has(moodId)) {
      await row.evaluate((el) => el.setAttribute('data-mood', 'glass'));
    }
    await expect(row).toHaveAttribute(
      'data-mood',
      /^(summer|autumn|winter|spring|gold|glass|carbon|holographic)$/
    );

    const measured = await row.evaluate((el) => {
      const copy = el.querySelector('.customize-mood-option-copy');
      const rowBox = el.getBoundingClientRect();
      const copyBox = copy?.getBoundingClientRect();
      return {
        paddingTop: Number.parseFloat(getComputedStyle(el).paddingTop),
        copyTop: copyBox ? copyBox.top - rowBox.top : 0,
      };
    });
    expect(measured.paddingTop).toBeGreaterThanOrEqual(46);
    expect(measured.copyTop).toBeGreaterThanOrEqual(40);
  });

  test('Moods Active matches Customize after save without a reload', async ({
    page,
  }) => {
    await seedE2eMockSigner(page, COLLECTIBLES_VAULT_OWNER, { succeed: true });
    await stubE2eComposePrepare(page);
    await stubNearRpcTxFinal(page);
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}`);
    await expectPortfolioIdentityOrSkip(page, COLLECTIBLES_VAULT_OWNER);
    await waitForPortfolioClientReady(page);
    await dismissNextDevOverlay(page);

    const customizeSheet = await openCustomizeSheet(page);
    const currentLabel = (
      await customizeSheet
        .locator('.customize-mood-option .mood-sheet-item-label')
        .innerText()
    ).trim();
    const nextLabel = currentLabel === 'Protocol' ? 'Noir' : 'Protocol';
    const nextMoodId = nextLabel === 'Protocol' ? 'protocol' : 'noir';

    const moodSheet = await openMoodSheetFromCustomize(page, customizeSheet);
    await moodSheet
      .getByRole('button', { name: new RegExp(`^${nextLabel}`) })
      .click();

    const bar = page.locator('.portfolio-mood-preview-bar');
    await bar.waitFor({ state: 'visible', timeout: E2E_CHROME_TIMEOUT_MS });
    await bar.getByRole('button', { name: /Save/i }).click();
    await expect(page.getByText('Mood saved.')).toBeVisible({
      timeout: 20_000,
    });
    await expect(page.locator('.portfolio-os-layer')).toHaveAttribute(
      'data-mood',
      nextMoodId
    );

    const savedCustomize = await customizeAfterSave(page);
    await expect(
      savedCustomize.locator('.customize-mood-option .mood-sheet-item-label')
    ).toHaveText(nextLabel);

    const savedMoods = await openMoodSheetFromCustomize(page, savedCustomize);
    const activeRow = savedMoods.locator(
      `.mood-sheet-item.is-active[data-mood="${nextMoodId}"]`
    );
    await expect(activeRow).toBeVisible();
    await expect(activeRow.getByText('Active')).toBeVisible();
    await expect(savedMoods.locator('.mood-sheet-item.is-active')).toHaveCount(
      1
    );
  });

  test('Light-mode Customize Lead label meets 4.5:1', async ({ page }) => {
    await seedE2eMockSigner(page, COLLECTIBLES_VAULT_OWNER, { succeed: true });
    await stubE2eComposePrepare(page);
    await stubNearRpcTxFinal(page);
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}`);
    await expectPortfolioIdentityOrSkip(page, COLLECTIBLES_VAULT_OWNER);
    await waitForPortfolioClientReady(page);
    await dismissNextDevOverlay(page);

    await page.emulateMedia({ colorScheme: 'light' });
    await page.evaluate(() =>
      document.documentElement.setAttribute('data-theme', 'light')
    );

    let customizeSheet = await openCustomizeSheet(page);
    if (
      (await customizeSheet
        .locator(".customize-mood-option[data-mood='lead']")
        .count()) === 0
    ) {
      const moodSheet = await openMoodSheetFromCustomize(page, customizeSheet);
      await moodSheet.locator(".mood-sheet-item[data-mood='lead']").click();
      const bar = page.locator('.portfolio-mood-preview-bar');
      await bar.waitFor({ state: 'visible', timeout: E2E_CHROME_TIMEOUT_MS });
      await bar.getByRole('button', { name: /Save/i }).click();
      await expect(page.getByText('Mood saved.')).toBeVisible({
        timeout: 20_000,
      });
      customizeSheet = await customizeAfterSave(page);
    }
    const leadRow = customizeSheet.locator(
      ".customize-mood-option[data-mood='lead']"
    );
    await expect(leadRow).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const label = leadRow.locator('.mood-sheet-item-label');
    await expect(label).toHaveText('Lead');

    const measured = await label.evaluate((el) => {
      const row = el.closest('.customize-mood-option');
      const sheet = el.closest('.customize-sheet-panel');
      return {
        color: getComputedStyle(el).color,
        rowBg: row ? getComputedStyle(row).backgroundColor : '',
        sheetBg: sheet ? getComputedStyle(sheet).backgroundColor : '',
      };
    });
    const sheet = parseCssColor(measured.sheetBg || 'rgb(255, 255, 255)');
    const row = compositeCss(
      parseCssColor(measured.rowBg || 'rgba(0, 0, 0, 0)'),
      sheet.a < 1
        ? compositeCss(sheet, { r: 255, g: 255, b: 255, a: 1 })
        : sheet
    );
    const ink = compositeCss(parseCssColor(measured.color), row);
    expect(cssContrast(ink, row)).toBeGreaterThanOrEqual(4.5);
  });
});

test.describe('mood light signals', () => {
  test.beforeEach(async ({ page }) => {
    await stubStartingMood(page);
  });

  test('light Home signals mix toward ink like the face', async ({ page }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await page.evaluate(() =>
      document.documentElement.setAttribute('data-theme', 'light')
    );

    const screen = page.locator('.os-app-screen.os-app-screen--mood').first();
    await expect(screen).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const signals = await screen.evaluate(readLightSignals);
    expect(signals.inline).toBe('');
    expect(signals.reputation).not.toBe(signals.source);
    expect(signals.reputation).toMatch(LIGHT_SIGNAL_TONE);
  });

  test('light Home and dock accent ink mixes toward ink like the face', async ({
    page,
  }) => {
    await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
    await gotoApp(page, '/home');
    await dismissNextDevOverlay(page);
    await page.evaluate(() =>
      document.documentElement.setAttribute('data-theme', 'light')
    );

    const screen = page.locator('.os-app-screen.os-app-screen--mood').first();
    const dock = page.locator('.portfolio-summon-dock[data-mood]').first();
    for (const surface of [screen, dock]) {
      await expect(surface).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
      const chrome = await surface.evaluate(readLightAccentChrome);
      expect(chrome.inline).toBe('');
      expect(chrome.value).toMatch(LIGHT_ACCENT_TONE);
    }
  });

  test('light desktop face card edge sits on the page, not the card fill', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}`);
    await expectPortfolioIdentityOrSkip(page, COLLECTIBLES_VAULT_OWNER);
    await dismissNextDevOverlay(page);
    await page.evaluate(() =>
      document.documentElement.setAttribute('data-theme', 'light')
    );

    const frame = page.locator('.portfolio-frame.app-surface[data-mood]');
    await expect(frame).toHaveCSS('border-top-width', '1px');
    await expect(frame).toHaveCSS('background-clip', 'padding-box');
  });

  test('light Support sheet signals mix toward ink like the face', async ({
    page,
  }) => {
    const { target } = await openSignedVisitorProfile(page);
    await expectSignedVisitorGestures(page, target);
    await dismissNextDevOverlay(page);
    await page.evaluate(() =>
      document.documentElement.setAttribute('data-theme', 'light')
    );
    await page.locator('.portfolio-identity-gesture--support').click();

    const panel = page.locator('.glass-sheet-panel.os-gesture-sheet-panel', {
      has: page.getByRole('textbox', { name: 'Amount in SOCIAL' }),
    });
    await expect(panel).toHaveAttribute('data-mood', /.+/, {
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    const signals = await panel.evaluate(readLightSignals);
    expect(signals.inline).toBe('');
    expect(signals.reputation).not.toBe(signals.source);
    expect(signals.reputation).toMatch(LIGHT_SIGNAL_TONE);
  });
});

/** Per-mood light signal tones in globals.css (`--mood-signal-light-tone`). */
const LIGHT_SIGNAL_TONE = /\b(?:48|50|55)%/;

function readLightSignals(el: Element) {
  const computed = getComputedStyle(el);
  return {
    inline: (el as HTMLElement).style.getPropertyValue('--signal-reputation'),
    reputation: computed.getPropertyValue('--signal-reputation').trim(),
    source: computed.getPropertyValue('--mood-signal-reputation').trim(),
  };
}

/** Light accent ink tone in globals.css (`--mood-light-tone`). */
const LIGHT_ACCENT_TONE = /\b50%/;

function readLightAccentChrome(el: Element) {
  return {
    inline: (el as HTMLElement).style.getPropertyValue('--mood-accent-chrome'),
    value: getComputedStyle(el).getPropertyValue('--mood-accent-chrome').trim(),
  };
}
