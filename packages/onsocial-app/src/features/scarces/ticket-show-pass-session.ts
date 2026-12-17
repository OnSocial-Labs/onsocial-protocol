import type { Session } from '@onsocial/sdk/advanced';
import { restoreAppSocialSession } from '@/lib/app-social-session';
import {
  getCachedAppSocialSession,
  setCachedAppSocialSession,
} from '@/lib/app-social-session-cache';

/** Restore the viewer's App social session from cache or secure store. */
export async function restoreViewerSocialSession(
  accountId: string
): Promise<Session | null> {
  const viewer = accountId.trim();
  if (!viewer) return null;
  let session = getCachedAppSocialSession(viewer);
  if (!session) {
    session = await restoreAppSocialSession(viewer);
    if (session) setCachedAppSocialSession(viewer, session);
  }
  return session;
}