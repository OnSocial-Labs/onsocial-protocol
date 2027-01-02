import { expect, test, type Page } from '@playwright/test';
import {
  dismissNextDevOverlay,
  gotoApp,
  SIGNED_CHROME_VIEWER,
} from './helpers';
import { setE2eGraphProfile } from './helpers/e2e-graph';
import { seedE2eMockSigner } from './helpers/e2e-mock-signer';
import {
  E2E_PROFILE_ACCOUNT,
  type E2eGraphProfile,
} from '../src/lib/e2e-graph-stubs';

const PHONE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };
const PROFILE_PATH = `/@${E2E_PROFILE_ACCOUNT}`;

const FULL_LABELS = [
  'Standing',
  'Stands with',
  'Solidarity',
  'Endorsed',
  'Endorses',
  'Reputation #5',
] as const;

type GraphBody = { query?: string };

function feedRow() {
  return {
    accountId: E2E_PROFILE_ACCOUNT,
    postId: 'instant-profile-post',
    value: JSON.stringify({
      v: 1,
      text: 'A feed row whose author opens at once.',
    }),
    blockHeight: 200,
    blockTimestamp: 1_700_000_000,
    receiptId: 'receipt-instant-profile',
    parentPath: '',
    parentAuthor: '',
    parentType: '',
    refPath: '',
    refAuthor: '',
    refType: '',
    channel: '',
    kind: 'post',
    audiences: '',
    groupId: '',
    isGroupContent: false,
    authorName: 'Signals Face',
    authorAvatar: null,
    groupName: null,
    amplifyHeat: 1,
  };
}

async function stubHomeFeed(page: Page) {
  const row = feedRow();
  await page.route('**/api/onapi/graph/query', async (route) => {
    const body = JSON.parse(route.request().postData() ?? '{}') as GraphBody;
    const query = body.query ?? '';
    const field = query.includes('postsFeed')
      ? 'postsFeed'
      : query.includes('postsCurrent')
        ? 'postsCurrent'
        : null;
    if (!field) {
      await route.continue();
      return;
    }
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ data: { [field]: [row] } }),
    });
  });
}

async function openProfile(
  page: Page,
  profile: E2eGraphProfile,
  viewport: { width: number; height: number }
) {
  await page.setViewportSize(viewport);
  await seedE2eMockSigner(page, SIGNED_CHROME_VIEWER, { succeed: true });
  await setE2eGraphProfile(page, profile);
  await gotoApp(page, PROFILE_PATH);
  await dismissNextDevOverlay(page);
  await expect(page.locator('.portfolio-signals')).toBeVisible({
    timeout: 30_000,
  });
}

async function setTheme(page: Page, theme: 'dark' | 'light') {
  await page.evaluate((next) => {
    document.documentElement.setAttribute('data-theme', next);
  }, theme);
}

function parseRgb(input: string): [number, number, number] | null {
  const rgb = input.match(
    /rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i
  );
  if (rgb) return [Number(rgb[1]), Number(rgb[2]), Number(rgb[3])];
  const srgb = input.match(
    /color\(\s*srgb\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)/i
  );
  if (!srgb) return null;
  return [
    Math.round(Number(srgb[1]) * 255),
    Math.round(Number(srgb[2]) * 255),
    Math.round(Number(srgb[3]) * 255),
  ];
}

function channel(value: number) {
  const scaled = value / 255;
  return scaled <= 0.04045
    ? scaled / 12.92
    : ((scaled + 0.055) / 1.055) ** 2.4;
}

function contrastRatio(fg: string, bg: string) {
  const a = parseRgb(fg);
  const b = parseRgb(bg);
  if (!a || !b) return 0;
  const l1 = 0.2126 * channel(a[0]) + 0.7152 * channel(a[1]) + 0.0722 * channel(a[2]);
  const l2 = 0.2126 * channel(b[0]) + 0.7152 * channel(b[1]) + 0.0722 * channel(b[2]);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  return (lighter + 0.05) / (darker + 0.05);
}

