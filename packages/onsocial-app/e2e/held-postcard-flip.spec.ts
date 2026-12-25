import { expect, test, type Page } from '@playwright/test';
import { COLLECTIBLES_VAULT_OWNER } from './helpers/collectibles-vault';
import { seedE2eWallet } from './helpers/collection-page';
import { gotoApp } from './helpers';
import { e2eDropCollectionRow } from '../src/lib/e2e-graph-stubs';

const COVER = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200"><rect width="1200" height="1200" fill="#1c4d6e"/><circle cx="600" cy="600" r="210" fill="#f4f4f4"/></svg>'
)}`;
const COVER_B = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="1200"><rect width="1200" height="1200" fill="#6e3b1c"/><circle cx="600" cy="600" r="210" fill="#f4e4c4"/></svg>'
)}`;

function collectionRow(opts: {
  collectionId: string;
  title: string;
  kind: string;
  coverMedia: string;
}) {
  return {
    collectionId: opts.collectionId,
    creatorId: 'alice.near',
    appId: null,
    price: '2000000000000000000000000',
    allowlistPrice: null,
    totalSupply: 10,
    mintedCount: 2,
    remaining: 8,
    startTime: null,
    endTime: null,
    createdAt: 1_700_000_000_000,
    mintMode: null,
    maxPerWallet: null,
    paused: false,
    cancelled: false,
    banned: false,
    transferable: true,
    renewable: false,
    maxRedeems: null,
    randomAssignment: false,
    uncancellable: false,
    appCommissionBps: null,
    title: opts.title,
    media: null,
    description: null,
    kind: opts.kind,
    mediumKind: opts.kind,
    sourcePostPath: null,
    metadataTemplate: JSON.stringify({
      title: opts.title,
      media: opts.coverMedia,
      extra: JSON.stringify({ kind: opts.kind }),
    }),
    metadata: null,
    extraJson: JSON.stringify({ kind: opts.kind }),
    royaltyJson: null,
    createdBlockHeight: 1,
    createdBlockTimestamp: 1,
    updatedBlockHeight: 1,
    updatedBlockTimestamp: 1,
  };
}

function ownedRow(opts: {
  tokenId: string;
  collectionId: string;
  updatedBlockTimestamp: number;
}) {
  return {
    tokenId: opts.tokenId,
    ownerId: COLLECTIBLES_VAULT_OWNER,
    burned: false,
    collectionId: opts.collectionId,
    appId: null,
    mintedBlockTimestamp: 1,
    updatedBlockTimestamp: opts.updatedBlockTimestamp,
  };
}

