import { expect, test, type Page } from '@playwright/test';
import {
  E2E_CHROME_TIMEOUT_MS,
  dismissNextDevOverlay,
  gotoApp,
} from './helpers';
import { setE2eGraphProfile, setE2eGraphWriting } from './helpers/e2e-graph';

type FaceProbe = {
  first: number | null;
  last: number | null;
  cls: number;
  identityShift: number;
};

async function armFaceProbe(page: Page): Promise<void> {
  // A function body keeps TypeScript syntax. The browser evaluates the string.
  await page.addInitScript(`(() => {
    try {
      localStorage.setItem('onsocial.app.wallet.accountId', 'alice.testnet');
      localStorage.setItem('onsocial.e2e.accountId', 'alice.testnet');
    } catch (error) {}
    const face = { first: null, last: null, cls: 0, identityShift: 0 };
    window.__portfolioFace = face;
    try {
      new PerformanceObserver((list) => {
        for (const entry of list.getEntries()) {
          if (entry.hadRecentInput) continue;
          const value = entry.value || 0;
          face.cls += value;
          for (const source of entry.sources || []) {
            const node = source.node;
            if (
              node instanceof Element &&
              node.closest('.portfolio-identity, .portfolio-hero')
            ) {
              face.identityShift += value;
            }
          }
        }
      }).observe({ type: 'layout-shift', buffered: true });
    } catch (error) {}
    const mark = () => {
      const el = document.querySelector(
        '.portfolio-identity:not([aria-busy="true"])'
      );
      if (!(el instanceof HTMLElement)) return;
      const rect = el.getBoundingClientRect();
      if (rect.height < 1 || rect.width < 1) return;
      if (face.first == null) face.first = rect.top;
      face.last = rect.top;
    };
    const arm = () => {
      if (!document.documentElement) return false;
      mark();
      if (face.armed) return true;
      face.armed = true;
      new MutationObserver(mark).observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
      });
      const loop = () => {
        mark();
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
      return true;
    };
    const wait = () => {
      if (!arm()) setTimeout(wait, 0);
    };
    wait();
  })();`);
}

async function expectStablePill(page: Page): Promise<void> {
  await armFaceProbe(page);
  await gotoApp(page, '/@alice.testnet');
  await dismissNextDevOverlay(page);
  const entry = page.getByRole('button', { name: 'Open page', exact: true });
  await expect(entry).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      })
  );

  const face = await page.evaluate(() => {
    const probe = (window as Window & { __portfolioFace?: FaceProbe })
      .__portfolioFace;
    const identity = document.querySelector('.portfolio-identity');
    return {
      probe,
      inlineMargin:
        identity instanceof HTMLElement ? identity.style.marginTop : null,
    };
  });
  expect(face.probe?.first).not.toBeNull();
  expect(face.probe?.last).not.toBeNull();
  expect(
    Math.abs((face.probe?.first ?? 0) - (face.probe?.last ?? 0))
  ).toBeLessThan(0.5);
  // Sub-pixel CLS noise still reports ~1e-5; treat under 0.001 as still.
  expect(face.probe?.identityShift ?? 1).toBeLessThan(1e-3);
  expect(face.probe?.cls ?? 1).toBeLessThan(1e-3);
  expect(face.inlineMargin).toBe('');

  const box = await entry.boundingBox();
  expect(box).not.toBeNull();
  expect(Math.round(box!.width)).toBe(24);
  expect(Math.round(box!.height)).toBe(14);

  const hit = await entry.evaluate((el) => {
    const layer = getComputedStyle(el, '::after');
    const frost = getComputedStyle(el, '::before');
    const rect = el.getBoundingClientRect();
    const above = document.elementFromPoint(
      rect.left + rect.width / 2,
      rect.top - 16
    );
    return {
      width: Number.parseFloat(layer.width),
      height: Number.parseFloat(layer.height),
      content: layer.content,
      backdrop:
        frost.backdropFilter ||
        frost.getPropertyValue('-webkit-backdrop-filter'),
      aboveIsPill:
        above === el || Boolean(above?.closest('.portfolio-page-chevron')),
    };
  });
  expect(Math.round(hit.width)).toBe(44);
  expect(Math.round(hit.height)).toBe(44);
  expect(hit.content).not.toBe('none');
  expect(hit.backdrop).toMatch(/blur/);
  expect(hit.aboveIsPill).toBe(true);
  await expect(entry).toHaveAccessibleName('Open page');
}

