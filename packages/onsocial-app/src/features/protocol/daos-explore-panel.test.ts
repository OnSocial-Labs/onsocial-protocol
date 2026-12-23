import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { daoIdsForProposalPeeks } from '@/features/protocol/daos-explore-panel';
import type { MyDaoMembership } from '@/features/protocol/my-daos-client';

function row(daoAccountId: string, updatedAt: string): MyDaoMembership {
  return { daoAccountId, roleNames: ['council'], updatedAt };
}

describe('daoIdsForProposalPeeks', () => {
  it('prefers recently updated memberships within the fan-in cap', () => {
    const ids = daoIdsForProposalPeeks(
      [
        row('alpha.sputnikv2.testnet', '2024-01-01T00:00:00.000Z'),
        row('zeta.sputnikv2.testnet', '2026-01-01T00:00:00.000Z'),
        row('beta.sputnikv2.testnet', '2025-06-01T00:00:00.000Z'),
      ],
      2
    );
    expect(ids).toEqual(['zeta.sputnikv2.testnet', 'beta.sputnikv2.testnet']);
  });

  it('returns empty when there are no memberships', () => {
    expect(daoIdsForProposalPeeks(null)).toEqual([]);
    expect(daoIdsForProposalPeeks([])).toEqual([]);
  });
});

describe('DAOs Latest peeks', () => {
  const panelSrc = readFileSync(
    join(dirname(fileURLToPath(import.meta.url)), 'daos-explore-panel.tsx'),
    'utf8'
  );

  it('paints peeks in fetch order and does not filter or sort by open status', () => {
    expect(panelSrc).toContain('const mapped = rows.map(mapPeek);');
    expect(panelSrc).toContain(
      '(peeks ?? []).slice(0, LAUNCHER_PEEK_DISPLAY_LIMIT)'
    );
    expect(panelSrc).not.toMatch(/peeks\.sort\(/);
    expect(panelSrc).not.toMatch(/mapped\.sort\(/);
    expect(panelSrc).not.toMatch(/rows\.sort\(/);
    expect(panelSrc).not.toMatch(/\.filter\(\s*\(?\s*(peek|row).*open/);
    expect(panelSrc).not.toContain('row.open');
    expect(panelSrc).not.toContain('peek.open');
  });

  it('uses the empty line when the membership DAOs have no stored proposals', () => {
    expect(panelSrc).toContain(
      '<LauncherHomeEmpty>No proposals yet.</LauncherHomeEmpty>'
    );
    expect(panelSrc).not.toContain('Nothing open right now.');
  });
});
