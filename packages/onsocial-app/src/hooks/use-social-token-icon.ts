'use client';

import { useEffect, useState } from 'react';
import { createAppCache } from '@/lib/app-cache';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';

/** Local brand mark when chain metadata is slow or unavailable. */
export const SOCIAL_TOKEN_ICON_FALLBACK = '/onsocial_icon.svg';

const SOCIAL_TOKEN_ICON_KEY = 'social';

const socialTokenIconCache = createAppCache<string>({
  name: 'social-token-icon',
  max: 1,
  idleMs: null,
});

/**
 * SOCIAL NEP-148 icon from gateway `ft_metadata` (session-cached & in-flight deduped).
 * Falls back to the app brand mark if metadata has no icon.
 */
export function useSocialTokenIcon(enabled = true): string | null {
  const [icon, setIcon] = useState<string | null>(
    () => socialTokenIconCache.peek(SOCIAL_TOKEN_ICON_KEY) ?? SOCIAL_TOKEN_ICON_FALLBACK
  );

  useEffect(() => {
    if (!enabled) {
      return;
    }

    const cached = socialTokenIconCache.peek(SOCIAL_TOKEN_ICON_KEY);
    if (cached !== undefined) {
      const next = cached || SOCIAL_TOKEN_ICON_FALLBACK;
      queueMicrotask(() => setIcon(next));
      return;
    }

    let cancelled = false;
    void socialTokenIconCache
      .load(
        SOCIAL_TOKEN_ICON_KEY,
        async () => {
          try {
            const os = createReadOnlyOnSocialClient();
            const metadata = await os.token.metadata();
            return metadata.icon?.trim() || SOCIAL_TOKEN_ICON_FALLBACK;
          } catch {
            return SOCIAL_TOKEN_ICON_FALLBACK;
          }
        },
        { finish: true }
      )
      .then((next) => {
        if (!cancelled) setIcon(next || SOCIAL_TOKEN_ICON_FALLBACK);
      });

    return () => {
      cancelled = true;
    };
  }, [enabled]);

  return enabled ? icon : null;
}
