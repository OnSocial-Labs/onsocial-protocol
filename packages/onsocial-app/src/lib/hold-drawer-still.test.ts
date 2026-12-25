import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const src = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel: string) => readFileSync(join(src, rel), 'utf8');

describe('drawer open focus', () => {
  it.each([
    [
      'Industry write-in',
      'components/wallet/profile-org-meta-editor.tsx',
      'ref',
    ],
    ['Add token', 'features/tokens/app-add-token-sheet.tsx', 'ref'],
    [
      'Add member',
      'components/profile/profile-invite-hug-sheet.tsx',
      'inputRef',
    ],
    ['Transfer hub', 'features/scarces/hub-manage-sheets.tsx', 'inputRef'],
    ['Recovery words', 'features/messages/dm-backup-views.tsx', 'ref'],
    ['Bid', 'features/scarces/scarce-bid-form.tsx', 'inputRef'],
    ['New message', 'features/messages/dm-compose-sheet.tsx', 'ref'],
  ])('%s opens with the caret in its field', (_name, rel, prop) => {
    expect(read(rel)).toContain(`${prop}={markSheetInitialField}`);
  });

  it('Change price opens with the caret in its field', () => {
    const menu = read('features/collectibles/collectibles-holding-row-menu.tsx');
    expect(menu).toMatch(
      /inputRef=\{\(node\) => \{[\s\S]*?markSheetInitialField\(node\);/
    );
  });

  it('Door and Redeem staff open in the add field; Allowlist and Royalty split do not', () => {
    expect(
      read('components/profile/profile-account-multi-add-field.tsx')
    ).toContain('inputRef={initialFocus ? markSheetInitialField : undefined}');
    expect(read('features/scarces/collection-door-staff-manager.tsx')).toMatch(
      /<ProfileAccountMultiAddField[\s\S]*?initialFocus\n/
    );
    for (const rel of [
      'features/scarces/collection-allowlist-manager.tsx',
      'features/scarces/scarce-royalty-split-sheet.tsx',
    ]) {
      expect(read(rel)).not.toContain('initialFocus');
    }
  });

  it('Send opens in the first To field only', () => {
    expect(read('features/scarces/scarce-transfer-form.tsx')).toContain(
      'inputRef={index === 0 ? markSheetInitialField : undefined}'
    );
  });

  it('sheet fields never use React autoFocus', () => {
    expect(read('features/guilds/guild-room-editor.tsx')).not.toContain(
      'autoFocus'
    );
    expect(read('../../onsocial-ui/src/search-field.tsx')).not.toContain(
      'autoFocus'
    );
  });
});
