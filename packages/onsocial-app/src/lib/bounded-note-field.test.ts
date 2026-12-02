import { describe, expect, it } from 'vitest';
import {
  getBoundedNoteFieldCounter,
  isBoundedNoteReady,
  normalizeBoundedNote,
  POLICY_PROPOSAL_DESCRIPTION_LIMITS,
} from '@/lib/bounded-note-field';

describe('bounded-note-field', () => {
  it('normalizes whitespace', () => {
    expect(normalizeBoundedNote('  hello   world  ')).toBe('hello world');
  });

  it('requires minimum length', () => {
    expect(isBoundedNoteReady('too short')).toBe(false);
    expect(
      isBoundedNoteReady('This is long enough for governance prose.')
    ).toBe(true);
  });

  it('formats counter labels', () => {
    expect(getBoundedNoteFieldCounter('short').label).toMatch(/\/ 20 min/);
    expect(
      getBoundedNoteFieldCounter('This is long enough for governance prose.')
        .label
    ).toMatch(/\/ 280$/);
  });

  it('keeps Settings policy description optional with Create max chrome', () => {
    expect(POLICY_PROPOSAL_DESCRIPTION_LIMITS.min).toBe(0);
    expect(POLICY_PROPOSAL_DESCRIPTION_LIMITS.max).toBe(280);
    expect(isBoundedNoteReady('', POLICY_PROPOSAL_DESCRIPTION_LIMITS)).toBe(
      true
    );
    expect(
      isBoundedNoteReady('short note', POLICY_PROPOSAL_DESCRIPTION_LIMITS)
    ).toBe(true);
    expect(
      isBoundedNoteReady('bad ★ chars', POLICY_PROPOSAL_DESCRIPTION_LIMITS)
    ).toBe(false);
    expect(
      getBoundedNoteFieldCounter('hi', POLICY_PROPOSAL_DESCRIPTION_LIMITS).label
    ).toBe('2 / 280');
  });
});