async function measureChevronAndDock(page: Page): Promise<{
  chevronY: number;
  dockHeight: number;
}> {
  return page.evaluate(() => {
    const chevron = document.querySelector('button.portfolio-page-chevron');
    const dock = document.querySelector('.portfolio-summon-dock');
    if (!(chevron instanceof HTMLElement) || !(dock instanceof HTMLElement)) {
      throw new Error('missing chevron or dock');
    }
    return {
      chevronY: chevron.getBoundingClientRect().y,
      dockHeight: dock.getBoundingClientRect().height,
    };
  });
}

async function stillSettledDock(page: Page, name: string): Promise<void> {
  const dir = process.env.E2E_WALKTHROUGH_DIR;
  if (!dir) return;
  await dismissNextDevOverlay(page);
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
      })
  );
  await page.screenshot({
    path: `${dir}/${name}.png`,
    animations: 'disabled',
    caret: 'hide',
    clip: await page.locator('.portfolio-summon-dock').evaluate((dock) => {
      const rect = dock.getBoundingClientRect();
      const chevron = document.querySelector('button.portfolio-page-chevron');
      const chevronTop =
        chevron instanceof HTMLElement
          ? chevron.getBoundingClientRect().top
          : rect.top;
      const top = Math.max(0, Math.min(rect.top, chevronTop) - 24);
      return {
        x: 0,
        y: top,
        width: window.innerWidth,
        height: Math.min(window.innerHeight - top, rect.bottom - top + 16),
      };
    }),
  });
}

test.describe('portfolio swipe-up pill', () => {
  test('keeps the face still and offers a 44px hit', async ({ page }) => {
    await expectStablePill(page);
  });

  test('keeps the face still on a phone', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await expectStablePill(page);
  });

  test('keeps the chevron and dock height when the pill is missing', async ({
    page,
  }) => {
    await page.addInitScript(`(() => {
      try {
        localStorage.setItem('onsocial.app.wallet.accountId', 'alice.testnet');
        localStorage.setItem('onsocial.e2e.accountId', 'alice.testnet');
      } catch (error) {}
    })();`);
    await page.setViewportSize({ width: 1280, height: 720 });
    await gotoApp(page, '/@alice.testnet');
    await dismissNextDevOverlay(page);
    const chevron = page.getByRole('button', {
      name: 'Open page',
      exact: true,
    });
    await expect(chevron).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    const pill = page.locator(
      '.portfolio-summon-line > .os-dock-pill.portfolio-summon'
    );
    await expect(pill).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    await page.evaluate(() => document.fonts.ready);
    await page.evaluate(
      () =>
        new Promise<void>((resolve) => {
          requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
        })
    );

    await stillSettledDock(page, 'dock-settled-1280');
    if (process.env.E2E_WALKTHROUGH_DIR) {
      await page.setViewportSize({ width: 390, height: 844 });
      await expect(chevron).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
      await expect(pill).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
      await stillSettledDock(page, 'dock-settled-390');
      await page.setViewportSize({ width: 1280, height: 720 });
      await expect(chevron).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
      await expect(pill).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
    }

    const withPill = await measureChevronAndDock(page);
    await pill.evaluate((node) => {
      if (node instanceof HTMLElement) node.style.display = 'none';
    });
    await expect(pill).toBeHidden();
    await expect(chevron).toBeVisible();
    const withoutPill = await measureChevronAndDock(page);
    expect(
      Math.abs(withPill.chevronY - withoutPill.chevronY)
    ).toBeLessThanOrEqual(1);
    expect(
      Math.abs(withPill.dockHeight - withoutPill.dockHeight)
    ).toBeLessThanOrEqual(1);
  });

  test('stays off writing and another user’s writing', async ({ page }) => {
    await setE2eGraphWriting(page, 'shelf');
    // Cold `?shelf=` hard-continues to the Writing screen (no face glass).
    await gotoApp(page, '/@alice.testnet?shelf=/writing');
    await page.waitForURL(/\/@alice\.testnet\/writing\/?$/, {
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect(
      page.getByRole('button', { name: 'Open page', exact: true })
    ).toHaveCount(0);
    await expect(
      page.locator('.portfolio-frame.is-portfolio-swipe')
    ).toHaveCount(0);

    await gotoApp(page, '/@bob.testnet');
    await dismissNextDevOverlay(page);
    await expect(
      page.getByRole('button', { name: 'Open page', exact: true })
    ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });

    await gotoApp(page, '/@bob.testnet?shelf=/writing');
    await page.waitForURL(/\/@bob\.testnet\/writing\/?$/, {
      timeout: E2E_CHROME_TIMEOUT_MS,
    });
    await expect(
      page.getByRole('button', { name: 'Open page', exact: true })
    ).toHaveCount(0);
    await expect(
      page.locator('.portfolio-frame.is-portfolio-swipe')
    ).toHaveCount(0);
  });
});