async function readStats(page: Page) {
  return page.evaluate(() => {
    const root = document.documentElement;
    const rootSize = Number.parseFloat(getComputedStyle(root).fontSize);
    const metrics = [
      ...document.querySelectorAll('.portfolio-signals .signal-metric'),
    ].map((node) => {
      const el = node as HTMLElement;
      const label = el.querySelector('.portfolio-signals-label');
      const rect = el.getBoundingClientRect();
      const labelStyle = label ? getComputedStyle(label) : null;
      return {
        name: el.getAttribute('aria-label') ?? '',
        label: (label?.textContent ?? '').replace(/\s+/g, ' ').trim(),
        x: rect.x,
        y: rect.y,
        w: rect.width,
        h: rect.height,
        cx: rect.x + rect.width / 2,
        fontSize: labelStyle ? Number.parseFloat(labelStyle.fontSize) : 0,
        letterSpacing: labelStyle?.letterSpacing ?? '',
        textTransform: labelStyle?.textTransform ?? '',
        opacity: labelStyle?.opacity ?? '',
        color: labelStyle?.color ?? '',
        overflow: labelStyle?.overflow ?? '',
        whiteSpace: labelStyle?.whiteSpace ?? '',
      };
    });
    const caption = document.querySelector(
      '.portfolio-signals .portfolio-signals-caption'
    );
    return {
      rootSize,
      metrics,
      caption: caption ? caption.textContent : null,
      overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
    };
  });
}

