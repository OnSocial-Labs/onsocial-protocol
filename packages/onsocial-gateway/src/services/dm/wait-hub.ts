import { DmMailboxError } from './errors.js';
import { dmStore } from './store.js';
import type { DmDeviceContext } from './service.js';

/** How long a mailbox wait holds before the client asks again. */
export const DM_MAILBOX_WAIT_MS = 20_000;
const DM_MAILBOX_WAIT_TICK_MS = 400;
/** One device may hold this many waits. Extra waits are refused. */
export const DM_WAIT_MAX_PER_DEVICE = 2;
/** Distinct devices waiting at once. Extra waits are refused. */
export const DM_WAIT_MAX_DEVICES = 256;

type WaitResult = { changed: boolean; latestId: string | null };

type Waiter = {
  after?: string;
  startedDeleteAt: string | null;
  deadline: number;
  signal?: AbortSignal;
  resolve: (result: WaitResult) => void;
};

type DeviceWait = {
  accountId: string;
  deviceId: string;
  waiters: Waiter[];
  timer: ReturnType<typeof setTimeout> | null;
  polling: boolean;
};

const devices = new Map<string, DeviceWait>();
let maxPerDevice = DM_WAIT_MAX_PER_DEVICE;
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

function finishWaiter(waiter: Waiter, result: WaitResult): void {
  waiter.resolve(result);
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
        finishWaiter(waiter, {
          changed: false,
          latestId: waiter.after ?? latestId,
        });
        continue;
      }
      if (waiterChanged(waiter, latestId, deletedAt)) {
        finishWaiter(waiter, { changed: true, latestId });
        continue;
      }
      if (now >= waiter.deadline) {
        finishWaiter(waiter, { changed: false, latestId });
        continue;
      }
      keep.push(waiter);
    }
    slot.waiters = keep;
  } finally {
    slot.polling = false;
  }
  if (slot.waiters.length === 0) {
    if (slot.timer) clearTimeout(slot.timer);
    devices.delete(deviceKey(slot.accountId, slot.deviceId));
    return;
  }
  const nextDeadline = Math.min(
    ...slot.waiters.map((waiter) => waiter.deadline)
  );
  const delay = Math.max(0, Math.min(tickMs, nextDeadline - Date.now()));
  slot.timer = setTimeout(() => {
    slot.timer = null;
    void pollDevice(slot);
  }, delay);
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
  const key = deviceKey(device.accountId, device.deviceId);
  let slot = devices.get(key);
  if (!slot) {
    if (devices.size >= maxDevices) {
      throw new DmMailboxError(
        429,
        'WAIT_BUSY',
        'Too many mailbox waits are already open'
      );
    }
    slot = {
      accountId: device.accountId,
      deviceId: device.deviceId,
      waiters: [],
      timer: null,
      polling: false,
    };
    devices.set(key, slot);
  }
  if (slot.waiters.length >= maxPerDevice) {
    throw new DmMailboxError(
      429,
      'WAIT_BUSY',
      'Too many mailbox waits are already open'
    );
  }
  const startedDeleteAt = await dmStore().latestDeleteAt(device.accountId);
  return new Promise<WaitResult>((resolve) => {
    const waiter: Waiter = {
      after: query.after,
      startedDeleteAt,
      deadline: Date.now() + timeoutMs,
      signal: opts?.signal,
      resolve,
    };
    slot!.waiters.push(waiter);
    const onAbort = () => {
      void pollDevice(slot!);
    };
    opts?.signal?.addEventListener('abort', onAbort, { once: true });
    if (!slot!.timer && !slot!.polling) {
      void pollDevice(slot!);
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
  maxDevices = DM_WAIT_MAX_DEVICES;
  tickMs = DM_MAILBOX_WAIT_TICK_MS;
}

/** Test-only. */
export function __setDmWaitLimitsForTests(input: {
  maxPerDevice?: number;
  maxDevices?: number;
  tickMs?: number;
}): void {
  if (input.maxPerDevice != null) maxPerDevice = input.maxPerDevice;
  if (input.maxDevices != null) maxDevices = input.maxDevices;
  if (input.tickMs != null) tickMs = input.tickMs;
}