const LINKED_PHONES = [
  { name: 'iPhone', width: 390, height: 844 },
  { name: 'Samsung', width: 360, height: 780 },
  { name: 'Pixel', width: 412, height: 915 },
] as const;

async function stubShorterVisualViewport(page: Page): Promise<void> {
  await page.addInitScript(`(() => {
    var lift = 56;
    var real = window.visualViewport;
    var vv = {
      get height() { return Math.max(320, (window.innerHeight || 0) - lift); },
      get width() { return window.innerWidth || 0; },
      offsetTop: 0,
      offsetLeft: 0,
      pageTop: 0,
      pageLeft: 0,
      scale: 1,
      addEventListener: function (type, fn) {
        if (real && real.addEventListener) real.addEventListener(type, fn);
      },
      removeEventListener: function (type, fn) {
        if (real && real.removeEventListener) real.removeEventListener(type, fn);
      }
    };
    try {
      Object.defineProperty(window, 'visualViewport', {
        configurable: true,
        get: function () { return vv; }
      });
    } catch (error) {}
  })();`);
}

async function openLinkedFace(
  page: Page,
  viewport: { width: number; height: number }
): Promise<void> {
  await page.setViewportSize(viewport);
  await page.addInitScript(`(() => {
    try {
      localStorage.setItem('onsocial.app.wallet.accountId', 'alice.testnet');
    } catch (error) {}
  })();`);
  await setE2eGraphProfile(page, 'links');
  await setE2eGraphWriting(page, 'empty');
  await gotoApp(page, '/@alice.testnet');
  await dismissNextDevOverlay(page);
  await expect(page.locator('.portfolio-link')).toHaveCount(3, {
    timeout: E2E_CHROME_TIMEOUT_MS,
  });
  await expect(
    page.getByRole('button', { name: 'Open page', exact: true })
  ).toBeVisible({ timeout: E2E_CHROME_TIMEOUT_MS });
}

