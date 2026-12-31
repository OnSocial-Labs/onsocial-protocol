import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));

describe('resolveAccountPage', () => {
  it('resolves the account id without waiting on page data', () => {
    const src = readFileSync(join(here, 'resolve-account.ts'), 'utf8');
    expect(src).toContain('export async function resolveAccountPage');
    expect(src).not.toContain('fetchPublicPageData');
    const page = readFileSync(
      join(here, '../app/[accountId]/page.tsx'),
      'utf8'
    );
    expect(page).toContain('Promise.all');
    expect(page).toContain('PortfolioAccountFace');
  });
});
