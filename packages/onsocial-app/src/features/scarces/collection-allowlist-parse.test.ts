import { describe, expect, it } from 'vitest';
import {
  allowlistPasteHint,
  allowlistPastePlaceholder,
  allowlistPasteSkipNotes,
  clampAllowlistAllocation,
  isAllowlistTypeInTokenReady,
  isImplicitNearAccountId,
  isPlausibleNearAccountId,
  looksWrongNetworkAccount,
  parseAllowlistPaste,
  splitAllowlistTypeIn,
} from '@/features/scarces/collection-allowlist-parse';
import { ACTIVE_NEAR_NETWORK } from '@/lib/app-config';

describe('parseAllowlistPaste', () => {
  it('parses space-separated accounts on one line', () => {
    const result = parseAllowlistPaste(
      'elliot.testnet greenghost.testnet pawel.testnet'
    );
    expect(result.entries).toEqual([
      { account_id: 'elliot.testnet', allocation: 1 },
      { account_id: 'greenghost.testnet', allocation: 1 },
      { account_id: 'pawel.testnet', allocation: 1 },
    ]);
    expect(result.invalid).toEqual([]);
  });

  it('parses account + mint cap lines', () => {
    const result = parseAllowlistPaste('alice.testnet 2\nbob.testnet\n');
    expect(result.entries).toEqual([
      { account_id: 'alice.testnet', allocation: 2 },
      { account_id: 'bob.testnet', allocation: 1 },
    ]);
    expect(result.invalid).toEqual([]);
  });

  it('parses mixed caps in a space-separated list', () => {
    const result = parseAllowlistPaste('alice.testnet 2 bob.testnet 3');
    expect(result.entries).toEqual([
      { account_id: 'alice.testnet', allocation: 2 },
      { account_id: 'bob.testnet', allocation: 3 },
    ]);
  });

  it('parses comma-separated accounts on one line', () => {
    const result = parseAllowlistPaste('alice.testnet, bob.testnet 3');
    expect(result.entries).toEqual([
      { account_id: 'alice.testnet', allocation: 1 },
      { account_id: 'bob.testnet', allocation: 3 },
    ]);
  });

  it('keeps allocation 0 for removals', () => {
    expect(parseAllowlistPaste('alice.testnet 0').entries).toEqual([
      { account_id: 'alice.testnet', allocation: 0 },
    ]);
  });

  it('reports invalid tokens', () => {
    const result = parseAllowlistPaste('not-a-wallet!! ok.testnet 1');
    expect(result.entries).toEqual([
      { account_id: 'ok.testnet', allocation: 1 },
    ]);
    expect(result.invalid).toEqual(['not-a-wallet!!']);
  });

  it('dedupes by account id', () => {
    const result = parseAllowlistPaste('alice.testnet 1 alice.testnet 9');
    expect(result.entries).toEqual([
      { account_id: 'alice.testnet', allocation: 1 },
    ]);
  });

  it('clamps pasted caps to drop max per wallet', () => {
    expect(parseAllowlistPaste('alice.testnet 9', 3).entries).toEqual([
      { account_id: 'alice.testnet', allocation: 3 },
    ]);
  });

  it('blocks wrong-network accounts from entries', () => {
    if (ACTIVE_NEAR_NETWORK === 'testnet') {
      const result = parseAllowlistPaste('alice.near 1 bob.testnet 2');
      expect(result.entries).toEqual([
        { account_id: 'bob.testnet', allocation: 2 },
      ]);
      expect(result.wrongNetwork).toEqual(['alice.near']);
    } else {
      const result = parseAllowlistPaste('alice.testnet 1 bob.near 2');
      expect(result.entries).toEqual([
        { account_id: 'bob.near', allocation: 2 },
      ]);
      expect(result.wrongNetwork).toEqual(['alice.testnet']);
    }
  });
});

