import { describe, expect, it } from 'vitest';
import {
  allowlistDraftActionLabel,
  allowlistDraftCanCommit,
  allowlistDraftChanged,
  allowlistDraftEntries,
  allowlistSheetActionLabel,
} from '@/features/scarces/collection-allowlist-draft';

describe('allowlistDraftChanged', () => {
  it('treats the opened list as unchanged', () => {
    expect(
      allowlistDraftChanged(
        { 'alice.testnet': 1, 'bob.testnet': 2 },
        { 'bob.testnet': 2, 'alice.testnet': 1 }
      )
    ).toBe(false);
  });

  it('notices a removal, including a cleared list', () => {
    expect(
      allowlistDraftChanged(
        { 'alice.testnet': 1, 'bob.testnet': 1 },
        { 'alice.testnet': 1 }
      )
    ).toBe(true);
    expect(allowlistDraftChanged({ 'alice.testnet': 1 }, {})).toBe(true);
  });

  it('notices an added account and a changed cap', () => {
    expect(allowlistDraftChanged({}, { 'alice.testnet': 1 })).toBe(true);
    expect(
      allowlistDraftChanged({ 'alice.testnet': 1 }, { 'alice.testnet': 3 })
    ).toBe(true);
  });

  it('treats two empty lists as unchanged', () => {
    expect(allowlistDraftChanged({}, {})).toBe(false);
  });
});

describe('allowlistDraftActionLabel', () => {
  it('asks for accounts only while an empty draft is unchanged', () => {
    expect(allowlistDraftActionLabel(false, 0)).toBe('Select accounts');
  });

  it('uses Done for adds, removals, and a cleared list', () => {
    expect(allowlistDraftActionLabel(false, 2)).toBe('Done');
    expect(allowlistDraftActionLabel(true, 1)).toBe('Done');
    expect(allowlistDraftActionLabel(true, 0)).toBe('Done');
  });
});

describe('allowlistDraftCanCommit', () => {
  it('lets Done keep a removal and a cleared list', () => {
    expect(
      allowlistDraftCanCommit({
        dirty: true,
        count: 1,
        pasteBusy: false,
        max: 100,
      })
    ).toBe(true);
    expect(
      allowlistDraftCanCommit({
        dirty: true,
        count: 0,
        pasteBusy: false,
        max: 100,
      })
    ).toBe(true);
  });

  it('lets Done close an unchanged list and waits while paste is checking', () => {
    expect(
      allowlistDraftCanCommit({
        dirty: false,
        count: 2,
        pasteBusy: false,
        max: 100,
      })
    ).toBe(true);
    expect(
      allowlistDraftCanCommit({
        dirty: false,
        count: 0,
        pasteBusy: false,
        max: 100,
      })
    ).toBe(false);
    expect(
      allowlistDraftCanCommit({
        dirty: true,
        count: 0,
        pasteBusy: true,
        max: 100,
      })
    ).toBe(false);
  });
});

describe('allowlistSheetActionLabel', () => {
  it('keeps Save on a published drop', () => {
    expect(
      allowlistSheetActionLabel({
        count: 1,
        pending: false,
        draft: false,
        dirty: true,
      })
    ).toBe('Save 1 account');
    expect(
      allowlistSheetActionLabel({
        count: 2,
        pending: false,
        draft: false,
        dirty: true,
      })
    ).toBe('Save 2 accounts');
    expect(
      allowlistSheetActionLabel({
        count: 0,
        pending: false,
        draft: false,
        dirty: false,
      })
    ).toBe('Done');
    expect(
      allowlistSheetActionLabel({
        count: 2,
        pending: true,
        draft: false,
        dirty: true,
      })
    ).toBe('Saving…');
  });

  it('uses Done on the create draft', () => {
    expect(
      allowlistSheetActionLabel({
        count: 2,
        pending: false,
        draft: true,
        dirty: true,
      })
    ).toBe('Done');
  });
});

describe('allowlistDraftEntries', () => {
  it('drops accounts staged with no mint cap', () => {
    expect(
      allowlistDraftEntries([
        { account_id: 'alice.testnet', allocation: 2 },
        { account_id: 'bob.testnet', allocation: 0 },
      ])
    ).toEqual([{ account_id: 'alice.testnet', allocation: 2 }]);
  });
});
