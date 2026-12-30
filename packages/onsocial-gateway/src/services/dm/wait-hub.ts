import { logger } from '../../logger.js';
import { DmMailboxError } from './errors.js';
import { dmStore } from './store.js';
import type { DmDeviceContext } from './service.js';

/** How long a mailbox wait holds before the client asks again. */
export const DM_MAILBOX_WAIT_MS = 20_000;
const DM_MAILBOX_WAIT_TICK_MS = 400;
/** One device may hold this many waits. Extra waits are refused. */
export const DM_WAIT_MAX_PER_DEVICE = 2;
/** One account may hold this many waits across its devices. */
export const DM_WAIT_MAX_PER_ACCOUNT = 8;
/** Distinct devices waiting at once. Extra waits are refused. */
export const DM_WAIT_MAX_DEVICES = 256;

type WaitResult = { changed: boolean; latestId: string | null };

type Waiter = {
  after?: string;
  startedDeleteAt: string | null;
  deadline: number;
  signal?: AbortSignal;
  resolve: (result: WaitResult) => void;
  reject: (error: unknown) => void;
};

type DeviceWait = {
  accountId: string;
  deviceId: string;
  waiters: Waiter[];
  pending: number;
  timer: ReturnType<typeof setTimeout> | null;
  polling: boolean;
};

const devices = new Map<string, DeviceWait>();
let maxPerDevice = DM_WAIT_MAX_PER_DEVICE;
let maxPerAccount = DM_WAIT_MAX_PER_ACCOUNT;
let maxDevices = DM_WAIT_MAX_DEVICES;
let tickMs = DM_MAILBOX_WAIT_TICK_MS;

function deviceKey(accountId: string, deviceId: string): string {
  return `${accountId}\n${deviceId}`;
}

function waiterChanged(
  waiter: Waiter,
  latestId: string | null,
  deletedAt: string | null
): boolean {
  return Boolean(
    (latestId && latestId !== (waiter.after ?? null)) ||
      (deletedAt != null && deletedAt !== waiter.startedDeleteAt)
  );
}

function busy(): never {
  throw new DmMailboxError(
    429,
    'WAIT_BUSY',
    'Too many mailbox waits are already open'
  );
}

function accountWaitCount(accountId: string): number {
  let count = 0;
  for (const slot of devices.values()) {
    if (slot.accountId !== accountId) continue;
    count += slot.waiters.length + slot.pending;
  }
  return count;
}

function dropSlotIfIdle(slot: DeviceWait): void {
  const key = deviceKey(slot.accountId, slot.deviceId);
  if (devices.get(key) !== slot) return;
  if (slot.waiters.length > 0 || slot.pending > 0 || slot.polling) return;
  if (slot.timer) clearTimeout(slot.timer);
  slot.timer = null;
  devices.delete(key);
}

function failSlot(slot: DeviceWait, error: unknown): void {
  const failed = slot.waiters;
  slot.waiters = [];
  if (slot.timer) clearTimeout(slot.timer);
  slot.timer = null;
  for (const waiter of failed) waiter.reject(error);
  dropSlotIfIdle(slot);
}

function schedulePoll(slot: DeviceWait): void {
  void pollDevice(slot).catch((error: unknown) => {
    logger.error({ error }, 'DM mailbox wait poll failed');
    failSlot(slot, error);
  });
}

async function pollDevice(slot: DeviceWait): Promise<void> {
  if (slot.polling) return;
  slot.polling = true;
  try {
    const newest = (
      await dmStore().listForDevice(slot.accountId, slot.deviceId, {
        limit: 1,
      })
    )[0];
    const latestId = newest?.id ?? null;
    const deletedAt = await dmStore().latestDeleteAt(slot.accountId);
    const now = Date.now();
    const keep: Waiter[] = [];
    for (const waiter of slot.waiters) {
      if (waiter.signal?.aborted) {
        waiter.resolve({
          changed: false,
          latestId: waiter.after ?? latestId,
        });
        continue;
      }
      if (waiterChanged(waiter, latestId, deletedAt)) {
        waiter.resolve({ changed: true, latestId });
        continue;
      }
      if (now >= waiter.deadline) {
        waiter.resolve({ changed: false, latestId });
        continue;
      }
      keep.push(waiter);
    }
    slot.waiters = keep;
  } catch (error) {
    logger.error({ error }, 'DM mailbox wait poll failed');
    slot.polling = false;
    failSlot(slot, error);
    return;
  } finally {
    slot.polling = false;
  }
  const key = deviceKey(slot.accountId, slot.deviceId);
  if (devices.get(key) !== slot) return;
  if (slot.waiters.length === 0) {
    dropSlotIfIdle(slot);
    return;
  }
  const nextDeadline = Math.min(
    ...slot.waiters.map((waiter) => waiter.deadline)
  );
  const delay = Math.max(0, Math.min(tickMs, nextDeadline - Date.now()));
  slot.timer = setTimeout(() => {
    slot.timer = null;
    schedulePoll(slot);
  }, delay);
}

