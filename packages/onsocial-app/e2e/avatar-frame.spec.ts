import { expect, test, type Locator, type Page } from '@playwright/test';
import {
  dismissNextDevOverlay,
  gotoApp,
  waitForPortfolioClientReady,
} from './helpers';
import { setE2eGraphProfile } from './helpers/e2e-graph';
import { ENDORSE_E2E_ACCOUNT } from './helpers/endorse-compose-voice';
import { E2E_PROFILE_ACCOUNT } from '../src/lib/e2e-graph-stubs';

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
      boxShadow: cs.boxShadow,
      borderRadius: cs.borderRadius,
      display: cs.display,
      backgroundColor: cs.backgroundColor,
    };
  });
}

test.describe('avatar host frames', () => {
  test('network center and nodes keep the map seat, ring, and person fallback', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 412, height: 915 });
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

    const fallbackNode = page.getByRole('link', {
      name: /Open Carol's network/,
    });
    await expect(
      fallbackNode.locator('.network-orbit-node-fallback-icon')
    ).toBeVisible();
    await expect(fallbackNode.locator('.profile-avatar__initial')).toHaveCount(
      0
    );
    const fallbackFace = await styles(fallbackNode.locator('.profile-avatar'));
    expect(fallbackFace.borderRadius).toMatch(/9999px|50%/);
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
  });
});