describe('allowlistPasteSkipNotes', () => {
  const other = ACTIVE_NEAR_NETWORK === 'testnet' ? 'bob.near' : 'bob.testnet';

  it('names the one entry it left out and why', () => {
    expect(
      allowlistPasteSkipNotes({
        invalid: ['not-a-wallet!!', '5'],
        wrongNetwork: [other],
        missing: ['ghost.testnet'],
      })
    ).toEqual([
      `Blocked “${other}” — this app is on ${ACTIVE_NEAR_NETWORK}.`,
      'Skipped “ghost.testnet” — not found on NEAR.',
      'Skipped “not-a-wallet!!” — not a NEAR account.',
      'Skipped “5” — a cap goes after an account.',
    ]);
  });

  it('counts many and shows the first as an example', () => {
    expect(
      allowlistPasteSkipNotes({
        invalid: ['a!', 'b!', '3', '4'],
        wrongNetwork: [],
        missing: ['x.testnet', 'y.testnet'],
      })
    ).toEqual([
      'Skipped 2 accounts not found on NEAR, like “x.testnet”.',
      "Skipped 2 entries that aren't NEAR accounts, like “a!”.",
      'Skipped 2 caps with no account before them.',
    ]);
  });

  it('says nothing when nothing was left out', () => {
    expect(
      allowlistPasteSkipNotes({ invalid: [], wrongNetwork: [], missing: [] })
    ).toEqual([]);
  });
});

describe('isPlausibleNearAccountId', () => {
  it('accepts named and implicit ids', () => {
    expect(isPlausibleNearAccountId('alice.testnet')).toBe(true);
    expect(isPlausibleNearAccountId('a'.repeat(64))).toBe(true);
    expect(isPlausibleNearAccountId('Bad')).toBe(false);
    expect(isPlausibleNearAccountId('x')).toBe(false);
  });
});

describe('isImplicitNearAccountId', () => {
  it('detects 64-char hex', () => {
    expect(isImplicitNearAccountId('g'.repeat(64))).toBe(false);
    expect(isImplicitNearAccountId('ab'.repeat(32))).toBe(true);
  });
});

describe('looksWrongNetworkAccount', () => {
  it('flags cross-network suffixes for the active app network', () => {
    if (ACTIVE_NEAR_NETWORK === 'testnet') {
      expect(looksWrongNetworkAccount('alice.near')).toBe(true);
      expect(looksWrongNetworkAccount('alice.testnet')).toBe(false);
    } else {
      expect(looksWrongNetworkAccount('alice.testnet')).toBe(true);
      expect(looksWrongNetworkAccount('alice.near')).toBe(false);
    }
  });
});

describe('allowlistPastePlaceholder', () => {
  it('uses an action hint, not sample accounts', () => {
    expect(allowlistPastePlaceholder()).toBe('Paste or type accounts…');
  });
});

describe('allowlistPasteHint', () => {
  it('says how to separate accounts and set a cap', () => {
    expect(allowlistPasteHint()).toBe(
      'Separate accounts with spaces. A number after an account sets its cap.'
    );
  });
});

describe('splitAllowlistTypeIn', () => {
  const tld = ACTIVE_NEAR_NETWORK === 'mainnet' ? 'near' : 'testnet';

  it('keeps a single unfinished account in remainder', () => {
    expect(splitAllowlistTypeIn(`alice.${tld}`)).toEqual({
      committed: '',
      remainder: `alice.${tld}`,
    });
  });

  it('commits a complete account after space', () => {
    expect(splitAllowlistTypeIn(`alice.${tld} `)).toEqual({
      committed: `alice.${tld}`,
      remainder: '',
    });
  });

  it('commits the finished account and keeps the next stub', () => {
    expect(splitAllowlistTypeIn(`alice.${tld} bo`)).toEqual({
      committed: `alice.${tld}`,
      remainder: 'bo',
    });
  });

  it('holds an open mint cap until a delimiter follows', () => {
    expect(splitAllowlistTypeIn(`alice.${tld} 2`)).toEqual({
      committed: '',
      remainder: `alice.${tld} 2`,
    });
    expect(splitAllowlistTypeIn(`alice.${tld} 2 `)).toEqual({
      committed: `alice.${tld} 2`,
      remainder: '',
    });
  });

  it('does not commit an incomplete account on space', () => {
    expect(splitAllowlistTypeIn('ali ')).toEqual({
      committed: '',
      remainder: 'ali',
    });
    expect(isAllowlistTypeInTokenReady('ali')).toBe(false);
    expect(isAllowlistTypeInTokenReady(`alice.${tld}`)).toBe(true);
  });
});

describe('clampAllowlistAllocation', () => {
  it('floors and bounds mint caps', () => {
    expect(clampAllowlistAllocation(2.9)).toBe(2);
    expect(clampAllowlistAllocation(-1)).toBe(0);
    expect(clampAllowlistAllocation(99_999)).toBe(10_000);
  });

  it('respects drop max per wallet when set', () => {
    expect(clampAllowlistAllocation(9, 3)).toBe(3);
    expect(clampAllowlistAllocation(0, 3)).toBe(0);
  });
});
