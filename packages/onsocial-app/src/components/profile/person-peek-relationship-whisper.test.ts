import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const whisper = readFileSync(
  join(__dirname, 'person-peek-relationship-whisper.tsx'),
  'utf8'
);

describe('PersonPeekRelationshipWhisper', () => {
  it('reuses standing relationship chips from ledger rows', () => {
    expect(whisper).toContain('StandingRelationshipSignal');
    expect(whisper).toContain('Solidarity');
    expect(whisper).toContain('Stands with you');
    expect(whisper).toContain('Endorsed');
  });
});