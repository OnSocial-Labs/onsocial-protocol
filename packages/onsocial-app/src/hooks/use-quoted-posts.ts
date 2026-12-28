'use client';

import { useEffect, useMemo, useState } from 'react';
import type { GroupPostRef, PostRow } from '@onsocial/sdk';
import { createAppCache } from '@/lib/app-cache';
import {
  fetchIndexedGroupPostsByRefs,
  fetchIndexedPostsByRefs,
  indexedGroupPostRefKey,
  indexedPostRefKey,
} from '@/lib/fetch-personal-post';
import { isRepostRefType } from '@/lib/post-relation';

const GROUP_POST_PATH_PATTERN =
  /^([^/]+)\/groups\/([^/]+)\/content\/post\/(.+)$/;
/** Personal post content path: `{account}/post/{postId}`. */
const PERSONAL_POST_PATH_PATTERN = /^([^/]+)\/post\/(.+)$/;

/** Long sessions walk thousands of quoted/parent posts — bound the cache. */
const QUOTED_POST_CACHE_CAP = 200;

/** `null` is a settled miss. */
const quotedPostCache = createAppCache<PostRow | null>({
  name: 'quoted-posts',
  max: QUOTED_POST_CACHE_CAP,
});

/** True once a path has finished a successful resolve (hit or verified miss). */
export function hasQuotedPostCacheEntry(refPath: string): boolean {
  return quotedPostCache.has(refPath);
}

/** Test hook — drop the quote/ancestor cache between specs. */
export function clearQuotedPostCache(): void {
  quotedPostCache.clear();
}

/** After a local delete, quote/ancestor lookups should settle as missing. */
export function rememberQuotedPostMissing(refPath: string): void {
  const path = refPath.trim();
  if (!path) return;
  quotedPostCache.set(path, null);
}

/** Undo a local missing mark when the delete write fails. */
export function forgetQuotedPostLookup(refPath: string): void {
  const path = refPath.trim();
  if (!path) return;
  quotedPostCache.delete(path);
}

/** Parse an indexed group content path into a typed post reference. */
export function parseGroupPostPath(path: string): GroupPostRef | null {
  const match = GROUP_POST_PATH_PATTERN.exec(path);
  if (!match) return null;
  return { author: match[1]!, groupId: match[2]!, postId: match[3]! };
}

/** Parse a personal post content path (`alice.near/post/123`). */
export function parsePersonalPostPath(
  path: string
): { author: string; postId: string } | null {
  if (path.includes('/groups/')) return null;
  const match = PERSONAL_POST_PATH_PATTERN.exec(path);
  if (!match) return null;
  return { author: match[1]!, postId: match[2]! };
}

async function fetchQuotedPost(refPath: string): Promise<PostRow | null> {
  const cached = quotedPostCache.get(refPath);
  if (cached !== undefined) return cached;

  const groupRef = parseGroupPostPath(refPath);
  const personalRef = groupRef ? null : parsePersonalPostPath(refPath);
  if (!groupRef && !personalRef) {
    quotedPostCache.set(refPath, null);
    return null;
  }

  // Same indexed batch helpers as quote insets — one code path, shared cache.
  // A failure stays uncached so a later render can retry. Callers must not
  // treat a thrown lookup as a verified miss.
  return quotedPostCache.load(refPath, () =>
    groupRef
      ? fetchIndexedGroupPostsByRefs([groupRef]).then(
          (map) =>
            map.get(
              indexedGroupPostRefKey(
                groupRef.author,
                groupRef.groupId,
                groupRef.postId
              )
            ) ?? null
        )
      : fetchIndexedPostsByRefs([personalRef!]).then(
          (map) =>
            map.get(
              indexedPostRefKey(personalRef!.author, personalRef!.postId)
            ) ?? null
        )
  );
}

/*
 * Personal + group refs each batch into one postsCurrent query. A failed
 * query leaves those paths unset so the cache does not record a miss.
 */
