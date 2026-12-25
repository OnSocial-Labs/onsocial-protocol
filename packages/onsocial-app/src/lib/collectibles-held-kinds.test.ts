import { describe, expect, it } from 'vitest';
import {
  COLLECTIBLES_HELD_KINDS_COOKIE,
  collectiblesVaultAccountFromPathname,
  cookieValueFromCookieSource,
  parseCollectiblesHeldKindsCookie,
  collectiblesVaultKnownEmpty,
  collectiblesVaultShowJump,
  parseCollectiblesCreatorCountCookie,
  collectiblesHeldChromeFromItems,
  resolveCollectiblesHeldKinds,
  serializeCollectiblesHeldKinds,
} from '@/lib/collectibles-held-kinds';

describe('collectibles held-kinds cookie', () => {
  it('round-trips an owner vault and ignores another account', () => {
    const raw = serializeCollectiblesHeldKinds('Alice.near', [
      'all',
      'writing',
      'audio',
      'ticket',
    ]);
    expect(parseCollectiblesHeldKindsCookie(raw, 'alice.near')).toEqual([
      'all',
      'writing',
      'audio',
      'ticket',
    ]);
    expect(
      parseCollectiblesHeldKindsCookie(encodeURIComponent(raw), 'alice.near')
    ).toEqual(['all', 'writing', 'audio', 'ticket']);
    expect(parseCollectiblesHeldKindsCookie(raw, 'bob.near')).toBeNull();
    expect(parseCollectiblesHeldKindsCookie('', 'alice.near')).toBeNull();
    const withCount = serializeCollectiblesHeldKinds(
      'Alice.near',
      ['all', 'writing', 'audio', 'ticket'],
      7
    );
    expect(parseCollectiblesHeldKindsCookie(withCount, 'alice.near')).toEqual([
      'all',
      'writing',
      'audio',
      'ticket',
    ]);
    expect(parseCollectiblesCreatorCountCookie(withCount, 'alice.near')).toBe(
      7
    );
    expect(parseCollectiblesCreatorCountCookie(raw, 'alice.near')).toBeNull();
    expect(
      collectiblesVaultShowJump({
        items: [],
        seedCreatorCount: 7,
        accountId: 'alice.near',
        minCreators: 6,
      })
    ).toBe(true);
    expect(
      collectiblesVaultShowJump({
        items: [{ creatorId: 'alice.near' }],
        seedCreatorCount: 7,
        accountId: 'alice.near',
        minCreators: 6,
      })
    ).toBe(true);
    expect(
      collectiblesVaultShowJump({
        items: [{ creatorId: 'alice.near' }],
        seedCreatorCount: 1,
        accountId: 'alice.near',
        minCreators: 6,
      })
    ).toBe(false);
  });

  it('reads the held-kinds cookie from a document.cookie string', () => {
    const raw = serializeCollectiblesHeldKinds('alice.near', [
      'all',
      'writing',
      'audio',
    ]);
    const source = `other=1; ${COLLECTIBLES_HELD_KINDS_COOKIE}=${encodeURIComponent(raw)}`;
    expect(
      parseCollectiblesHeldKindsCookie(
        cookieValueFromCookieSource(source, COLLECTIBLES_HELD_KINDS_COOKIE),
        'alice.near'
      )
    ).toEqual(['all', 'writing', 'audio']);
  });

  it('uses remembered kinds until inventory arrives', () => {
    const remembered = parseCollectiblesHeldKindsCookie(
      serializeCollectiblesHeldKinds('alice.near', ['all', 'writing', 'audio']),
      'alice.near'
    );
    expect(
      resolveCollectiblesHeldKinds({
        items: [],
        selected: 'audio',
        accountId: 'alice.near',
        seedHeldKinds: remembered,
      })
    ).toEqual(['all', 'writing', 'audio']);
    expect(
      resolveCollectiblesHeldKinds({
        items: [{ mediumKind: 'ticket' }],
        selected: 'audio',
        accountId: 'alice.near',
        seedHeldKinds: remembered,
      })
    ).toEqual(['all', 'writing', 'audio', 'ticket']);
    expect(
      resolveCollectiblesHeldKinds({
        items: [{ tokenId: 's:royalty-scarce' }],
        selected: 'all',
        accountId: 'alice.near',
        seedHeldKinds: remembered,
      })
    ).toEqual(['all', 'thought', 'writing', 'audio']);
  });

  it('treats a remembered empty vault as known empty', () => {
    const empty = parseCollectiblesHeldKindsCookie(
      serializeCollectiblesHeldKinds('alice.near', ['all']),
      'alice.near'
    );
    expect(
      collectiblesVaultKnownEmpty({
        items: [],
        seedHeldKinds: empty,
        accountId: 'alice.near',
      })
    ).toBe(true);
    expect(
      collectiblesVaultKnownEmpty({
        items: [],
        seedHeldKinds: null,
        accountId: 'alice.near',
      })
    ).toBe(false);
  });

  it('keeps another vault after a later visit', () => {
    const alice = serializeCollectiblesHeldKinds(
      'alice.near',
      ['all', 'writing', 'audio'],
      7
    );
    const bob = serializeCollectiblesHeldKinds('bob.near', ['all'], 0);
    const raw = `v2~${alice}~${bob}`;
    expect(parseCollectiblesHeldKindsCookie(raw, 'alice.near')).toEqual([
      'all',
      'writing',
      'audio',
    ]);
    expect(parseCollectiblesCreatorCountCookie(raw, 'alice.near')).toBe(7);
    expect(parseCollectiblesHeldKindsCookie(raw, 'bob.near')).toEqual(['all']);
    expect(parseCollectiblesHeldKindsCookie(raw, 'carol.near')).toBeNull();
    expect(
      collectiblesVaultKnownEmpty({
        items: [],
        seedHeldKinds: parseCollectiblesHeldKindsCookie(raw, 'bob.near'),
        accountId: 'bob.near',
      })
    ).toBe(true);
  });

  it('reads held chrome from a seed page', () => {
    expect(
      collectiblesHeldChromeFromItems([
        { mediumKind: 'audio', creatorId: 'alice.near' },
        { tokenId: 's:thought', creatorId: 'bob.near' },
      ])
    ).toEqual({
      heldKinds: ['all', 'thought', 'audio'],
      creatorCount: 2,
    });
    expect(collectiblesHeldChromeFromItems([])).toEqual({
      heldKinds: ['all'],
      creatorCount: 0,
    });
  });

  it('parses the portfolio vault path and ignores play / OS', () => {
    expect(
      collectiblesVaultAccountFromPathname('/@Alice.near/collectibles')
    ).toBe('alice.near');
    expect(
      collectiblesVaultAccountFromPathname(
        '/@greenghost.onsocial.testnet/collectibles/'
      )
    ).toBe('greenghost.onsocial.testnet');
    expect(collectiblesVaultAccountFromPathname('/collectibles')).toBeNull();
    expect(
      collectiblesVaultAccountFromPathname('/@alice.near/collectibles/play')
    ).toBeNull();
  });
});
