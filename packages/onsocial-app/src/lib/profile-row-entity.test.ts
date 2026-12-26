import { afterEach, describe, expect, it, vi } from 'vitest';

const committedMoodIds = vi.hoisted(() => new Map<string, string>());

vi.mock('@/hooks/use-viewer-wallet-mood-vars', () => ({
  peekViewerCommittedMoodId: (accountId: string) =>
    committedMoodIds.get(accountId),
}));

import {
  clearPostAuthorProfileCache,
  peekPostAuthorProfile,
  PROFILE_SAVE_PIN_MS,
  seedPostAuthorProfile,
} from '@/hooks/use-post-author-profiles';
import {
  seedProfileEntityFaces,
  seedProfileEntityRows,
  withProfileEntityFace,
  withProfileEntityRow,
  withProfileEntityRows,
} from '@/lib/profile-row-entity';

afterEach(() => {
  clearPostAuthorProfileCache();
  committedMoodIds.clear();
  vi.useRealTimers();
});

function saveProfile(displayName: string, avatarUrl: string | null = null) {
  seedPostAuthorProfile(
    { accountId: 'me.near', displayName, avatarUrl },
    { notify: true, replace: true }
  );
}

describe('profile rows and the shared profile entity', () => {
  it('keeps the row and the array when nothing changed', () => {
    const row = { accountId: 'a.near', name: 'Ana', avatarUrl: null };
    seedProfileEntityRows([row]);
    const rows = [row];
    expect(withProfileEntityRow(row)).toBe(row);
    expect(withProfileEntityRows(rows, withProfileEntityRow)).toBe(rows);
  });

  it('keeps a saved name over a fetch the indexer has not caught up with', () => {
    vi.useFakeTimers();
    saveProfile('New');
    const stale = { accountId: 'me.near', name: 'Old', avatarUrl: null };
    seedProfileEntityRows([stale]);
    expect(peekPostAuthorProfile('me.near')?.displayName).toBe('New');
    expect(withProfileEntityRow(stale).name).toBe('New');

    vi.advanceTimersByTime(PROFILE_SAVE_PIN_MS + 1);
    seedProfileEntityRows([stale]);
    expect(withProfileEntityRow(stale).name).toBe('Old');
  });

  it('clears an avatar the owner removed', () => {
    saveProfile('Me', null);
    const row = {
      accountId: 'me.near',
      name: 'Me',
      avatarUrl: 'https://img/old.png',
    };
    expect(withProfileEntityFace(row).avatarUrl).toBeNull();
  });

  it('keeps the row field when the entity does not know it', () => {
    seedProfileEntityFaces([
      { accountId: 'a.near', name: null, avatarUrl: 'https://img/a.png' },
    ]);
    const row = { accountId: 'a.near', name: 'Ana', avatarUrl: null };
    expect(withProfileEntityFace(row)).toEqual({
      accountId: 'a.near',
      name: 'Ana',
      avatarUrl: 'https://img/a.png',
    });
  });

  it('adds no industry to rows that do not carry one', () => {
    seedPostAuthorProfile({
      accountId: 'a.near',
      displayName: 'Ana',
      avatarUrl: null,
      industry: 'Music',
    });
    const row = { accountId: 'a.near', name: 'Old', avatarUrl: null };
    expect(withProfileEntityRow(row)).not.toHaveProperty('industry');
  });

  it("leaves a network row's relationship kind alone", () => {
    saveProfile('New');
    const row = {
      accountId: 'me.near',
      name: 'Old',
      avatarUrl: null,
      kind: 'mutual' as const,
    };
    expect(withProfileEntityFace(row)).toEqual({ ...row, name: 'New' });
  });

  it("shows the viewer's committed mood on their own row", () => {
    committedMoodIds.set('me.near', 'noir');
    const mine = {
      accountId: 'me.near',
      name: 'Me',
      avatarUrl: null,
      moodId: 'protocol' as const,
    };
    const theirs = { ...mine, accountId: 'b.near' };
    expect(withProfileEntityRow(mine).moodId).toBe('noir');
    expect(withProfileEntityRow(theirs)).toBe(theirs);
  });
});
