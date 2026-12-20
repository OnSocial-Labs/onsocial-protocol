import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const here = dirname(fileURLToPath(import.meta.url));
const moodSheet = readFileSync(join(here, 'mood-sheet.tsx'), 'utf8');
const presets = readFileSync(join(here, '../../lib/moods/presets.ts'), 'utf8');
const sdkPremiumMoods = readFileSync(
  join(here, '../../../../onsocial-sdk/src/modules/pages/premium-moods.ts'),
  'utf8'
);
const sdkIndex = readFileSync(
  join(here, '../../../../onsocial-sdk/src/index.ts'),
  'utf8'
);
const previewBar = readFileSync(
  join(here, '../portfolio/portfolio-mood-preview-bar.tsx'),
  'utf8'
);

describe('Mood sheet copy and dead Connect path', () => {
  it('names person close Moods and DAO close Propose mood', () => {
    expect(moodSheet).toContain(
      "const closeLabel = proposeOnly ? 'Close propose mood' : 'Close moods'"
    );
    expect(moodSheet).toContain(
      "title={proposeOnly ? 'Propose mood' : 'Moods'}"
    );
    expect(moodSheet).toContain("'Paid moods spend treasury SOCIAL.'");
  });

  it('does not mount signed-out Connect copy on the picker', () => {
    expect(moodSheet).not.toContain('mood-connect-voice');
    expect(moodSheet).not.toContain('mood-sheet-primary');
    expect(moodSheet).not.toContain('Connect as');
    expect(moodSheet).not.toContain('Connect to');
  });

  it('drops the deprecated store-section re-export', () => {
    expect(presets).not.toContain('PAGE_MOOD_PICKER_STORE_SECTION,');
    expect(presets).toContain('PAGE_MOOD_PICKER_STORE_SECTIONS');
    expect(sdkPremiumMoods).not.toContain(
      'export const PAGE_MOOD_PICKER_STORE_SECTION ='
    );
    expect(sdkIndex).not.toContain('PAGE_MOOD_PICKER_STORE_SECTION,');
    expect(sdkIndex).toContain('PAGE_MOOD_PICKER_STORE_SECTIONS,');
  });

  it('keeps a paid unlock from charging again if Save still needs a write', () => {
    expect(previewBar).toContain('unlockedMoodId !== activePreviewId');
    expect(previewBar).toContain('setUnlockedMoodId(activePreviewId)');
    expect(previewBar).toContain('setUnlockedNeedsSave(true)');
    expect(previewBar).toContain('moodPreviewFailMessage');
  });
});
