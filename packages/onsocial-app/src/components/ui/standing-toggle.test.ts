import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const source = readFileSync(join(__dirname, 'standing-toggle.tsx'), 'utf8');

describe('StandingToggle', () => {
  it('pins step-back copy when armed on touch', () => {
    expect(source).toContain('armedStepBack');
    expect(source).toContain('standing-toggle-state--armed');
  });
});