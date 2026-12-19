import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const moodSheet = readFileSync(join(here, 'mood-sheet.tsx'), 'utf8');
const previewBar = readFileSync(
  join(here, '../portfolio/portfolio-mood-preview-bar.tsx'),
  'utf8'
);
const applyMood = readFileSync(
  join(here, '../../hooks/use-apply-mood.ts'),
  'utf8'
);

describe('DAO Propose mood premium unlock', () => {
  it('lets council preview locked premiums (treasury path)', () => {
    expect(moodSheet).toContain(
      '(!unlocked && !isAccountOwner && !proposeOnly)'
    );
    expect(moodSheet).toContain('Paid moods spend treasury SOCIAL');
    expect(moodSheet).toContain("'Close propose mood'");
    expect(moodSheet).toContain("'Close moods'");
  });

  it('gates Propose unlock on treasury balance and batches two proposals', () => {
    expect(previewBar).toContain('Propose unlock ·');
    expect(previewBar).toContain('Need ${priceSocial} SOCIAL');
    expect(previewBar).toContain('useDaoTreasurySocialBalance');
    expect(previewBar).toContain('bondCount={needsUnlock ? 2 : 1}');
    expect(previewBar).toContain('Propose unlock & mood?');
    expect(previewBar).not.toContain(
      'Premium mood unlocks for DAOs are not available yet'
    );
    expect(applyMood).toContain('buildDaoPremiumMoodProposePayloads');
    expect(applyMood).toContain('fetchWalletSocialBalanceYocto');
    expect(applyMood).toContain('submitProtocolProposals');
    expect(applyMood).toContain('canProposeCall');
    expect(applyMood).toContain('isDao ? canProposeCall : canPropose');
  });

  it('returns council cancel to Moods and owner cancel to Customize', () => {
    expect(previewBar).toContain('returnToCustomize =');
    expect(previewBar).toContain('!proposeOnly && Boolean(openCustomize)');
    expect(previewBar).toContain('requestOpenMoodSheet()');
  });
});
