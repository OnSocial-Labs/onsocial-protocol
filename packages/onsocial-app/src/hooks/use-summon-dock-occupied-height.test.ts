import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { osChromeFlagSelector } from '@/lib/os-chrome-state';

const here = dirname(fileURLToPath(import.meta.url));
const hook = readFileSync(
  join(here, 'use-summon-dock-occupied-height.ts'),
  'utf8'
);
const globalsCss = readFileSync(join(here, '../app/globals.css'), 'utf8');

describe('feed scroll clearance', () => {
  it('writes the dock height variable only when the measured value changes', () => {
    expect(hook).toContain('if (value === published) return');
    expect(hook).toContain('published = value');
  });

  it('keeps main scroller padding steady while the dock tucks', () => {
    const clearance = globalsCss.match(
      /\/\* Short clearance only[\s\S]*?\.os-app-screen\[data-os-chrome~='dock'\] \.os-app-screen-body \{[\s\S]*?\}/
    )?.[0];
    expect(clearance).toBeTruthy();
    expect(clearance).not.toContain('transition:');
    expect(clearance).not.toContain(':not(.is-scroll-hidden)');
    expect(clearance).not.toContain('dock-hidden');
    expect(osChromeFlagSelector('dock')).toBe('> .portfolio-summon-dock');
    // Selector may head a shared rule (consolidated identical blocks):
    // assert it participates in a rule that applies the tuck transform.
    expect(globalsCss).toMatch(
      /\.portfolio-summon-dock\.is-scroll-hidden(?=[^{}]*\{[^}]*?transform: translateX\(-50%\))/
    );
  });

  it('kills pill hits while the dock CSS-tucks; dock PE alone is not enough', () => {
    // .portfolio-summon sets pointer-events: auto, so the tuck rule on the
    // dock leaves Back/compose tappable unless these pill selectors remain.
    expect(globalsCss).toMatch(
      /\.portfolio-summon \{\s*pointer-events:\s*auto;/
    );
    const peNoneBlock = globalsCss.match(
      /\.portfolio-about-still-open img,\s*\n\s*\.leaderboard-row--skeleton,[\s\S]*?pointer-events:\s*none;/
    )?.[0];
    expect(peNoneBlock).toBeTruthy();
    expect(peNoneBlock).toContain("'slide-hides-dock'");
    expect(peNoneBlock).toContain("'sheet-hides-dock'");
    expect(peNoneBlock).toContain("'launcher'");
    expect(peNoneBlock).toContain("'wallet-popup'");
    expect(osChromeFlagSelector('slide-hides-dock')).toContain(
      "data-os-slide-over='true'"
    );
    expect(osChromeFlagSelector('sheet-hides-dock')).toContain(
      'glass-sheet-root:not([data-keep-dock'
    );
    // Parked drop/read sheets stay mounted under a hop; they must not tuck dock.
    expect(osChromeFlagSelector('sheet-hides-dock')).toContain(
      '.post-thread-sheet-parked'
    );
    expect(osChromeFlagSelector('launcher')).toBe('.os-launcher-root');
    expect(peNoneBlock).toContain('.portfolio-summon');
  });

  it('tucks the dock only for a shown wallet popup, not a background call', () => {
    expect(globalsCss).not.toMatch(/\.hot-connector-popup\)/);
    expect(osChromeFlagSelector('wallet-popup')).toBe(
      ".hot-connector-popup:not([style*='display: none'])"
    );
    expect(globalsCss).toMatch(
      /body(?:\[data-os-chrome~='wallet-popup'\])+\s*\.portfolio-summon-dock \{/
    );
  });

  it('reserves collage and quote frames before the file arrives', () => {
    expect(globalsCss).toMatch(
      /\.post-media-strip\.is-collage \.post-media-element \{[^}]*position:\s*absolute;/
    );
    expect(globalsCss).toMatch(
      /\.post-media-strip\.is-collage\.post-media-strip--2 \{[^}]*grid-template-columns:\s*minmax\(0, 1fr\)/
    );
    expect(globalsCss).toMatch(
      /\.post-card-quote-thumb \{[^}]*max-width:\s*3\.6rem;/
    );
    expect(globalsCss).toMatch(
      /\.post-card-quote-thumb:not\(\.is-collage\) \.post-card-quote-thumb-media(?=[^{}]*\{[^}]*position:\s*absolute;)/
    );
  });

  it('sizes home skeletons to the live media, quote, and poll frames', () => {
    expect(globalsCss).toMatch(
      /\.post-row-skeleton-media--single \{[^}]*aspect-ratio:\s*4 \/ 3;[^}]*max-height:\s*14rem;/
    );
    expect(globalsCss).toMatch(
      /\.post-row-skeleton-media--collage-2,[\s\S]*?\.post-row-skeleton-media--collage-3 \{[^}]*height:\s*12\.5rem;/
    );
    expect(globalsCss).toMatch(
      /\.post-row-skeleton-media--collage-4 \{[^}]*height:\s*14rem;/
    );
    expect(globalsCss).toMatch(
      /\.post-card-quote-inset-avatar-bone \{[^}]*width:\s*1\.35rem;[^}]*height:\s*1\.35rem;/
    );
    expect(globalsCss).toMatch(
      /\.post-row-skeleton-poll-option \{[^}]*min-height:\s*2\.35rem;/
    );
  });

  it('fades feed images in once they can paint', () => {
    expect(globalsCss).toMatch(
      /\.post-media-element \{[^}]*opacity:\s*0;[^}]*transition:\s*opacity 160ms ease;/
    );
    expect(globalsCss).toContain('.post-media-element.is-resolved');
    expect(globalsCss).toContain('.post-card-quote-thumb-media.is-resolved');
  });
});
