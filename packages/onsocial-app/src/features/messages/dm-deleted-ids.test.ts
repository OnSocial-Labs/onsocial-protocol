import { describe, expect, it, vi } from 'vitest';
import type { DmDeviceKeys, OnSocial } from '@onsocial/sdk';
import {
  listAllDeletedIds,
  resetDeletedIdCache,
  takeNewDeletedIds,
} from './dm-deleted-ids';

const DEVICE = { id: 'ab'.repeat(32) } as DmDeviceKeys;

function clientWithPages(
  pages: Record<
    string,
    { deletedIds: string[]; deletedNextCursor: string | null }
  >
): OnSocial {
  return {
    dm: {
      list: vi.fn(async (input: { deletedCursor?: string }) => {
        const cursor = input.deletedCursor ?? '';
        return pages[cursor] ?? { deletedIds: [], deletedNextCursor: null };
      }),
    },
  } as unknown as OnSocial;
}

describe('listAllDeletedIds', () => {
  it('pages past the first 500 deleted ids', async () => {
    resetDeletedIdCache();
    const first = Array.from({ length: 500 }, (_, i) => `d${i}`);
    const client = clientWithPages({
      c1: { deletedIds: ['d500', 'd501'], deletedNextCursor: null },
    });
    const ids = await listAllDeletedIds(client, {
      accountId: 'alice.testnet',
      device: DEVICE,
      firstPage: { deletedIds: first, deletedNextCursor: 'c1' },
    });
    expect(ids).toHaveLength(502);
    expect(ids).toContain('d501');
  });

  it('stops when the deleted cursor does not advance', async () => {
    resetDeletedIdCache();
    const client = clientWithPages({
      stuck: { deletedIds: ['x'], deletedNextCursor: 'stuck' },
    });
    const ids = await listAllDeletedIds(client, {
      accountId: 'alice.testnet',
      device: DEVICE,
      firstPage: { deletedIds: ['a'], deletedNextCursor: 'stuck' },
    });
    expect(ids).toEqual(['a', 'x']);
    expect(client.dm.list).toHaveBeenCalledTimes(1);
  });

  it('stops paging when the account load is no longer current', async () => {
    resetDeletedIdCache();
    let current = true;
    const client = {
      dm: {
        list: vi.fn(async () => {
          current = false;
          return { deletedIds: ['later'], deletedNextCursor: 'c2' };
        }),
      },
    } as unknown as OnSocial;
    const ids = await listAllDeletedIds(client, {
      accountId: 'alice.testnet',
      device: DEVICE,
      firstPage: { deletedIds: ['a'], deletedNextCursor: 'c1' },
      isCurrent: () => current,
    });
    expect(ids).toEqual(['a', 'later']);
    expect(client.dm.list).toHaveBeenCalledTimes(1);
  });

  it('does not re-download deleted pages after the first full walk', async () => {
    resetDeletedIdCache();
    const client = clientWithPages({
      c1: { deletedIds: ['b'], deletedNextCursor: null },
    });
    await listAllDeletedIds(client, {
      accountId: 'alice.testnet',
      device: DEVICE,
      firstPage: { deletedIds: ['a'], deletedNextCursor: 'c1' },
    });
    await listAllDeletedIds(client, {
      accountId: 'alice.testnet',
      device: DEVICE,
      firstPage: { deletedIds: ['a'], deletedNextCursor: 'c1' },
    });
    expect(client.dm.list).toHaveBeenCalledTimes(1);
    expect(takeNewDeletedIds('alice.testnet', ['a', 'b'])).toEqual(['a', 'b']);
    expect(takeNewDeletedIds('alice.testnet', ['a', 'b'])).toEqual([]);
  });
});
