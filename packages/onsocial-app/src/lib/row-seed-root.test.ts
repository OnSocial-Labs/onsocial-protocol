import { describe, expect, it } from 'vitest';
import type { PostRow } from '@onsocial/sdk';
import {
  feedRowSeedMatches,
  fillThreadRootSeed,
  isFeedRowSeed,
  isSolidThreadRootSeed,
  paintedRootQueryKind,
  reopenedThreadRoot,
  rowSeedRevision,
  shouldKeepFeedRowRoot,
  threadRootRevisionLabel,
} from '@/lib/row-seed-root';

function row(overrides: Partial<PostRow> = {}): PostRow {
  return {
    accountId: 'alice.near',
    postId: 'p1',
    value: JSON.stringify({ v: 1, text: 'from the row' }),
    blockHeight: 200,
    blockTimestamp: 1_700_000_000_000,
    receiptId: 'receipt-row',
    authorName: 'Ada Lovelace',
    replyCount: 4,
    quotedPost: { postId: 'quoted' },
    ...overrides,
  } as PostRow;
}

describe('feed row seed', () => {
  it('treats a feed seed as a row and an SSR page as a permalink', () => {
    expect(isFeedRowSeed({ root: row() })).toBe(true);
    expect(isFeedRowSeed(null)).toBe(false);
    expect(isFeedRowSeed({ root: row(), directRepliesResolved: true })).toBe(
      false
    );
    expect(isFeedRowSeed({ root: row(), directRepliesResolved: false })).toBe(
      false
    );
  });

  it('matches only the post this sheet opened', () => {
    const seed = { root: row({ groupId: 'dao' }) };
    expect(
      feedRowSeedMatches(seed, {
        author: 'alice.near',
        postId: 'p1',
        groupId: 'dao',
      })
    ).toBe(true);
    expect(
      feedRowSeedMatches(seed, {
        author: 'alice.near',
        postId: 'other',
        groupId: 'dao',
      })
    ).toBe(false);
    expect(
      feedRowSeedMatches(
        { root: row(), directRepliesResolved: true },
        { author: 'alice.near', postId: 'p1' }
      )
    ).toBe(false);
  });
});

describe('isSolidThreadRootSeed', () => {
  it('rejects thin Talked about parent shells', () => {
    expect(
      isSolidThreadRootSeed({
        value: '',
        blockHeight: 0,
      })
    ).toBe(false);
    expect(isSolidThreadRootSeed(row())).toBe(true);
    expect(
      isSolidThreadRootSeed({
        value: 'hello',
        blockHeight: 0,
      })
    ).toBe(true);
  });
});

describe('shouldKeepFeedRowRoot', () => {
  const thin = { value: '', blockHeight: 0 };
  const solid = { value: 'hello', blockHeight: 10 };

  it('keeps a solid feed seed on background refresh', () => {
    expect(
      shouldKeepFeedRowRoot({
        background: true,
        seedMatches: true,
        seedRoot: solid,
      })
    ).toBe(true);
  });

  it('soft-fills a thin Talked about shell even on background', () => {
    expect(
      shouldKeepFeedRowRoot({
        background: true,
        seedMatches: true,
        seedRoot: thin,
      })
    ).toBe(false);
  });

  it('keeps after thin soft-fill once the painted root is solid', () => {
    expect(
      shouldKeepFeedRowRoot({
        background: true,
        seedMatches: true,
        seedRoot: thin,
        paintedRoot: solid,
      })
    ).toBe(true);
  });

  it('never keeps on a cold (non-background) load', () => {
    expect(
      shouldKeepFeedRowRoot({
        background: false,
        seedMatches: true,
        seedRoot: solid,
      })
    ).toBe(false);
  });
});

describe('paintedRootQueryKind', () => {
  it('sends a guild row to the group read', () => {
    expect(paintedRootQueryKind(row())).toBe('personal');
    expect(paintedRootQueryKind(row({ groupId: 'dao' }))).toBe('group');
    expect(paintedRootQueryKind(row({ isGroupContent: true }))).toBe('group');
    expect(paintedRootQueryKind(null)).toBe('personal');
  });
});

describe('rowSeedRevision', () => {
  const painted = row();

  it('keeps a quiet label when the indexed row is unchanged', () => {
    expect(
      rowSeedRevision(painted, {
        blockHeight: 200,
        receiptId: 'receipt-row',
      })
    ).toBeNull();
    expect(threadRootRevisionLabel(null)).toBeNull();
  });

  it('marks a newer block or a new receipt as Edited', () => {
    expect(
      rowSeedRevision(painted, { blockHeight: 240, receiptId: 'receipt-row' })
    ).toBe('edited');
    expect(
      rowSeedRevision(painted, {
        blockHeight: '240',
        receiptId: 'receipt-next',
      })
    ).toBe('edited');
    expect(
      rowSeedRevision(painted, {
        blockHeight: 200,
        receiptId: 'receipt-next',
      })
    ).toBe('edited');
    expect(threadRootRevisionLabel('edited')).toBe('Edited');
  });

  it('marks an empty read of an indexed row as Deleted', () => {
    expect(rowSeedRevision(painted, null)).toBe('deleted');
    expect(threadRootRevisionLabel('deleted')).toBe('Deleted');
  });

  it('does not mark an unindexed optimistic row', () => {
    const optimistic = row({ blockHeight: 0, receiptId: '' });
    expect(rowSeedRevision(optimistic, null)).toBeNull();
    expect(
      rowSeedRevision(optimistic, { blockHeight: 10, receiptId: 'later' })
    ).toBeNull();
  });

  it('ignores an older read', () => {
    expect(
      rowSeedRevision(painted, { blockHeight: 10, receiptId: 'older' })
    ).toBeNull();
  });
});

describe('reopened and filled thread roots', () => {
  it('reuses the saved post over a thin tap', () => {
    const saved = row();
    expect(reopenedThreadRoot(row({ value: '', blockHeight: 0 }), saved)).toBe(
      saved
    );
    expect(reopenedThreadRoot(null, saved)).toBe(saved);
  });

  it('fills missing fields and keeps what was painted', () => {
    const painted = row({ blockHeight: 0, receiptId: undefined });
    const filled = fillThreadRootSeed(
      painted,
      row({ channel: 'general', value: 'other', blockHeight: 210 })
    );
    expect(filled.channel).toBe('general');
    expect(filled.blockHeight).toBe(210);
    expect(filled.receiptId).toBe('receipt-row');
    expect(
      fillThreadRootSeed(painted, row({ actorId: 'delegate.near' })).actorId
    ).toBe('delegate.near');
    expect(filled.value).toBe(painted.value);
    expect(fillThreadRootSeed(filled, row())).toBe(filled);
  });
});