function takeSlot(device: DmDeviceContext): DeviceWait {
  const key = deviceKey(device.accountId, device.deviceId);
  const existing = devices.get(key);
  if (existing) return existing;
  if (devices.size >= maxDevices) busy();
  const slot: DeviceWait = {
    accountId: device.accountId,
    deviceId: device.deviceId,
    waiters: [],
    pending: 0,
    timer: null,
    polling: false,
  };
  devices.set(key, slot);
  return slot;
}

/**
 * Hold until this device's mailbox changes, the wait ends, or the caller
 * leaves. Waits for the same device share one database poll.
 */
export async function waitForDmMailbox(
  device: DmDeviceContext,
  query: { after?: string },
  opts?: {
    timeoutMs?: number;
    tickMs?: number;
    signal?: AbortSignal;
  }
): Promise<WaitResult> {
  if (opts?.tickMs != null) tickMs = opts.tickMs;
  const timeoutMs = opts?.timeoutMs ?? DM_MAILBOX_WAIT_MS;
  if (accountWaitCount(device.accountId) >= maxPerAccount) busy();
  let slot = takeSlot(device);
  if (slot.waiters.length + slot.pending >= maxPerDevice) {
    dropSlotIfIdle(slot);
    busy();
  }
  slot.pending += 1;
  let startedDeleteAt: string | null;
  try {
    startedDeleteAt = await dmStore().latestDeleteAt(device.accountId);
  } catch (error) {
    slot.pending -= 1;
    dropSlotIfIdle(slot);
    throw error;
  }
  const key = deviceKey(device.accountId, device.deviceId);
  const live = devices.get(key);
  if (live !== slot) {
    slot.pending -= 1;
    dropSlotIfIdle(slot);
    slot = takeSlot(device);
    if (slot.waiters.length + slot.pending >= maxPerDevice) {
      dropSlotIfIdle(slot);
      busy();
    }
    slot.pending += 1;
  }
  slot.pending -= 1;
  if (slot.waiters.length >= maxPerDevice) {
    dropSlotIfIdle(slot);
    busy();
  }
  return new Promise<WaitResult>((resolve, reject) => {
    const waiter: Waiter = {
      after: query.after,
      startedDeleteAt,
      deadline: Date.now() + timeoutMs,
      signal: opts?.signal,
      resolve,
      reject,
    };
    slot.waiters.push(waiter);
    const onAbort = () => {
      schedulePoll(slot);
    };
    opts?.signal?.addEventListener('abort', onAbort, { once: true });
    if (!slot.timer && !slot.polling) {
      schedulePoll(slot);
    }
  });
}

/** Test-only. */
export function __resetDmWaitHubForTests(): void {
  for (const slot of devices.values()) {
    if (slot.timer) clearTimeout(slot.timer);
    for (const waiter of slot.waiters) {
      waiter.resolve({ changed: false, latestId: waiter.after ?? null });
    }
  }
  devices.clear();
  maxPerDevice = DM_WAIT_MAX_PER_DEVICE;
  maxPerAccount = DM_WAIT_MAX_PER_ACCOUNT;
  maxDevices = DM_WAIT_MAX_DEVICES;
  tickMs = DM_MAILBOX_WAIT_TICK_MS;
}

/** Test-only. */
export function __setDmWaitLimitsForTests(input: {
  maxPerDevice?: number;
  maxPerAccount?: number;
  maxDevices?: number;
  tickMs?: number;
}): void {
  if (input.maxPerDevice != null) maxPerDevice = input.maxPerDevice;
  if (input.maxPerAccount != null) maxPerAccount = input.maxPerAccount;
  if (input.maxDevices != null) maxDevices = input.maxDevices;
  if (input.tickMs != null) tickMs = input.tickMs;
}

/** Test-only. */
export function __dmWaitHubSizeForTests(): number {
  return devices.size;
}
