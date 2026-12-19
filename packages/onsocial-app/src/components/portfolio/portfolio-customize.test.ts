import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, 'portfolio-customize.tsx'), 'utf8');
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

describe('PortfolioCustomize', () => {
  it('mirrors face mood preview in the mood row without extra hints', () => {
    expect(source).toContain('effectiveMood');
    expect(source).toContain('isPreviewingMood');
    expect(source).toContain('Previewing');
    expect(source).toContain('moodSheetRowInlineStyle');
    expect(source).toContain('os-segmented-control');
    expect(source).toContain('customize-ink-hue-label');
    expect(source).toContain('ProtocolMotionArrow');
    expect(source).toContain('usePortfolioPinChoices');
    expect(source).not.toContain('Save from the bar when it looks right');
    expect(source).not.toContain('Release to preview on your page');
    expect(source).not.toContain('Switch to Card to preview');
    expect(source).not.toContain('CUSTOMIZE_CONNECT');
    expect(source).not.toContain("'Change'");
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