async function stubHeldPostcardVault(page: Page): Promise<void> {
  await page.route('**/api/onapi/graph/query', async (route) => {
    const raw = route.request().postData() ?? '';
    let query = '';
    let variables: Record<string, unknown> = {};
    try {
      const body = JSON.parse(raw) as {
        query?: string;
        variables?: Record<string, unknown>;
      };
      query = String(body.query ?? '');
      variables = body.variables ?? {};
    } catch {
      query = raw;
    }
    const fulfill = (data: unknown) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ data }),
      });

    if (query.includes('ScarcesOwnedBy')) {
      return fulfill({
        scarcesTokenOwners: [
          ownedRow({
            tokenId: 'postcard-note:1',
            collectionId: 'postcard-note',
            updatedBlockTimestamp: 4,
          }),
          ownedRow({
            tokenId: 'harbor-card:1',
            collectionId: 'harbor-card',
            updatedBlockTimestamp: 3,
          }),
          ownedRow({
            tokenId: 'harbor-card:2',
            collectionId: 'harbor-card',
            updatedBlockTimestamp: 2,
          }),
          ownedRow({
            tokenId: 'night-drive:1',
            collectionId: 'night-drive',
            updatedBlockTimestamp: 1,
          }),
        ],
      });
    }
    if (query.includes('ScarcesCollectionsCurrentByIds')) {
      return fulfill({
        scarcesCollectionsCurrent: [
          collectionRow({
            collectionId: 'postcard-note',
            title: 'Postcard Note',
            kind: 'postcard',
            coverMedia: COVER,
          }),
          collectionRow({
            collectionId: 'harbor-card',
            title: 'Harbor Card',
            kind: 'postcard',
            coverMedia: COVER_B,
          }),
          collectionRow({
            collectionId: 'night-drive',
            title: 'Night Drive',
            kind: 'audio',
            coverMedia: COVER,
          }),
        ],
      });
    }
    if (query.includes('ScarcesActiveListings')) {
      return fulfill({ scarcesActiveListings: [] });
    }
    if (query.includes('TokenHistory')) {
      const tokenId = String(variables.tokenId ?? '');
      return fulfill({
        scarcesEvents: tokenId
          ? [
              {
                id: 'receipt-1-SCARCE_UPDATE-transfer',
                eventType: 'SCARCE_UPDATE',
                operation: 'transfer',
                author: 'alice.testnet',
                blockHeight: 12,
                blockTimestamp: 1_720_000_000_000,
                tokenId,
                memo: 'Wish you were here',
                extraData: JSON.stringify({
                  old_owner_id: 'alice.testnet',
                  sender_id: 'alice.testnet',
                  token_id: tokenId,
                  memo: 'Wish you were here',
                }),
              },
            ]
          : [],
      });
    }
    if (query.includes('ScarcesEvents')) {
      return fulfill({ scarcesEvents: [] });
    }
    if (
      query.includes('ScarcesCollectionCurrent') &&
      !query.includes('ScarcesCollectionsCurrent')
    ) {
      const id = String(variables.collectionId ?? '');
      const row =
        id === 'postcard-note' || id === 'night-drive'
          ? e2eDropCollectionRow(id)
          : null;
      return fulfill({
        scarcesCollectionsCurrent: row ? [row] : [],
      });
    }
    if (query.includes('OwnsCollectionEdition')) {
      const id = String(variables.collectionId ?? '');
      const tokenId =
        id === 'postcard-note'
          ? 'postcard-note:1'
          : id === 'harbor-card'
            ? 'harbor-card:1'
            : id === 'night-drive'
              ? 'night-drive:1'
              : null;
      return fulfill({
        scarcesTokenOwners: tokenId ? [{ tokenId }] : [],
      });
    }
    return route.continue();
  });
}

async function openHeldPostcardVault(page: Page): Promise<void> {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await seedE2eWallet(page, COLLECTIBLES_VAULT_OWNER);
  await stubHeldPostcardVault(page);
  await gotoApp(page, `/@${COLLECTIBLES_VAULT_OWNER}/collectibles`);
  await expect(page.getByText('Postcard Note').first()).toBeVisible({
    timeout: 30_000,
  });
}

async function expectPostcardShape(
  page: Page,
  root: ReturnType<Page['locator']>
) {
  const box = await root.boundingBox();
  expect(box).toBeTruthy();
  expect(Math.abs(box!.width - box!.height * 1.5)).toBeLessThan(2);
}

/** Face card fills the column minus one gutter, and is wider than the 20rem drop cover. */
async function expectPostcardFaceSize(
  page: Page,
  face: ReturnType<Page['locator']>
) {
  const stage = face.locator('.held-postcard-face-stage');
  await expectPostcardShape(page, stage);
  const stageBox = await stage.boundingBox();
  const faceBox = await face.boundingBox();
  expect(stageBox).toBeTruthy();
  expect(faceBox).toBeTruthy();
  const gutter = await page.evaluate(() => {
    const raw = getComputedStyle(document.documentElement)
      .getPropertyValue('--os-screen-body-pad-x')
      .trim();
    const probe = document.createElement('div');
    probe.style.width = raw || '0.75rem';
    document.body.appendChild(probe);
    const px = probe.getBoundingClientRect().width;
    probe.remove();
    return px;
  });
  expect(stageBox!.width).toBeGreaterThan(320);
  expect(stageBox!.width).toBeLessThanOrEqual(faceBox!.width - gutter * 2 + 2);
  expect(stageBox!.width).toBeGreaterThan(faceBox!.width - gutter * 2 - 8);
}

