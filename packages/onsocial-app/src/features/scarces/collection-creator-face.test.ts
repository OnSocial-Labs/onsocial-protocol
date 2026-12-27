/** @vitest-environment jsdom */

import { afterEach, describe, expect, it } from 'vitest';
import type { OnSocial } from '@onsocial/sdk';
import {
  clearPostAuthorProfileCache,
  seedPostAuthorProfile,
} from '@/hooks/use-post-author-profiles';
import {
  catalogProfileFace,
  collectionCreatorNameLine,
  commercePartyLines,
  fetchCollectionCreatorFaces,
  resolveCollectionCreatorFace,
} from '@/features/scarces/collection-creator-face';
import {
  clearCollectionCreatorFaceCache,
  readCollectionCreatorFace,
  rememberCollectionCreatorFace,
} from '@/features/scarces/collection-creator-face-cache';

afterEach(() => {
  clearPostAuthorProfileCache();
  clearCollectionCreatorFaceCache();
});

describe('collectionCreatorNameLine', () => {
  it('keeps a chosen name', () => {
    expect(collectionCreatorNameLine('alice.near', ' Night ')).toBe('Night');
  });

  it('fills the name slot from the account local part', () => {
    expect(collectionCreatorNameLine('alice.near')).toBe('Alice');
    expect(collectionCreatorNameLine('alice.near', '  ')).toBe('Alice');
    expect(collectionCreatorNameLine('alice.near', 'alice.near')).toBe('Alice');
    expect(collectionCreatorNameLine('governance.onsocial.testnet')).toBe(
      'Governance'
    );
    expect(collectionCreatorNameLine('green-ghost.near')).toBe('Green Ghost');
  });
});

describe('commercePartyLines', () => {
  it('always speaks name and id when the profile name is unset', () => {
    expect(commercePartyLines('alice.near')).toEqual({
      name: 'Alice',
      handle: 'alice.near',
    });
  });

  it('keeps a chosen name above the full id', () => {
    expect(commercePartyLines('alice.near', 'Night')).toEqual({
      name: 'Night',
      handle: 'alice.near',
    });
  });
});

describe('catalogProfileFace', () => {
  it('keeps a chosen name and a hosted avatar from the catalog join', () => {
    expect(
      catalogProfileFace('alice.near', {
        name: 'Night',
        avatar: 'https://cdn.example/a.png',
      })
    ).toEqual({
      creatorDisplayName: 'Night',
      creatorAvatarUrl: 'https://cdn.example/a.png',
    });
  });

  it('leaves an empty join for the stats batch', () => {
    expect(catalogProfileFace('alice.near', null)).toBeNull();
    expect(
      catalogProfileFace('alice.near', { name: null, avatar: null })
    ).toBeNull();
    expect(
      catalogProfileFace('alice.near', { name: 'alice.near', avatar: null })
    ).toBeNull();
  });
});

describe('resolveCollectionCreatorFace', () => {
  it('does not treat the local-part title as a stored display name', () => {
    expect(
      resolveCollectionCreatorFace('alice.near', {
        profileName: 'alice.near',
      }).displayName
    ).toBeNull();
    expect(
      resolveCollectionCreatorFace('alice.near', {
        profileName: 'Night',
      }).displayName
    ).toBe('Night');
  });
});

describe('collection creator faces and the shared profile entity', () => {
  it('keeps a saved name over a creator face the indexer has not caught up with', async () => {
    seedPostAuthorProfile(
      { accountId: 'me.near', displayName: 'New', avatarUrl: null },
      { notify: true, replace: true }
    );
    const client = {
      profiles: {
        getMany: async () => ({
          'me.near': { name: 'Old' },
        }),
        avatarMedia: () => null,
        avatarUrl: () => null,
      },
      query: {
        profiles: {
          statsForAccounts: async () => [],
        },
      },
    } as unknown as OnSocial;
    const faces = await fetchCollectionCreatorFaces(client, ['me.near']);
    expect(faces.get('me.near')?.displayName).toBe('New');

    rememberCollectionCreatorFace(
      'drop-one',
      {
        displayName: 'Old',
        avatarUrl: null,
      },
      'me.near'
    );
    expect(readCollectionCreatorFace('drop-one')?.displayName).toBe('New');
  });
});
