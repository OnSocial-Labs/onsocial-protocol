'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { PostRow } from '@onsocial/sdk';
import { useAppWallet } from '@/contexts/app-wallet-context';
import { emptyCopyWhenOffline } from '@/lib/empty-copy';
import { useAppOnSocialClient } from '@/hooks/use-app-onsocial-client';
import { createReadOnlyOnSocialClient } from '@/lib/create-readonly-onsocial-client';
import {
  loadIndexedPollTallies,
  loadViewerPollVotes,
  rememberViewerPollVote,
} from '@/lib/poll-vote-cache';
import {
  emptyPollTally,
  pollVoteStateKey,
  pollVoteWritePath,
  withViewerPollVote,
  type PollTally,
} from '@/lib/poll-votes';
import { parsePostPollEmbed, postKey } from '@/lib/post-display';
import { isWalletUserCancellation } from '@/lib/wallet-errors';

interface PollVoteMap {
  [key: string]: PollTally;
}

const EMPTY_TALLIES: PollVoteMap = {};

/**
 * Load + cast poll votes for visible posts. Votes live at
 * `pollvote/<owner>/post/<postId>` (one path per voter; overwrite = change).
 * Feedback matches reactions: optimistic UI, errors only.
 */
export function usePollVotes(
  posts: PostRow[],
  opts: {
    onError?: (message: string) => void;
    /** Tallies already resolved for this page. Missing keys stay pending. */
    initial?: Record<string, PollTally> | null;
  } = {}
) {
  const { accountId, isConnected, connect } = useAppWallet();
  const { getClient } = useAppOnSocialClient();
  const [tallies, setTallies] = useState<PollVoteMap>({});
  const [pendingKeys, setPendingKeys] = useState<Set<string>>(() => new Set());
  const loadIdRef = useRef(0);
  const onErrorRef = useRef(opts.onError);
  onErrorRef.current = opts.onError;
  const initial = opts.initial;
  const initialRef = useRef(initial);
  useLayoutEffect(() => {
    initialRef.current = initial;
  }, [initial]);
  /** Votes cast here since the current read began; that read is older. */
  const castSinceLoadRef = useRef(new Set<string>());
  const pendingRef = useRef(new Set<string>());

  const pollTargets = useMemo(() => {
    const targets: {
      key: string;
      owner: string;
      postId: string;
      optionCount: number;
    }[] = [];
    for (const post of posts) {
      const poll = parsePostPollEmbed(post.value);
      if (!poll) continue;
      targets.push({
        key: postKey(post),
        owner: post.accountId,
        postId: post.postId,
        optionCount: poll.options.length,
      });
    }
    return targets;
  }, [posts]);

  const targetsSignature = useMemo(
    () =>
      pollTargets
        .map((t) => `${t.owner}:${t.postId}:${t.optionCount}`)
        .join('\n') + `\n@${accountId ?? ''}`,
    [pollTargets, accountId]
  );

  useEffect(() => {
    if (pollTargets.length === 0) {
      // A new empty object on every scroll would re-render every visible card.
      setTallies((current) =>
        Object.keys(current).length === 0 ? current : EMPTY_TALLIES
      );
      return;
    }

    const loadId = ++loadIdRef.current;
    const castSinceLoad = new Set(pendingRef.current);
    castSinceLoadRef.current = castSinceLoad;
    const client = createReadOnlyOnSocialClient();
    void Promise.all([
      loadIndexedPollTallies(client, pollTargets, accountId),
      accountId
        ? loadViewerPollVotes(client, accountId, pollTargets)
        : Promise.resolve<Record<string, number>>({}),
    ]).then(([indexed, viewerVotes]) => {
      if (loadIdRef.current !== loadId) return;
      const byCardKey: PollVoteMap = {};
      for (const target of pollTargets) {
        const stateKey = pollVoteStateKey(target.owner, target.postId);
        const read = indexed[stateKey];
        const seed = initialRef.current?.[target.key];
        // A failed read keeps the seed already on screen.
        if (!read && seed) {
          byCardKey[target.key] = seed;
          continue;
        }
        const tally = read ?? emptyPollTally(target.optionCount);
        // Chain is source of truth for "what I voted" (no indexer lag).
        const vote = viewerVotes[stateKey];
        byCardKey[target.key] =
          vote == null ? tally : withViewerPollVote(tally, vote);
      }
      setTallies((current) => {
        for (const key of castSinceLoad) {
          if (current[key]) byCardKey[key] = current[key];
        }
        return byCardKey;
      });
    });
    return () => {
      loadIdRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetsSignature]);

  const castVote = useCallback(
    async (post: PostRow, optionIndex: number) => {
      const key = postKey(post);
      const poll = parsePostPollEmbed(post.value);
      if (!poll || pendingKeys.has(key)) return;
      if (optionIndex < 0 || optionIndex >= poll.options.length) return;
      if (poll.closesAt != null && poll.closesAt <= Date.now()) return;

      if (!isConnected || !accountId) {
        await connect();
        return;
      }

      const previous =
        tallies[key] ??
        initialRef.current?.[key] ??
        emptyPollTally(poll.options.length);

      // Same option again — no-op (already voted).
      if (previous.viewerOptionIndex === optionIndex) return;

      castSinceLoadRef.current.add(key);
      pendingRef.current.add(key);
      setPendingKeys((current) => new Set(current).add(key));
      setTallies((current) => ({
        ...current,
        [key]: withViewerPollVote(previous, optionIndex),
      }));

      try {
        const { client } = await getClient();
        await client.social.set(
          pollVoteWritePath(post.accountId, post.postId),
          {
            v: 1,
            optionIndex,
            timestamp: Date.now(),
          }
        );
        rememberViewerPollVote(
          accountId,
          post.accountId,
          post.postId,
          optionIndex
        );
      } catch (cause) {
        setTallies((current) => ({ ...current, [key]: previous }));
        if (!isWalletUserCancellation(cause)) {
          onErrorRef.current?.(
            emptyCopyWhenOffline('Could not vote.')
          );
        }
      } finally {
        pendingRef.current.delete(key);
        setPendingKeys((current) => {
          const next = new Set(current);
          next.delete(key);
          return next;
        });
      }
    },
    [accountId, connect, getClient, isConnected, pendingKeys, tallies]
  );

  const pollTallyFor = useCallback(
    (post: PostRow) => tallies[postKey(post)] ?? initial?.[postKey(post)],
    [initial, tallies]
  );

  const isPollVotePending = useCallback(
    (post: PostRow) => pendingKeys.has(postKey(post)),
    [pendingKeys]
  );

  return { pollTallyFor, castVote, isPollVotePending, tallies };
}
