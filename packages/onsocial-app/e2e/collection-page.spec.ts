import { generateEd25519Key } from '@onsocial/sdk/advanced';
import { expect, test } from '@playwright/test';
import {
  E2E_CHROME_TIMEOUT_MS,
  dismissNextDevOverlay,
  expectConnectVoice,
  expectOsRowAction,
  gotoApp,
} from './helpers';
import { e2eSignTicketPassOs2 } from './helpers/ticket-pass-coupon-sign';
import {
  COLLECTION_E2E_VIEWER,
  collectionPageRoot,
  armCollectionChassisProbe,
  collectionPageSkeleton,
  expectCollectionChassisStable,
  expectCollectionHolderChrome,
  expectCollectionPageSettled,
  expectCollectionVisitorChrome,
  seedE2eWallet,
  stubCollectionPageGraph,
} from './helpers/collection-page';
import { setE2eGraphDrop, setE2eGraphDrops } from './helpers/e2e-graph';
import { e2ePaintAccountId } from './helpers/e2e-signers';
import {
  stubDoorLogRedeemGraph,
  stubTicketDoorNearRpc,
} from './helpers/ticket-door';
import { e2eDropCollectionRow } from '../src/lib/e2e-graph-stubs';

/** Gate Pass drop creator in `e2eDropCollectionRow` (default `alice.near`). */
const GATE_PASS_STAFF = e2ePaintAccountId('alice.near');
const COUPON_REDEEM_PATH = '/collection/counter-coupon/redeem';
const COUPON_GUEST = 'maya.near';
const GATE_PASS_TOKEN = 'gate-pass:1';
const GATE_PASS_QR = 'os4|e2e-gate-pass-door';
const GATE_PASS_PRESENTATION = 'e2e-gate-pass-door';

async function signedGatePassFixture() {
  const key = await generateEd25519Key();
  const session = {
    accountId: GATE_PASS_STAFF,
    network: 'testnet' as const,
    contract: 'core' as const,
    path: `${GATE_PASS_STAFF}/`,
    publicKey: key.publicKey,
    expiresAt: Date.now() + 120_000,
    key,
  };
  const payload = await e2eSignTicketPassOs2({
    session: session as never,
    collectionId: 'gate-pass',
    tokenId: GATE_PASS_TOKEN,
    ttlMs: 86_400_000,
  });
  expect(payload).toBeTruthy();
  return {
    key,
    payload: payload!,
    expMs: Date.now() + 86_400_000,
  };
}

async function stubGatePassOwnerNear(
  page: import('@playwright/test').Page,
  publicKey: string
) {
  await stubTicketDoorNearRpc(page, {
    tokenStatus: {
      tokenId: GATE_PASS_TOKEN,
      ownerId: GATE_PASS_STAFF,
      collectionId: 'gate-pass',
      title: 'Gate Pass',
    },
    ownerAccessKeys: [publicKey],
  });
}

/** Keep in step with `LIVE_DROP_SUPPLY_MS` in use-live-drop-supply.ts. */
const LIVE_DROP_SUPPLY_MS = 8_000;

const HOLDER_BACK = `/@${COLLECTION_E2E_VIEWER}/collectibles`;

