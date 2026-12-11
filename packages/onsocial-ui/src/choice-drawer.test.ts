import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  choiceDrawerHasPersistedSelection,
  choiceDrawerOptionSelected,
  osChoiceChipClassName,
  osChoiceSheetBodyClassName,
  osChoiceSheetPanelClassName,
} from './choice-drawer.js';
import {
  osActionDrawerConfirmCancelClassName,
  osActionDrawerConfirmClassName,
  osActionDrawerIconClassName,
} from './action-drawer.js';

const here = dirname(fileURLToPath(import.meta.url));
const actionDrawerSrc = readFileSync(join(here, 'action-drawer.tsx'), 'utf8');
const confirmSrc = readFileSync(
  join(here, 'os-action-drawer-confirm.tsx'),
  'utf8'
);
const choiceDrawerCss = readFileSync(
  join(here, '../os-choice-drawer.css'),
  'utf8'
);

describe('choiceDrawerHasPersistedSelection', () => {
  it('treats empty token ids as a valid persisted selection', () => {
    const options = [
      { value: '', label: 'NEAR' },
      { value: 'social.testnet', label: 'SOCIAL' },
    ] as const;

    expect(choiceDrawerHasPersistedSelection('', options)).toBe(true);
    expect(choiceDrawerHasPersistedSelection('social.testnet', options)).toBe(
      true
    );
    expect(choiceDrawerHasPersistedSelection('missing', options)).toBe(false);
  });
});

describe('choiceDrawerOptionSelected', () => {
  it('marks one value, or every value in a set', () => {
    expect(choiceDrawerOptionSelected('writer', 'writer')).toBe(true);
    expect(choiceDrawerOptionSelected('artist', 'writer')).toBe(false);
    expect(
      choiceDrawerOptionSelected('writer', 'artist', ['writer', 'artist'])
    ).toBe(true);
    expect(
      choiceDrawerOptionSelected('founder', 'artist', ['writer', 'artist'])
    ).toBe(false);
    expect(choiceDrawerOptionSelected('writer', 'writer', [])).toBe(false);
  });
});

describe('choice / action drawer class names', () => {
  it('exports stable class names', () => {
    expect(osChoiceChipClassName).toBe('os-choice-chip');
    expect(osChoiceSheetPanelClassName).toBe('os-choice-sheet-panel');
    expect(osChoiceSheetBodyClassName).toBe('os-choice-sheet-body');
    expect(osActionDrawerIconClassName).toBe('os-action-drawer-icon');
    expect(osActionDrawerConfirmClassName).toBe('os-action-drawer-confirm');
    expect(osActionDrawerConfirmCancelClassName).toBe(
      'os-action-drawer-confirm-cancel'
    );
  });

  it('keeps confirm children and still lists items when both are set', () => {
    expect(actionDrawerSrc).toContain('{children}');
    expect(actionDrawerSrc).toContain('items && items.length > 0');
    expect(actionDrawerSrc).toContain('chrome="choice"');
  });

  it('keeps Cancel mounted while confirm is pending (stable stack height)', () => {
    expect(confirmSrc).toContain('is-slot-reserved');
    expect(confirmSrc).not.toMatch(/\{!pending\s*\?\s*\(/);
    expect(choiceDrawerCss).toContain(
      '.os-action-drawer-confirm-cancel.is-slot-reserved'
    );
    expect(choiceDrawerCss).toContain(
      'min-height: var(--os-sheet-action-height, 2.875rem)'
    );
  });
});
