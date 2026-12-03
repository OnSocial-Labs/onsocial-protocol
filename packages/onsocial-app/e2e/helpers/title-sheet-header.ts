import { expect, type Locator } from '@playwright/test';

type Box = {
  top: number;
  right: number;
  bottom: number;
  left: number;
};

function overlaps(a: Box, b: Box): boolean {
  const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
  const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
  return width > 1 && height > 1;
}

/**
 * Stacked payout header: eyebrow, amount, and sub stay inside the row,
 * clear of each other and of the close / back hits.
 */
export async function expectTitleSheetHeaderClear(sheet: Locator) {
  const header = sheet.locator('.standing-sheet-header--title');
  await expect(header).toBeVisible();

  const report = await header.evaluate((node) => {
    const boxOf = (el: Element | null) => {
      if (!el) return null;
      const rect = el.getBoundingClientRect();
      if (rect.width < 1 || rect.height < 1) return null;
      return {
        top: rect.top,
        right: rect.right,
        bottom: rect.bottom,
        left: rect.left,
      };
    };

    const row = node.querySelector('.standing-sheet-subject-row');
    const style = row ? getComputedStyle(row) : null;
    const lines = [
      boxOf(node.querySelector('.portfolio-payout-sheet-eyebrow')),
      boxOf(node.querySelector('.portfolio-payout-sheet-total')),
      boxOf(node.querySelector('.portfolio-payout-sheet-sub')),
    ].filter((item): item is NonNullable<typeof item> => item != null);
    const parts = [
      boxOf(node.querySelector('.portfolio-boost-sheet-title-amount')),
      boxOf(node.querySelector('.portfolio-payout-sheet-unit')),
    ].filter((item): item is NonNullable<typeof item> => item != null);
    const chrome = [...node.querySelectorAll('.glass-sheet-icon-action')]
      .map((el) => boxOf(el))
      .filter((item): item is NonNullable<typeof item> => item != null);
    const rootSize =
      Number.parseFloat(getComputedStyle(document.documentElement).fontSize) ||
      16;

    return {
      lines,
      parts,
      chrome,
      row: boxOf(row),
      maxHeight: style?.maxHeight ?? '',
      overflowY: style?.overflowY ?? '',
      scrollHeight: row instanceof HTMLElement ? row.scrollHeight : 0,
      clientHeight: row instanceof HTMLElement ? row.clientHeight : 0,
      navBand: 2.35 * rootSize,
    };
  });

  expect(report.lines.length).toBeGreaterThanOrEqual(2);
  expect(report.chrome.length).toBeGreaterThanOrEqual(1);
  expect(report.row).not.toBeNull();
  expect(report.maxHeight).toBe('none');
  expect(report.overflowY).not.toBe('hidden');
  expect(report.scrollHeight).toBeLessThanOrEqual(report.clientHeight + 2);

  const row = report.row!;
  expect(row.bottom - row.top).toBeGreaterThan(report.navBand + 1);

  for (const line of report.lines) {
    expect(line.top).toBeGreaterThanOrEqual(row.top - 1);
    expect(line.bottom).toBeLessThanOrEqual(row.bottom + 1);
  }

  for (let index = 0; index < report.lines.length; index += 1) {
    const line = report.lines[index]!;
    for (const other of report.lines.slice(index + 1)) {
      expect(overlaps(line, other)).toBe(false);
    }
    for (const control of report.chrome) {
      expect(overlaps(line, control)).toBe(false);
    }
  }

  if (report.parts.length === 2) {
    expect(overlaps(report.parts[0]!, report.parts[1]!)).toBe(false);
  }

  const eyebrow = report.lines[0]!;
  const title = report.lines[1]!;
  for (const control of report.chrome) {
    expect(control.top).toBeGreaterThanOrEqual(eyebrow.bottom - 2);
    const mid = (control.top + control.bottom) / 2;
    expect(mid).toBeGreaterThanOrEqual(title.top - 2);
    expect(mid).toBeLessThanOrEqual(title.bottom + 2);
  }
}
