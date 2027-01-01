import { cache } from 'react';
import type {
  MaterialisedProfile,
  ProfileAboutAlign,
  ProfileKind,
  ResolvedProfileMedia,
} from '@onsocial/sdk';
import { createServerOnSocialClient } from '@/lib/create-server-onsocial-client';
import {
  buildProfileShellFromMaterialised,
  loadPortfolioFaceBatch,
} from '@/lib/load-portfolio-face-batch';
import type { ProfileAboutPhoto } from '@/lib/profile-about-photos';

/** Indexed profile shell for SSR — mirrors Portal's `loadPortalProfileShell`. */
export interface AppProfileShell {
  accountId: string;
  name: string | null;
  /** Coarse “based in” label (city / region). Not GPS. */
  location: string | null;
  /** User-curated org line. */
  industry: string | null;
  /** Optional face kind. Omit / person is an individual. */
  kind: ProfileKind | null;
  /** Page / face bio (`profile/bio`), soft-migrated from legacy joins. */
  bio: string | null;
  /** About continuation (`profile/about`). */
  about: string | null;
  /** Quiet About lead above the print (`profile/lead`). */
  lead: string | null;
  /** More for About essay alignment (`profile/aboutAlign`). */
  aboutAlign: ProfileAboutAlign;
  avatarUrl: string | null;
  bannerUrl: string | null;
  avatarMedia: ResolvedProfileMedia | null;
  bannerMedia: ResolvedProfileMedia | null;
  links: MaterialisedProfile['links'];
  /** Curated identity topics (`profile/tags`). Independent of bio `#`. */
  tags: string[];
  /** About gallery (`profile/photos`) — resolved URLs, max 3. */
  photos: ProfileAboutPhoto[];
  hashtags: string[];
  tickers: string[];
  mentions: string[];
  /** Personal root post pinned to the profile Posts tab (`profile/pinnedPost`). */
  pinnedPost: string | null;
}

export const loadProfileShell = cache(
  async (accountId: string): Promise<AppProfileShell | null> => {
    try {
      const batch = await loadPortfolioFaceBatch(accountId);
      if (batch) {
        return batch.shell;
      }
      const os = createServerOnSocialClient();
      const profile = await os.profiles.get(accountId);
      if (!profile) {
        return null;
      }
      return buildProfileShellFromMaterialised(os, accountId, profile);
    } catch {
      return null;
    }
  }
);
