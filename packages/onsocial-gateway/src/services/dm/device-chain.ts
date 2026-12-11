// On-chain dm_device registration check for /developer/dm/v1/*.
// The record and its FullAccess key are read from a public NEAR RPC.

import { dmCoreContractId, loadVerifiedDmDevice } from '@onsocial/sdk';
import { config } from '../../config/index.js';
import { DmMailboxError } from './errors.js';

export type DmDeviceVerdict = { ok: true } | { ok: false; reason: string };

export type DmDeviceChainVerifier = (input: {
  accountId: string;
  deviceId: string;
}) => Promise<DmDeviceVerdict>;

const CACHE_TTL_MS = 60_000;

let injected: DmDeviceChainVerifier | null = null;
const cache = new Map<string, { verdict: DmDeviceVerdict; at: number }>();

export function __setDmDeviceChainVerifierForTests(
  verifier: DmDeviceChainVerifier | null
): void {
  injected = verifier;
  cache.clear();
}

export async function requireOnChainDmDevice(
  accountId: string,
  deviceId: string
): Promise<void> {
  const key = `${accountId}\n${deviceId}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) {
    if (!hit.verdict.ok) {
      throw new DmMailboxError(
        401,
        'DEVICE_NOT_REGISTERED',
        hit.verdict.reason
      );
    }
    return;
  }
  const verdict = await lookup(accountId, deviceId);
  cache.set(key, { verdict, at: Date.now() });
  if (!verdict.ok) {
    throw new DmMailboxError(401, 'DEVICE_NOT_REGISTERED', verdict.reason);
  }
}

async function lookup(
  accountId: string,
  deviceId: string
): Promise<DmDeviceVerdict> {
  try {
    if (injected) return await injected({ accountId, deviceId });
    const network = config.nearNetwork === 'mainnet' ? 'mainnet' : 'testnet';
    await loadVerifiedDmDevice({
      accountId,
      deviceId,
      network,
      contractId: dmCoreContractId(network),
    });
    return { ok: true };
  } catch (error) {
    const reason =
      error instanceof Error && error.message
        ? error.message
        : 'Device is not registered';
    return { ok: false, reason };
  }
}
