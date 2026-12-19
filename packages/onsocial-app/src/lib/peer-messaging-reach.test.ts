import { describe, expect, it } from 'vitest';
import {
  DM_DEVICE_INDEX_LIMIT,
  indexedDmDeviceReadIsComplete,
  indexedPeerHasMessagingDevice,
  type IndexedDmDeviceRow,
} from '@/lib/peer-messaging-reach';

function row(
  partial: Partial<IndexedDmDeviceRow> & Pick<IndexedDmDeviceRow, 'path'>
): IndexedDmDeviceRow {
  return {
    dataId: partial.dataId ?? 'device-a',
    operation: partial.operation ?? 'set',
    value: partial.value ?? '{"device_id":"device-a"}',
    ...partial,
  };
}

describe('indexedPeerHasMessagingDevice', () => {
  it('keeps a live non-backup device', () => {
    expect(
      indexedPeerHasMessagingDevice([
        row({ path: 'bob.testnet/dm_device/device-a' }),
      ])
    ).toBe(true);
  });

  it('ignores backup records and latest-path removals', () => {
    expect(
      indexedPeerHasMessagingDevice([
        row({
          path: 'bob.testnet/dm_device/backup',
          dataId: 'backup',
          value: '{"device_id":"backup","role":"backup"}',
        }),
        row({
          path: 'bob.testnet/dm_device/device-a',
          operation: 'remove',
        }),
        row({
          path: 'bob.testnet/dm_device/device-a',
          operation: 'set',
        }),
      ])
    ).toBe(false);
  });

  it('treats a full history page as incomplete', () => {
    const rows = Array.from({ length: DM_DEVICE_INDEX_LIMIT }, (_, index) =>
      row({ path: `bob.testnet/dm_device/${index}`, dataId: String(index) })
    );
    expect(indexedDmDeviceReadIsComplete(rows)).toBe(false);
    expect(indexedDmDeviceReadIsComplete(rows.slice(0, 1))).toBe(true);
  });
});
