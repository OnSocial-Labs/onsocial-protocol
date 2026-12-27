'use client';

import { createContext, useContext, type ReactNode } from 'react';

export type ProfilePinMenuValue = {
  pageAccountId: string;
  pinnedPostId: string | null;
  pendingPostId: string | null;
  pendingKind: 'pin' | 'unpin' | null;
  pinPost: (postId: string) => void;
  unpinPost: () => void;
};

const ProfilePinMenuContext = createContext<ProfilePinMenuValue | null>(null);

/** Present only on the profile drawer Posts tab. */
export function ProfilePinMenuProvider({
  value,
  children,
}: {
  value: ProfilePinMenuValue;
  children: ReactNode;
}) {
  return (
    <ProfilePinMenuContext.Provider value={value}>
      {children}
    </ProfilePinMenuContext.Provider>
  );
}

export function useOptionalProfilePinMenu(): ProfilePinMenuValue | null {
  return useContext(ProfilePinMenuContext);
}
