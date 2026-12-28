import type { OnSocial, PostRow } from '@onsocial/sdk';
import { createAppCache } from '@/lib/app-cache';
import {
  emptyPollTally,
  parsePollVotePath,
  parsePollVoteValue,
  POLL_VOTE_DATA_TYPE,
  pollVoteStateKey,
  pollVoteWritePath,
  tallyPollVotes,
  type PollTally,
  type PollVoteRow,
} from '@/lib/poll-votes';
import { postKey } from '@/lib/post-display';

export type PollTarget = {
  owner: string;
  postId: string;
  optionCount: number;
};

/** Latest vote per voter, or the public totals a server render sent. */
type IndexedPoll = { votes: PollVoteRow[] } | { seed: PollTally };

const indexedPolls = createAppCache<IndexedPoll>({
  name: 'poll-votes',
  max: 200,
  ttlMs: 30_000,
  weigh: (poll) => ('votes' in poll ? Math.max(1, poll.votes.length) : 1),
  maxWeight: 4_000,
});

/** The viewer's own on-chain choice for each poll. */
const viewerVotes = createAppCache<number | null>({
  name: 'poll-viewer-votes',
  max: 200,
  ttlMs: 30_000,
  viewer: true,
});

const viewerKey = (viewer: string, owner: string, postId: string) =>
  `${viewer}\n${pollVoteStateKey(owner, postId)}`;

async function fetchIndexedPolls(
  client: OnSocial,
  polls: readonly PollTarget[]
): Promise<Record<string, IndexedPoll>> {
  // Suffix-match the vote paths server-side (rows may or may not carry the
  // voter prefix). LIKE treats `_` in account ids as a wildcard, so the
  // parsed path below stays the exact gate.
  const pathLikes = polls.map(
    (poll) => `%${POLL_VOTE_DATA_TYPE}/${poll.owner}/post/${poll.postId}`
  );
  const pathParams = pathLikes.map((_, i) => `$p${i}: String!`).join(', ');
  const pathOr = pathLikes.map((_, i) => `{path: {_like: $p${i}}}`).join(', ');
  const res = await client.query.graphql<{ dataUpdates: PollVoteRow[] }>({
    // Prefer targetAccount (post owner) — avoids invalid GraphQL escapes
    // that broke inline path `_regex` with `\.` in account ids.
    query: `query PollVotesForPosts($dataType: String!, $owners: [String!]!, ${pathParams}) {
      dataUpdates(
        where: {
          _and: [
            {dataType: {_eq: $dataType}}
            {targetAccount: {_in: $owners}}
            {_or: [${pathOr}]}
          ]
        }
        limit: 1000
        orderBy: [{blockHeight: DESC}]
      ) {
        path value accountId blockHeight operation
      }
    }`,
    variables: {
      dataType: POLL_VOTE_DATA_TYPE,
      owners: [...new Set(polls.map((poll) => poll.owner))],
      ...Object.fromEntries(pathLikes.map((path, i) => [`p${i}`, path])),
    },
  });

  const out: Record<string, { votes: PollVoteRow[] }> = {};
  for (const poll of polls) {
    out[pollVoteStateKey(poll.owner, poll.postId)] = { votes: [] };
  }
  const seen = new Set<string>();
  const rows = [...(res.data?.dataUpdates ?? [])].sort(
    (a, b) => b.blockHeight - a.blockHeight
  );
  for (const row of rows) {
    const dedupeKey = `${row.accountId}\0${row.path}`;
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    if (row.operation !== 'set') continue;
    const target = parsePollVotePath(row.path);
    if (!target) continue;
    out[pollVoteStateKey(target.owner, target.postId)]?.votes.push(row);
  }
  return out;
}

/** Keep a server render's public totals so a guest does not read them again. */
export function seedPollTallies(
  posts: readonly PostRow[],
  tallies: Record<string, PollTally>
): void {
  const known = new Set(indexedPolls.keys());
  const values: Record<string, IndexedPoll> = {};
  for (const post of posts) {
    const seed = tallies[postKey(post)];
    if (!seed) continue;
    const key = pollVoteStateKey(post.accountId, post.postId);
    if (!known.has(key)) values[key] = { seed };
  }
  indexedPolls.setMany(values, { notify: false });
}

/**
 * Indexed totals by `pollVoteStateKey`. In the browser, screens asking for
 * the same poll share one read. A poll whose read failed is left out.
 */
export async function loadIndexedPollTallies(
  client: OnSocial,
  polls: readonly PollTarget[],
  viewer: string | null = null
): Promise<Record<string, PollTally>> {
  if (polls.length === 0) return {};
  const byKey = new Map(
    polls.map((poll) => [pollVoteStateKey(poll.owner, poll.postId), poll])
  );
  let loaded: Record<string, IndexedPoll>;
  if (typeof window === 'undefined') {
    loaded = await fetchIndexedPolls(client, [...byKey.values()]).catch(
      () => ({})
    );
  } else {
    if (viewer) {
      for (const key of byKey.keys()) {
        const stored = indexedPolls.peek(key);
        if (stored && 'seed' in stored) indexedPolls.delete(key);
      }
    }
    loaded = await indexedPolls.loadMany([...byKey.keys()], (missing) =>
      fetchIndexedPolls(
        client,
        missing.map((key) => byKey.get(key)!)
      )
    );
  }

  const out: Record<string, PollTally> = {};
  for (const [key, poll] of byKey) {
    const entry = loaded[key];
    if (!entry) continue;
    if ('seed' in entry) {
      out[key] = { ...entry.seed, counts: [...entry.seed.counts] };
      continue;
    }
    out[key] =
      tallyPollVotes(entry.votes, [poll], viewer)[key] ??
      emptyPollTally(poll.optionCount);
  }
  return out;
}

/** The viewer's on-chain choices by `pollVoteStateKey`, read once per poll. */
export async function loadViewerPollVotes(
  client: OnSocial,
  viewer: string,
  polls: readonly PollTarget[]
): Promise<Record<string, number>> {
  const byKey = new Map(
    polls.map((poll) => [viewerKey(viewer, poll.owner, poll.postId), poll])
  );
  const loaded = await viewerVotes.loadMany(
    [...byKey.keys()],
    async (missing) => {
      const paths = missing.map((key) => {
        const poll = byKey.get(key)!;
        return pollVoteWritePath(poll.owner, poll.postId);
      });
      const entries = await client.social.get(paths, viewer);
      const byPath = new Map(
        (Array.isArray(entries) ? entries : []).map((entry) => [
          entry.requested_key,
          entry,
        ])
      );
      const out: Record<string, number | null> = {};
      missing.forEach((key, i) => {
        const entry = byPath.get(paths[i]!);
        out[key] =
          entry && !entry.deleted
            ? (parsePollVoteValue(entry.value)?.optionIndex ?? null)
            : null;
      });
      return out;
    }
  );
  const out: Record<string, number> = {};
  for (const [key, poll] of byKey) {
    const vote = loaded[key];
    if (vote != null && vote < poll.optionCount) {
      out[pollVoteStateKey(poll.owner, poll.postId)] = vote;
    }
  }
  return out;
}

/** A confirmed vote replaces the remembered on-chain choice. */
export function rememberViewerPollVote(
  viewer: string,
  owner: string,
  postId: string,
  optionIndex: number
): void {
  viewerVotes.set(viewerKey(viewer, owner, postId), optionIndex);
}
