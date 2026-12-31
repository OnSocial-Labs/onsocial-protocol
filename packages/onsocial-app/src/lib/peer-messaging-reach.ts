import type { DmDeviceRecord } from '@onsocial/sdk';
import { isDmBackupDevice } from '@/features/messages/dm-conversations';

export const DM_DEVICE_INDEX_TYPE = 'dm_device';
/** History cap for one account. A full page is treated as incomplete. */
export const DM_DEVICE_INDEX_LIMIT = 200;

export type IndexedDmDevicePresence = {
  device_id: string;
  role?: string | null;
};

export type IndexedDmDeviceRow = {
  path: string;
  dataId: string;
  operation: string;
  value: string;
};

const REMOVE_OPERATIONS = new Set(['remove', 'delete']);

function indexedRowDeviceId(row: IndexedDmDeviceRow): string {
  try {
    const parsed = JSON.parse(row.value) as { device_id?: string };
    const id = parsed.device_id?.trim();
    if (id) return id;
  } catch {
    // Fall through to the indexed data id.
  }
  return row.dataId;
}

function indexedRowRole(row: IndexedDmDeviceRow): string | null {
  try {
    const parsed = JSON.parse(row.value) as { role?: string | null };
    return parsed.role ?? null;
  } catch {
    return null;
  }
}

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

/** Latest live `dm_device` rows, including a backup record. */
export function indexedLiveDmDevices(
  rows: readonly IndexedDmDeviceRow[]
): IndexedDmDevicePresence[] {
  const seen = new Set<string>();
  const live: IndexedDmDevicePresence[] = [];
  for (const row of rows) {
    if (seen.has(row.path)) continue;
    seen.add(row.path);
    if (REMOVE_OPERATIONS.has(row.operation)) continue;
    const device_id = indexedRowDeviceId(row);
    if (!device_id) continue;
    live.push({ device_id, role: indexedRowRole(row) });
  }
  return live;
}

/** Full backup record when the indexer stored the on-chain JSON. */
export function indexedBackupDeviceRecord(
  rows: readonly IndexedDmDeviceRow[]
): DmDeviceRecord | null {
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.path)) continue;
    seen.add(row.path);
    if (REMOVE_OPERATIONS.has(row.operation)) continue;
    try {
      const parsed = JSON.parse(row.value) as DmDeviceRecord;
      if (isDmBackupDevice(parsed) && parsed.device_id) return parsed;
    } catch {
      // An unreadable backup still counts as present; restore then reads chain.
    }
  }
  return null;
}

export function indexedBackupDeviceIsPresent(
  devices: readonly IndexedDmDevicePresence[]
): boolean {
  return devices.some((device) => isDmBackupDevice(device));
}
