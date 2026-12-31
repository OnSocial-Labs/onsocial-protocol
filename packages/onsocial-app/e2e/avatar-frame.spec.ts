import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  dismissNextDevOverlay,
  gotoApp,
  waitForPortfolioClientReady,
} from './helpers';
import { stubCollectionPageGraph } from './helpers/collection-page';
import {
  setE2eGraphDrop,
  setE2eGraphDrops,
  setE2eGraphGuild,
  setE2eGraphMarket,
  setE2eGraphProfile,
} from './helpers/e2e-graph';
import { ENDORSE_E2E_ACCOUNT } from './helpers/endorse-compose-voice';
import { GUILD_E2E_PATH, stubGuildPage } from './helpers/guild-page';
import {
  MARKET_E2E_CREATOR,
  stubMarketCreatorShop,
} from './helpers/market-creator';
import {
  E2E_PIN_ACCOUNT,
  E2E_PROFILE_ACCOUNT,
} from '../src/lib/e2e-graph-stubs';

function svgAvatar(color: string): string {
  return `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><circle cx="32" cy="32" r="32" fill="${color}"/></svg>`
  )}`;
}

const ORBIT = {
  accountId: ENDORSE_E2E_ACCOUNT,
  viewerAccountId: null,
  counts: { incoming: 2, outgoing: 1, mutual: 0 },
  accounts: [
    {
      accountId: 'bob.testnet',
      name: 'Bob',
      avatarUrl: svgAvatar('#4f7cff'),
      kind: 'incoming',
    },
    {
      accountId: 'carol.testnet',
      name: 'Carol',
      avatarUrl: svgAvatar('#c45c26'),
      kind: 'outgoing',
    },
    {
      accountId: 'dana.testnet',
      name: 'Dana',
      avatarUrl: null,
      kind: 'outgoing',
    },
  ],
};

async function stubOrbit(page: Page) {
  await page.route('**/api/profile/network**', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(ORBIT),
    });
  });
}

async function styles(locator: Locator) {
  return locator.evaluate((el) => {
    const cs = getComputedStyle(el);
    return {
      width: cs.width,
      height: cs.height,
      borderTopWidth: cs.borderTopWidth,
      borderTopColor: cs.borderTopColor,
      boxShadow: cs.boxShadow,
      borderRadius: cs.borderRadius,
      display: cs.display,
      backgroundColor: cs.backgroundColor,
      backgroundImage: cs.backgroundImage,
    };
  });
}

async function ringPaintsOnTop(node: Locator, ringSelector: string) {
  return node.evaluate((seat, selector) => {
    const ring = seat.querySelector(selector);
    if (!(ring instanceof HTMLElement)) return false;
    const rect = ring.getBoundingClientRect();
    const previous = ring.style.pointerEvents;
    ring.style.pointerEvents = 'auto';
    const stack = document.elementsFromPoint(
      rect.left + rect.width / 2,
      rect.top + 1.5
    );
    ring.style.pointerEvents = previous;
    const painted = stack.find((el) => seat.contains(el));
    return painted === ring || Boolean(painted && ring.contains(painted));
  }, ringSelector);
}

async function ringInsets(node: Locator, media: Locator) {
  const ring = await node
    .locator('.network-orbit-node-ring, .network-orbit-center-ring')
    .first()
    .boundingBox();
  const face = await media.boundingBox();
  if (!ring || !face) throw new Error('ring or media has no box');
  return {
    ring,
    face,
    insets: [
      face.x - ring.x,
      face.y - ring.y,
      ring.x + ring.width - (face.x + face.width),
      ring.y + ring.height - (face.y + face.height),
    ],
  };
}

test.describe('avatar host frames', () => {
  test('network center and nodes keep the map seat, ring, and person fallback', async ({
    page,
  }) => {
    // Stage 500px: outer ring is 39px, so the 16px glyph sits 11.5px in.
    await page.setViewportSize({ width: 540, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await stubOrbit(page);
    await gotoApp(page, `/@${ENDORSE_E2E_ACCOUNT}/network`);
    await dismissNextDevOverlay(page);

    const center = page.locator('a.network-orbit-center');
    await expect(center).toBeVisible({ timeout: 15_000 });
    const centerSeat = await styles(center);
    const centerAvatar = center.locator('.profile-avatar').first();
    await expect(centerAvatar).toHaveClass(/profile-avatar--seat-host/);
    const centerFace = await styles(centerAvatar);
    expect(centerFace.width).toBe(centerSeat.width);
    expect(centerFace.height).toBe(centerSeat.height);
    expect(centerFace.borderTopWidth).toBe('0px');
    await expect(center.locator('.network-orbit-center-ring')).toHaveCSS(
      'border-top-width',
      '3px'
    );
    await expect(center.locator('.network-orbit-center-ring')).toHaveCSS(
      'z-index',
      '3'
    );
    expect(await ringPaintsOnTop(center, '.network-orbit-center-ring')).toBe(
      true
    );

    const photoNode = page.getByRole('link', { name: /Open Bob's network/ });
    await expect(photoNode).toBeVisible({ timeout: 15_000 });
    const photoSeat = await styles(photoNode);
    const photoAvatar = photoNode.locator('.profile-avatar');
    const photoFace = await styles(photoAvatar);
    expect(photoFace.width).toBe(photoSeat.width);
    expect(photoFace.height).toBe(photoSeat.height);
    expect(photoFace.borderTopWidth).toBe('0px');
    await expect(photoNode.locator('.network-orbit-node-ring')).toHaveCSS(
      'border-top-width',
      '2px'
    );
    await expect(photoNode.locator('.network-orbit-node-ring')).toHaveCSS(
      'z-index',
      '3'
    );
    expect(await ringPaintsOnTop(photoNode, '.network-orbit-node-ring')).toBe(
      true
    );

    const fallbackNode = page.getByRole('link', {
      name: /Open Dana's network/,
    });
    await expect(
      fallbackNode.locator('.network-orbit-node-fallback-icon')
    ).toBeVisible();
    await expect(fallbackNode.locator('.profile-avatar__initial')).toHaveCount(
      0
    );
    const fallbackFace = await styles(fallbackNode.locator('.profile-avatar'));
    expect(fallbackFace.borderRadius).toMatch(/9999px|50%/);
    await expect(fallbackNode.locator('.network-orbit-node-ring')).toHaveCSS(
      'z-index',
      '3'
    );
    expect(
      await ringPaintsOnTop(fallbackNode, '.network-orbit-node-ring')
    ).toBe(true);

    const centerLock = await ringInsets(
      center,
      center.locator('.profile-avatar__img, .profile-avatar').first()
    );
    for (const inset of centerLock.insets)
      expect(inset).toBeLessThanOrEqual(0.5);
    expect(centerLock.face.width).toBeCloseTo(centerLock.ring.width, 0);
    expect(centerLock.face.height).toBeCloseTo(centerLock.ring.height, 0);

    const photoLock = await ringInsets(
      photoNode,
      photoNode.locator('.profile-avatar__img')
    );
    for (const inset of photoLock.insets)
      expect(inset).toBeLessThanOrEqual(0.5);
    expect(photoLock.face.width).toBeCloseTo(photoLock.ring.width, 0);
    expect(photoLock.face.height).toBeCloseTo(photoLock.ring.height, 0);

    const outerNode = page.getByRole('link', { name: /Open Carol's network/ });
    await expect(outerNode.locator('.network-orbit-node-ring')).toHaveCSS(
      'z-index',
      '3'
    );
    expect(await ringPaintsOnTop(outerNode, '.network-orbit-node-ring')).toBe(
      true
    );
    const outerLock = await ringInsets(
      outerNode,
      outerNode.locator('.profile-avatar__img')
    );
    for (const inset of outerLock.insets)
      expect(inset).toBeLessThanOrEqual(0.5);
    expect(outerLock.face.width).toBeCloseTo(outerLock.ring.width, 0);
    expect(outerLock.face.height).toBeCloseTo(outerLock.ring.height, 0);

    const glyph = fallbackNode.locator('.network-orbit-node-fallback-icon');
    const glyphLock = await ringInsets(fallbackNode, glyph);
    expect(glyphLock.face.width).toBeGreaterThanOrEqual(15.5);
    expect(glyphLock.face.width).toBeLessThanOrEqual(16.5);
    expect(glyphLock.face.height).toBeGreaterThanOrEqual(15.5);
    expect(glyphLock.face.height).toBeLessThanOrEqual(16.5);
    for (const inset of glyphLock.insets) {
      expect(inset).toBeGreaterThanOrEqual(11);
      expect(inset).toBeLessThanOrEqual(12);
    }
  });

  test('portfolio avatar keeps Minimal, Card, and cover frames', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 412, height: 915 });

    await setE2eGraphProfile(page, 'links');
    await gotoApp(page, '/@alice.testnet');
    await waitForPortfolioClientReady(page);
    await dismissNextDevOverlay(page);
    const minimal = page.locator(
      '.portfolio-frame[data-mood-only="true"] .portfolio-avatar'
    );
    await expect(minimal).toBeVisible({ timeout: 15_000 });
    await expect(minimal).toHaveClass(/profile-avatar--seat-host/);
    const minimalFace = await styles(minimal);
    expect(minimalFace.borderTopWidth).toBe('0px');
    expect(minimalFace.boxShadow).toBe('none');

    await setE2eGraphProfile(page, 'banner');
    await gotoApp(page, `/@${E2E_PROFILE_ACCOUNT}`);
    await waitForPortfolioClientReady(page);
    const card = page.locator(
      '.portfolio-frame[data-has-banner="true"]:not([data-avatar-cover="true"]) .portfolio-avatar'
    );
    await expect(card).toBeVisible({ timeout: 15_000 });
    const cardFace = await styles(card);
    expect(cardFace.borderTopWidth).toBe('3px');
    expect(cardFace.boxShadow).toBe('none');

    await setE2eGraphProfile(page, 'cover');
    await gotoApp(page, `/@${E2E_PROFILE_ACCOUNT}`);
    await waitForPortfolioClientReady(page);
    const coverFrame = page.locator(
      '.portfolio-frame[data-avatar-cover="true"]'
    );
    await expect(coverFrame).toBeVisible({ timeout: 15_000 });
    await expect(
      coverFrame.locator('.portfolio-identity > .portfolio-avatar')
    ).toBeHidden();

    await setE2eGraphProfile(page, 'pin');
    await gotoApp(page, `/@${E2E_PIN_ACCOUNT}`);
    await waitForPortfolioClientReady(page);
    const plate = page.locator(
      '.portfolio-identity .profile-avatar.portfolio-avatar-fallback'
    );
    await expect(plate).toBeVisible({ timeout: 15_000 });
    const plateFace = await styles(plate);
    expect(plateFace.backgroundImage).not.toBe('none');
    expect(plateFace.backgroundImage).toContain('gradient');
  });

  test('peek, facepile, and party avatars keep the deployed chip frame', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 412, height: 915 });

    await setE2eGraphMarket(page, 'shop-empty');
    await stubMarketCreatorShop(page, { drops: 'empty' });
    await page.route('**/api/onapi/graph/query', async (route) => {
      const raw = route.request().postData() ?? '';
      let query = '';
      try {
        query = String((JSON.parse(raw) as { query?: string }).query ?? '');
      } catch {
        query = raw;
      }
      if (query.includes('ProfileStatsBatch')) {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            data: {
              profileSearch: [
                {
                  accountId: MARKET_E2E_CREATOR,
                  name: 'E2e',
                  avatarUrl: null,
                  bio: 'Builder',
                },
              ],
              profileKinds: [],
              reputationScores: [],
            },
          }),
        });
        return;
      }
      await route.continue();
    });
    await gotoApp(
      page,
      `/market?creator=${encodeURIComponent(MARKET_E2E_CREATOR)}`
    );
    const hit = page.locator('a.standing-row-hit').first();
    await expect(hit).toBeVisible({ timeout: 15_000 });
    await hit.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      node.dispatchEvent(
        new PointerEvent('pointerdown', {
          bubbles: true,
          cancelable: true,
          clientX: rect.left + rect.width / 2,
          clientY: rect.top + rect.height / 2,
          pointerId: 1,
          pointerType: 'mouse',
          button: 0,
          buttons: 1,
        })
      );
    });
    await page.waitForTimeout(520);
    await hit.evaluate((node) => {
      const rect = node.getBoundingClientRect();
      node.dispatchEvent(
        new PointerEvent('pointerup', {
          bubbles: true,
          cancelable: true,
          clientX: rect.left + rect.width / 2,
          clientY: rect.top + rect.height / 2,
          pointerId: 1,
          pointerType: 'mouse',
          button: 0,
          buttons: 0,
        })
      );
    });
    const peekAvatar = page.locator('.person-peek-identity .profile-avatar');
    await expect(peekAvatar).toBeVisible({ timeout: 15_000 });
    const peekFace = await styles(peekAvatar);
    expect(peekFace.width).toBe('40px');
    expect(peekFace.height).toBe('40px');

    await setE2eGraphGuild(page, 'member');
    await stubGuildPage(page, {});
    await gotoApp(page, GUILD_E2E_PATH);
    const facepile = page.locator('.guild-facepile-avatar').first();
    await expect(facepile).toBeVisible({ timeout: 15_000 });
    const facepileFace = await styles(facepile);
    expect(facepileFace.borderTopWidth).toBe('1px');

    await setE2eGraphDrop(page, 'default');
    await stubCollectionPageGraph(page);
    await gotoApp(page, '/collection/quiet-print');
    const fans = page
      .locator(
        '.collection-drop-fans .drops-discovery-fans-facepile .guild-facepile-avatar'
      )
      .first();
    await expect(fans).toBeVisible({ timeout: 15_000 });
    const fansFace = await styles(fans);
    expect(fansFace.borderTopWidth).toBe('1px');
    expect(fansFace.borderTopColor).toBe(facepileFace.borderTopColor);

    await setE2eGraphDrops(page, 'covers');
    await gotoApp(page, '/drops');
    const party = page.locator('.drops-discovery-party-avatar').first();
    await expect(party).toBeVisible({ timeout: 15_000 });
    const partyFace = await styles(party);
    expect(partyFace.borderTopWidth).toBe('1px');
  });
});
