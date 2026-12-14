import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));

describe('drop / album love write-through', () => {
  it('writes the face roster into the shared drop-fan warm cache on toggle', () => {
    const drop = readFileSync(join(here, 'use-scarce-drop-loves.ts'), 'utf8');
    const track = readFileSync(join(here, 'use-scarce-track-loves.ts'), 'utf8');
    expect(drop).toContain("from '@/lib/scarce-drop-fans'");
    expect(drop).toContain('rememberDropFanIds(creatorId, collectionId, next.fanIds)');
    expect(track).toContain('rememberDropFanIds(creatorId, collectionId, nextFanIds)');
    expect(track).toContain(
      'rememberDropFanIds(creatorId, collectionId, previous.fanIds)'
    );
  });
});