async function measurePillAgainstFace(page: Page): Promise<{
  hits: string[];
  pillTop: number;
  iconBottom: number;
  gap: number;
  fullyVisible: boolean;
  iconHit: boolean;
  frameBottom: number;
  dockBottom: number;
  dockVar: string;
}> {
  return page.evaluate(() => {
    const pill = document.querySelector('button.portfolio-page-chevron');
    const frame = document.querySelector('.portfolio-frame');
    const dock = document.querySelector('.portfolio-summon-dock');
    const icons = [...document.querySelectorAll('.portfolio-link-icon')];
    if (
      !(pill instanceof HTMLElement) ||
      !(frame instanceof HTMLElement) ||
      !(dock instanceof HTMLElement) ||
      icons.length === 0
    ) {
      throw new Error('missing pill face');
    }
    const probe = document.createElement('div');
    probe.style.position = 'absolute';
    probe.style.width = 'var(--portfolio-chevron-gap)';
    document.body.appendChild(probe);
    const gap = probe.getBoundingClientRect().width;
    probe.remove();

    const clips = (value: string) =>
      value === 'hidden' ||
      value === 'clip' ||
      value === 'scroll' ||
      value === 'auto';
    const fullyInside = (el: Element) => {
      const rect = el.getBoundingClientRect();
      let node = el.parentElement;
      while (node && node !== document.documentElement) {
        const style = getComputedStyle(node);
        if (clips(style.overflowX) || clips(style.overflowY)) {
          const box = node.getBoundingClientRect();
          if (
            rect.top < box.top - 0.5 ||
            rect.bottom > box.bottom + 0.5 ||
            rect.left < box.left - 0.5 ||
            rect.right > box.right + 0.5
          ) {
            return false;
          }
        }
        node = node.parentElement;
      }
      return true;
    };

    const box = pill.getBoundingClientRect();
    let iconBottom = 0;
    let fullyVisible = true;
    let iconHit = true;
    for (const icon of icons) {
      const rect = icon.getBoundingClientRect();
      iconBottom = Math.max(iconBottom, rect.bottom);
      if (!fullyInside(icon)) fullyVisible = false;
      const link = icon.closest('a, button');
      const hit = document.elementFromPoint(
        rect.left + rect.width / 2,
        rect.top + rect.height / 2
      );
      if (!(link instanceof Element) || (!link.contains(hit) && hit !== link)) {
        iconHit = false;
      }
    }
    return {
      hits: [],
      pillTop: box.top,
      iconBottom,
      gap,
      fullyVisible,
      iconHit,
      frameBottom: frame.getBoundingClientRect().bottom,
      dockBottom: dock.getBoundingClientRect().bottom,
      dockVar: getComputedStyle(document.documentElement)
        .getPropertyValue('--portfolio-dock-bottom')
        .trim(),
    };
  });
}

function expectIconsAbovePill(measured: {
  pillTop: number;
  iconBottom: number;
  gap: number;
  fullyVisible: boolean;
  iconHit: boolean;
}) {
  expect(measured.iconBottom).toBeLessThanOrEqual(
    measured.pillTop - measured.gap + 0.5
  );
  expect(measured.fullyVisible).toBe(true);
  expect(measured.iconHit).toBe(true);
}

test.describe('portfolio pill clears social links', () => {
  for (const phone of LINKED_PHONES) {
    test(`does not cover links, bio, or identity on ${phone.name} @webkit`, async ({
      page,
    }) => {
      await openLinkedFace(page, phone);
      const measured = await measurePillAgainstFace(page);
      expectIconsAbovePill(measured);
      expect(Math.abs(measured.frameBottom - measured.dockBottom)).toBeLessThan(
        2
      );
    });
  }

  test('keeps the same edge when the visual viewport is shorter @webkit', async ({
    page,
  }) => {
    await stubShorterVisualViewport(page);
    await openLinkedFace(page, { width: 360, height: 780 });
    const measured = await measurePillAgainstFace(page);
    expectIconsAbovePill(measured);
    expect(measured.dockVar).toBe('56px');
    expect(Math.abs(measured.frameBottom - measured.dockBottom)).toBeLessThan(
      2
    );
    expect(measured.dockBottom).toBeLessThan(780 - 40);
  });

  test('keeps links clear in standalone display mode @webkit', async ({
    page,
  }) => {
    await page.addInitScript(`(() => {
      var real = window.matchMedia.bind(window);
      window.matchMedia = function (query) {
        if (String(query).indexOf('display-mode: standalone') !== -1) {
          return {
            matches: true,
            media: String(query),
            addListener: function () {},
            removeListener: function () {},
            addEventListener: function () {},
            removeEventListener: function () {},
            dispatchEvent: function () { return false; },
            onchange: null
          };
        }
        return real(query);
      };
    })();`);
    await openLinkedFace(page, { width: 412, height: 915 });
    const standalone = await page.evaluate(() => ({
      media: window.matchMedia('(display-mode: standalone)').matches,
      attr: document.documentElement.hasAttribute('data-pwa-standalone'),
    }));
    expect(standalone.media).toBe(true);
    expect(standalone.attr).toBe(true);
    const measured = await measurePillAgainstFace(page);
    expectIconsAbovePill(measured);
    expect(Math.abs(measured.frameBottom - measured.dockBottom)).toBeLessThan(
      2
    );
  });
});
