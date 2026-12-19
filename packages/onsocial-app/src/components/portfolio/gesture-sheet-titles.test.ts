import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const appSrc = join(dirname(fileURLToPath(import.meta.url)), '../..');

const sheets = [
  'components/portfolio/profile-support-sheet.tsx',
  'components/panels/endorse-compose-sheet.tsx',
  'features/messages/dm-compose-sheet.tsx',
] as const;

describe('face gesture sheet titles', () => {
  it('puts verb, person, and the full id in the header', () => {
    for (const file of sheets) {
      const source = readFileSync(join(appSrc, file), 'utf8');
      expect(source).toContain('personName={name}');
      expect(source).toContain('handle={pageAccountId}');
      expect(source).not.toContain('ScarcePartyLine');
    }
  });
});
