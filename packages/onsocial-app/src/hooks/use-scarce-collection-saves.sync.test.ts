import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));

describe('useScarceCollectionSaves same-tab sync', () => {
  it('writes bookmarks through the shared bus instead of per-mount state', () => {
    const source = readFileSync(
      join(here, 'use-scarce-collection-saves.ts'),
      'utf8'
    );
    expect(source).toContain("from '@/lib/scarce-collection-saves-global'");
    expect(source).toContain('setScarceCollectionSavedLocal');
    expect(source).toContain('mergeScarceCollectionSavesFromIndexer');
    expect(source).toContain('subscribeScarceCollectionSaves');
    expect(source).not.toContain('useState<Set<string>>(() => new Set())');
  });
});
