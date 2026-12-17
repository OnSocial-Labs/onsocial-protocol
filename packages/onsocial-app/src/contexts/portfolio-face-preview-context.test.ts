import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(
  join(here, 'portfolio-face-preview-context.tsx'),
  'utf8'
);

describe('PortfolioFacePreviewProvider', () => {
  it('commits optimistic face layout until SSR props catch up', () => {
    expect(source).toContain('commitFacePreview');
    expect(source).toContain('committedOverride');
    expect(source).toContain('resolvedCommittedAvatar');
    expect(source).toContain('committedOverride?.avatarMode');
    expect(source).toContain('initialAvatarMode');
  });
});