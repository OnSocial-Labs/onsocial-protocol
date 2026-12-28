import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { toastSheetClearance } from '@/hooks/use-toast-sheet-clearance';
import { osChromeFlagSelector } from '@/lib/os-chrome-state';

const css = readFileSync(
  join(
    dirname(fileURLToPath(import.meta.url)),
    'transaction-feedback-toast.css'
  ),
  'utf8'
);

describe('transaction toast slot', () => {
  it('steps only the wallet-setup note under a sheet or wallet popup', () => {
    const rule = css.slice(
      css.indexOf("body[data-os-chrome~='sheet-visible']"),
      css.indexOf('.app-tx-toast {')
    );
    expect(rule).toContain("body[data-os-chrome~='wallet-popup']");
    expect(osChromeFlagSelector('sheet-visible')).toBe(
      '.glass-sheet-root.is-visible:not(.post-thread-sheet-parked)'
    );
    expect(osChromeFlagSelector('wallet-popup')).toBe(
      ".hot-connector-popup:not([style*='display: none'])"
    );
    expect(rule).toContain('z-index: 40');
    expect(rule.match(/\.app-tx-toast-anchor\.is-session-setup/g)).toHaveLength(
      2
    );
    expect(rule).not.toContain('bottom: auto');
    expect(css).toMatch(/bottom: max\(\s*var\(--app-tx-toast-bottom\)/);
    expect(css).toContain('var(--app-tx-toast-sheet-clearance, 0px)');
  });

  it('lifts a toast above an open reply box, even with the keyboard up', () => {
    const lane = {
      viewportHeight: 800,
      laneBottom: 88,
      toastHeight: 40,
      actions: [],
    };
    expect(
      toastSheetClearance({
        ...lane,
        dock: { top: 700, bottom: 800, height: 100 },
      })
    ).toBe(100);
    expect(
      toastSheetClearance({
        ...lane,
        laneBottom: 380,
        dock: { top: 360, bottom: 440, height: 80 },
      })
    ).toBe(440);
    expect(
      toastSheetClearance({
        ...lane,
        dock: { top: 740, bottom: 800, height: 60 },
      })
    ).toBe(0);
  });

  it('lifts a toast above sheet actions that overlap the dock lane', () => {
    const lane = { viewportHeight: 800, laneBottom: 88, toastHeight: 40 };
    expect(
      toastSheetClearance({
        ...lane,
        actions: [{ top: 680, bottom: 780, height: 100 }],
      })
    ).toBe(120);
    expect(
      toastSheetClearance({
        ...lane,
        actions: [{ top: 740, bottom: 790, height: 50 }],
      })
    ).toBe(0);
    expect(
      toastSheetClearance({
        ...lane,
        actions: [{ top: 200, bottom: 300, height: 100 }],
      })
    ).toBe(0);
  });

  it('lifts a toast above a short sheet whose header it would cover', () => {
    const lane = { viewportHeight: 844, laneBottom: 96, toastHeight: 48 };
    expect(
      toastSheetClearance({
        ...lane,
        actions: [],
        panel: { top: 690, bottom: 844, height: 154 },
        header: { top: 715, bottom: 755, height: 40 },
      })
    ).toBe(154);
    expect(
      toastSheetClearance({
        ...lane,
        actions: [],
        panel: { top: 350, bottom: 844, height: 494 },
      })
    ).toBe(494);
  });

  it('lifts a toast above a preview bar it would cover', () => {
    expect(
      toastSheetClearance({
        viewportHeight: 844,
        laneBottom: 96,
        toastHeight: 48,
        actions: [],
        lifts: [{ top: 705, bottom: 744, height: 39 }],
      })
    ).toBe(139);
  });

  it('tints pending PulsingDots protocol green', () => {
    expect(css).toContain('.app-tx-toast-pending-dots');
    expect(css).toContain('var(--protocol-green)');
    expect(css).not.toContain('.app-tx-toast-spinner');
    expect(css).not.toContain('.app-tx-toast-icon--pending');
  });

  it('uses a readable solid plate (no transform on the host)', () => {
    const host = css.slice(
      css.indexOf('.app-tx-toast {'),
      css.indexOf('@keyframes app-tx-toast-in')
    );
    expect(host).toContain(
      'background: var(--glass-surface-solid, rgb(var(--bg-rgb) / 0.94))'
    );
    expect(host).toContain('backdrop-filter: blur(32px)');
    expect(host).toContain(
      'box-shadow: var(--os-dock-shadow), var(--os-dock-lip)'
    );
    expect(host).not.toContain('animation:');
    expect(css).toContain('justify-content: center');
    expect(css).not.toContain('mood-accent');
    expect(css).not.toContain('translateX(-50%)');
    expect(css).not.toContain('.app-tx-toast::before');
    expect(css).not.toContain('-webkit-backdrop-filter');
    expect(css).toContain('var(--os-motion-appear, 280ms)');
  });
});
