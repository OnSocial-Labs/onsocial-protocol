import { describe, expect, it } from 'vitest';
import {
  commitmentLabel,
  computeLeaderboardRankPresentation,
  filterLeaderboardEarnerRows,
  findViewerEntry,
  formatReputationComponent,
  formatReputationScore,
  isLeaderboardEarnerRanked,
  LEADERBOARD_TRACKS,
  leaderboardPrimaryUnit,
  leaderboardRankLabel,
  leaderboardShareCopy,
  leaderboardTrackSubtitle,
  leaderboardViewerLine,
  pctOfLeader,
  influenceBoardMeta,
  reputationBoardMeta,
  reputationConfidenceLabel,
  reputationTierLabel,
} from './leaderboard.js';

describe('leaderboard helpers', () => {
  it('formats reputation scores', () => {
    expect(formatReputationScore(0)).toBe('0');
    expect(formatReputationScore(12.4)).toBe('12.4');
    expect(formatReputationScore(120)).toBe('120');
    expect(formatReputationScore(12500)).toBe('12.5K');
  });

  it('formats component scores', () => {
    expect(formatReputationComponent(8.2)).toBe('8.2');
    expect(formatReputationComponent(100)).toBe('100');
  });

  it('maps commitment, tier, and confidence labels', () => {
    expect(commitmentLabel(48)).toBe('Citadel');
    expect(commitmentLabel(3)).toBe('Scout');
    expect(reputationTierLabel(1)).toBe('Legend');
    expect(reputationTierLabel(12)).toBe('Active');
    expect(reputationConfidenceLabel(0.2).label).toBe('Limited data');
    expect(reputationConfidenceLabel(0.8).label).toBe('Established');
  });

  it('formats influence meta as lock months', () => {
    expect(influenceBoardMeta({ lockMonths: 0 })).toBe('');
    expect(influenceBoardMeta({ lockMonths: 1 })).toBe('1 mo lock');
    expect(influenceBoardMeta({ lockMonths: 12 })).toBe('12 mo lock');
    expect(influenceBoardMeta({ lockMonths: 48 })).toBe('48 mo lock');
  });

  it('keeps reputation meta on standing only', () => {
    expect(
      reputationBoardMeta({
        standingWith: 12,
        totalPosts: 40,
        activeDays: 30,
        rank: 4,
      })
    ).toBe('12 standing');
    expect(
      reputationBoardMeta({
        standingWith: 0,
        totalPosts: 3,
        activeDays: 10,
        rank: 40,
      })
    ).toBe('');
    expect(
      reputationBoardMeta({
        standingWith: 0,
        totalPosts: 0,
        activeDays: 0,
        rank: 40,
      })
    ).toBe('');
  });

  it('names the metric in the subtitle, not the tab', () => {
    expect(LEADERBOARD_TRACKS.map((t) => t.id)).toEqual([
      'reputation',
      'influence',
      'earners',
    ]);
    expect(leaderboardTrackSubtitle('reputation')).toBe(
      'All-time weighted score'
    );
    expect(leaderboardTrackSubtitle('influence')).toBe('Locked SOCIAL × time');
    expect(leaderboardTrackSubtitle('earners')).toBe('All-time SOCIAL earned');
    expect(leaderboardPrimaryUnit('influence')).toBe('Boost');
    expect(leaderboardPrimaryUnit('earners')).toBe('SOCIAL');
    expect(leaderboardPrimaryUnit('reputation')).toBe('Score');
  });

  it('builds a quiet you-line', () => {
    expect(leaderboardViewerLine({ rank: 47, primary: '12.4' })).toBe(
      "You're #47 · 12.4"
    );
  });

  it('builds share copy for leaderboard tracks', () => {
    expect(leaderboardShareCopy('reputation').text).toMatch(
      /reputation rankings/i
    );
  });

  it('computes percent of leader', () => {
    expect(pctOfLeader(50, 100)).toBe(50);
    expect(pctOfLeader(0, 100)).toBe(0);
    expect(pctOfLeader(10, 0)).toBe(0);
  });

  it('matches float percent for one third', () => {
    const mainPct = (value: string | number, leader: string | number) => {
      const n = Number.parseFloat(String(value));
      const top = Number.parseFloat(String(leader));
      if (!Number.isFinite(n) || !Number.isFinite(top) || top <= 0) return 0;
      return Math.max(0, Math.min(100, (n / top) * 100));
    };
    expect(pctOfLeader(1, 3)).toBe(mainPct(1, 3));
    expect(pctOfLeader('1', '3')).toBe(mainPct('1', '3'));
  });

  it('matches float percent for 2.95 of 4.8712', () => {
    const n = Number.parseFloat('2.95');
    const top = Number.parseFloat('4.8712');
    const mainPct = Math.max(0, Math.min(100, (n / top) * 100));
    expect(pctOfLeader(2.95, 4.8712)).toBe(mainPct);
  });

  it('matches float percent for string 2.95 of 4.8712', () => {
    const n = Number.parseFloat('2.95');
    const top = Number.parseFloat('4.8712');
    const mainPct = Math.max(0, Math.min(100, (n / top) * 100));
    expect(pctOfLeader('2.95', '4.8712')).toBe(mainPct);
  });

  it('keeps a wide whole-number ratio past two decimal places', () => {
    const pct = pctOfLeader('100000000000000000000', '300000000000000000000');
    expect(pct).toBeGreaterThan(33.33);
    expect(pct).toBeCloseTo(100 / 3, 10);
  });

  it('matches float percent for a safe whole-number pair', () => {
    const mainPct = (value: string | number, leader: string | number) => {
      const n = Number.parseFloat(String(value));
      const top = Number.parseFloat(String(leader));
      if (!Number.isFinite(n) || !Number.isFinite(top) || top <= 0) return 0;
      return Math.max(0, Math.min(100, (n / top) * 100));
    };
    expect(pctOfLeader(2, 8)).toBe(mainPct(2, 8));
    expect(pctOfLeader('2', '8')).toBe(mainPct('2', '8'));
  });

  it('ranks a fractional number score the same way a float parse does', () => {
    const amount = Number.parseFloat(String(0.5));
    const mainRanked = (Number.isFinite(amount) ? amount : 0) > 0;
    expect(
      isLeaderboardEarnerRanked({
        totalEarned: 0.5 as unknown as string,
      })
    ).toBe(mainRanked);
  });

  it('ranks a fractional digit string the same way a float parse does', () => {
    const amount = Number.parseFloat('0.5');
    const mainRanked = (Number.isFinite(amount) ? amount : 0) > 0;
    expect(isLeaderboardEarnerRanked({ totalEarned: '0.5' })).toBe(mainRanked);
  });

  it('keeps whole-number earner strings and bigints ranked', () => {
    expect(isLeaderboardEarnerRanked({ totalEarned: '12' })).toBe(true);
    expect(isLeaderboardEarnerRanked({ totalEarned: '0' })).toBe(false);
    expect(
      isLeaderboardEarnerRanked({
        totalEarned: 1n as unknown as string,
      })
    ).toBe(true);
    expect(
      isLeaderboardEarnerRanked({
        totalEarned: 0n as unknown as string,
      })
    ).toBe(false);
  });

  it('finds viewer entry case-insensitively', () => {
    const rows = [
      { accountId: 'Alice.near', rank: 1 },
      { accountId: 'bob.near', rank: 2 },
    ];
    expect(findViewerEntry(rows, 'alice.near')?.index).toBe(0);
    expect(findViewerEntry(rows, 'carol.near')).toBeNull();
  });

  it('labels tied competition ranks and keeps dense order', () => {
    expect(leaderboardRankLabel(7, false)).toBe('7');
    expect(leaderboardRankLabel(12, true)).toBe('T12');
    const rows = [
      { rank: 9 },
      { rank: 9 },
      { rank: 11 },
      { rank: 12 },
      { rank: 12 },
    ];
    const presentation = computeLeaderboardRankPresentation(rows);
    expect(presentation[0]?.rankLabel).toBe('T9');
    expect(presentation[0]?.denseIndex).toBe(1);
    expect(presentation[1]?.rankLabel).toBe('T9');
    expect(presentation[1]?.denseIndex).toBe(2);
    expect(presentation[2]?.rankLabel).toBe('11');
    expect(presentation[3]?.rankLabel).toBe('T12');
    expect(presentation[4]?.denseIndex).toBe(5);
  });

  it('filters zero earners from the earners board', () => {
    const rows = [
      { accountId: 'a', totalEarned: '1.0', rank: 1 },
      { accountId: 'b', totalEarned: '0', rank: 23 },
      { accountId: 'c', totalEarned: '0.00', rank: 23 },
    ];
    expect(isLeaderboardEarnerRanked(rows[0]!)).toBe(true);
    expect(isLeaderboardEarnerRanked(rows[1]!)).toBe(false);
    expect(filterLeaderboardEarnerRows(rows)).toHaveLength(1);
  });
});
