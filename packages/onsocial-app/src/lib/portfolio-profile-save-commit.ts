import type { ProfileAboutAlign, ProfileKind } from '@onsocial/sdk';
import { hasPageActivationData, type ResolvedPageHero } from '@/lib/page-data';

/** Optimistic portfolio face fields after a successful profile save. */
export interface PortfolioProfileSaveCommitFields {
  name: string;
  location: string;
  industry: string;
  kind: ProfileKind;
  bio: string;
  about: string;
  lead: string;
  aboutAlign: ProfileAboutAlign;
  avatarUrl: string | null;
  bannerUrl: string | null;
  bannerMedia: ResolvedPageHero | null;
  tags: string[];
  photoCount: number;
}

export interface PortfolioProfileSsrShellFields {
  name?: string | null;
  location?: string | null;
  industry?: string | null;
  kind?: ProfileKind | null;
  bio?: string | null;
  about?: string | null;
  lead?: string | null;
  avatarUrl?: string | null;
  bannerUrl?: string | null;
  photoCount?: number;
  tags?: string[] | null;
}

function normText(value: string | null | undefined): string {
  return (value ?? '').trim();
}

function tagsEqual(left: string[] | null | undefined, right: string[]): boolean {
  const a = (left ?? []).map((tag) => tag.trim()).filter(Boolean);
  const b = right.map((tag) => tag.trim()).filter(Boolean);
  if (a.length !== b.length) return false;
  return a.every((tag, index) => tag === b[index]);
}

/** True when SSR shell props caught up to the optimistic commit. */
export function portfolioProfileSaveCommitCaughtUp(
  commit: PortfolioProfileSaveCommitFields,
  shell: PortfolioProfileSsrShellFields
): boolean {
  return (
    normText(shell.name) === normText(commit.name) &&
    normText(shell.location) === normText(commit.location) &&
    normText(shell.industry) === normText(commit.industry) &&
    (shell.kind ?? 'person') === commit.kind &&
    normText(shell.bio) === normText(commit.bio) &&
    normText(shell.about) === normText(commit.about) &&
    normText(shell.lead) === normText(commit.lead) &&
    normText(shell.avatarUrl) === normText(commit.avatarUrl) &&
    normText(shell.bannerUrl) === normText(commit.bannerUrl) &&
    (shell.photoCount ?? 0) === commit.photoCount &&
    tagsEqual(shell.tags, commit.tags)
  );
}

export function portfolioProfileSaveCommitActivates(
  commit: PortfolioProfileSaveCommitFields
): boolean {
  return hasPageActivationData(
    {
      name: commit.name,
      bio: commit.bio,
      avatarUrl: commit.avatarUrl,
      links: null,
      tags: commit.tags,
    },
    {}
  );
}

export function mergePortfolioProfileWithSaveCommit<
  T extends PortfolioProfileSsrShellFields,
>(shell: T, commit: PortfolioProfileSaveCommitFields | null): T {
  if (!commit) {
    return shell;
  }

  return {
    ...shell,
    name: commit.name,
    location: commit.location || null,
    industry: commit.industry || null,
    kind: commit.kind,
    bio: commit.bio.trim() || null,
    about: commit.about.trim() || null,
    lead: commit.lead.trim() || null,
    avatarUrl: commit.avatarUrl,
    bannerUrl: commit.bannerUrl,
    photoCount: commit.photoCount,
    tags: commit.tags,
  };
}