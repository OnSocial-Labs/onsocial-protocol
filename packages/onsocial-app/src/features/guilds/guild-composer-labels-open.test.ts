import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const source = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'guild-composer-sheet.tsx'),
  'utf8'
);

describe('composer nested field drawers', () => {
  it('focuses the content-warning field when the labels drawer opens', () => {
    expect(source).toContain('ref={markSheetInitialField}');
    expect(source).not.toMatch(/if \(!open \|\| !labelsOpen\) return;/);
  });

  it('defers place focus until after the enter slide', () => {
    expect(source).toMatch(
      /if \(!open \|\| !placeOpen\) return;[\s\S]*?\}, 360\);/
    );
    expect(source).not.toMatch(
      /if \(!open \|\| !placeOpen\) return;[\s\S]*?\}, 40\);/
    );
  });

  it('does not lift the compose page while a nested field hug is open', () => {
    expect(source).toContain(
      'const nestedFieldDrawerOpen = labelsOpen || placeOpen;'
    );
    expect(source).toMatch(
      /if \(!keyboardOpen \|\| nestedFieldDrawerOpen\) return undefined;/
    );
    expect(source).toContain(
      "keyboardOpen && !nestedFieldDrawerOpen ? ' is-keyboard-open' : ''"
    );
  });

  it('arms Content labels Done so primary is not dormant', () => {
    expect(source).toMatch(
      /Content labels[\s\S]*?<OsSheetAction[\s\S]*?ready[\s\S]*?disabled=\{pending\}[\s\S]*?>\s*Done/
    );
  });
});
