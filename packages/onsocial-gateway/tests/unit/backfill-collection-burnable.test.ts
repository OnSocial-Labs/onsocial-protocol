import { describe, expect, it, vi } from 'vitest';
import { fillNullBurnable } from '../../src/scripts/backfill-collection-burnable.js';

function fakeClient(emptyIds: string[]) {
  const updates: Array<[string, boolean]> = [];
  const query = vi.fn(async (sql: string, params: unknown[] = []) => {
    if (sql.trimStart().startsWith('SELECT')) {
      return { rows: emptyIds.map((id) => ({ collection_id: id })) };
    }
    updates.push([params[0] as string, params[1] as boolean]);
    return { rows: [], rowCount: 1 };
  });
  return { client: { query } as never, updates, query };
}

describe('fillNullBurnable', () => {
  it('writes the chain flag onto rows the indexer left empty', async () => {
    const { client, updates } = fakeClient(['ash', 'dawn', 'gone', 'flaky']);
    const chain: Record<string, boolean | null> = {
      ash: true,
      dawn: false,
      gone: null,
    };

    const result = await fillNullBurnable(client, async (id) => {
      if (id === 'flaky') throw new Error('rpc down');
      return chain[id] ?? null;
    });

    expect(updates).toEqual([
      ['ash', true],
      ['dawn', false],
    ]);
    expect(result).toEqual({ pending: 4, filled: 2, unknown: 2 });
  });

  it('costs one read when nothing is empty', async () => {
    const { client, query } = fakeClient([]);
    const read = vi.fn();

    const result = await fillNullBurnable(client, read);

    expect(query).toHaveBeenCalledTimes(1);
    expect(read).not.toHaveBeenCalled();
    expect(result).toEqual({ pending: 0, filled: 0, unknown: 0 });
  });
});
