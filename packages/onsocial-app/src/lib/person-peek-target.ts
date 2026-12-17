import type { ProfileKind } from '@onsocial/sdk';
import type { PostAuthorProfile } from '@/hooks/use-post-author-profiles';
import type { ProfileListAccount } from '@/lib/profile-list-account';

export type PersonPeekTarget = {
  accountId: string;
  name?: string | null;
  avatarUrl?: string | null;
  isDao?: boolean;
  kind?: ProfileKind | null;
  bio?: string | null;
  industry?: string | null;
};

export function personPeekTargetFromListAccount(
  account: Pick<
    ProfileListAccount,
    | 'accountId'
    | 'name'
    | 'avatarUrl'
    | 'bio'
    | 'kind'
    | 'isDao'
    | 'industry'
  >
): PersonPeekTarget {
  return {
    accountId: account.accountId,
    name: account.name,
    avatarUrl: account.avatarUrl,
    bio: account.bio ?? null,
    kind: account.kind ?? null,
    isDao: account.isDao,
    industry: account.industry ?? null,
  };
}

export function personPeekTargetFromAuthorProfile(
  profile: PostAuthorProfile
): PersonPeekTarget {
  return {
    accountId: profile.accountId,
    name: profile.displayName,
    avatarUrl: profile.avatarUrl,
    kind: profile.kind ?? null,
    bio: profile.bio ?? null,
    industry: profile.industry ?? null,
  };
}