for (const viewport of [PHONE, DESKTOP]) {
  test.describe(`profile stats polish ${viewport.width}`, () => {
    test.use({ viewport });

    test('feed open shows labelled stats, layout, names, and no shared caption', async ({
      page,
    }) => {
      await seedE2eMockSigner(page, SIGNED_CHROME_VIEWER, { succeed: true });
      await setE2eGraphProfile(page, 'signals');
      await stubHomeFeed(page);
      await gotoApp(page, '/home');
      await dismissNextDevOverlay(page);
      await page.getByRole('tab', { name: 'Global' }).click();
      const profileLink = page
        .locator(
          `.home-feed-list a.post-card-identity[href="${PROFILE_PATH}"]`
        )
        .first();
      await expect(profileLink).toBeVisible({ timeout: 30_000 });
      await profileLink.click();
      await expect(page).toHaveURL(new RegExp(`${PROFILE_PATH}/?$`));
      await expect(page.locator('.portfolio-page').first()).toBeVisible();
      await expect(page.locator('.portfolio-signals .signal-metric')).toHaveCount(
        6,
        { timeout: 30_000 }
      );

      const stats = await readStats(page);
      expect(stats.caption).toBeNull();
      expect(stats.metrics.map((row) => row.label)).toEqual([...FULL_LABELS]);
      expect(stats.overflowX).toBe(false);
      for (const row of stats.metrics) {
        expect(row.fontSize / stats.rootSize).toBeGreaterThanOrEqual(0.75);
        expect(row.textTransform).toBe('none');
        expect(row.opacity).toBe('1');
        expect(row.name.toLowerCase()).toContain(
          row.label.replace(/ #\d+$/, '').toLowerCase()
        );
      }
      expect(stats.metrics[0]?.name).toBe('Standing, 14 stand with them');
      expect(stats.metrics[1]?.name).toBe('Stands with 17');
      expect(stats.metrics[3]?.name).toBe('Endorsed, 5 endorsements received');
      expect(stats.metrics[4]?.name).toBe('Endorses, 4 endorsements given');

      if (viewport.width < 768) {
        const first = stats.metrics.slice(0, 3);
        const second = stats.metrics.slice(3);
        expect(Math.max(...first.map((row) => row.y))).toBeLessThan(
          Math.min(...second.map((row) => row.y)) - 1
        );
        for (let i = 0; i < 3; i += 1) {
          expect(Math.abs(first[i]!.cx - second[i]!.cx)).toBeLessThan(8);
        }
      } else {
        const top = stats.metrics[0]!.y;
        for (const row of stats.metrics) {
          expect(Math.abs(row.y - top)).toBeLessThan(4);
        }
      }

      const overlap = await page.evaluate(() => {
        const stats = [
          ...document.querySelectorAll('.portfolio-signals .signal-metric'),
        ].map((node) => (node as HTMLElement).getBoundingClientRect());
        const others = [
          document.querySelector('.portfolio-links-scroll'),
          document.querySelector('.portfolio-page-chevron'),
          document.querySelector('.portfolio-summon-dock'),
        ]
          .filter((node): node is HTMLElement => node instanceof HTMLElement)
          .map((node) => node.getBoundingClientRect());
        const meet = (a: DOMRect, b: DOMRect) =>
          a.left < b.right &&
          a.right > b.left &&
          a.top < b.bottom &&
          a.bottom > b.top;
        return stats.some((stat) => others.some((other) => meet(stat, other)));
      });
      expect(overlap).toBe(false);
    });

    test('label contrast holds in dark and light', async ({ page }) => {
      await openProfile(page, 'signals', viewport);
      for (const theme of ['dark', 'light'] as const) {
        await setTheme(page, theme);
        const measured = await page.evaluate(() => {
          const label = document.querySelector(
            '.portfolio-signals .portfolio-signals-label'
          );
          const face = document.querySelector('.portfolio-frame');
          if (!(label instanceof HTMLElement) || !(face instanceof HTMLElement)) {
            return null;
          }
          return {
            color: getComputedStyle(label).color,
            background: getComputedStyle(face).backgroundColor,
            body: getComputedStyle(document.body).backgroundColor,
          };
        });
        expect(measured).not.toBeNull();
        const bg =
          measured!.background === 'rgba(0, 0, 0, 0)'
            ? measured!.body
            : measured!.background;
        expect(contrastRatio(measured!.color, bg)).toBeGreaterThanOrEqual(4.5);
      }
    });

    test('partial, unranked, and zero-activity faces keep the right labels', async ({
      page,
    }) => {
      await openProfile(page, 'signals-partial', viewport);
      let stats = await readStats(page);
      expect(stats.metrics.map((row) => row.label)).toEqual([
        'Standing',
        'Endorses',
      ]);
      expect(stats.caption).toBeNull();

      await setE2eGraphProfile(page, 'signals-unranked');
      await gotoApp(page, PROFILE_PATH);
      await expect(
        page.locator('.portfolio-signals .portfolio-signals-label').last()
      ).toHaveText('Reputation');
      stats = await readStats(page);
      expect(stats.metrics.at(-1)?.label).toBe('Reputation');

      await setE2eGraphProfile(page, 'signals-zero');
      await gotoApp(page, PROFILE_PATH);
      await expect(page.locator('.portfolio-signals-caption')).toHaveText(
        '2 posts'
      );
      await expect(page.locator('.portfolio-signals .signal-metric')).toHaveCount(
        0
      );
    });

    test('keyboard focus uses one 2px blue-ink ring and stats stay activatable', async ({
      page,
    }) => {
      await openProfile(page, 'signals', viewport);
      const metrics = page.locator('.portfolio-signals .signal-metric');
      await expect(metrics).toHaveCount(6);
      await metrics.first().focus();
      for (let i = 0; i < 6; i += 1) {
        const focused = metrics.nth(i);
        await focused.focus();
        await expect(focused).toBeFocused();
        const ring = await focused.evaluate((el) => {
          const style = getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          return {
            width: style.outlineWidth,
            style: style.outlineStyle,
            color: style.outlineColor,
            offset: style.outlineOffset,
            clipped:
              rect.left < 0 ||
              rect.right > window.innerWidth ||
              rect.top < 0 ||
              rect.bottom > window.innerHeight,
          };
        });
        expect(ring.width).toBe('2px');
        expect(ring.style).toBe('solid');
        expect(ring.offset).toBe('2px');
        expect(ring.clipped).toBe(false);
      }

      await page
        .getByRole('link', { name: 'Standing, 14 stand with them' })
        .click();
      await expect(page).toHaveURL(/standing\/incoming/);
      await page.goBack();
      await expect(page).toHaveURL(new RegExp(`${PROFILE_PATH}/?$`));
      await page.getByRole('button', { name: /Reputation 13\.6, rank 5/ }).click();
      await expect(page.getByRole('dialog')).toBeVisible({ timeout: 15_000 });
    });
  });
}
