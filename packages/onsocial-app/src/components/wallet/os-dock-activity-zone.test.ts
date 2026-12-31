import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'os-dock-activity-zone.tsx'),
  'utf8'
);

describe('dock Activity seat', () => {
  it('paints Activity from the known wallet and drops the seat when signed out', () => {
    expect(src).toContain('useKnownWalletAccount');
    expect(src).toContain('if (!viewer)');
    expect(src).toContain('portfolio-summon-activity-seat');
    expect(src).not.toContain('return null');
    expect(src).not.toContain('if (!isLoading) return null');
    expect(src).toContain('portfolio-summon-activity');
    expect(src).toContain('NotificationBellFillIcon');
  });
});