async function fetchQuotedPostsBatch(
  paths: string[]
): Promise<Record<string, PostRow | null>> {
  const next: Record<string, PostRow | null> = {};
  const personalMisses = new Map<string, { author: string; postId: string }>();
  const groupMisses = new Map<string, GroupPostRef>();
  for (const path of paths) {
    const groupRef = parseGroupPostPath(path);
    if (groupRef) {
      groupMisses.set(path, groupRef);
      continue;
    }
    const personalRef = parsePersonalPostPath(path);
    if (personalRef) personalMisses.set(path, personalRef);
    else next[path] = null;
  }

  const [personalResult, groupResult] = await Promise.all([
    personalMisses.size > 0
      ? fetchIndexedPostsByRefs([...personalMisses.values()]).then(
          (map) => ({ ok: true as const, map }),
          () => ({ ok: false as const, map: new Map<string, PostRow>() })
        )
      : Promise.resolve({
          ok: true as const,
          map: new Map<string, PostRow>(),
        }),
    groupMisses.size > 0
      ? fetchIndexedGroupPostsByRefs([...groupMisses.values()]).then(
          (map) => ({ ok: true as const, map }),
          () => ({ ok: false as const, map: new Map<string, PostRow>() })
        )
      : Promise.resolve({
          ok: true as const,
          map: new Map<string, PostRow>(),
        }),
  ]);

  if (personalResult.ok) {
    for (const [path, ref] of personalMisses) {
      next[path] =
        personalResult.map.get(indexedPostRefKey(ref.author, ref.postId)) ??
        null;
    }
  }
  if (groupResult.ok) {
    for (const [path, ref] of groupMisses) {
      next[path] =
        groupResult.map.get(
          indexedGroupPostRefKey(ref.author, ref.groupId, ref.postId)
        ) ?? null;
    }
  }
  return next;
}

/**
 * Resolve indexed posts by full content path (quoted originals, reply
 * parents) — group or personal. Cached per path.
 */
