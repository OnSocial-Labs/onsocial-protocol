// ---------------------------------------------------------------------------
// Save (bookmark) queries.
// Accessed as `os.query.saves.<method>()`.
// ---------------------------------------------------------------------------

import type { QueryModule } from './index.js';
import { chronoContentPathKeysetAnd, requireChronoKeyset } from './_shared.js';

export interface SaveRow {
  accountId: string;
  contentPath: string;
  value: string;
  blockHeight: number;
  blockTimestamp: string | number;
  operation: string;
}

const SAVE_ROW_SELECTION = `
  accountId contentPath value blockHeight blockTimestamp operation
`;

export class SavesQuery {
  constructor(private _q: QueryModule) {}

  /**
   * Saves (bookmarks) for an account.
   *
   * ```ts
   * const saves = await os.query.saves.list('alice.near');
   * ```
   */
  async list(
    accountId: string,
    opts: {
      limit?: number;
      offset?: number;
      /** Chrono keyset height leg — requires `beforeContentPath` together. */
      beforeBlockHeight?: number;
      /** Chrono keyset path leg — requires `beforeBlockHeight` together. */
      beforeContentPath?: string;
      /**
       * Server-side substring filter on `contentPath` (`_like: %needle%`).
       * Prefer this over paging the full save list when the caller only
       * needs one save family (e.g. `'scarce/collection/'`).
       */
      contentPathContains?: string;
    } = {}
  ): Promise<SaveRow[]> {
    const limit = opts.limit ?? 50;
    const needle = opts.contentPathContains?.trim();
    const key = requireChronoKeyset({
      beforeBlockHeight: opts.beforeBlockHeight,
      beforePostKey: opts.beforeContentPath,
    });
    if (!key.ok) {
      throw new Error(key.message);
    }
    const usedKeyset = key.before !== undefined;
    const offset = usedKeyset ? 0 : (opts.offset ?? 0);
    const baseWhere = needle
      ? `where: {_and: [
            {accountId: {_eq: $id}},
            {operation: {_eq: "set"}},
            {contentPath: {_like: $pathLike}}
          ]},`
      : `where: {accountId: {_eq: $id}, operation: {_eq: "set"}},`;
    const keysetWhere =
      usedKeyset && key.beforePostKey
        ? needle
          ? `where: {_and: [
            {accountId: {_eq: $id}},
            {operation: {_eq: "set"}},
            {contentPath: {_like: $pathLike}},
            ${chronoContentPathKeysetAnd()}
          ]},`
          : `where: {_and: [
            {accountId: {_eq: $id}},
            {operation: {_eq: "set"}},
            ${chronoContentPathKeysetAnd()}
          ]},`
        : baseWhere;
    const where = usedKeyset ? keysetWhere : baseWhere;
    const orderBy = '[{blockHeight: DESC}, {contentPath: DESC}]';
    const res = await this._q.graphql<{ savesCurrent: SaveRow[] }>({
      query: `query Saves(
        $id: String!,
        $limit: Int!,
        $offset: Int!${needle ? ', $pathLike: String!' : ''}${
          usedKeyset
            ? ', $beforeBlockHeight: bigint!, $beforePostKey: String!'
            : ''
        }
      ) {
        savesCurrent(
          ${where}
          limit: $limit, offset: $offset,
          orderBy: ${orderBy}
        ) {
          ${SAVE_ROW_SELECTION}
        }
      }`,
      variables: {
        id: accountId,
        limit,
        offset,
        ...(needle ? { pathLike: `%${needle}%` } : {}),
        ...(usedKeyset && key.before !== undefined && key.beforePostKey
          ? {
              beforeBlockHeight: key.before,
              beforePostKey: key.beforePostKey,
            }
          : {}),
      },
    });
    return res.data?.savesCurrent ?? [];
  }

  /**
   * Active saves for an account restricted to the given content paths.
   * Prefer this for feed/thread membership over paging the full save list.
   *
   * ```ts
   * const rows = await os.query.saves.forPaths('alice.near', [
   *   'bob.near/post/1',
   *   'carol.near/groups/g/content/post/2',
   * ]);
   * ```
   */
  async forPaths(accountId: string, paths: string[]): Promise<SaveRow[]> {
    const unique = [
      ...new Set(paths.map((path) => path.trim()).filter(Boolean)),
    ];
    if (!unique.length) return [];

    const res = await this._q.graphql<{ savesCurrent: SaveRow[] }>({
      query: `query SavesForPaths($id: String!, $paths: [String!]!, $limit: Int!) {
        savesCurrent(
          where: {
            accountId: {_eq: $id},
            operation: {_eq: "set"},
            contentPath: {_in: $paths}
          },
          limit: $limit,
          orderBy: [{blockHeight: DESC}]
        ) {
          ${SAVE_ROW_SELECTION}
        }
      }`,
      variables: {
        id: accountId,
        paths: unique,
        limit: unique.length,
      },
    });
    return res.data?.savesCurrent ?? [];
  }
}
