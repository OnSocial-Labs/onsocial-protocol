/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest';
import {
  portfolioDockCssTuckActive,
  schedulePortfolioDockRevealIfClear,
} from './portfolio-dock-reveal';

describe('portfolioDockCssTuckActive', () => {
  it('is false when no tucking overlays are present', () => {
    document.body.innerHTML = '<main></main>';
    expect(portfolioDockCssTuckActive(document)).toBe(false);
  });

  it('is true when a glass sheet without keepDock is mounted', () => {
    document.body.innerHTML =
      '<div class="glass-sheet-root" data-keep-dock=""></div>';
    expect(portfolioDockCssTuckActive(document)).toBe(true);
  });

  it('is false when the sheet keeps the dock', () => {
    document.body.innerHTML =
      '<div class="glass-sheet-root" data-keep-dock="true"></div>';
    expect(portfolioDockCssTuckActive(document)).toBe(false);
  });

  it('is true while the wallet picker is open', () => {
    document.body.innerHTML = '<div class="hot-connector-popup"></div>';
    expect(portfolioDockCssTuckActive(document)).toBe(true);
  });
});

describe('schedulePortfolioDockRevealIfClear', () => {
  it('reveals only when tuck overlays are gone', async () => {
    let revealed = 0;
    document.body.innerHTML = '<div class="glass-sheet-root"></div>';
    schedulePortfolioDockRevealIfClear(() => {
      revealed += 1;
    });
    await new Promise((r) =>
      requestAnimationFrame(() => requestAnimationFrame(r))
    );
    expect(revealed).toBe(0);

    document.body.innerHTML = '';
    schedulePortfolioDockRevealIfClear(() => {
      revealed += 1;
    });
    await new Promise((r) =>
      requestAnimationFrame(() => requestAnimationFrame(r))
    );
    expect(revealed).toBe(1);
  });
});
