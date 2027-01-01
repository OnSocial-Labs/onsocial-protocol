import { afterEach, describe, expect, it } from 'vitest';
import { clearViewerAppCaches } from '@/lib/app-cache';
import { emptyMovingBoard, movingBoardFromSeed } from '@/lib/discover-moving-board';
import {
  clearDiscoverMovingSession,
  readDiscoverMovingSession,
  writeDiscoverMovingSession,
} from '@/lib/discover-moving-session';

describe('discover-moving-session', () => {
  afterEach(() => {
    clearDiscoverMovingSession();
  });

  it('restores board, locked Active order, and standing ids for the viewer', () => {
    const board = movingBoardFromSeed({
      profiles: [
        {
          accountId: 'alice.near',
          name: 'Alice',
          avatarUrl: null,
          lastPostTimestamp: 100,
        },
      ],
    });
    writeDiscoverMovingSession('Viewer.Near', {
      board,
      lockedActiveIds: ['alice.near'],
      standingIds: ['bob.near'],
    });

    expect(readDiscoverMovingSession('viewer.near')).toEqual({
      board,
      lockedActiveIds: ['alice.near'],
      standingIds: ['bob.near'],
    });
  });

  it('clears on viewer account switch via viewer-scoped createAppCache', () => {
    writeDiscoverMovingSession('alice.near', {
      board: emptyMovingBoard(),
      lockedActiveIds: ['bob.near'],
      standingIds: ['bob.near'],
    });
    clearViewerAppCaches();
    expect(readDiscoverMovingSession('alice.near')).toBeUndefined();
  });
});