test.describe('collection drop page', () => {
  test('SSR catalog miss skeleton reserves the settled commerce chassis', async ({
    page,
  }) => {
    await stubCollectionPageGraph(page, { catalogDelayMs: 1200 });
    await gotoApp(page, '/collection/quiet-print');
    const skeleton = collectionPageSkeleton(page);
    await expect(skeleton).toBeVisible({ timeout: 8_000 });
    await expect(
      skeleton.locator('.collection-commerce-actions')
    ).toBeVisible();
    await expect(skeleton.locator('.has-fans-seat')).toBeVisible();
    await expect(skeleton.locator('.collection-product-row')).toBeVisible();
    await expect(skeleton.locator('.collection-progress')).toBeVisible();
    await expect(
      skeleton.locator('.drops-discovery-party--lead')
    ).toBeVisible();
    await expectCollectionPageSettled(page);
  });

  test('commerce band stays stable while creator and fans settle', async ({
    page,
  }) => {
    await setE2eGraphDrop(page, 'default');
    await stubCollectionPageGraph(page, {
      profileDelayMs: 600,
      fansDelayMs: 1_200,
    });
    await armCollectionChassisProbe(page);
    await gotoApp(page, '/collection/quiet-print');
    await expectCollectionPageSettled(page);
    await expect(
      collectionPageRoot(page).locator('.has-fans-seat')
    ).toBeVisible();
    await expect(
      collectionPageRoot(page).locator('.drops-discovery-by')
    ).toHaveText('Alice', { timeout: 12_000 });
    await expect(
      collectionPageRoot(page).getByRole('button', { name: /fans/i })
    ).toBeVisible({ timeout: 12_000 });
    await page.waitForTimeout(400);
    await expectCollectionChassisStable(page);
  });

  test('SSR catalog miss keeps the skeleton until the client fetch settles', async ({
    page,
  }) => {
    await stubCollectionPageGraph(page, { catalogDelayMs: 2500 });
    await gotoApp(page, '/collection/night-drive');
    await expect(collectionPageSkeleton(page)).toBeVisible({
      timeout: 8_000,
    });
    await expect(page.getByText('This drop isn’t available.')).toHaveCount(0);
    await expect(
      collectionPageRoot(page).locator('.collection-title')
    ).toHaveText('Night Drive', {
      timeout: 12_000,
    });
    await expect(collectionPageSkeleton(page)).toHaveCount(0);
  });

  test('SSR catalog hit paints Night Drive without the skeleton', async ({
    page,
  }) => {
    await setE2eGraphDrop(page, 'default');
    await stubCollectionPageGraph(page);
    await gotoApp(page, '/collection/night-drive');
    await expectCollectionPageSettled(page);
    await expect(
      collectionPageRoot(page).locator('.collection-title')
    ).toHaveText('Night Drive');
    await expect(page.getByText('2 tracks').first()).toBeVisible();
  });

  test('unknown drop shows unavailable after the client fetch settles', async ({
    page,
  }) => {
    await stubCollectionPageGraph(page);
    await gotoApp(page, '/collection/no-such-drop');
    await expect(page.getByText('This drop isn’t available.')).toBeVisible({
      timeout: 12_000,
    });
    await expect(collectionPageSkeleton(page)).toHaveCount(0);
  });

  test('visitor audio drop keeps commerce first', async ({ page }) => {
    await setE2eGraphDrop(page, 'default');
    await stubCollectionPageGraph(page);
    await gotoApp(page, '/collection/night-drive');

    await expectCollectionPageSettled(page);
    await expect(
      collectionPageRoot(page).locator('.collection-title')
    ).toHaveText('Night Drive');
    await expectCollectionVisitorChrome(page);
    await expect(
      page.getByRole('link', { name: 'Play', exact: true })
    ).toHaveCount(0);
    await expect(page.locator('.collection-tracks')).toBeVisible();
    await expect(page.getByText('2 tracks').first()).toBeVisible();
    await expect(
      page
        .locator('.collection-use-actions')
        .getByRole('button', { name: 'Play', exact: true })
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open listen' })).toHaveCount(
      0
    );
    await expect(
      page.getByRole('button', { name: 'View full cover' })
    ).toHaveCount(0);
    await expect(page.locator('.drops-discovery-lead')).toHaveText('Album by');
    await expect(page.locator('.drops-discovery-by')).toHaveText('Alice');
    await expect(page.locator('.drops-discovery-sub')).toHaveText(
      '@alice.near'
    );
  });

  test('postcard with a clip keeps the art hero, play, and drop love', async ({
    page,
  }) => {
    await setE2eGraphDrop(page, 'default');
    await stubCollectionPageGraph(page);
    await gotoApp(page, '/collection/postcard-note');
    await expectCollectionPageSettled(page);
    await expect(
      collectionPageRoot(page).locator('.collection-title')
    ).toHaveText('Postcard Note');
    await expect(page.locator('.drops-discovery-lead')).toHaveText(
      'Postcard by'
    );
    const cover = collectionPageRoot(page).locator(
      '.collection-cover.is-postcard'
    );
    await expect(cover).not.toHaveClass(/\bis-square\b/);
    const coverBox = await cover.boundingBox();
    expect(coverBox).toBeTruthy();
    expect(coverBox!.width / coverBox!.height).toBeCloseTo(1.5, 1);
    await expect(page.locator('.collection-tracks')).toHaveCount(0);
    await expect(page.getByText('1 track')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Play audio', exact: true })
    ).toBeVisible();
    await expect(
      page
        .locator('.collection-use-actions')
        .getByRole('button', { name: 'Play', exact: true })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Love this drop' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'View full cover' })
    ).toBeVisible();
    await expect(page.getByRole('button', { name: 'Show back' })).toHaveCount(
      0
    );
    await page.getByRole('button', { name: 'Play audio', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Back from listen' })
    ).toBeVisible();
  });

  test('held postcard flips to the transfer note in Erica Type', async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await seedE2eWallet(page);
    await setE2eGraphDrop(page, 'held');
    await stubCollectionPageGraph(page, {
      heldIds: ['postcard-note'],
      endedIds: ['postcard-note'],
      postcardTransfer: {
        memo: 'Wish you were here',
        senderId: 'alice.testnet',
        blockTimestamp: 1720000000000,
      },
    });
    await gotoApp(page, '/collection/postcard-note');
    await expectCollectionPageSettled(page);
    await expect(page.getByRole('button', { name: 'Show back' })).toHaveCount(
      0
    );
    await expect(
      page.getByRole('button', { name: 'Play audio', exact: true })
    ).toBeVisible();

    await page.getByRole('button', { name: 'Open', exact: true }).click();
    const face = page.locator('.held-postcard-face');
    await expect(face).toBeVisible();
    const flip = face.getByRole('button', { name: 'Show back' });
    await expect(flip).toBeVisible();
    await expect(flip).not.toHaveAttribute('aria-pressed');
    await expect(face.locator('button.postcard-flip-toggle')).toHaveCount(0);
    await expect(face.locator('button.postcard-flip-turn')).toHaveCount(0);
    const motion = await face
      .locator('.postcard-flip-inner')
      .evaluate((el) => getComputedStyle(el).transitionDuration);
    expect(motion === '0s' || motion === '0ms').toBe(true);

    await flip.click();
    const front = face.getByRole('button', { name: 'Show front' });
    await expect(front).toBeVisible();
    await expect(front).toBeFocused();
    await expect(front).not.toHaveAttribute('aria-pressed');
    await expect(face.locator('.postcard-flip')).toHaveAttribute(
      'data-face',
      'back'
    );
    const note = face.locator('.postcard-flip-note');
    await expect(note).toHaveText('Wish you were here');
    const family = await note.evaluate((el) => getComputedStyle(el).fontFamily);
    const token = await page.evaluate(() =>
      getComputedStyle(document.documentElement)
        .getPropertyValue('--font-erica-type')
        .trim()
    );
    expect(token.length).toBeGreaterThan(0);
    expect(family.replaceAll('"', '').toLowerCase()).toContain(
      token.replaceAll('"', '').split(',')[0]!.trim().toLowerCase()
    );
    await expect(
      face.locator('.postcard-flip-meta a.drops-discovery-party')
    ).toHaveAttribute('href', /@alice\.testnet/);
    await expect(
      face.locator('.postcard-flip-meta .drops-discovery-sub')
    ).toHaveCount(0);
    await expect(
      face.locator('.postcard-flip-meta a.drops-discovery-party')
    ).toHaveAttribute('aria-label', /@alice\.testnet/);
    await expect(face.locator('.postcard-flip-when')).toHaveAttribute(
      'dateTime',
      /^2024-07-03/
    );
    await expect(face.locator('.postcard-flip-when')).toHaveText('Jul 3, 2024');
    await expect(face.locator('.postcard-flip-when')).not.toContainText('PM');
    await face.getByRole('button', { name: 'Show front' }).click();
    await expect(face.locator('.postcard-flip')).toHaveAttribute(
      'data-face',
      'front'
    );
    await face.getByRole('button', { name: 'Show back' }).click();
    await face.locator('.postcard-flip-meta a.drops-discovery-party').click();
    await expect(page).toHaveURL(/@alice\.testnet/);
    await page.evaluate(() => {
      const hop: { path: string; cardUp: boolean; page: boolean }[] = [];
      (window as Window & { __postcardReturn?: typeof hop }).__postcardReturn =
        hop;
      const tick = () => {
        const card = document.querySelector('.held-postcard-face');
        const host = document.querySelector('.collection-drop-screen');
        hop.push({
          path: location.pathname,
          cardUp:
            card instanceof HTMLElement &&
            getComputedStyle(card).visibility !== 'hidden',
          page:
            host instanceof HTMLElement &&
            getComputedStyle(host).visibility !== 'hidden',
        });
        if (!/^\/collection\//.test(location.pathname) || !card) {
          requestAnimationFrame(tick);
        }
      };
      tick();
    });
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(/\/collection\/postcard-note/);
    await expect(page.locator('.held-postcard-face')).toBeVisible();
    const pageFlash = await page.evaluate(() => {
      const hop =
        (
          window as Window & {
            __postcardReturn?: {
              path: string;
              cardUp: boolean;
              page: boolean;
            }[];
          }
        ).__postcardReturn ?? [];
      return hop.some(
        (frame) =>
          /^\/collection\//.test(frame.path) && frame.page && !frame.cardUp
      );
    });
    expect(pageFlash).toBe(false);
    await expect(
      page.locator('.held-postcard-face .postcard-flip')
    ).toHaveAttribute('data-face', 'back');
    await page
      .locator('.held-postcard-face')
      .getByRole('button', { name: 'Back from postcard' })
      .click();
    await expect(page.locator('.held-postcard-face')).toHaveCount(0);
    await page.getByRole('button', { name: 'Play audio', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Back from listen' })
    ).toBeVisible();
  });

  test('held postcard without a transfer shows the direct fallback', async ({
    page,
  }) => {
    await seedE2eWallet(page);
    await setE2eGraphDrop(page, 'held');
    await stubCollectionPageGraph(page, {
      heldIds: ['postcard-note'],
      endedIds: ['postcard-note'],
    });
    await gotoApp(page, '/collection/postcard-note');
    await expectCollectionPageSettled(page);
    await page.getByRole('button', { name: 'Open', exact: true }).click();
    const face = page.locator('.held-postcard-face');
    await expect(face).toBeVisible();
    await face.getByRole('button', { name: 'Show back' }).click();
    await expect(face.locator('.postcard-flip-note')).toHaveText(
      'Collected with no note.'
    );
    await expect(
      face.locator('.postcard-flip-meta a.drops-discovery-party')
    ).toHaveCount(0);
  });

  test.describe('visitor writing at 390', () => {
    test.use({ viewport: { width: 390, height: 844 } });

    test('visitor writing drop opens Read under commerce', async ({ page }) => {
      await setE2eGraphDrop(page, 'default');
      await stubCollectionPageGraph(page);
      await gotoApp(page, '/collection/chapter-one');

      await expectCollectionPageSettled(page);
      await expect(
        collectionPageRoot(page).locator('.collection-title')
      ).toHaveText('Chapter One');
      await expectCollectionVisitorChrome(page);
      const read = collectionPageRoot(page)
        .locator('.collection-use-actions')
        .getByRole('button', { name: 'Read', exact: true });
      await expect(read).toBeVisible();
      await expectOsRowAction(read);
      await expect(
        page.getByText('Connect to read.', { exact: true })
      ).toHaveCount(0);
      await expect(
        page.getByText('Collect an edition to read.', { exact: true })
      ).toHaveCount(0);
      await expect(
        page.getByRole('button', { name: 'Open reader' })
      ).toHaveCount(0);
      await expect(
        page.getByRole('button', { name: 'View artwork' })
      ).toHaveCount(0);
      await expect(
        page.getByRole('button', { name: 'View full cover' })
      ).toHaveCount(0);
      await read.click();
      const sheet = page.locator('.feed-article-slide');
      await expect(sheet).toBeVisible({
        timeout: E2E_CHROME_TIMEOUT_MS,
      });
      await expect(
        sheet.locator('.portfolio-writing-article-title')
      ).toHaveText('Chapter One');
      await expect(
        sheet.locator('.os-sheet-footer').getByRole('button', {
          name: 'Connect',
          exact: true,
        })
      ).toHaveCount(0);
      await expect(page.getByText('Connect wallet')).toHaveCount(0);
      await expect(page.getByText('Manuscript')).toHaveCount(0);
      const insets = await sheet.evaluate((root) => {
        const title = root.querySelector('.portfolio-writing-article-title');
        const progress = root.querySelector('.article-read-progress');
        if (!title || !progress) return null;
        return {
          viewport: window.innerWidth,
          progressPosition: getComputedStyle(progress).position,
          slideIsSurface: root.classList.contains('app-surface'),
          slideOpen: root.classList.contains('is-open'),
        };
      });
      expect(insets).toBeTruthy();
      expect(insets?.viewport).toBe(390);
      expect(insets?.progressPosition).toBe('sticky');
      expect(insets?.slideIsSurface).toBe(true);
      expect(insets?.slideOpen).toBe(true);
    });

    test('visitor writing cover opens the larger picture, and Read opens the reader', async ({
      page,
    }) => {
      await setE2eGraphDrops(page, 'covers');
      await gotoApp(page, '/collection/chapter-one');

      await expectCollectionPageSettled(page);
      const cover = page.getByRole('region', { name: 'Drop cover' });
      const openCover = cover.getByRole('button', { name: 'View full cover' });
      await expect(openCover).toBeVisible();
      await expect(
        cover.getByRole('button', { name: 'Open reader' })
      ).toHaveCount(0);
      await expect(
        page.getByRole('button', { name: 'View artwork' })
      ).toHaveCount(0);
      const coverBox = await cover.locator('.collection-cover').boundingBox();
      const hitBox = await openCover.boundingBox();
      expect(coverBox).toBeTruthy();
      expect(hitBox).toBeTruthy();
      expect(hitBox!.width).toBeGreaterThan(coverBox!.width * 0.9);
      expect(hitBox!.height).toBeGreaterThan(coverBox!.height * 0.9);

      await dismissNextDevOverlay(page);
      await openCover.click({ force: true });
      await expect(page.locator('.drop-art-page-sheet-panel')).toBeVisible();
      await expect(
        page.getByRole('button', { name: 'Close preview' })
      ).toBeVisible();
      await expect(page.locator('.feed-article-slide')).toHaveCount(0);
      await page.getByRole('button', { name: 'Close preview' }).click();
      await expect(page.locator('.drop-art-page-sheet-panel')).toHaveCount(0);

      const read = page.getByRole('button', { name: 'Read', exact: true });
      await read.click();
      const sheet = page.locator('.feed-article-slide');
      await expect(sheet).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
      await expect(sheet).toHaveClass(/is-open/);
      await expect(
        sheet.locator('.portfolio-writing-article-title')
      ).toHaveText('Chapter One');
    });
  });

  test('pictured cover opens the larger picture', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await setE2eGraphDrops(page, 'covers');
    await gotoApp(page, '/collection/night-drive');
    await expectCollectionPageSettled(page);
    const cover = page.getByRole('region', { name: 'Drop cover' });
    const openCover = cover.getByRole('button', { name: 'View full cover' });
    await expect(openCover).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open listen' })).toHaveCount(
      0
    );
    await expect(
      page
        .locator('.collection-use-actions')
        .getByRole('button', { name: 'Play', exact: true })
    ).toBeVisible();
    const coverBox = await cover.locator('.collection-cover').boundingBox();
    const hitBox = await openCover.boundingBox();
    expect(coverBox).toBeTruthy();
    expect(hitBox).toBeTruthy();
    expect(hitBox!.width).toBeGreaterThan(coverBox!.width * 0.9);
    expect(hitBox!.height).toBeGreaterThan(coverBox!.height * 0.9);
    await openCover.click();
    await expect(page.locator('.drop-art-page-sheet-panel')).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Close preview' })
    ).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Back from listen' })
    ).toHaveCount(0);
    await page.getByRole('button', { name: 'Close preview' }).click();
    await expect(page.locator('.drop-art-page-sheet-panel')).toHaveCount(0);

    await gotoApp(page, '/collection/quiet-print');
    await expectCollectionPageSettled(page);
    const artCover = page
      .getByRole('region', { name: 'Drop cover' })
      .getByRole('button', { name: 'View full cover' });
    await expect(artCover).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'View artwork' })
    ).toHaveCount(0);
    await artCover.click();
    await expect(page.locator('.drop-art-page-sheet-panel')).toBeVisible();
    await expect(page.locator('.drop-art-overlay-asset')).toHaveCSS(
      'border-radius',
      '13.6px'
    );
  });

  test('held audio drop puts Play above the product row', async ({ page }) => {
    await seedE2eWallet(page);
    await setE2eGraphDrop(page, 'held');
    await stubCollectionPageGraph(page, {
      heldIds: ['night-drive'],
      endedIds: ['night-drive'],
    });
    await gotoApp(page, '/collection/night-drive');

    await expectCollectionPageSettled(page);
    await expect(
      collectionPageRoot(page).locator('.collection-title')
    ).toHaveText('Night Drive');
    await expectCollectionHolderChrome(page, HOLDER_BACK);
    const play = collectionPageRoot(page)
      .locator('.collection-use-actions')
      .getByRole('link', {
        name: 'Play',
        exact: true,
      });
    await expectOsRowAction(play);
    await expect(play).toHaveAttribute(
      'href',
      /\/collectibles\/play\?.*night-drive/
    );
    await expect(page.locator('.collection-tracks')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Open listen' })).toHaveCount(
      0
    );
    await expect(
      page.getByRole('link', { name: 'Open Collectibles' })
    ).toHaveAttribute('href', HOLDER_BACK);
  });

  test('held writing drop puts Read beside Open Collectibles', async ({
    page,
  }) => {
    await seedE2eWallet(page);
    await setE2eGraphDrop(page, 'held');
    await stubCollectionPageGraph(page, {
      heldIds: ['chapter-one'],
      endedIds: ['chapter-one'],
    });
    await gotoApp(page, '/collection/chapter-one');

    await expectCollectionPageSettled(page);
    await expect(
      collectionPageRoot(page).locator('.collection-title')
    ).toHaveText('Chapter One');
    await expectCollectionHolderChrome(page, HOLDER_BACK);
    const actions = collectionPageRoot(page).locator('.collection-use-actions');
    await expect(actions.getByText('Writing')).toHaveCount(0);
    const read = actions.getByRole('button', { name: 'Read', exact: true });
    await expectOsRowAction(read);
    await expect(
      actions.getByRole('link', { name: 'Open Collectibles' })
    ).toHaveAttribute('href', HOLDER_BACK);
    await expect(page.locator('.collection-writing-locked')).toHaveCount(0);
  });

  test('held art drop still opens Collectibles without a use pill', async ({
    page,
  }) => {
    await seedE2eWallet(page);
    await setE2eGraphDrop(page, 'held');
    await stubCollectionPageGraph(page, { heldIds: ['quiet-print'] });
    await gotoApp(page, '/collection/quiet-print');

    await expectCollectionPageSettled(page);
    await expect(
      collectionPageRoot(page).locator('.collection-title')
    ).toHaveText('Quiet Print');
    await expectCollectionHolderChrome(page, HOLDER_BACK);
    await expect(
      page.getByRole('link', { name: 'Play', exact: true })
    ).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Read' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Show back' })).toHaveCount(
      0
    );
  });

  test('Collect sheet speaks one deal, not a mint form', async ({ page }) => {
    await setE2eGraphDrop(page, 'default');
    await stubCollectionPageGraph(page);
    await gotoApp(page, '/collection/night-drive');
    await expectCollectionPageSettled(page);
    await expect(
      collectionPageRoot(page).locator('.collection-title')
    ).toHaveText('Night Drive');

    await page.getByRole('button', { name: 'Mint', exact: true }).click();
    const sheet = page.getByRole('dialog', { name: 'Mint' });
    await expect(sheet).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(sheet.getByText('Night Drive', { exact: true })).toBeVisible();
    await expect(sheet.getByText('Author', { exact: true })).toHaveCount(0);
    await expect(sheet.getByText('Alice', { exact: true })).toBeVisible();
    await expect(sheet.getByText('@alice.near')).toBeVisible();
    await expect(sheet.getByText('8 of 10 left')).toBeVisible();
    await expect(sheet.getByText('2 NEAR', { exact: true })).toHaveCount(1);
    await expect(sheet.getByText('Ask ·', { exact: false })).toHaveCount(0);
    await expect(sheet.getByText('Primary mint', { exact: true })).toHaveCount(
      0
    );
    await expect(sheet.getByText('Connect to mint this scarce.')).toHaveCount(
      0
    );
    await expect(
      sheet.getByRole('button', { name: 'Connect', exact: true })
    ).toBeVisible();
  });

  test('Redeem door asks Connect, not Connect wallet', async ({ page }) => {
    await setE2eGraphDrop(page, 'default');
    await stubCollectionPageGraph(page);
    await gotoApp(page, COUPON_REDEEM_PATH);

    await expect(
      page.getByText('Connect to redeem coupons.', { exact: true })
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Connect wallet')).toHaveCount(0);
    await expect(
      page.locator('.os-app-screen[data-header-owns-connect]')
    ).toHaveCount(0);
    await expect(page.locator('.ticket-door-page-actions')).toHaveCount(0);
    await expectConnectVoice(page);
    await expect(
      page
        .getByRole('main')
        .getByRole('button', { name: 'Connect', exact: true })
    ).toBeVisible();
  });

  test('redeem camera stage keeps scan height before the camera opens', async ({
    page,
  }) => {
    await setE2eGraphDrop(page, 'default');
    await stubCollectionPageGraph(page);
    await seedE2eWallet(page, GATE_PASS_STAFF);
    await gotoApp(page, COUPON_REDEEM_PATH);

    const stage = page.locator('.ticket-door-camera-stage');
    await expect(
      page.getByRole('textbox', { name: 'Saved coupon' })
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const before = await stage.boundingBox();
    expect(before).toBeTruthy();
    expect(before!.height).toBeGreaterThan(180);
    await expect
      .poll(async () => {
        const after = await stage.boundingBox();
        return after?.height ?? 0;
      })
      .toBeCloseTo(before!.height, 0);
  });

  test('redeem looks up os4 coupon codes online', async ({ page }) => {
    let resolveRequested = false;
    await page.route('**/api/onapi/ticket-pass/resolve/**', async (route) => {
      resolveRequested = true;
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Pass not found', code: 'not_found' }),
      });
    });
    await setE2eGraphDrop(page, 'default');
    await stubCollectionPageGraph(page);
    await seedE2eWallet(page, GATE_PASS_STAFF);
    await gotoApp(page, COUPON_REDEEM_PATH);
    await expect(
      page.getByRole('textbox', { name: 'Saved coupon' })
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });

    const paste = page.getByRole('textbox', { name: 'Saved coupon' });
    await paste.fill('os4|e2e-counter-coupon');
    await page.getByRole('button', { name: 'Look up' }).click();
    await expect(
      page.getByText('Door code expired or offline', { exact: false })
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    expect(resolveRequested).toBe(true);
  });

  test('redeem looks up a signed coupon', async ({ page }) => {
    const key = await generateEd25519Key();
    const session = {
      accountId: COUPON_GUEST,
      network: 'testnet' as const,
      contract: 'core' as const,
      path: `${COUPON_GUEST}/`,
      publicKey: key.publicKey,
      expiresAt: Date.now() + 120_000,
      key,
    };
    const livePayload = await e2eSignTicketPassOs2({
      session: session as never,
      collectionId: 'counter-coupon',
      tokenId: 'counter-coupon:1',
      nowMs: Date.now(),
      ttlMs: 60_000,
    });
    expect(livePayload).toBeTruthy();

    await stubTicketDoorNearRpc(page, {
      tokenStatus: {
        tokenId: 'counter-coupon:1',
        ownerId: COUPON_GUEST,
        collectionId: 'counter-coupon',
        title: 'Counter Coupon',
      },
      ownerAccessKeys: [key.publicKey],
    });
    await setE2eGraphDrop(page, 'default');
    await stubCollectionPageGraph(page);
    await seedE2eWallet(page, GATE_PASS_STAFF);
    await gotoApp(page, COUPON_REDEEM_PATH);
    await expect(
      page.getByRole('textbox', { name: 'Saved coupon' })
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });

    await page
      .getByRole('textbox', { name: 'Saved coupon' })
      .fill(livePayload!);
    await page.getByRole('button', { name: 'Look up' }).click();
    await expect(
      page.getByText('Confirm this guest to redeem', { exact: true })
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(page.getByText('Coupon #1', { exact: true })).toBeVisible();
  });

  test('door log shows staff face aligned with name on check-in rows', async ({
    page,
  }) => {
    await setE2eGraphDrop(page, 'default');
    await stubCollectionPageGraph(page);
    await stubDoorLogRedeemGraph(page, {
      collectionId: 'gate-pass',
      tokenId: 'gate-pass:1',
      guestId: 'maya.near',
      staffId: GATE_PASS_STAFF,
    });
    await seedE2eWallet(page, GATE_PASS_STAFF);
    await gotoApp(page, '/collection/gate-pass');
    await expectCollectionPageSettled(page);
    await page.getByRole('button', { name: 'Open door log' }).click();
    const sheet = page.getByRole('dialog', { name: 'Door log' });
    await expect(sheet).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(sheet.getByText('Pass #1', { exact: true })).toBeVisible({
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect(sheet.getByText('Maya Chen')).toBeVisible();
    const staffParty = sheet.locator('.collection-door-log-staff-party');
    await expect(staffParty).toHaveCount(1);
    await expect(
      staffParty.getByText('Door Staff', { exact: true })
    ).toBeVisible();
    await expect(staffParty.locator('.profile-avatar--sm')).toHaveCount(1);
    const avatar = staffParty.locator('.profile-avatar--sm');
    const name = staffParty.locator('.scarce-buy-party-name');
    const avatarBox = await avatar.boundingBox();
    const nameBox = await name.boundingBox();
    expect(avatarBox && nameBox).toBeTruthy();
    const avatarMid = avatarBox!.y + avatarBox!.height / 2;
    const nameMid = nameBox!.y + nameBox!.height / 2;
    expect(Math.abs(avatarMid - nameMid)).toBeLessThan(4);
    await expect(
      sheet.locator('.collection-door-log-absolute').first()
    ).toContainText('·');
    await expect(sheet.locator('.standing-row-time').first()).toBeVisible();
  });

  test('past ticket drop opens door log with empty copy', async ({ page }) => {
    await setE2eGraphDrop(page, 'default');
    await stubCollectionPageGraph(page);
    await seedE2eWallet(page, GATE_PASS_STAFF);
    await gotoApp(page, '/collection/gate-pass');
    await expectCollectionPageSettled(page);
    await page.getByRole('button', { name: 'Open door log' }).click();
    const sheet = page.getByRole('dialog', { name: 'Door log' });
    await expect(sheet).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(
      sheet.getByText(
        'No check-ins yet. Passes admitted at the door show up here.',
        { exact: true }
      )
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(sheet.locator('.collection-door-log-staff-party')).toHaveCount(
      0
    );
    await expect(
      sheet.getByRole('button', { name: 'Refresh door log' })
    ).toBeVisible();
  });

  test('Admit door asks Connect, not Connect wallet', async ({ page }) => {
    await setE2eGraphDrop(page, 'default');
    await stubCollectionPageGraph(page);
    await gotoApp(page, '/collection/gate-pass/door');

    await expect(
      page.getByText('Connect to admit guests.', { exact: true })
    ).toBeVisible({ timeout: 30_000 });
    await expect(page.getByText('Connect wallet')).toHaveCount(0);
    await expect(
      page.locator('.os-app-screen[data-header-owns-connect]')
    ).toHaveCount(0);
    await expect(page.locator('.ticket-door-page-actions')).toHaveCount(0);
    await expectConnectVoice(page);
    await expect(page.locator('.portfolio-summon-hint--connect')).toHaveCount(
      0
    );
    await expect(
      page
        .getByRole('main')
        .getByRole('button', { name: 'Connect', exact: true })
    ).toBeVisible();
  });

  test('saved Show pass keeps the QR and offers a picture', async ({
    page,
  }) => {
    const { key, payload, expMs } = await signedGatePassFixture();
    const qrValue = GATE_PASS_QR;
    await page.route('**/api/onapi/ticket-pass/resolve/**', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ signedPayload: qrValue }),
      });
    });
    await stubGatePassOwnerNear(page, key.publicKey);
    await page
      .context()
      .grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(
      (record) => {
        window.localStorage.setItem(
          'onsocial.ticket-pass.v1',
          JSON.stringify({ 'gate-pass:1': record })
        );
      },
      {
        tokenId: GATE_PASS_TOKEN,
        ownerId: GATE_PASS_STAFF,
        payload,
        expMs,
        presentationId: GATE_PASS_PRESENTATION,
        qrValue,
      }
    );
    await seedE2eWallet(page, GATE_PASS_STAFF);
    await setE2eGraphDrop(page, 'default');
    await stubCollectionPageGraph(page);
    await gotoApp(page, '/collection/gate-pass?pass=1&t=gate-pass:1');
    await expectCollectionPageSettled(page);

    const pass = page.locator('.ticket-show-pass');
    await expect(pass).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(
      pass.getByRole('button', { name: 'Enlarge pass code for Gate Pass' })
    ).toBeVisible();
    const artwork = pass.getByRole('button', {
      name: 'View artwork for Gate Pass',
    });
    await expect(artwork).toBeVisible();
    const artBox = await artwork.boundingBox();
    expect(artBox).toBeTruthy();
    expect(artBox!.width).toBeGreaterThan(36);
    expect(artBox!.width).toBeLessThan(96);
    expect(Math.abs(artBox!.width - artBox!.height)).toBeLessThan(2);
    await artwork.click();
    const enlarged = page.locator('img.drop-art-overlay-asset');
    await expect(enlarged).toBeVisible();
    await expect(enlarged).toHaveCSS('border-radius', '13.6px');
    const enlargedBox = await enlarged.boundingBox();
    expect(enlargedBox).toBeTruthy();
    expect(enlargedBox!.width / enlargedBox!.height).toBeCloseTo(0.75, 1);
    await page.getByRole('button', { name: 'Close preview' }).click();
    await expect(page.locator('.drop-art-page-sheet-panel')).toHaveCount(0);
    await expect(pass.locator('.ticket-show-pass-name')).toHaveText(
      'Gate Pass'
    );
    // Resolved token status (one unused check-in) paints beside the live QR.
    await expect(pass.locator('.ticket-show-pass-status')).toHaveText(
      '1 check-in left'
    );
    await expect(pass.getByText('Pass #1', { exact: true })).toBeVisible();
    await expect(
      page.getByRole('button', { name: 'Back from pass' })
    ).toBeVisible();
    await expect(pass.getByRole('button', { name: 'Download' })).toBeVisible();
    await expect(pass.getByRole('button', { name: 'Save' })).toHaveCount(0);
    const copy = pass.getByRole('button', {
      name: 'Copy door scan code',
    });
    await expect(copy).toBeVisible();
    const seatBox = await pass
      .getByText('Pass #1', { exact: true })
      .boundingBox();
    const copyBox = await copy.boundingBox();
    expect(seatBox && copyBox && copyBox.x > seatBox.x).toBe(true);
    await expect(pass.getByText(payload)).toHaveCount(0);
    await copy.click();
    await expect(
      pass.getByRole('button', { name: 'Door scan code copied' })
    ).toBeVisible();
    await expect(pass.getByText('Copied', { exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(
      qrValue
    );
    const headerTitle = page.locator('.ticket-pass-slide .os-app-screen-title');
    await expect(headerTitle).toHaveText('Gate Pass');
    const headerBox = await headerTitle.boundingBox();
    expect((headerBox?.width ?? 0) < 8).toBe(true);

    const downloadPromise = page.waitForEvent('download');
    await pass.getByRole('button', { name: 'Download' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toBe('gate-pass-pass.png');
  });

  test('Show pass recovery when door presentation is gone', async ({
    page,
  }) => {
    const { key, payload, expMs } = await signedGatePassFixture();
    const qrValue = GATE_PASS_QR;
    await page.route('**/api/onapi/ticket-pass/resolve/**', async (route) => {
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Pass not found', code: 'not_found' }),
      });
    });
    await stubGatePassOwnerNear(page, key.publicKey);
    await page.addInitScript(
      (record) => {
        window.localStorage.setItem(
          'onsocial.ticket-pass.v1',
          JSON.stringify({ 'gate-pass:1': record })
        );
      },
      {
        tokenId: GATE_PASS_TOKEN,
        ownerId: GATE_PASS_STAFF,
        payload,
        expMs,
        presentationId: GATE_PASS_PRESENTATION,
        qrValue,
      }
    );
    await seedE2eWallet(page, GATE_PASS_STAFF);
    await setE2eGraphDrop(page, 'default');
    await stubCollectionPageGraph(page);
    await gotoApp(page, '/collection/gate-pass?pass=1&t=gate-pass:1');
    await expectCollectionPageSettled(page);

    const pass = page.locator('.ticket-show-pass');
    await expect(pass).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(
      pass.getByText('Door code expired. Sign a new door code.', {
        exact: true,
      })
    ).toBeVisible();
    await expect(
      pass.getByRole('button', { name: 'Allow access', exact: true })
    ).toBeVisible();
    await expect(
      pass.getByRole('button', { name: 'Enlarge pass code for Gate Pass' })
    ).toHaveCount(0);
    await expect(
      pass.locator('.ticket-show-pass-qr.is-recovery')
    ).toBeVisible();
    await expect(pass.locator('.ticket-show-pass-qr-pending')).toHaveCount(0);
  });

  test('Show pass recovery survives Allow access tap', async ({ page }) => {
    const { key, payload, expMs } = await signedGatePassFixture();
    const qrValue = GATE_PASS_QR;
    await page.route('**/api/onapi/ticket-pass/resolve/**', async (route) => {
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Pass not found', code: 'not_found' }),
      });
    });
    await stubGatePassOwnerNear(page, key.publicKey);
    await page.addInitScript(
      (record) => {
        window.localStorage.setItem(
          'onsocial.ticket-pass.v1',
          JSON.stringify({ 'gate-pass:1': record })
        );
      },
      {
        tokenId: GATE_PASS_TOKEN,
        ownerId: GATE_PASS_STAFF,
        payload,
        expMs,
        presentationId: GATE_PASS_PRESENTATION,
        qrValue,
      }
    );
    await seedE2eWallet(page, GATE_PASS_STAFF);
    await setE2eGraphDrop(page, 'default');
    await stubCollectionPageGraph(page);
    await gotoApp(page, '/collection/gate-pass?pass=1&t=gate-pass:1');
    await expectCollectionPageSettled(page);

    const pass = page.locator('.ticket-show-pass');
    const recoveryCopy = 'Door code expired. Sign a new door code.';
    await expect(pass).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await expect(pass.getByText(recoveryCopy, { exact: true })).toBeVisible();
    const allow = pass.getByRole('button', {
      name: 'Allow access',
      exact: true,
    });
    await expect(allow).toBeVisible();
    await allow.click();
    await expect(pass.getByText(recoveryCopy, { exact: true })).toBeVisible({
      timeout: 5_000,
    });
    await expect(
      pass.locator('.ticket-show-pass-qr.is-recovery')
    ).toBeVisible();
    await expect(pass.locator('.ticket-show-pass-qr-pending')).toHaveCount(0);
    await expect(
      pass.getByText('Checking door code…', { exact: true })
    ).toHaveCount(0);
  });

  test('door looks up os4 presentation codes online', async ({ page }) => {
    let resolveRequested = false;
    await page.route('**/api/onapi/ticket-pass/resolve/**', async (route) => {
      resolveRequested = true;
      await route.fulfill({
        status: 404,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Pass not found', code: 'not_found' }),
      });
    });
    await setE2eGraphDrop(page, 'default');
    await stubCollectionPageGraph(page);
    await seedE2eWallet(page, GATE_PASS_STAFF);
    await gotoApp(page, '/collection/gate-pass/door');
    await expect(page.getByRole('textbox', { name: 'Saved pass' })).toBeVisible(
      {
        timeout: E2E_CHROME_TIMEOUT_MS,
      }
    );

    const paste = page.getByRole('textbox', { name: 'Saved pass' });
    await paste.fill('os4|e2e-missing-presentation');
    await page.getByRole('button', { name: 'Look up' }).click();
    await expect(
      page.getByText('Door code expired or offline', { exact: false })
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    expect(resolveRequested).toBe(true);
  });

  test('See who searches the guest roster', async ({ page }) => {
    await setE2eGraphDrop(page, 'default');
    await stubCollectionPageGraph(page);
    await page.route('**/api/onapi/graph/query', async (route) => {
      const raw = route.request().postData() ?? '';
      let query = '';
      try {
        query = String((JSON.parse(raw) as { query?: string }).query ?? '');
      } catch {
        query = raw;
      }
      if (query.includes('EventHolders')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: {
              scarcesTokenOwners: [
                { ownerId: 'maya.near' },
                { ownerId: 'alex.near' },
              ],
            },
          }),
        });
        return;
      }
      if (query.includes('ProfileStatsBatch')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: {
              profileSearch: [
                { accountId: 'maya.near', name: 'Maya Chen' },
                { accountId: 'alex.near', name: null },
              ],
              profileKinds: [],
              reputationScores: [],
            },
          }),
        });
        return;
      }
      await route.fallback();
    });

    await gotoApp(page, '/collection/gate-pass');
    await expectCollectionPageSettled(page);
    await page.getByRole('button', { name: 'See who', exact: true }).click();

    const sheet = page.getByRole('dialog', { name: 'Gate Pass' });
    await expect(sheet).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const search = sheet.getByRole('textbox', {
      name: 'Search who’s going by name',
    });
    await expect(search).toBeVisible();
    await expect(sheet.getByText('2 sold · 2 going')).toBeVisible();
    await expect(sheet.getByText('Maya Chen')).toBeVisible();
    await expect(sheet.getByText('alex.near').first()).toBeVisible();

    await search.fill('chen');
    await expect(sheet.getByText('Maya Chen')).toBeVisible();
    await expect(sheet.getByText('alex.near')).toHaveCount(0);
    await expect(sheet.getByText('1 match', { exact: true })).toBeVisible();
    await expect(sheet.getByText('2 sold · 2 going')).toHaveCount(0);

    await search.fill('@maya');
    await expect(sheet.getByText('Maya Chen')).toBeVisible();
    await expect(sheet.getByText('1 match', { exact: true })).toBeVisible();

    await search.fill('nobody');
    await expect(sheet.getByText('No matches.', { exact: true })).toBeVisible();
    await expect(sheet.getByText('Maya Chen')).toHaveCount(0);
    await expect(sheet.getByText('2 sold · 2 going')).toHaveCount(0);
  });

  test('audio See who lists who is holding', async ({ page }) => {
    await setE2eGraphDrop(page, 'default');
    await stubCollectionPageGraph(page);
    await page.route('**/api/onapi/graph/query', async (route) => {
      const raw = route.request().postData() ?? '';
      let query = '';
      try {
        query = String((JSON.parse(raw) as { query?: string }).query ?? '');
      } catch {
        query = raw;
      }
      if (query.includes('EventHolders')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: {
              scarcesTokenOwners: [
                { ownerId: 'maya.near' },
                { ownerId: 'alex.near' },
              ],
            },
          }),
        });
        return;
      }
      if (query.includes('ProfileStatsBatch')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: {
              profileSearch: [
                { accountId: 'maya.near', name: 'Maya Chen' },
                { accountId: 'alex.near', name: null },
              ],
              profileKinds: [],
              reputationScores: [],
            },
          }),
        });
        return;
      }
      await route.fallback();
    });

    await gotoApp(page, '/collection/night-drive');
    await expectCollectionPageSettled(page);
    await expect(page.getByText('2 sold · 2 holding')).toBeVisible();
    await page.getByRole('button', { name: 'See who', exact: true }).click();

    const sheet = page.getByRole('dialog', { name: 'Night Drive' });
    await expect(sheet).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const search = sheet.getByRole('textbox', {
      name: 'Search who has one by name',
    });
    await expect(search).toBeVisible();
    await expect(sheet.getByText('Maya Chen')).toBeVisible();
    await expect(sheet.getByText('alex.near').first()).toBeVisible();

    await search.fill('@maya');
    await expect(sheet.getByText('Maya Chen')).toBeVisible();
    await expect(sheet.getByText('1 match', { exact: true })).toBeVisible();
    await expect(sheet.getByText('alex.near')).toHaveCount(0);
    await expect(sheet.getByText('2 sold · 2 holding')).toHaveCount(0);
  });

  test('the open drop supply follows a later read', async ({ page }) => {
    await setE2eGraphDrop(page, 'default');
    let mintedCount = 2;
    await page.route('**/api/onapi/graph/query', async (route) => {
      const raw = route.request().postData() ?? '';
      const oneDrop =
        raw.includes('ScarcesCollectionCurrent') &&
        !raw.includes('ScarcesCollectionsCurrent');
      if (!oneDrop) {
        await route.continue();
        return;
      }
      const row = {
        ...e2eDropCollectionRow('night-drive'),
        mintedCount,
        remaining: 10 - mintedCount,
      };
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: { scarcesCollectionsCurrent: [row] },
        }),
      });
    });

    await gotoApp(page, '/collection/night-drive');
    await expect(collectionPageRoot(page)).toHaveCount(1);
    const supply = collectionPageRoot(page).locator(
      '.collection-commerce-supply .sr-only'
    );
    await expect(supply).toHaveText('2 of 10 minted');
    await expect(
      collectionPageRoot(page).locator('.collection-commerce-supply-minted')
    ).toHaveText('minted');
    await expect(
      page.locator('.os-app-screen-actions .collection-header-status')
    ).toHaveText('Sale open');
    await expect(
      collectionPageRoot(page).locator(
        '.collection-product-row .collection-product-status'
      )
    ).toHaveText('Sale open');
    mintedCount = 5;
    await expect(supply).toHaveText('5 of 10 minted', {
      timeout: LIVE_DROP_SUPPLY_MS + 4_000,
    });
    await expect(
      collectionPageRoot(page).locator('.collection-commerce-supply-minted')
    ).toHaveText('minted');
    await expect(
      collectionPageRoot(page).locator('.os-rolling-number')
    ).toHaveCount(2);
  });
});