async function expectFaceFlip(face: ReturnType<Page['locator']>) {
  const flip = face.getByRole('button', { name: 'Show back' });
  await expect(flip).toBeVisible();
  const plate = await face.evaluate((root) => {
    const stage = root.querySelector('.held-postcard-face-stage');
    const seat = root.querySelector(
      '.postcard-flip-front .postcard-flip-face-clip'
    );
    return {
      stageBg: stage ? getComputedStyle(stage).backgroundColor : '',
      seatBg: seat ? getComputedStyle(seat).backgroundColor : '',
    };
  });
  expect(
    plate.stageBg === 'rgba(0, 0, 0, 0)' || plate.stageBg === 'transparent'
  ).toBe(true);
  expect(plate.seatBg).not.toBe('rgba(0, 0, 0, 0)');
  expect(plate.seatBg).not.toBe('transparent');
  await expect(flip).not.toHaveAttribute('aria-pressed');
  await face.getByRole('button', { name: 'Back from postcard' }).focus();
  await face.page().keyboard.press('Tab');
  await expect(flip).toBeFocused();
  await face.page().keyboard.press('Tab');
  const nextCopy = face.getByRole('button', { name: 'Next copy' });
  if ((await nextCopy.count()) > 0) {
    await expect(nextCopy).toBeFocused();
  }
  await flip.click();
  await expect(face.locator('.postcard-flip')).toHaveAttribute(
    'data-face',
    'back'
  );
  await expect(
    face.getByRole('button', { name: 'Show front' })
  ).toBeFocused();
  await expect(face.locator('.postcard-flip-note')).toHaveText(
    'Wish you were here'
  );
  const sender = face.locator('.postcard-flip-meta a.drops-discovery-party');
  await face.page().keyboard.press('Tab');
  await expect(sender).toBeFocused();
  await expect(sender).toHaveAttribute('href', /@alice\.testnet/);
  await expect(sender.locator('.drops-discovery-by')).toBeVisible();
  await expect(sender.locator('.drops-discovery-sub')).toHaveCount(0);
  await expect(sender).toHaveAttribute('aria-label', /@alice\.testnet/);
  await expect(face.locator('.postcard-flip-when')).toHaveText('Jul 3, 2024');
  await expect(sender.locator('.profile-avatar')).toBeVisible();
  await sender.hover();
  const signature = await sender.evaluate((el) => {
    const name = el.querySelector('.drops-discovery-by');
    const when = el.parentElement?.querySelector('.postcard-flip-when');
    const style = getComputedStyle(el);
    const nameBox = name?.getBoundingClientRect();
    const whenBox = when?.getBoundingClientRect();
    return {
      deco: style.textDecorationLine,
      minHeight: style.minHeight,
      height: el.getBoundingClientRect().height,
      nameDeco: name ? getComputedStyle(name).textDecorationLine : '',
      nameColor: name ? getComputedStyle(name).color : '',
      nameMid: nameBox ? nameBox.top + nameBox.height / 2 : 0,
      whenMid: whenBox ? whenBox.top + whenBox.height / 2 : 0,
    };
  });
  expect(signature.deco).toBe('none');
  expect(signature.nameDeco).toBe('none');
  expect(signature.height).toBeGreaterThanOrEqual(24);
  expect(signature.height).toBeLessThan(36);
  expect(signature.nameColor).toBe('rgb(42, 36, 28)');
  expect(Math.abs(signature.nameMid - signature.whenMid)).toBeLessThan(3);
  await expect(face.locator('button.postcard-flip-toggle')).toHaveCount(0);
  await expect(
    face.getByRole('button', { name: /View full cover/ })
  ).toHaveCount(0);
  const paper = await face
    .locator('.postcard-flip-back-sheet')
    .evaluate((el) => {
      const style = getComputedStyle(el);
      const meta = el.querySelector('.postcard-flip-meta');
      return {
        background: style.backgroundColor,
        color: style.color,
        border: meta ? getComputedStyle(meta).borderTopStyle : '',
      };
    });
  expect(paper.background).toBe('rgb(243, 238, 228)');
  expect(paper.color).toBe('rgb(42, 36, 28)');
  expect(paper.border).toBe('dashed');
  await expect(
    face.getByRole('button', { name: 'Show front' })
  ).toBeVisible();
}

