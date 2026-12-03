import { describe, expect, it, vi } from 'vitest';

vi.hoisted(() => {
  process.env.TELEGRAM_BOT_TOKEN ||= 'test-token';
  process.env.NODE_ENV ||= 'test';
});
import {
  deriveProtocolProposalHeadline,
  getProposalKindName,
} from '../../src/services/governance-feed.js';
import { parseDaoProposalViewJson } from '../../src/services/governance-dao-proposal-json.js';

describe('proposal view JSON', () => {
  it('keeps small numeric vote_counts as numbers', () => {
    const parsed = parseDaoProposalViewJson(
      '{"vote_counts":{"council":[3,0,0]}}'
    ) as {
      vote_counts: { council: unknown[] };
    };
    expect(parsed.vote_counts.council).toEqual([3, 0, 0]);
  });

  it('lifts unsafe vote_count integers to decimal strings before parse', () => {
    const digits = '12345678901234567890';
    const parsed = parseDaoProposalViewJson(
      `{"id":1,"description":"${digits}","vote_counts":{"council":[${digits},0,1]}}`
    ) as {
      description: string;
      vote_counts: { council: unknown[] };
    };
    expect(parsed.vote_counts.council[0]).toBe(digits);
    expect(parsed.vote_counts.council[1]).toBe(0);
    expect(parsed.description).toBe(digits);
    const lost = (JSON.parse(`{"n":${digits}}`) as { n: number }).n;
    expect(String(lost)).not.toBe(digits);
  });
});

describe('getProposalKindName', () => {
  it('reads a string unit variant such as Vote', () => {
    expect(getProposalKindName('Vote')).toBe('Vote');
    expect(getProposalKindName({ Vote: null })).toBe('Vote');
    expect(
      deriveProtocolProposalHeadline({ description: '', kind: 'Vote' })
    ).toBe('Signal proposal');
  });
});
