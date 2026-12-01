import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { isAlreadyOnPortfolio } from '@/features/protocol/protocol-identity-mark-button';

const here = dirname(fileURLToPath(import.meta.url));

describe('isAlreadyOnPortfolio', () => {
  it('hides View action on the settled face and nested overlays', () => {
    expect(
      isAlreadyOnPortfolio(
        '/@treasury.onsocial.testnet',
        '/@treasury.onsocial.testnet'
      )
    ).toBe(true);
    expect(
      isAlreadyOnPortfolio(
        '/@treasury.onsocial.testnet/standing/incoming',
        '/@treasury.onsocial.testnet'
      )
    ).toBe(true);
    expect(
      isAlreadyOnPortfolio(
        '/@governance.onsocial.testnet',
        '/@treasury.onsocial.testnet'
      )
    ).toBe(false);
  });
});

describe('ProtocolIdentityMarkButton soft face path', () => {
  it('reads the address bar so View Treasury hides after soft switch', () => {
    const src = readFileSync(
      join(here, 'protocol-identity-mark-button.tsx'),
      'utf8'
    );
    expect(src).toContain('getBrowserPath');
    expect(src).toContain('browserPath || routerPath');
    expect(src).toContain('isAlreadyOnPortfolio(pathname, actionHref)');
  });
});
