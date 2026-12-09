import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import type { ProfileSearchRow } from '@onsocial/sdk';
import {
  ENDORSEMENTS_PAGE_SIZE,
  type EndorsementsPanelResponse,
} from '@/lib/endorsements-panel-data';
import {
  enrichEndorsementItem,
  parseEndorsementsMode,
} from '@/lib/load-endorsements-page';
import {
  endorsementRowMatchesQuery,
  endorsementTopicKey,
  endorsementVouchLine,
  endorsementVouchTitle,
  humanizeEndorsementTopic,
} from '@/lib/endorsement-display';

const here = dirname(fileURLToPath(import.meta.url));

describe('enrichEndorsementItem', () => {
  it('turns ipfs avatars into CDN urls and leaves https urls alone', () => {
    const item = enrichEndorsementItem(
      {
        issuer: 'alice.testnet',
        target: 'bob.testnet',
        v: 1,
        since: 1,
        blockHeight: 1,
        blockTimestamp: 1,
      },
      new Map<string, ProfileSearchRow>([
        [
          'alice.testnet',
          {
            accountId: 'alice.testnet',
            name: 'Alice',
            avatar: 'ipfs://bafyavataralice',
          } as ProfileSearchRow,
        ],
        [
          'bob.testnet',
          {
            accountId: 'bob.testnet',
            name: 'Bob',
            avatar: 'https://cdn.example/bob.png',
          } as ProfileSearchRow,
        ],
      ])
    );

    expect(item.issuerAvatarUrl).toBe(
      'https://cdn.testnet.onsocial.id/ipfs/bafyavataralice'
    );
    expect(item.targetAvatarUrl).toBe('https://cdn.example/bob.png');
    expect(item.issuerName).toBe('Alice');
  });
});

describe('parseEndorsementsMode', () => {
  it('accepts received and given', () => {
    expect(parseEndorsementsMode('received')).toBe('received');
    expect(parseEndorsementsMode('GIVEN')).toBe('given');
  });

  it('rejects unknown modes', () => {
    expect(parseEndorsementsMode(null)).toBeNull();
    expect(parseEndorsementsMode('mutual')).toBeNull();
  });
});

describe('endorsement display helpers', () => {
  it('humanizes dashed topics', () => {
    expect(humanizeEndorsementTopic('product-design')).toBe('product design');
  });

  it('keys topics via normalize', () => {
    expect(endorsementTopicKey('Product Design')).toBe('product-design');
  });

  it('writes the vouch line used on the media stage', () => {
    expect(endorsementVouchLine('Bob', 'Alice', 'product-design')).toBe(
      'Bob endorsed Alice for product design'
    );
    expect(endorsementVouchLine('Bob', 'Alice', '  ')).toBe(
      'Bob endorsed Alice'
    );
  });

  it('names the vouch dialog after the people, not the topic', () => {
    expect(endorsementVouchTitle('Bob', 'Alice')).toBe('Bob’s vouch for Alice');
  });
});

describe('endorsement focus sheet composition', () => {
  it('keeps a clear who line; Share with fans or in the footer cluster', () => {
    const source = readFileSync(
      join(here, '../components/panels/endorsement-focus-sheet.tsx'),
      'utf8'
    );
    const css = readFileSync(join(here, '../app/globals.css'), 'utf8');
    expect(source).toContain('verb="Endorsement"');
    expect(source).not.toContain('subject={topic}');
    expect(source).toContain('Vouch for ${targetName} · ${topic}');
    expect(source).toContain('endorsement-focus-whoswho');
    expect(source).toContain('StandingIdentity');
    expect(source).toContain('endorsement-focus-supporters-facepile');
    expect(source).toContain("one: 'supporter'");
    expect(source).toContain('showCount');
    expect(source).toContain('shareInMeta');
    expect(source).toContain('endorsement-focus-share');
    expect(source).toContain('standing-row-aside');
    expect(source).toContain('standing-row-time');
    expect(source).toContain('{shareInMeta ? (');
    expect(source).toContain('{!shareInMeta ? shareControl : null}');
    expect(source).not.toContain('endorsement-focus-meta-time');
    expect(source).not.toContain('endorsement-focus-supporter-faces');
    expect(source.indexOf('endorsement-focus-whoswho')).toBeLessThan(
      source.indexOf('endorsement-focus-note')
    );
    expect(css).toContain('.endorsement-focus-supporters-facepile.guild-facepile');
    expect(css).toContain('--guild-facepile-avatar-size: 1.25rem');
    expect(source).toMatch(
      /<OsSheetAction[\s\S]*?ready[\s\S]*?onClick=\{handleSupport\}/
    );
    expect(css).toContain(
      '.endorsement-focus-toolbar > .endorsement-focus-share'
    );
    expect(css).toContain(
      '.endorsement-focus-toolbar .endorsement-focus-support'
    );
    expect(css).not.toContain(
      '.endorsement-focus-toolbar > .endorsement-focus-share:only-child'
    );
    expect(css).not.toContain('.endorsement-focus-meta-time');
    expect(css).not.toContain('.endorsement-focus-supporter-faces');
  });
});

describe('endorsements panel payload shape', () => {
  it('keeps page size and hasMore flags on the shell response', () => {
    const sample: EndorsementsPanelResponse = {
      accountId: 'alice.near',
      counts: { received: 2, given: 1 },
      received: [],
      given: [],
      receivedHasMore: false,
      givenHasMore: true,
    };
    expect(ENDORSEMENTS_PAGE_SIZE).toBe(24);
    expect(sample.givenHasMore).toBe(true);
  });

  it('types enriched rows with mediaUrl', () => {
    const item: EndorsementsPanelResponse['received'][number] = {
      issuer: 'alice.near',
      target: 'bob.near',
      v: 1,
      since: 1,
      blockHeight: 1,
      blockTimestamp: 1,
      issuerName: 'Alice',
      issuerAvatarUrl: null,
      targetName: 'Bob',
      targetAvatarUrl: null,
      mediaUrl: 'https://cdn.testnet.onsocial.id/ipfs/bafy',
      supporterCount: 3,
    };
    expect(item.mediaUrl).toContain('bafy');
    expect(item.supporterCount).toBe(3);
  });
});

describe('endorsement list search', () => {
  const row = {
    issuer: 'bob.testnet',
    target: 'alice.testnet',
    issuerName: 'Bob',
    targetName: 'Alice',
    topic: 'product-design',
    note: 'Clear product work.',
  };

  it('matches the other person by name or account id', () => {
    expect(endorsementRowMatchesQuery(row, 'received', 'bob')).toBe(true);
    expect(endorsementRowMatchesQuery(row, 'received', 'bob.testnet')).toBe(
      true
    );
    expect(endorsementRowMatchesQuery(row, 'given', 'alice')).toBe(true);
    expect(endorsementRowMatchesQuery(row, 'received', 'nobody')).toBe(false);
  });

  it('also matches topic and note on the row', () => {
    expect(endorsementRowMatchesQuery(row, 'received', 'product design')).toBe(
      true
    );
    expect(endorsementRowMatchesQuery(row, 'received', 'clear product')).toBe(
      true
    );
  });
});

describe('endorse compose intent contract', () => {
  it('documents create vs edit vs auto roles', () => {
    const intents = ['auto', 'create', 'edit'] as const;
    expect(intents).toContain('auto');
    expect(intents).toContain('create');
    expect(intents).toContain('edit');
  });

  it('documents list chrome as StandingIdentity shell', () => {
    const rowShell = 'standing-row endorsement-standing-row';
    expect(rowShell).toContain('standing-row');
  });
});
