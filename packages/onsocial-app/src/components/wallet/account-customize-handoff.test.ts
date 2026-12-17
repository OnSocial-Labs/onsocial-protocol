import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const walletDir = dirname(fileURLToPath(import.meta.url));

describe('account customize handoff', () => {
  it('claims replace before opening Customize from the Account menu', () => {
    const sheet = readFileSync(join(walletDir, 'app-account-sheet.tsx'), 'utf8');
    expect(sheet).toContain('replaceSheet()');
    expect(sheet).toContain('setAccountMenuOpen(false)');
    expect(sheet).toContain('openCustomize()');
    expect(sheet).toMatch(
      /replaceSheet\(\)[\s\S]*?setAccountMenuOpen\(false\)[\s\S]*?openCustomize/
    );
  });

  it('e2e helpers open Customize from the Account menu', () => {
    const helper = readFileSync(
      join(walletDir, '../../../e2e/helpers/account-customize.ts'),
      'utf8'
    );
    expect(helper).toContain('ACCOUNT_MENU_BUTTON');
    expect(helper).toContain('openCustomizeSheet');
    expect(helper).toContain('openMoodSheetFromCustomize');
  });

  it('pushes Mood over Customize without closing Customize first', () => {
    const customize = readFileSync(
      join(walletDir, '../portfolio/portfolio-customize.tsx'),
      'utf8'
    );
    expect(customize).toMatch(
      /const openMoodSheet = useCallback\(\(\) => \{[\s\S]*?if \(open\) \{[\s\S]*?pushSheet\(\);[\s\S]*?setMoodOpen\(true\);/
    );
  });
});