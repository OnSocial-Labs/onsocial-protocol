import { describe, expect, it } from 'vitest';
import {
  buildDaoBrandingMetadata,
  composeDaoBranding,
  daoEntityKindLabel,
  decodeDaoConfigMetadata,
  encodeDaoConfigMetadata,
  parseDaoBrandingMetadata,
  resolveDaoEntityKind,
  resolveDaoEditBaseline,
} from '@/features/protocol/dao-branding';
import { daoPath } from '@/lib/app-routes';
import { partitionDaoPurposeFaceAbout } from '@/lib/profile-bio-face';

describe('dao branding', () => {
  it('parses and rebuilds onsocial metadata without wiping siblings', () => {
    const metadata = buildDaoBrandingMetadata(
      JSON.stringify({ note: 'keep', onsocial: { v: 1, name: 'Old' } }),
      {
        name: 'OnSocial Community',
        description: 'Builders',
        avatar: 'ipfs://avatar',
        banner: 'ipfs://banner',
      }
    );
    const parsed = JSON.parse(decodeDaoConfigMetadata(metadata)) as {
      note: string;
      onsocial: Record<string, unknown>;
    };
    expect(parsed.note).toBe('keep');
    expect(parseDaoBrandingMetadata(metadata)).toEqual({
      v: 1,
      name: 'OnSocial Community',
      description: 'Builders',
      avatar: 'ipfs://avatar',
      banner: 'ipfs://banner',
      links: null,
    });
  });

  it('round-trips links in metadata', () => {
    const metadata = buildDaoBrandingMetadata('', {
      name: 'Linked DAO',
      links: { website: 'https://example.com', x: 'dao' },
    });
    expect(parseDaoBrandingMetadata(metadata)?.links).toEqual({
      website: 'https://example.com',
      x: 'dao',
    });
  });

  it('encodes Sputnik metadata as Base64VecU8 and accepts wire on read', () => {
    const plain = JSON.stringify({
      onsocial: { v: 1, name: 'Wire DAO', avatar: 'ipfs://crest' },
    });
    const wire = encodeDaoConfigMetadata(plain);
    expect(wire).not.toContain('{');
    expect(encodeDaoConfigMetadata(wire)).toBe(wire);
    expect(decodeDaoConfigMetadata(wire)).toBe(plain);
    expect(parseDaoBrandingMetadata(wire)).toEqual({
      v: 1,
      name: 'Wire DAO',
      description: null,
      avatar: 'ipfs://crest',
      banner: null,
      links: null,
    });
    expect(parseDaoBrandingMetadata(plain)?.name).toBe('Wire DAO');
  });

  it('merges into existing base64 wire metadata without wiping siblings', () => {
    const existing = encodeDaoConfigMetadata(
      JSON.stringify({
        flagLogo: 'ipfs://astro',
        onsocial: { v: 1, name: 'Old' },
      })
    );
    const next = buildDaoBrandingMetadata(existing, { name: 'New' });
    const root = JSON.parse(decodeDaoConfigMetadata(next)) as {
      flagLogo: string;
      onsocial: { name: string };
    };
    expect(root.flagLogo).toBe('ipfs://astro');
    expect(root.onsocial.name).toBe('New');
  });

  it('composes branding preferring profile media when present', () => {
    const branding = composeDaoBranding({
      daoAccountId: 'demo.sputnik-dao.near',
      profile: {
        accountId: 'demo.sputnik-dao.near',
        name: 'Profile Name',
        location: null,
        industry: null,
        kind: null,
        bio: 'Profile bio',
        about: null,
        lead: null,
        aboutAlign: 'left',
        avatarUrl: 'https://cdn.example/a.png',
        bannerUrl: 'https://cdn.example/b.png',
        avatarMedia: { kind: 'image', url: 'https://cdn.example/a.png' },
        bannerMedia: { kind: 'image', url: 'https://cdn.example/b.png' },
        links: {},
        tags: [],
        photos: [],
        hashtags: [],
        tickers: [],
        mentions: [],
        pinnedPost: null,
      },
      config: {
        name: 'Config Name',
        purpose: 'Config purpose',
        metadata: JSON.stringify({
          onsocial: {
            v: 1,
            name: 'Meta Name',
            description: 'Meta bio',
            avatar: 'ipfs://meta-a',
          },
        }),
      },
    });
    expect(branding.source).toBe('profile');
    expect(branding.name).toBe('Profile Name');
    expect(branding.avatarUrl).toBe('https://cdn.example/a.png');
    expect(branding.avatar).toBe('ipfs://meta-a');
    expect(branding.kind).toBe('community');
  });

  it('paints hero media from Sputnik metadata before a profile is published', () => {
    const metadata = buildDaoBrandingMetadata('', {
      name: 'New DAO',
      avatar: 'ipfs://bafyavatar',
      banner: 'ipfs://bafybanner',
    });
    const branding = composeDaoBranding({
      daoAccountId: 'new.sputnikv2.testnet',
      profile: null,
      config: { name: 'New DAO', purpose: 'Purpose', metadata },
    });
    expect(branding.source).toBe('metadata');
    expect(branding.bannerMedia).toEqual({
      kind: 'image',
      url: expect.stringContaining('bafybanner'),
    });
    expect(branding.avatarMedia).toEqual({
      kind: 'image',
      url: expect.stringContaining('bafyavatar'),
    });
  });

  it('keeps the metadata banner when the profile only has an avatar', () => {
    const metadata = buildDaoBrandingMetadata('', {
      banner: 'ipfs://bafybanner',
    });
    const branding = composeDaoBranding({
      daoAccountId: 'new.sputnikv2.testnet',
      profile: {
        accountId: 'new.sputnikv2.testnet',
        name: 'New DAO',
        location: null,
        industry: null,
        kind: null,
        bio: null,
        about: null,
        lead: null,
        aboutAlign: 'left',
        avatarUrl: 'https://cdn.example/a.png',
        bannerUrl: null,
        avatarMedia: { kind: 'image', url: 'https://cdn.example/a.png' },
        bannerMedia: null,
        links: {},
        tags: [],
        photos: [],
        hashtags: [],
        tickers: [],
        mentions: [],
        pinnedPost: null,
      },
      config: { name: 'New DAO', purpose: '', metadata },
    });
    expect(branding.avatarMedia?.url).toBe('https://cdn.example/a.png');
    expect(branding.bannerMedia).toEqual({
      kind: 'image',
      url: expect.stringContaining('bafybanner'),
    });
  });

  it('falls back to sputnik config and labels kinds', () => {
    const branding = composeDaoBranding({
      daoAccountId: 'orphan.sputnik-dao.near',
      profile: null,
      config: {
        name: 'Orphan DAO',
        purpose: 'Purpose line',
        metadata: '',
      },
    });
    expect(branding.source).toBe('config');
    expect(branding.name).toBe('Orphan DAO');
    expect(branding.description).toBe('Purpose line');
    expect(branding.about).toBeNull();
    expect(daoEntityKindLabel(branding.kind)).toBe('Community DAO');
  });

  it('clips a long unpublished purpose on the face and leaves About empty', () => {
    const long =
      'We’re a community DAO that stewards shared infrastructure, funds public goods, and keeps the square crest honest for every builder who shows up to ship with us across seasons.';
    expect(long.length).toBeGreaterThan(160);
    const branding = composeDaoBranding({
      daoAccountId: 'long.sputnik-dao.near',
      profile: null,
      config: {
        name: 'Long DAO',
        purpose: long,
        metadata: JSON.stringify({
          onsocial: { v: 1, name: 'Long DAO', description: long },
        }),
      },
    });
    expect(branding.description).toBeTruthy();
    expect((branding.description ?? '').length).toBeLessThanOrEqual(160);
    const split = partitionDaoPurposeFaceAbout(long);
    expect(branding.description).toBe(split.face);
    expect(branding.about).toBeNull();
    expect(branding.purpose).toBe(long);
    expect(branding.photos).toEqual([]);
  });

  it('falls back to sputnik purpose when profile bio is blank whitespace', () => {
    const branding = composeDaoBranding({
      daoAccountId: 'demo.sputnik-dao.near',
      profile: {
        accountId: 'demo.sputnik-dao.near',
        name: null,
        location: null,
        industry: null,
        kind: null,
        bio: '   ',
        about: null,
        lead: null,
        aboutAlign: 'left',
        avatarUrl: 'https://cdn.example/a.png',
        bannerUrl: null,
        avatarMedia: { kind: 'image', url: 'https://cdn.example/a.png' },
        bannerMedia: null,
        links: {},
        tags: [],
        photos: [],
        hashtags: [],
        tickers: [],
        mentions: [],
        pinnedPost: null,
      },
      config: {
        name: 'Config Name',
        purpose: 'Purpose line',
        metadata: '',
      },
    });
    expect(branding.description).toBe('Purpose line');
  });

  it('seeds config Edit from metadata/purpose, not OnSocial profile bio', () => {
    const metadata = buildDaoBrandingMetadata('', {
      name: 'Config Face',
      description: 'Config purpose only',
    });
    const branding = composeDaoBranding({
      daoAccountId: 'demo.sputnik-dao.near',
      profile: {
        accountId: 'demo.sputnik-dao.near',
        name: 'Profile Name',
        location: null,
        industry: null,
        kind: null,
        bio: 'OnSocial exists to give every user full ownership',
        about: null,
        lead: null,
        aboutAlign: 'left',
        avatarUrl: 'https://cdn.example/a.png',
        bannerUrl: null,
        avatarMedia: { kind: 'image', url: 'https://cdn.example/a.png' },
        bannerMedia: null,
        links: {},
        tags: [],
        photos: [],
        hashtags: [],
        tickers: [],
        mentions: [],
        pinnedPost: null,
      },
      config: {
        name: 'Sputnik Name',
        purpose: 'Sputnik purpose',
        metadata,
      },
    });
    expect(branding.description).toContain('OnSocial exists');
    expect(branding.about).toBeNull();
    expect(
      resolveDaoEditBaseline({
        mode: 'config',
        branding,
        configName: 'Sputnik Name',
        configPurpose: 'Sputnik purpose',
        configMetadata: metadata,
      }).purpose
    ).toBe('Config purpose only');
    const social = resolveDaoEditBaseline({
      mode: 'social',
      branding,
      configName: 'Sputnik Name',
      configPurpose: 'Sputnik purpose',
      configMetadata: metadata,
    });
    expect(social.face).toContain('OnSocial exists');
    expect(social.about).toBe('');
    expect(social.purpose).toBe('Config purpose only');
  });

  it('seeds social Face from purpose and keeps About empty when unpublished', () => {
    const long =
      'We’re a community DAO that stewards shared infrastructure, funds public goods, and keeps the square crest honest for every builder who shows up to ship with us across seasons.';
    const branding = composeDaoBranding({
      daoAccountId: 'long.sputnik-dao.near',
      profile: null,
      config: {
        name: 'Long DAO',
        purpose: long,
        metadata: '',
      },
    });
    const split = partitionDaoPurposeFaceAbout(long);
    const social = resolveDaoEditBaseline({
      mode: 'social',
      branding,
      configName: 'Long DAO',
      configPurpose: long,
      configMetadata: '',
    });
    const config = resolveDaoEditBaseline({
      mode: 'config',
      branding,
      configName: 'Long DAO',
      configPurpose: long,
      configMetadata: '',
    });
    expect(config.purpose).toBe(long);
    expect(config.face).toBe(split.face);
    expect(config.about).toBe('');
    expect(social.face).toBe(split.face);
    expect(social.about).toBe('');
    expect(social.purpose).toBe(long);
    expect(social.photos).toEqual([]);
  });

  it('hides a leftover purpose dump so About stays a page', () => {
    const purpose = [
      'OnSocial exists to give every user full ownership of their digital identity and connections.',
      'Your profile and social graph belong to you, not to any platform.',
      'You can take everything with you, anywhere, at any time.',
      'No one can delete or censor your connections.',
      'Standing in solidarity is voluntary and meaningful — never forced or algorithmic.',
      'This protocol is scarce by design. Attention, connection, and identity are treated as precious, not infinite.',
      'The DAO exists only to protect these principles and keep the infrastructure running. Nothing more.',
    ].join('\n');
    const peeledFace = purpose.split('\n').slice(0, 4).join('\n');
    const peeledAbout = purpose.split('\n').slice(4).join('\n');
    const split = partitionDaoPurposeFaceAbout(purpose);
    const branding = composeDaoBranding({
      daoAccountId: 'governance.onsocial.testnet',
      profile: {
        accountId: 'governance.onsocial.testnet',
        name: 'OnSocial Governance',
        location: null,
        industry: null,
        kind: 'dao',
        bio: peeledFace,
        about: peeledAbout,
        lead: null,
        aboutAlign: 'left',
        avatarUrl: 'https://cdn.example/a.png',
        bannerUrl: null,
        avatarMedia: { kind: 'image', url: 'https://cdn.example/a.png' },
        bannerMedia: null,
        links: {},
        tags: [],
        photos: [],
        hashtags: [],
        tickers: [],
        mentions: [],
        pinnedPost: null,
      },
      config: {
        name: 'OnSocial Governance',
        purpose,
        metadata: JSON.stringify({
          onsocial: { v: 1, name: 'OnSocial Governance', description: purpose },
        }),
      },
    });
    expect(branding.description).toBe(split.face);
    expect(branding.about).toBeNull();
    expect(branding.purpose).toBe(purpose);
  });

  it('builds dao portfolio paths', () => {
    expect(daoPath('Demo.Sputnik-Dao.Near')).toBe('/@demo.sputnik-dao.near');
    expect(resolveDaoEntityKind('orphan.sputnik-dao.near')).toBe('community');
  });
});
