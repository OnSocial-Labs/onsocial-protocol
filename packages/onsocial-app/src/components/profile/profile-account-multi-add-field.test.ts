import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const root = join(dirname(fileURLToPath(import.meta.url)), '../..');

function src(rel: string) {
  return readFileSync(join(root, rel), 'utf8');
}

describe('profile account multi-add', () => {
  it('uses the transfer NearAccountField + picks primitive', () => {
    const field = src('components/profile/profile-account-multi-add-field.tsx');
    expect(field).toContain('NearAccountField');
    expect(field).toContain('ProfileAccountSearchPicks');
    expect(field).toContain('useNearAccountStatus');
    expect(field).not.toContain('SearchField');
  });

  it('wires allowlist, royalty, and door staff to the shared multi-add field', () => {
    const hosts = [
      'features/scarces/collection-allowlist-manager.tsx',
      'features/scarces/scarce-royalty-split-sheet.tsx',
      'features/scarces/collection-door-staff-manager.tsx',
    ] as const;
    for (const file of hosts) {
      const body = src(file);
      expect(body).toContain('ProfileAccountMultiAddField');
      expect(body).not.toMatch(/<SearchField\b/);
    }
  });

  it('keeps the add-many fold on allowlist only', () => {
    expect(src('features/scarces/collection-allowlist-manager.tsx')).toContain(
      'label="Add many"'
    );
    expect(
      src('features/scarces/scarce-royalty-split-sheet.tsx')
    ).not.toContain('Add many');
    expect(
      src('features/scarces/collection-door-staff-manager.tsx')
    ).not.toContain('Add many');
  });

  it('uses create disclosures for add-many and guild folds', () => {
    const allowlist = src('features/scarces/collection-allowlist-manager.tsx');
    expect(allowlist).toContain('CreateDisclosure');
    expect(allowlist).toContain('CreateRevealPanel');
    expect(allowlist).toContain('label="Add many"');
    expect(allowlist).toContain('label="From a guild"');
    expect(allowlist).not.toContain('Hide paste');
    expect(allowlist).not.toContain('Hide guilds');
    expect(allowlist).not.toContain('label="Paste accounts"');
  });

  it('avoids product-name defaults on profile picks', () => {
    expect(
      src('components/profile/profile-account-search-picks.tsx')
    ).toContain("listAriaLabel = 'Matching profiles'");
    expect(
      src('components/profile/profile-account-search-picks.tsx')
    ).not.toContain("listAriaLabel = 'OnSocial profiles'");
  });

  it('keeps multi-add quiet — lip owns state; no empty/searching lines', () => {
    const multi = src('components/profile/profile-account-multi-add-field.tsx');
    const picks = src('components/profile/profile-account-search-picks.tsx');
    expect(multi).not.toContain('No profiles found');
    expect(multi).not.toContain('Already added');
    expect(multi).not.toContain('No account found');
    expect(multi).toContain('List is full');
    expect(multi).toContain('useMemo');
    expect(picks).toContain('emptyHint = null');
    expect(picks).not.toContain('Searching…');
  });

  it('verifies allowlist paste with the same account probe as the field', () => {
    const allowlist = src('features/scarces/collection-allowlist-manager.tsx');
    expect(allowlist).toContain('probeNearAccountExists');
    expect(allowlist).not.toContain('viewAccount');
  });

  it('uses add-many voice in allowlist notes', () => {
    const allowlist = src('features/scarces/collection-allowlist-manager.tsx');
    expect(allowlist).toContain("setPasteNote('No accounts in that text.')");
    expect(allowlist).not.toContain('Undone.');
    expect(allowlist).not.toContain('Added 1 account.');
    expect(allowlist).not.toContain('for removal.');
    expect(allowlist).not.toContain('Paste undone');
    expect(allowlist).not.toContain('Search, pick guild members');
  });
});
