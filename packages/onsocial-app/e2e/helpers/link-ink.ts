import { expect, type Locator } from '@playwright/test';

/** Site name on a preview card uses the same ink as an in-body link. */
export async function expectSiteNameUsesLinkInk(card: Locator) {
  const ink = await card.evaluate((el) => {
    const site =
      (el.querySelector('.post-card-link-card-host') as HTMLElement | null) ??
      (el.querySelector(
        '.post-card-link-card-title.is-host'
      ) as HTMLElement | null);
    const title = el.querySelector(
      '.post-card-link-card-title'
    ) as HTMLElement | null;
    const surface = el.closest(
      '.os-app-screen--mood, .os-page-sheet-panel[data-mood], .glass-sheet-panel[data-mood]'
    );
    const probe = document.createElement('span');
    probe.style.color = surface
      ? 'var(--signal-reputation, var(--mood-signal-reputation, var(--protocol-green)))'
      : 'var(--protocol-green-ink, var(--protocol-green))';
    (surface ?? document.documentElement).appendChild(probe);
    const expected = getComputedStyle(probe).color;
    probe.remove();
    return {
      site: site ? getComputedStyle(site).color : null,
      title: title ? getComputedStyle(title).color : null,
      titleIsHost: Boolean(title?.classList.contains('is-host')),
      expected,
    };
  });
  expect(ink.site).toBe(ink.expected);
  if (!ink.titleIsHost) {
    expect(ink.title).not.toBe(ink.expected);
  }
}

/** Folded leftover host chip keeps the in-body link ink. */
export async function expectLinkChipUsesLinkInk(chip: Locator) {
  const ink = await chip.evaluate((el) => {
    const surface = el.closest(
      '.os-app-screen--mood, .os-page-sheet-panel[data-mood], .glass-sheet-panel[data-mood]'
    );
    const probe = document.createElement('span');
    probe.style.color = surface
      ? 'var(--signal-reputation, var(--mood-signal-reputation, var(--protocol-green)))'
      : 'var(--protocol-green-ink, var(--protocol-green))';
    (surface ?? document.documentElement).appendChild(probe);
    const expected = getComputedStyle(probe).color;
    probe.remove();
    return { color: getComputedStyle(el).color, expected };
  });
  expect(ink.color).toBe(ink.expected);
}
