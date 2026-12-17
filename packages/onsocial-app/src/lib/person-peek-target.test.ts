import { describe, expect, it } from 'vitest';
import {
  personPeekTargetFromAuthorProfile,
  personPeekTargetFromListAccount,
} from '@/lib/person-peek-target';

describe('personPeekTarget', () => {
  it('maps list accounts with kind and bio', () => {
    expect(
      personPeekTargetFromListAccount({
        accountId: 'org.testnet',
        name: 'Org',
        avatarUrl: 'https://cdn/a.png',
        bio: 'We build',
        kind: 'org',
        isDao: false,
        industry: 'Climate',
      })
    ).toEqual({
      accountId: 'org.testnet',
      name: 'Org',
      avatarUrl: 'https://cdn/a.png',
      bio: 'We build',
      kind: 'org',
      isDao: false,
      industry: 'Climate',
    });
  });

  it('maps author cache rows', () => {
    expect(
      personPeekTargetFromAuthorProfile({
        accountId: 'alice.testnet',
        displayName: 'Alice',
        avatarUrl: null,
        kind: 'person',
        bio: 'Hello',
        industry: null,
      })
    ).toEqual({
      accountId: 'alice.testnet',
      name: 'Alice',
      avatarUrl: null,
      kind: 'person',
      bio: 'Hello',
      industry: null,
    });
  });
});