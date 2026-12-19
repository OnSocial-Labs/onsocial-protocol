import { isDmBackupDevice } from '@/features/messages/dm-conversations';

export const DM_DEVICE_INDEX_TYPE = 'dm_device';
/** History cap for one account. A full page is treated as incomplete. */
export const DM_DEVICE_INDEX_LIMIT = 200;

export type IndexedDmDeviceRow = {
  path: string;
  dataId: string;
  operation: string;
  value: string;
};

const REMOVE_OPERATIONS = new Set(['remove', 'delete']);

function rowIsLiveMessagingDevice(row: IndexedDmDeviceRow): boolean {
  if (REMOVE_OPERATIONS.has(row.operation)) return false;
  if (row.dataId === 'backup') return false;
  try {
    const parsed = JSON.parse(row.value) as {
      device_id?: string;
      role?: string | null;
    };
    if (
      isDmBackupDevice({
        device_id: parsed.device_id ?? row.dataId,
        role: parsed.role,
      })
    ) {
      return false;
    }
  } catch {
    // A live set with an unreadable value still counts as a device record.
  }
  return Boolean(row.dataId);
}

/**
 * `byType` returns history newest-first. Keep the latest row per path, then
 * decide whether any live messaging device remains.
 */
export function indexedPeerHasMessagingDevice(
  rows: readonly IndexedDmDeviceRow[]
): boolean {
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.path)) continue;
    seen.add(row.path);
    if (rowIsLiveMessagingDevice(row)) return true;
  }
  return false;
}

export function indexedDmDeviceReadIsComplete(
  rows: readonly IndexedDmDeviceRow[]
): boolean {
  return rows.length < DM_DEVICE_INDEX_LIMIT;
}