export function useResolvedGroupPosts(paths: Array<string | undefined>) {
  const uniquePaths = useMemo(
    () =>
      Array.from(
        new Set(paths.filter((path): path is string => Boolean(path)))
      ).sort(),
    [paths]
  );
  const cacheKey = uniquePaths.join('\n');
  const [resolvedPosts, setResolvedPosts] = useState<Record<string, PostRow>>(
    {}
  );

  useEffect(() => {
    if (uniquePaths.length === 0) return;

    let cancelled = false;

    void quotedPostCache
      .loadMany(uniquePaths, fetchQuotedPostsBatch)
      .then((loaded) => {
        if (cancelled) return;
        const next: Record<string, PostRow> = {};
        for (const [path, post] of Object.entries(loaded)) {
          if (post) next[path] = post;
        }
        setResolvedPosts(next);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cacheKey]);

  return resolvedPosts;
}

/**
 * Resolve the quoted originals for the visible posts that are quotes
 * (`refPath` set).
 *
 * Repost shells get a second hop: the row renders the ORIGINAL as the card,
 * and if that original is itself a quote, its inset needs `refPath` resolved
 * too — otherwise the quote inset stays empty while loading.
 */
export function useQuotedPosts(
  posts: PostRow[],
  seed?: Record<string, PostRow | null> | null
) {
  const refPaths = useMemo(() => posts.map((post) => post.refPath), [posts]);
  const firstHop = useResolvedGroupPosts(refPaths);
  const secondHopPaths = useMemo(
    () =>
      posts
        .filter((post) => isRepostRefType(post.refType) && post.refPath)
        .map((post) => firstHop[post.refPath!]?.refPath),
    [posts, firstHop]
  );
  const secondHop = useResolvedGroupPosts(secondHopPaths);
  // Only seed paths the live list needs (+ one quote hop). Copying the
  // whole session seed re-rendered every card after a long scroll.
  const seeded = useMemo(() => {
    const out: Record<string, PostRow> = {};
    if (!seed) return out;
    for (const path of refPaths) {
      if (!path) continue;
      const seededPost: PostRow | null | undefined = seed[path];
      if (seededPost) out[path] = seededPost;
      const hop = seededPost?.refPath?.trim();
      if (hop) {
        const hopPost: PostRow | null | undefined = seed[hop];
        if (hopPost) out[hop] = hopPost;
      }
    }
    return out;
  }, [seed, refPaths]);
  return useMemo(
    () => ({ ...seeded, ...secondHop, ...firstHop }),
    [firstHop, secondHop, seeded]
  );
}

const ANCESTOR_CHAIN_CAP = 12;
const NO_ANCESTORS: PostRow[] = [];

export type AncestorChainState = {
  ancestors: PostRow[];
  ready: boolean;
  /** A parent hop settled missing — paint the quiet deleted placeholder. */
  missingAncestor: boolean;
};

export type AncestorChainLoad = {
  ancestors: PostRow[];
  missingAncestor: boolean;
};

/** Normalize hook result (and a stale HMR array) into a stable chain state. */
export function asAncestorChainState(
  value: AncestorChainState | PostRow[] | null | undefined
): AncestorChainState {
  if (Array.isArray(value)) {
    return { ancestors: value, ready: true, missingAncestor: false };
  }
  if (value && Array.isArray(value.ancestors)) {
    return {
      ancestors: value.ancestors,
      ready: Boolean(value.ready),
      missingAncestor: Boolean(value.missingAncestor),
    };
  }
  return { ancestors: NO_ANCESTORS, ready: false, missingAncestor: false };
}

/**
 * Walk reply parent edges up to the conversation root, top first. Capped
 * for pathological chains.
 */
export function useAncestorChain(
  parentPath: string | undefined
): AncestorChainState {
  // Keyed by path so a stale chain never renders under a different post.
  const [resolved, setResolved] = useState<{
    path: string;
    posts: PostRow[];
    ready: boolean;
    missingAncestor: boolean;
  } | null>(null);

  useEffect(() => {
    if (!parentPath) return;

    let cancelled = false;

    void (async () => {
      const ancestors: PostRow[] = [];
      let cursor: string | undefined = parentPath;
      let missingAncestor = false;
      while (cursor && ancestors.length < ANCESTOR_CHAIN_CAP) {
        let post: PostRow | null;
        try {
          post = await fetchQuotedPost(cursor);
        } catch {
          // Lookup failed — do not claim the parent was deleted.
          missingAncestor = false;
          break;
        }
        if (cancelled) break;
        if (!post) {
          missingAncestor = true;
          break;
        }
        ancestors.unshift(post);
        setResolved({
          path: parentPath,
          posts: [...ancestors],
          ready: true,
          missingAncestor: false,
        });
        cursor = post.parentPath;
      }
      if (!cancelled) {
        setResolved({
          path: parentPath,
          posts: [...ancestors],
          ready: true,
          missingAncestor,
        });
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [parentPath]);

  if (!parentPath) {
    return { ancestors: NO_ANCESTORS, ready: true, missingAncestor: false };
  }
  if (resolved?.path !== parentPath) {
    return { ancestors: NO_ANCESTORS, ready: false, missingAncestor: false };
  }
  return {
    ancestors: Array.isArray(resolved.posts) ? resolved.posts : NO_ANCESTORS,
    ready: resolved.ready,
    missingAncestor: Boolean(resolved.missingAncestor),
  };
}

export async function loadAncestorChain(
  parentPath: string
): Promise<AncestorChainLoad> {
  const ancestors: PostRow[] = [];
  let cursor: string | undefined = parentPath;
  let missingAncestor = false;
  while (cursor && ancestors.length < ANCESTOR_CHAIN_CAP) {
    let post: PostRow | null;
    try {
      post = await fetchQuotedPost(cursor);
    } catch {
      // Lookup failed — do not claim the parent was deleted.
      missingAncestor = false;
      break;
    }
    if (!post) {
      missingAncestor = true;
      break;
    }
    ancestors.unshift(post);
    cursor = post.parentPath?.trim() || undefined;
  }
  return { ancestors, missingAncestor };
}