test.describe('held postcard face', () => {
  test('shelf postcard Open opens the face, which flips to the transfer note', async ({
    page,
  }) => {
    await openHeldPostcardVault(page);

    const shelf = page.locator('.collectibles-holding-row').filter({
      hasText: 'Postcard Note',
    });
    await expect(
      shelf.getByRole('button', { name: 'Show back' })
    ).toHaveCount(0);

    const audio = page.locator('.collectibles-holding-row').filter({
      hasText: 'Night Drive',
    });
    await expect(
      audio.getByRole('button', { name: 'Show back' })
    ).toHaveCount(0);

    await shelf.getByRole('button', { name: 'Open Postcard Note' }).click();
    const face = page.locator('.held-postcard-face');
    await expect(face).toBeVisible();
    await expectPostcardFaceSize(page, face);
    await expect(face.locator('.postcard-flip-cue')).toHaveCount(0);
    await expect(
      page.getByRole('button', { name: 'Open Postcard Note' })
    ).toHaveCount(0);
    const dockWhileOpen = await page.evaluate(() => {
      const dock = document.querySelector('.portfolio-summon-dock');
      if (!(dock instanceof HTMLElement)) return null;
      return getComputedStyle(dock).opacity;
    });
    expect(dockWhileOpen).toBe('0');
    await expectFaceFlip(face);

    await face.getByRole('button', { name: 'Back from postcard' }).click();
    await expect(face).toHaveCount(0);
    await expect(shelf).toBeVisible();
    await expect
      .poll(async () =>
        page.evaluate(() => {
          const dock = document.querySelector('.portfolio-summon-dock');
          return dock instanceof HTMLElement
            ? getComputedStyle(dock).opacity
            : null;
        })
      )
      .toBe('1');

    await shelf.getByRole('button', { name: 'Open Postcard Note' }).click();
    await expect(face).toBeVisible();
    await face.getByRole('button', { name: 'Show back' }).click();
    await expect(face.locator('.postcard-flip')).toHaveAttribute(
      'data-face',
      'back'
    );
    await page.keyboard.press('Escape');
    await expect(face).toHaveCount(0);
    await expect(
      shelf.getByRole('button', { name: 'Open Postcard Note' })
    ).toBeFocused();
  });

  test('sender Back returns to Collectibles and reopens the card', async ({
    page,
  }) => {
    await openHeldPostcardVault(page);
    const shelf = page.locator('.collectibles-holding-row').filter({
      hasText: 'Postcard Note',
    });
    await shelf.getByRole('button', { name: 'Open Postcard Note' }).click();
    const face = page.locator('.held-postcard-face');
    await expect(face).toBeVisible();
    await face.getByRole('button', { name: 'Show back' }).click();
    await face.locator('.postcard-flip-meta a.drops-discovery-party').click();
    await expect(page).toHaveURL(/@alice\.testnet/);
    await page.evaluate(() => {
      const hop: { path: string; cardUp: boolean; vault: boolean }[] = [];
      (window as Window & { __postcardReturn?: typeof hop }).__postcardReturn =
        hop;
      const tick = () => {
        const card = document.querySelector('.held-postcard-face');
        const vault = document.querySelector('.collectibles-screen');
        hop.push({
          path: location.pathname,
          cardUp:
            card instanceof HTMLElement &&
            getComputedStyle(card).visibility !== 'hidden',
          vault:
            vault instanceof HTMLElement &&
            getComputedStyle(vault).visibility !== 'hidden',
        });
        if (!document.querySelector('.held-postcard-face')) {
          requestAnimationFrame(tick);
        }
      };
      tick();
    });
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page).toHaveURL(
      new RegExp(`/@${COLLECTIBLES_VAULT_OWNER}/collectibles`)
    );
    await expect(page.locator('.held-postcard-face')).toBeVisible();
    const vaultFlash = await page.evaluate(() => {
      const hop =
        (
          window as Window & {
            __postcardReturn?: {
              path: string;
              cardUp: boolean;
              vault: boolean;
            }[];
          }
        ).__postcardReturn ?? [];
      return hop.some(
        (frame) =>
          frame.path.includes('/collectibles') && frame.vault && !frame.cardUp
      );
    });
    expect(vaultFlash).toBe(false);
    await expect(
      page.locator('.held-postcard-face .postcard-flip')
    ).toHaveAttribute('data-face', 'back');
    await page.keyboard.press('Escape');
    await expect(page.locator('.held-postcard-face')).toHaveCount(0);
    await expect(
      shelf.getByRole('button', { name: 'Open Postcard Note' })
    ).toBeFocused();
  });

  test('sender Back from a drop overlay reopens the card', async ({ page }) => {
    await openHeldPostcardVault(page);
    await page
      .getByRole('link', { name: 'Open drop for Postcard Note' })
      .click();
    const drop = page.getByRole('dialog', { name: 'Drop' });
    await expect(drop).toBeVisible();
    await drop.getByRole('button', { name: 'Open', exact: true }).click();
    const face = page.locator('.held-postcard-face');
    await expect(face).toBeVisible();
    const dropDockWhileCard = await page.evaluate(() => {
      const dock = document.querySelector('.portfolio-summon-dock');
      if (!(dock instanceof HTMLElement)) return 'missing';
      return getComputedStyle(dock).opacity;
    });
    expect(dropDockWhileCard).toBe('0');
    await face.getByRole('button', { name: 'Show back' }).click();
    await page.evaluate(() => {
      const hop: { path: string; cardUp: boolean }[] = [];
      (window as Window & { __postcardHop?: typeof hop }).__postcardHop = hop;
      const tick = () => {
        const card = document.querySelector('.held-postcard-face');
        hop.push({
          path: location.pathname,
          cardUp:
            card instanceof HTMLElement &&
            getComputedStyle(card).visibility !== 'hidden',
        });
        if (!/^\/@alice\.testnet$/.test(location.pathname)) {
          requestAnimationFrame(tick);
        }
      };
      tick();
    });
    await face.locator('.postcard-flip-meta a.drops-discovery-party').click();
    await expect(page).toHaveURL(/@alice\.testnet/);
    const flashed = await page.evaluate(() => {
      const hop =
        (
          window as Window & {
            __postcardHop?: { path: string; cardUp: boolean }[];
          }
        ).__postcardHop ?? [];
      return hop.some(
        (frame) => !/^\/@alice\.testnet$/.test(frame.path) && !frame.cardUp
      );
    });
    expect(flashed).toBe(false);
    await page.evaluate(() => {
      const hop: {
        path: string;
        cardUp: boolean;
        drop: boolean;
        page: boolean;
        vault: boolean;
      }[] = [];
      (window as Window & { __postcardReturn?: typeof hop }).__postcardReturn =
        hop;
      const visible = (node: Element | null) =>
        node instanceof HTMLElement &&
        getComputedStyle(node).visibility !== 'hidden';
      const tick = () => {
        const card = document.querySelector('.held-postcard-face');
        const drop = document.querySelector('.drop-sheet-panel');
        const pageHost = [
          ...document.querySelectorAll('.collection-drop-screen'),
        ].find((node) => !node.closest('.drop-sheet-panel'));
        hop.push({
          path: location.pathname,
          cardUp: visible(card),
          drop: visible(drop),
          page: visible(pageHost ?? null),
          vault: visible(document.querySelector('.collectibles-screen')),
        });
        if (!card) {
          requestAnimationFrame(tick);
        }
      };
      tick();
    });
    await page.getByRole('button', { name: 'Back', exact: true }).click();
    await expect(page.locator('.held-postcard-face')).toBeVisible();
    const dropFlash = await page.evaluate(() => {
      const hop =
        (
          window as Window & {
            __postcardReturn?: {
              path: string;
              cardUp: boolean;
              drop: boolean;
              page: boolean;
              vault: boolean;
            }[];
          }
        ).__postcardReturn ?? [];
      return hop.some(
        (frame) => !frame.cardUp && (frame.drop || frame.page || frame.vault)
      );
    });
    expect(dropFlash).toBe(false);
    await expect(page.locator('.collectibles-screen')).toHaveCount(1);
    await expect(
      page.locator('.collection-drop-screen:not(.os-app-screen--embedded)')
    ).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('.held-postcard-face')).toHaveCount(0);
    await expect(drop).toBeVisible();
    await expect(page.locator('.collectibles-screen')).toBeVisible();
    await expect(
      drop.getByRole('button', { name: 'Open', exact: true })
    ).toBeFocused();
  });

  test('editions sheet opens each copy’s face and walks held copies', async ({
    page,
  }) => {
    await openHeldPostcardVault(page);
    await page.getByRole('button', { name: 'Open Harbor Card' }).click();
    const editions = page.getByRole('dialog', { name: 'Editions' });
    await expect(editions).toBeVisible();
    await expect(
      editions.getByRole('button', { name: 'Show back' })
    ).toHaveCount(0);

    await editions.getByRole('button', { name: 'Open #1' }).click();
    const face = page.locator('.held-postcard-face');
    await expect(face).toBeVisible();
    await expect(face).toContainText('Harbor Card · #1');
    await expectPostcardFaceSize(page, face);
    await expectFaceFlip(face);

    await face.getByRole('button', { name: 'Next copy' }).click();
    await expect(face).toContainText('Harbor Card · #2');
    await expect(face.getByRole('button', { name: 'Next copy' })).toHaveCount(
      0
    );

    await face.getByRole('button', { name: 'Previous copy' }).click();
    await expect(face).toContainText('Harbor Card · #1');
    await expect(
      face.getByRole('button', { name: 'Previous copy' })
    ).toHaveCount(0);

    await face.getByRole('button', { name: 'Back from postcard' }).click();
    await expect(face).toHaveCount(0);
  });

  test('shop stamp on the back reads as sent without a note', async ({
    page,
  }) => {
    await openHeldPostcardVault(page);
    await page.route('**/api/onapi/graph/query', async (route) => {
      const raw = route.request().postData() ?? '';
      if (!raw.includes('TokenHistory')) {
        await route.fallback();
        return;
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          data: {
            scarcesEvents: [
              {
                id: 'receipt-1-SCARCE_UPDATE-transfer',
                eventType: 'SCARCE_UPDATE',
                operation: 'transfer',
                author: 'alice.testnet',
                blockHeight: 12,
                blockTimestamp: 1_720_000_000_000,
                tokenId: 'postcard-note:1',
                memo: 'Purchased on OnSocial Marketplace',
                extraData: JSON.stringify({
                  old_owner_id: 'alice.testnet',
                  sender_id: 'alice.testnet',
                  token_id: 'postcard-note:1',
                  memo: 'Purchased on OnSocial Marketplace',
                }),
              },
            ],
          },
        }),
      });
    });
    const shelf = page.locator('.collectibles-holding-row').filter({
      hasText: 'Postcard Note',
    });
    await shelf.getByRole('button', { name: 'Open Postcard Note' }).click();
    const face = page.locator('.held-postcard-face');
    await expect(face).toBeVisible();
    await face.getByRole('button', { name: 'Show back' }).click();
    await expect(face.locator('.postcard-flip-note')).toHaveText(
      'Sent without a note.'
    );
    await expect(
      face.locator('.postcard-flip-meta a.drops-discovery-party')
    ).toBeVisible();
  });
});
