import { DmRegistrationError, OnSocialError } from '@onsocial/sdk';

/** Passive mailbox load has no user JWT. Not an unregistered device. */
export class DmGatewayAuthRequiredError extends Error {
  readonly code = 'DM_GATEWAY_AUTH_REQUIRED' as const;

  constructor(message = 'Sign in to read your messages.') {
    super(message);
    this.name = 'DmGatewayAuthRequiredError';
  }
}

/** Shown when a peer has no live messaging device. */
export const DM_PEER_NEEDS_DEVICE =
  'They need to register a device before they can read this.';

/** Shown before the wallet signs a device registration. */
export const DM_REGISTER_DEVICE_COPY =
  'The wallet asks you to sign to set up Messages on this device. If the account cannot cover the setup, the wallet asks you to approve a small deposit, and unused deposit is refunded.';

/** Shown before a backup or restore step opens the wallet. */
export const DM_BACKUP_WALLET_COPY =
  'This signs a NEAR account message (NEP-413) and writes the record with core.set. The deposit is 1 yoctoNEAR when the storage allowance covers it, or a wallet-paid storage deposit of about 0.025–0.03 NEAR. Unused deposit is refunded.';

export const DM_BACKUP_COVERS_COPY =
  'A backup covers messages sent after it is set up.';

export const DM_BACKUP_REPLACE_COPY =
  'Replacing this backup creates a new key. Messages saved with the old backup cannot be opened.';

export function dmRevokeConfirmBody(
  shortId: string,
  thisBrowser: boolean
): string {
  const wallet = 'Revoking confirms a 1-yoctoNEAR wallet transaction.';
  if (!thisBrowser) {
    return `${shortId} will no longer open messages. ${wallet}`;
  }
  return `${shortId} will no longer open messages. ${wallet} This browser's keys will be deleted, and messages already on this device will no longer open.`;
}

export function isDmGatewayAuthError(error: unknown): boolean {
  if (error instanceof DmGatewayAuthRequiredError) return true;
  if (!(error instanceof OnSocialError) || error.status !== 401) return false;
  if (error.code === 'DEVICE_NOT_REGISTERED') return false;
  return /authentication required/i.test(error.message);
}

export function isUnregisteredDeviceError(error: unknown): boolean {
  if (!error || isDmGatewayAuthError(error)) return false;
  if (
    error instanceof OnSocialError &&
    error.status === 401 &&
    error.code === 'DEVICE_NOT_REGISTERED'
  ) {
    return true;
  }
  if (
    error instanceof DmRegistrationError &&
    (error.code === 'DEVICE_NOT_REGISTERED' || error.code === 'KEY_MISSING')
  ) {
    return true;
  }
  const message = error instanceof Error ? error.message : '';
  return /unregistered device/i.test(message);
}

/** Auth failures stay on sign-in. Only a revoked device opens setup. */
export function dmMailboxFailure(error: unknown): 'auth' | 'setup' | 'error' {
  if (isDmGatewayAuthError(error)) return 'auth';
  if (
    mailboxNeedsDeviceSetup({
      error,
      localDeviceId: null,
      registeredDeviceIds: null,
    })
  ) {
    return 'setup';
  }
  return 'error';
}

/** A revoked or missing on-chain device should offer setup, not a dead error. */
export function mailboxNeedsDeviceSetup(input: {
  error?: unknown;
  localDeviceId: string | null;
  registeredDeviceIds: readonly string[] | null;
}): boolean {
  if (isUnregisteredDeviceError(input.error)) return true;
  if (
    input.localDeviceId &&
    input.registeredDeviceIds &&
    !input.registeredDeviceIds.includes(input.localDeviceId)
  ) {
    return true;
  }
  return false;
}
