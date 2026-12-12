import {
  bytesToBase64,
  type DmDeviceKeys,
  type DmDeviceRecord,
  type OnSocial,
} from '@onsocial/sdk';
import { describe, expect, it } from 'vitest';
import { DM_PEER_NEEDS_DEVICE } from './dm-device-gate';
import { dmWrapPlan } from './dm-send';

const KEY = bytesToBase64(new Uint8Array([1, 2, 3, 4]));

function record(id: string, role?: 'backup'): DmDeviceRecord {
  return {
    v: 1,
    domain: 'onsocial-dm-v1',
    device_id: id,
    ed25519: KEY,
    ml_kem1024: KEY,
    mldsa: null,
    ...(role ? { role } : {}),
    acct_sig: {
      domain: 'onsocial-dm-v1:acct',
      recipient: 'onsocial-dm-v1:testnet:core.onsocial.testnet',
      nonce: 'n',
      public_key: 'ed25519:1',
      signature: 's',
      account_id: 'bob.testnet',
    },
  } as DmDeviceRecord;
}

const self: DmDeviceKeys = {
  id: 'aa'.repeat(32),
  ed25519PublicKey: new Uint8Array([1]),
  ed25519SecretKey: new Uint8Array([2]),
  mlKemPublicKey: new Uint8Array([3]),
  mlKemSecretKey: new Uint8Array([4]),
};

function client(devices: Record<string, DmDeviceRecord[]>): OnSocial {
  return {
    dm: {
      listDevices: async (id: string) => devices[id] ?? [],
    },
  } as unknown as OnSocial;
}

describe('dmWrapPlan', () => {
  it('refuses a peer with no live device before a wrap', async () => {
    const backupOnly = await dmWrapPlan({
      client: client({
        'bob.testnet': [record('backup', 'backup')],
      }),
      accountId: 'alice.testnet',
      device: self,
      peer: 'bob.testnet',
    });
    expect(backupOnly).toEqual({ error: DM_PEER_NEEDS_DEVICE });

    const empty = await dmWrapPlan({
      client: client({ 'bob.testnet': [] }),
      accountId: 'alice.testnet',
      device: self,
      peer: 'bob.testnet',
    });
    expect(empty).toEqual({ error: DM_PEER_NEEDS_DEVICE });
  });

  it('keeps a backup in the wrap set when a live device exists', async () => {
    const liveId = 'bb'.repeat(32);
    const plan = await dmWrapPlan({
      client: client({
        'bob.testnet': [record('backup', 'backup'), record(liveId)],
        'alice.testnet': [],
      }),
      accountId: 'alice.testnet',
      device: self,
      peer: 'bob.testnet',
    });
    expect('error' in plan).toBe(false);
    if ('error' in plan) return;
    expect(plan.recipients.map((device) => device.deviceId).sort()).toEqual([
      'backup',
      liveId,
    ]);
  });
});
