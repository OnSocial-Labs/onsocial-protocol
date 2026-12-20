import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, 'portfolio-customize.tsx'), 'utf8');
const shellRoot = readFileSync(join(here, 'portfolio-shell-root.tsx'), 'utf8');
const pin = readFileSync(join(here, 'portfolio-customize-pin.tsx'), 'utf8');
const faceBar = readFileSync(
  join(here, 'portfolio-face-preview-bar.tsx'),
  'utf8'
);
const dismiss = readFileSync(
  join(here, 'dismiss-wallet-for-page-preview.tsx'),
  'utf8'
);
const account = readFileSync(
  join(here, '../wallet/account-card-parts.tsx'),
  'utf8'
);
const globalsCss = readFileSync(join(here, '../../app/globals.css'), 'utf8');

describe('PortfolioCustomize', () => {
  it('mirrors face mood preview in the mood row without extra hints', () => {
    expect(source).toContain('effectiveMood');
    expect(source).toContain('isPreviewingMood');
    expect(source).toContain('Previewing');
    expect(source).toContain('moodSheetRowInlineStyle');
    expect(source).toContain('os-segmented-control');
    expect(source).toContain('customize-ink-color-label');
    expect(source).toContain('Ink color');
    expect(source).not.toContain('Ink hue');
    expect(source).not.toContain('degrees');
    expect(source).toContain('SIGNATURE_HUE_PREVIEW_KEYS');
    expect(source).toContain("'ArrowRight'");
    expect(source).toContain("'Home'");
    expect(source).toContain('ProtocolMotionArrow');
    expect(source).toContain('usePortfolioPinChoices');
    expect(source).not.toContain('Save from the bar when it looks right');
    expect(source).not.toContain('Release to preview on your page');
    expect(source).not.toContain('Switch to Card to preview');
    expect(source).not.toContain('CUSTOMIZE_CONNECT');
    expect(source).not.toContain("'Change'");
  });

  it('marks Moods Active from the live saved mood, not the SSR prop', () => {
    expect(source).toContain('committedMood');
    expect(source).toContain('activeMood={committedMood}');
    expect(source).not.toContain('activeMood={mood}');
    expect(source).not.toContain('mood: ResolvedMood');
    expect(shellRoot).not.toContain('mood={committedMood}');
  });

  it('keeps the Customize mood row compact, like Moods', () => {
    expect(globalsCss).toContain(
      'Customize reuses mood picker labels outside .mood-sheet-panel.'
    );
    expect(globalsCss).toMatch(
      /\.customize-sheet-panel \.customize-mood-option \.mood-sheet-item-label \{\s*display: block;[\s\S]*?font-size: var\(--os-stamp-size, 0\.75rem\);/
    );
    expect(globalsCss).not.toContain(
      ".mood-sheet-item[data-mood='signature'] .mood-sheet-item-label"
    );
  });

  it('paints the light-mode active Customize mood label with the light accent mix', () => {
    expect(globalsCss).toMatch(
      /:root\[data-theme='light'\]\s*\.customize-sheet-panel\s*\.customize-mood-option\.mood-sheet-item\.is-active\s*\.mood-sheet-item-label \{\s*\/\* Active row sits on a fg\/0\.04 wash — blend toward ink to hold 4\.5:1\. \*\/\s*color: color-mix\(\s*in srgb,\s*var\(--mood-row-accent-light, var\(--mood-row-accent\)\) 85%,\s*rgb\(var\(--fg-rgb\)\)\s*\);/
    );
  });

  it('keeps finish-row padding above the swatch strip', () => {
    expect(globalsCss).toMatch(
      /Unlayered so finish-row padding-top[\s\S]*padding-top: 2\.95rem;/
    );
    expect(globalsCss).toContain(
      ".customize-mood-option.mood-sheet-item[data-mood='holographic']"
    );
    const layeredFinish = globalsCss.match(
      /Finish pack swatches[\s\S]*?overflow: hidden;\s*\}/
    );
    expect(layeredFinish?.[0]).toBeTruthy();
    expect(layeredFinish?.[0]).not.toContain('padding-top');
  });

  it('moves Layout and Hero chips with the chip motion tokens', () => {
    expect(globalsCss).toMatch(
      /\.os-segmented-option \{[\s\S]*?background var\(--os-motion-chip, 160ms\)[\s\S]*?color var\(--os-motion-chip, 160ms\)/
    );
  });

  it('names pins, toasts save fails, and puts Save in the hug body', () => {
    expect(pin).not.toContain("'Saved'");
    expect(pin).toContain('emptyCopy.noMatches');
    expect(pin).not.toContain('Nothing matches');
    expect(pin).toContain('ProtocolMotionArrow');
    expect(pin).not.toContain('os-hug-sheet--with-footer');
    expect(pin).not.toContain('OsSheetFooter');
    expect(pin).toContain('failedMessage');
    expect(pin).toContain("type: 'error'");
    const resolve = readFileSync(
      join(here, '../../hooks/use-portfolio-pin-choices.ts'),
      'utf8'
    );
    expect(resolve).toContain('keep the pin pending');
    expect(resolve).toContain('setEligible(null)');
  });

  it('shows only the try-on on the layout preview bar', () => {
    expect(faceBar).not.toContain('savedSummary');
    expect(faceBar).not.toContain('showSavedMeta');
    expect(faceBar).toContain('restoreAccountSheetAfterPreview');
  });

  it('drops the Account hint and restores the wallet after preview Cancel', () => {
    expect(account).not.toContain('Mood, layout, song');
    expect(dismiss).toContain('closeAccountSheetForPreview');
    const sheet = readFileSync(
      join(here, '../../contexts/app-account-sheet-context.tsx'),
      'utf8'
    );
    expect(sheet).toContain('previewDismissRef');
    expect(sheet).toContain('restoreAccountSheetAfterPreview');
  });
});
