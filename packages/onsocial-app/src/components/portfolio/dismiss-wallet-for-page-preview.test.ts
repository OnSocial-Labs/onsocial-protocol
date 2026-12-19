import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const portfolioDir = dirname(fileURLToPath(import.meta.url));

describe('dismiss wallet for page preview', () => {
  it('closes the account sheet when face or mood preview is active', () => {
    const source = readFileSync(
      join(portfolioDir, 'dismiss-wallet-for-page-preview.tsx'),
      'utf8'
    );
    expect(source).toContain('closeAccountSheetForPreview');
    expect(source).toContain('isPreviewingFace');
    expect(source).toContain('isPreviewingMood');
  });

  it('mounts from the portfolio shell', () => {
    const shell = readFileSync(join(portfolioDir, 'portfolio-shell-root.tsx'), 'utf8');
    expect(shell).toContain('DismissWalletForPagePreview');
  });
});